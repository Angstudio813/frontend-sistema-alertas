import { HttpBackend, HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { environment } from '@env/environment';
import { firstValueFrom, timeout } from 'rxjs';
import { ContingencyHealth, FailoverPolicy, OperatingMode, healthy } from './failover-policy';

const ISSUER = 'https://auth.pontealerta.site/realms/Integrador2Realm';
const CONFIG_KEY = 'pontealerta_continuity_config';
const LATCH_KEY = 'pontealerta_continuity_latched';

export function renderOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.port && /^[a-z0-9-]+\.onrender\.com$/.test(url.hostname) &&
        url.origin === value) return url.origin;
  } catch {}
  return null;
}

@Injectable({ providedIn: 'root' })
export class FailoverService {
  private readonly transport = new HttpClient(inject(HttpBackend));
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);
  private readonly policy = new FailoverPolicy();
  private readonly fallback = signal<string | null>(null);
  private readonly backup = signal<ContingencyHealth | null>(null);
  private readonly alternateRead = computed(() => healthy(this.backup()) &&
    this.backup()?.capabilities?.read === true ? this.fallback() : null);
  private checkingMain = false;
  private checkingBackup = false;
  private backupFailures = 0;
  private nextBackup = 0;
  private started = false;
  private restored = false;
  private disposed = false;

  readonly mode = signal<OperatingMode>('NORMAL');
  readonly mirror = signal(false);
  readonly probingBackup = signal(false);
  readonly keycloak = signal<'unknown' | 'up' | 'down'>('unknown');
  readonly snapshotAt = computed(() => this.backup()?.snapshotAt ?? null);
  readonly canReturn = computed(() => this.mode() === 'RECOVERING' &&
    this.keycloak() === 'up' && this.backup()?.failbackApproved === true && !this.backup()?.capabilities?.receive);
  readonly canReceive = computed(() => this.mode() === 'DEGRADED' && !this.mirror() &&
    this.alternateRead() !== null && this.backup()?.capabilities?.receive === true);
  readonly publicOrigin = computed(() => this.mode() === 'NORMAL'
    || this.mode() === 'RECOVERING' ? environment.apiBaseUrl : this.alternateRead());
  readonly restricted = computed(() => this.mirror() || this.mode() !== 'NORMAL');

  constructor() { this.destroy.onDestroy(() => { this.disposed = true; }); }

  async start() {
    if (this.started) return;
    this.started = true;
    type Settings = { contingencyOrigin?: string; publicMirror?: boolean };
    let config = await this.read<Settings>('/continuity.json?ngsw-bypass=true', 5000);
    try {
      if (config) localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
      else config = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as Settings;
    } catch {}
    const fallback = renderOrigin(config?.contingencyOrigin);
    if (this.disposed || !fallback) return;
    this.fallback.set(fallback);
    this.mirror.set(config?.publicMirror === true);
    try { this.policy.latched = localStorage.getItem(LATCH_KEY) === fallback; } catch {}
    if (this.mirror()) this.policy.latched = true;
    this.publish();
    this.zone.runOutsideAngular(() => {
      const tick = () => {
        if (document.visibilityState !== 'hidden') void this.check();
      };
      const timer = setInterval(tick, 15_000);
      window.addEventListener('online', tick);
      window.addEventListener('offline', tick);
      document.addEventListener('visibilitychange', tick);
      this.destroy.onDestroy(() => {
        clearInterval(timer);
        window.removeEventListener('online', tick);
        window.removeEventListener('offline', tick);
        document.removeEventListener('visibilitychange', tick);
      });
      tick();
    });
  }

  receiver(): string | null { return this.canReceive() ? this.fallback() : null; }
  maySendPrimary(): boolean { return this.mode() === 'NORMAL' && !this.mirror(); }

  sendContingency<T>(origin: string, body: unknown, token: string) {
    if (origin !== this.receiver()) return null;
    return this.transport.post<T>(origin + '/citizen-incidents', body, { headers: { Authorization: `Bearer ${token}` } });
  }

  async returnToPrimary(): Promise<boolean> {
    if (!this.canReturn() || !this.fallback()) return false;
    const [main, backup, oidc] = await Promise.all([
      this.read<ContingencyHealth>(environment.apiBaseUrl + '/health', 5000),
      this.read<ContingencyHealth>(this.fallback() + '/health', 8000),
      this.read<{ issuer?: string }>(ISSUER + '/.well-known/openid-configuration', 5000)
    ]);
    if (!healthy(main) || !this.policy.approve(backup, oidc?.issuer === ISSUER)) return false;
    this.restored = true;
    this.publish();
    return true;
  }

  private async read<T>(url: string, ms: number): Promise<T | null> {
    try {
      const separator = url.includes('?') ? '&' : '?';
      return await firstValueFrom(this.transport.get<T>(url + separator + '_probe=' + Date.now()).pipe(timeout(ms)));
    } catch { return null; }
  }

  private async check() {
    if (!navigator.onLine) {
      if (this.policy.latched) this.backup.set(null);
      this.publish();
      return;
    }
    if (this.policy.latched) void this.checkBackup();
    if (this.mirror() || this.checkingMain) return;
    this.checkingMain = true;
    try {
      const state = await this.read<ContingencyHealth>(environment.apiBaseUrl + '/health', 5000);
      this.policy.primary(healthy(state));
      if (!this.policy.stable) this.restored = false;
      if (this.policy.latched) {
        void this.checkBackup();
        if (this.policy.stable >= 3) {
          const oidc = await this.read<{ issuer?: string }>(ISSUER + '/.well-known/openid-configuration', 5000);
          this.keycloak.set(oidc?.issuer === ISSUER ? 'up' : 'down');
        }
      }
      this.publish();
    } finally { this.checkingMain = false; }
  }

  private async checkBackup() {
    const origin = this.fallback();
    if (!origin || this.checkingBackup || Date.now() < this.nextBackup) return;
    this.checkingBackup = true;
    this.probingBackup.set(true);
    try {
      const until = performance.now() + 75_000;
      let state: ContingencyHealth | null;
      do {
        state = await this.read<ContingencyHealth>(origin + '/health', Math.min(65_000, Math.max(1, until - performance.now())));
        if (!healthy(state) && performance.now() + 5000 < until) {
          await new Promise(resolve => setTimeout(resolve, 5000));
        } else break;
      } while (this.policy.latched && !this.disposed);
      this.backup.set(state?.service === 'contingency' && navigator.onLine ? state : null);
      this.backupFailures = healthy(this.backup()) ? 0 : this.backupFailures + 1;
      this.nextBackup = Date.now() + (this.backupFailures
        ? Math.min(120_000, 15_000 * 2 ** Math.min(this.backupFailures - 1, 3)) + 4000 * Math.random() : 0);
      this.publish();
    } finally {
      this.checkingBackup = false;
      this.probingBackup.set(false);
    }
  }

  private publish() {
    this.mode.set(!navigator.onLine ? 'OFFLINE' : this.policy.mode(this.backup()));
    if (this.mirror()) return;
    try {
      if (this.policy.latched && this.fallback()) localStorage.setItem(LATCH_KEY, this.fallback()!);
      else if (this.restored) localStorage.removeItem(LATCH_KEY);
    } catch {}
  }
}

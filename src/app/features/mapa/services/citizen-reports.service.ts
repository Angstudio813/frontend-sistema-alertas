import { OPTIONAL_CONTINUITY } from '@core/continuity/continuity-token';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, timeout } from 'rxjs';
import { API_ENDPOINTS } from '@core/api/api-endpoints';
import { requestErrorMessage } from '@core/api/request-error';
import { SessionService } from '@core/auth/services/session.service';
import { NetworkStatusService } from '@core/services/network-status.service';
import { environment } from '@env/environment';
import { CitizenMarker, CitizenReport, CitizenRestriction } from '../models/citizen-incident.model';
import { CitizenReportStore, PendingCitizenReport } from './citizen-report-store';

const MAX_RETRIES = 3;
const REVIEW_AGE = 60 * 60_000;
const EXPIRY = 7 * 24 * REVIEW_AGE;
export const CITIZEN_LIMIT_MESSAGE = 'Has alcanzado el límite de reportes. Inténtalo nuevamente más tarde';

interface Receipt { id: string; review: 'CONTINGENCY' | 'PENDING' | 'CONFIRMED' | 'FALSE' | 'RESOLVED'; }

@Injectable({ providedIn: 'root' })
export class CitizenReportsService {
  private readonly continuity = inject(OPTIONAL_CONTINUITY, { optional: true });
  private readonly http = inject(HttpClient);
  private readonly store = inject(CitizenReportStore);
  private readonly session = inject(SessionService);
  private readonly network = inject(NetworkStatusService);
  private readonly base = environment.apiBaseUrl + API_ENDPOINTS.citizenIncidents.base;
  private readonly stored = signal<PendingCitizenReport[]>([]);
  private processing = false;
  private statusRequest = 0;
  private statusInFlight?: { session: string | null; task: Promise<boolean> };
  private blockedDeadline = 0;

  readonly records = computed(() => {
    const owner = this.session.user()?.id;
    return this.stored().filter(item => item.owner === owner);
  });
  readonly remainingSeconds = signal(0);
  readonly blockTime = computed(() => {
    const seconds = this.remainingSeconds();
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });
  readonly reason = signal<string | null>(null);
  readonly warning = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly storageError = signal(false);

  constructor() {
    const destroy = inject(DestroyRef);
    this.network.reconnected$.pipe(takeUntilDestroyed(destroy)).subscribe(() => {
      void this.refreshStatus();
      void this.sync();
    });
    const zone = inject(NgZone);
    zone.runOutsideAngular(() => {
      const countdown = setInterval(() => this.updateCountdown(), 1000);
      const sync = setInterval(() => void this.sync(), 15_000);
      destroy.onDestroy(() => { clearInterval(countdown); clearInterval(sync); });
    });
    void this.refreshStatus();
    void this.sync();
  }

  active() {
    return this.http.get<CitizenMarker[]>(this.base + '/active');
  }

  refreshStatus(): Promise<boolean> {
    if (!this.network.isOnline() || this.continuity?.maySendPrimary() === false) return Promise.resolve(false);
    const session = this.session.sessionId;
    if (this.statusInFlight?.session === session) return this.statusInFlight.task;
    const version = ++this.statusRequest;
    const task = this.fetchStatus(session, version).finally(() => {
      if (this.statusInFlight?.task === task) this.statusInFlight = undefined;
    });
    this.statusInFlight = { session, task };
    return task;
  }

  private async fetchStatus(session: string | null, version: number): Promise<boolean> {
    try {
      const status = await firstValueFrom(this.http.get<CitizenRestriction>(this.base + '/status').pipe(timeout(8_000)));
      if (version === this.statusRequest && session === this.session.sessionId) {
        if (status.retryAfterSeconds || this.remainingSeconds() === 0) {
          this.setRestriction(status.retryAfterSeconds, status.reason, status.warning);
        } else {
          this.warning.set(status.warning);
        }
        return true;
      }
    } catch (error) {
      if (version === this.statusRequest && this.remainingSeconds() === 0) {
        this.message.set(requestErrorMessage(error, 'No se pudo comprobar la disponibilidad de reportes.'));
      }
    }
    return false;
  }

  async submit(report: CitizenReport): Promise<void> {
    const owner = this.session.user()?.id;
    if (!owner || !this.session.isAuthenticated()) throw new Error('Inicia sesión para reportar un peligro.');
    await this.store.change(report.requestId, previous => ({
      record: previous ?? { report, owner, receiver: this.continuity?.receiver() ?? null, state: 'pending', attempts: 0, nextAttempt: 0 },
      result: undefined
    }));
    await this.updateRecords();
    if (!this.network.isOnline() || (this.continuity?.maySendPrimary() === false && !this.continuity.receiver())) {
      this.message.set('Sin conexión. El reporte está guardado en este dispositivo, pendiente de envío');
      return;
    }
    this.message.set('El reporte está guardado, pendiente de confirmación del servidor.');
    await this.sync();
  }

  expired(item: PendingCitizenReport): boolean {
    return Date.now() - Date.parse(item.report.observedAt) > EXPIRY;
  }

  needsConfirmation(item: PendingCitizenReport): boolean {
    return Date.now() - (item.confirmedAt ?? Date.parse(item.report.observedAt)) >= REVIEW_AGE;
  }

  busy(item: PendingCitizenReport): boolean {
    return item.state === 'sending' && item.nextAttempt > Date.now();
  }

  async retry(item: PendingCitizenReport): Promise<void> {
    if (!this.network.isOnline() || this.remainingSeconds() > 0 || this.expired(item)) return;
    await this.store.change(item.report.requestId, previous => ({
      record: previous && previous.owner === this.session.user()?.id &&
        previous.state !== 'rejected' && !this.busy(previous)
        ? { ...previous, state: 'pending', confirmedAt: Date.now(), attempts: 0, nextAttempt: 0 }
        : previous,
      result: undefined
    }));
    await this.sync();
  }

  async cancel(item: PendingCitizenReport): Promise<void> {
    await this.store.change(item.report.requestId, previous => ({
      record: previous && (previous.owner !== this.session.user()?.id || this.busy(previous)) ? previous : undefined,
      result: undefined
    }));
    await this.updateRecords();
  }

  private async sync(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      await this.updateRecords();
      const candidates = this.records().filter(item =>
        this.destinationAvailable(item) && (item.state === 'pending' || item.state === 'sending') && item.nextAttempt <= Date.now() &&
        !this.expired(item) && !this.needsConfirmation(item));
      if (candidates.length === 0 || !this.session.isAuthenticated() ||
          !this.network.isOnline() || this.remainingSeconds() > 0) return;
      if (candidates.some(item => !item.receiver) && !await this.refreshStatus()) return;
      for (const item of candidates) {
        const owner = this.session.user()?.id;
        if (!owner || !this.session.isAuthenticated() || !this.network.isOnline() || this.remainingSeconds() > 0) break;
        const claimed = await this.store.change(item.report.requestId, (previous) => {
          const eligible = previous && this.destinationAvailable(previous) && previous.owner === owner && previous.state !== 'rejected' &&
            previous.state !== 'paused' && previous.nextAttempt <= Date.now() &&
            !this.expired(previous) && !this.needsConfirmation(previous);
          const record = eligible ? { ...previous, state: 'sending' as const, nextAttempt: Date.now() + 60_000 } : previous;
          return { record, result: eligible ? record : undefined };
        });
        if (claimed && !await this.send(claimed, owner)) break;
      }
      await this.updateRecords();
    } catch {
      this.storageError.set(true);
    } finally {
      this.processing = false;
    }
  }

  private async send(item: PendingCitizenReport, owner: string): Promise<boolean> {
    const id = item.report.requestId;
    if (this.session.user()?.id !== owner || !this.session.isAuthenticated()) {
      await this.replace(item, 'paused', 'Inicia sesión con la cuenta que creó el reporte.');
      return false;
    }

    const token = this.session.accessToken;
    const request = item.receiver
      ? (token ? this.continuity?.sendContingency<Receipt>(item.receiver, item.report, token) : null)
      : this.destinationAvailable(item) ? this.http.post<Receipt>(this.base, item.report) : null;
    if (!request) {
      await this.replace(item, 'pending', 'El reporte sigue guardado para el servidor original.', Date.now() + 15_000);
      return false;
    }
    let receipt: Receipt;
    try {
      receipt = await firstValueFrom(request.pipe(timeout(20_000)));
      if (!receipt?.id || !['PENDING', 'CONFIRMED', 'FALSE', 'RESOLVED', 'CONTINGENCY'].includes(receipt.review)) {
        throw new Error('Confirmación incompleta');
      }
    } catch (error) {
      const http = error instanceof HttpErrorResponse ? error : null;
      if (http?.status === 429) {
        const body = http.error as Partial<CitizenRestriction> | null;
        const header = http.headers.get('Retry-After');
        const serverTime = Date.parse(body?.serverTime ?? http.headers.get('Date') ?? '');
        const headerSeconds = header && /^\d+$/.test(header)
          ? Number(header)
          : (Date.parse(header ?? '') - serverTime) / 1000;
        const seconds = Math.max(body?.retryAfterSeconds ?? 0, Number.isFinite(headerSeconds) ? headerSeconds : 0) || 60;
        const reason = body?.reason || CITIZEN_LIMIT_MESSAGE;
        ++this.statusRequest;
        this.statusInFlight = undefined;
        this.setRestriction(seconds, reason, body?.warning ?? null);
        await this.replace(item, 'paused', reason);
        return false;
      }
      const detail = requestErrorMessage(error, 'No se pudo confirmar el reporte.');
      if (http?.status === 401) {
        await this.replace(item, 'paused', detail);
        return false;
      }
      if (http && http.status >= 400 && http.status < 500 && http.status !== 408) {
        const message = http.error?.message;
        await this.replace(item, 'rejected', typeof message === 'string' ? message : detail);
        return true;
      }
      const attempts = item.attempts + 1;
      await this.replace({ ...item, attempts }, attempts < MAX_RETRIES ? 'pending' : 'paused',
        detail + ' El reporte sigue pendiente de confirmación.', Date.now() + 30_000 * attempts);
      return false;
    }

    await this.store.change(id, () => ({ result: undefined }));
    this.message.set(receipt.review === 'CONTINGENCY' ? 'Recibido por el servidor de contingencia. Pendiente de conciliación y revisión.'
      : receipt.review === 'PENDING' ? 'Incidencia reportada correctamente. Pendiente de revisión'
      : receipt.review === 'FALSE' ? 'El servidor ya registró este reporte como falso.'
      : 'El servidor ya había registrado este reporte.');
    return true;
  }

  private destinationAvailable(item: PendingCitizenReport): boolean {
    return item.receiver
      ? this.continuity?.receiver() === item.receiver
      : this.continuity?.maySendPrimary() ?? true;
  }

  private async replace(item: PendingCitizenReport, state: PendingCitizenReport['state'], message: string, nextAttempt = 0) {
    await this.store.change(item.report.requestId, previous => ({
      record: previous ? { ...item, state, message, nextAttempt } : undefined,
      result: undefined
    }));
    this.message.set(message);
  }

  private async updateRecords(): Promise<void> {
    this.stored.set(await this.store.list());
    this.storageError.set(false);
  }

  private setRestriction(seconds: number, reason: string | null, warning: string | null) {
    const remaining = Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0;
    this.blockedDeadline = performance.now() + remaining * 1000;
    this.remainingSeconds.set(remaining);
    this.reason.set(reason);
    this.warning.set(warning);
  }

  private updateCountdown() {
    if (!this.remainingSeconds()) return;
    const remaining = Math.max(0, Math.ceil((this.blockedDeadline - performance.now()) / 1000));
    this.remainingSeconds.set(remaining);
    if (!remaining) {
      this.reason.set(null);
      void this.refreshStatus();
    }
  }
}

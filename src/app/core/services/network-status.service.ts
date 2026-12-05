import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Subject, firstValueFrom, timeout } from 'rxjs';
import { environment } from '@env/environment';
import { API_ENDPOINTS } from '@core/api/api-endpoints';

export interface PendingHelpRequest {
  id: string;
  payload: any;
  timestamp: string;
  state?: 'pending' | 'rejected';
}

interface HelpReceipt {
  id: string;
  status: string;
  createdAt: string;
}

const OFFLINE_SOS_KEY = 'pontealerta_offline_sos_queue';
const MAX_AGE = 6 * 60 * 60 * 1000;

const UUID_V4 =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

@Injectable({
  providedIn: 'root'
})
export class NetworkStatusService {
  private readonly http = inject(HttpClient);

  private syncing = false;
  private readonly inFlight =
    new Map<string, Promise<HelpReceipt>>();

  readonly isOnline = signal(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  readonly wasOffline = signal(false);
  readonly justReconnected = signal(false);
  readonly reconnected$ = new Subject<void>();

  readonly pendingRequests =
    signal<PendingHelpRequest[]>(this.loadPendingRequests());

  readonly pendingCount = computed(() =>
    this.pendingRequests().filter(req => this.canSync(req)).length
  );

  readonly rejectedCount = computed(() =>
    this.pendingRequests().filter(req => req.state === 'rejected').length
  );

  readonly legacyCount = computed(() =>
    this.pendingRequests().filter(req =>
      req.state !== 'rejected' && !this.canSync(req)
    ).length
  );

  readonly lastConfirmedRequest = signal<HelpReceipt | null>(null);

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleOnline());
      window.addEventListener('offline', () => this.handleOffline());

      window.setInterval(() => {
        this.syncPendingHelpRequests();
      }, 30000);
    }
  }

  private handleOnline(): void {
    const previouslyOffline =
      !this.isOnline() || this.wasOffline();

    this.isOnline.set(true);

    if (previouslyOffline) {
      this.wasOffline.set(false);
      this.justReconnected.set(true);
      this.reconnected$.next();
      this.syncPendingHelpRequests();

      setTimeout(() => {
        this.justReconnected.set(false);
      }, 4500);
    }
  }

  private handleOffline(): void {
    this.isOnline.set(false);
    this.wasOffline.set(true);
    this.justReconnected.set(false);
  }

  queueOfflineHelpRequest(payload: any): string {
    if (!UUID_V4.test(payload?.requestId ?? '')) {
      throw new Error('requestId invalido');
    }

    const id = `OFFLINE-SOS-${payload.requestId}`;
    const current = this.freshRequests(this.loadPendingRequests(true));

    if (current.some(req => req.id === id)) {
      return id;
    }

    current.push({
      id,
      payload,
      timestamp: new Date().toISOString(),
      state: 'pending'
    });

    this.savePendingRequests(current);
    return id;
  }

  sendPendingHelpRequest(id: string): Promise<HelpReceipt> {
    const active = this.inFlight.get(id);

    if (active) return active;

    const task = this.sendRequest(id).finally(() => {
      this.inFlight.delete(id);
    });

    this.inFlight.set(id, task);

    return task;
  }

  private async sendRequest(id: string): Promise<HelpReceipt> {
    const req = this.freshRequests(
      this.loadPendingRequests(true)
    ).find(item => item.id === id);

    if (!req || !this.canSync(req)) {
      throw new Error('Solicitud no disponible para envio');
    }

    if (!this.isOnline()) {
      throw new Error('Sin conexion');
    }

    const endpoint =
      `${environment.apiBaseUrl}${API_ENDPOINTS.map.incidents}`;

    let receipt: HelpReceipt;

    try {
      receipt = await firstValueFrom(
        this.http.post<HelpReceipt>(endpoint, req.payload)
          .pipe(timeout(20000))
      );

      if (!receipt?.id || typeof receipt.id !== 'string') {
        throw new Error('Confirmacion invalida');
      }
    } catch (error: any) {
      const status = error?.status;

      if (status >= 400 && status < 500 && status !== 408) {
        const updated = this.loadPendingRequests(true).map(item =>
          item.id === id
            ? { ...item, state: 'rejected' as const }
            : item
        );

        this.savePendingRequests(updated);
      }

      throw error;
    }

    try {
      this.removePendingRequest(id);
    } catch {
      // Un reintento conservara el mismo requestId.
    }

    this.lastConfirmedRequest.set(receipt);
    return receipt;
  }

  syncPendingHelpRequests(): void {
    if (this.syncing) return;

    this.syncing = true;

    void this.flushPendingRequests()
      .catch(() => undefined)
      .finally(() => {
        this.syncing = false;
      });
  }

  private async flushPendingRequests(): Promise<void> {
    const current = this.loadPendingRequests(true);
    const fresh = this.freshRequests(current);

    if (fresh.length !== current.length) {
      this.savePendingRequests(fresh);
    } else {
      this.pendingRequests.set(fresh);
    }

    if (!this.isOnline()) return;

    for (const req of fresh.filter(item => this.canSync(item))) {
      if (!this.isOnline()) break;

      try {
        await this.sendPendingHelpRequest(req.id);
      } catch {
        // Se conserva la solicitud si el fallo es temporal.
      }
    }
  }

  private canSync(req: PendingHelpRequest): boolean {
    const requestId = req.payload?.requestId;

    return (
      req.state !== 'rejected' &&
      typeof requestId === 'string' &&
      UUID_V4.test(requestId) &&
      req.id === `OFFLINE-SOS-${requestId}`
    );
  }

  private freshRequests(
    requests: PendingHelpRequest[]
  ): PendingHelpRequest[] {
    const now = Date.now();

    return requests.filter(req => {
      const timestamp = Date.parse(req.timestamp);
      const age = now - timestamp;

      return Number.isFinite(timestamp) &&
        age >= 0 && age <= MAX_AGE;
    });
  }

  private removePendingRequest(id: string): void {
    const updated = this.loadPendingRequests(true)
      .filter(req => req.id !== id);

    this.savePendingRequests(updated);
  }

  private loadPendingRequests(
    strict = false
  ): PendingHelpRequest[] {
    try {
      if (typeof localStorage === 'undefined') return [];

      const raw = localStorage.getItem(OFFLINE_SOS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];

      if (!Array.isArray(parsed)) {
        throw new Error('Cola SOS invalida');
      }

      return parsed;
    } catch (error) {
      if (strict) throw error;
      return [];
    }
  }

  private savePendingRequests(list: PendingHelpRequest[]): void {
    localStorage.setItem(OFFLINE_SOS_KEY, JSON.stringify(list));
    this.pendingRequests.set(list);
  }
}

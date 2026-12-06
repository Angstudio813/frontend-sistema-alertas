import { inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { catchError, map, Observable, of, tap, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { API_ENDPOINTS } from '@core/api/api-endpoints';
import { AlertItem, AlertKind } from '../models/alert.model';

export interface ScrapingSyncResponse {
  success: boolean;
  message: string;
  count?: number;
}

const OFFLINE_ALERTS_KEY = 'pontealerta_offline_alerts';
const MAX_CACHE_AGE = 7 * 24 * 60 * 60 * 1000;
const LAST_SYNC_KEY = 'pontealerta_alerts_last_sync';

@Injectable({ providedIn: 'root' })
export class AlertasService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.services.alerts;

  // Estado que indica si la información mostrada proviene del almacenamiento offline
  readonly isUsingOfflineCache = signal(false);
  readonly lastSyncTimestamp = signal<string | null>(this.getStoredLastSync());

  getAlerts(search?: string): Observable<AlertItem[]> {
    // Bypass both the current worker and workers installed by previous builds.
    let params = new HttpParams().set('ngsw-bypass', 'true');
    this.isUsingOfflineCache.set(false);
    if (search) {
      params = params.set('search', search);
    }

    return this.http.get<any[]>(this.url(API_ENDPOINTS.alerts.list), { params }).pipe(
      map((items) => items.map((raw) => this.transformAlert(raw))),
      tap((transformed) => {
        // Guardar para soporte offline en catástrofes
        if (!search) this.saveAlertsToCache(transformed);
        this.isUsingOfflineCache.set(false);
      }),
      catchError((error: unknown) => {
        const cached = this.isConnectivityFailure(error) ? this.getAlertsFromCache() : null;
        if (!cached) return throwError(() => error);
        this.isUsingOfflineCache.set(true);
        return of(cached);
      })
    );
  }

  getAlert(id: string): Observable<AlertItem> {
    this.isUsingOfflineCache.set(false);
    return this.http
      .get<any>(this.url(API_ENDPOINTS.alerts.detail(id)), { params: { 'ngsw-bypass': 'true' } })
      .pipe(
        map((raw) => this.transformAlert(raw)),
        catchError((error: unknown) => {
          const found = this.isConnectivityFailure(error)
            ? this.getAlertsFromCache()?.find((alert) => alert.id === id)
            : undefined;
          if (!found) return throwError(() => error);
          this.isUsingOfflineCache.set(true);
          return of(found);
        })
      );
  }

  private isConnectivityFailure(error: unknown): boolean {
    return error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);
  }

  /**
   * Dispara el scraping de avisos y alertas del COER en el backend
   */
  triggerCoerScraping(): Observable<ScrapingSyncResponse> {
    return this.http.get<ScrapingSyncResponse>(`${this.baseUrl}${API_ENDPOINTS.coerScraper.sync}`);
  }

  private saveAlertsToCache(alerts: AlertItem[]): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(OFFLINE_ALERTS_KEY, JSON.stringify(alerts));
        const now = new Date().toISOString();
        localStorage.setItem(LAST_SYNC_KEY, now);
        this.lastSyncTimestamp.set(now);
      }
    } catch (e) {
      console.warn('No se pudo guardar la caché de alertas offline:', e);
    }
  }

  private getAlertsFromCache(): AlertItem[] | null {
    try {
      const lastSync = this.getStoredLastSync();
      const age = Date.now() - Date.parse(lastSync ?? '');
      if (!Number.isFinite(age) || age < 0 || age > MAX_CACHE_AGE) return null;
      const raw = localStorage.getItem(OFFLINE_ALERTS_KEY);
      const data = raw ? JSON.parse(raw) : null;
      return Array.isArray(data) ? data : null;
    } catch {
      return null;
    }
  }

  private getStoredLastSync(): string | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem(LAST_SYNC_KEY);
    } catch {
      return null;
    }
  }

  private transformAlert(raw: any): AlertItem {
    const severity = (raw.severity || '').toUpperCase();
    let kind: AlertKind = 'precaucion';
    let icon = 'notification_important';
    let label = 'Precaución';

    if (raw.kind) {
      kind = raw.kind;
    } else if (severity === 'RED') {
      kind = 'roja';
      icon = 'warning';
      label = 'Alerta Roja';
    } else if (severity === 'GREEN') {
      kind = 'informacion';
      icon = 'info';
      label = 'COER Piura';
    } else {
      kind = 'precaucion';
      icon = 'notification_important';
      label = 'Precaución COER';
    }

    let createdAtStr = raw.dateFormatted || raw.createdAt;
    if (raw.createdAt && !raw.dateFormatted) {
      try {
        const d = new Date(raw.createdAt);
        if (!isNaN(d.getTime())) {
          createdAtStr = d.toLocaleDateString('es-PE', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
          });
        }
      } catch {
        createdAtStr = 'Reciente';
      }
    }

    return {
      id: raw.id,
      title: raw.title || 'Alerta Oficial COER',
      description: raw.description || raw.content || '',
      kind,
      icon: raw.icon || icon,
      label: raw.label || label,
      createdAt: createdAtStr || 'Reciente',
      image: raw.image,
      actionLabel: raw.actionLabel || 'Ver en mapa',
      actionIcon: raw.actionIcon || 'map',
      latitude: raw.latitude,
      longitude: raw.longitude
    };
  }

  private url(endpoint: string): string {
    return `${this.baseUrl}${endpoint}`;
  }
}

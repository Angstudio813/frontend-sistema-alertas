import {
  Component,
  DestroyRef,
  EventEmitter,
  Output,
  computed,
  inject,
  signal
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { environment } from '@env/environment';
import { API_ENDPOINTS } from '@core/api/api-endpoints';
import { searchUbigeos, UbigeoItem, UBIGEOS_PIURA } from '@core/data/ubigeo-piura.data';
import { NetworkStatusService } from '@core/services/network-status.service';

export interface HelpNeed {
  id: string;
  label: string;
  icon: string;
}

interface HelpRequestStatus {
  allowed: boolean;
  attempts: number;
  limit: number;
  remaining: number;
  windowSeconds: number;
  blockedUntil: string | null;
  retryAfterSeconds: number;
  warning: string | null;
  falseReportCount: number;
}

@Component({
  selector: 'app-solicitar-ayuda-modal',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './solicitar-ayuda-modal.component.html',
  styleUrl: './solicitar-ayuda-modal.component.css'
})
export class SolicitarAyudaModalComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly clientId = this.resolveClientId();
  protected readonly network = inject(NetworkStatusService);

  @Output() close = new EventEmitter<void>();
  @Output() submitted = new EventEmitter<any>();

  protected readonly districtSearch = signal('');
  protected readonly filteredUbigeos = signal<UbigeoItem[]>(UBIGEOS_PIURA.slice(0, 6));
  protected readonly selectedUbigeo = signal<UbigeoItem | null>(null);

  protected readonly availableNeeds: HelpNeed[] = [
    { id: 'agua', label: 'Agua Potable', icon: 'water_drop' },
    { id: 'alimentos', label: 'Alimentos', icon: 'lunch_dining' },
    { id: 'medicinas', label: 'Medicinas / Primeros Auxilios', icon: 'medical_services' },
    { id: 'refugio', label: 'Calaminas / Carpas / Sacos', icon: 'roofing' },
    { id: 'rescate', label: 'Evacuación / Rescate Urgente', icon: 'emergency' }
  ];

  protected readonly selectedNeeds = signal<string[]>(['agua', 'alimentos']);

  protected contactName = '';
  protected phone = '';
  protected address = '';
  protected description = '';
  protected gpsLocation = signal<{ lat: number; lng: number } | null>(null);

  protected readonly loading = signal(false);
  protected readonly successTicket = signal<string | null>(null);
  protected readonly isOfflineSubmission = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly limitStatus = signal<HelpRequestStatus | null>(null);
  protected readonly now = signal(Date.now());

  protected readonly isBlocked = computed(() => {
    const blockedUntil = this.limitStatus()?.blockedUntil;
    return Boolean(blockedUntil && new Date(blockedUntil).getTime() > this.now());
  });

  protected readonly blockedLabel = computed(() => {
    const blockedUntil = this.limitStatus()?.blockedUntil;
    if (!blockedUntil) {
      return '';
    }
    const seconds = Math.max(
      0,
      Math.ceil((new Date(blockedUntil).getTime() - this.now()) / 1000)
    );
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${(seconds % 60).toString().padStart(2, '0')}`;
  });

  protected readonly warning = computed(() => this.limitStatus()?.warning ?? null);
  protected readonly remaining = computed(() => this.limitStatus()?.remaining ?? null);
  protected readonly limit = computed(() => this.limitStatus()?.limit ?? 3);

  constructor() {
    this.refreshLimitStatus();
    const timer = setInterval(() => {
      const current = Date.now();
      this.now.set(current);
      const blockedUntil = this.limitStatus()?.blockedUntil;
      if (blockedUntil && new Date(blockedUntil).getTime() <= current) {
        this.limitStatus.update((status) =>
          status
            ? {
                ...status,
                allowed: true,
                blockedUntil: null,
                retryAfterSeconds: 0,
                remaining: status.limit
              }
            : status
        );
        this.refreshLimitStatus();
      }
    }, 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  private resolveClientId(): string {
    const key = 'pontealerta_help_client_id';
    try {
      const existing = localStorage.getItem(key);
      if (existing) {
        return existing;
      }
      const generated =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `client-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem(key, generated);
      return generated;
    } catch {
      return `client-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
  }

  private refreshLimitStatus(): void {
    const url =
      `${environment.apiBaseUrl}${API_ENDPOINTS.incidents.helpRequestStatus}` +
      `?clientId=${encodeURIComponent(this.clientId)}`;
    this.http
      .get<HelpRequestStatus>(url)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => {
          this.limitStatus.set(status);
          if (status.allowed) {
            this.errorMessage.set(null);
          }
        },
        error: () => undefined
      });
  }

  protected onSearchDistrict(text: string): void {
    this.districtSearch.set(text);
    const results = searchUbigeos(text);
    this.filteredUbigeos.set(results.slice(0, 6));

    const exactMatch = results.find(
      (u) =>
        u.district.toLowerCase() === text.trim().toLowerCase() ||
        u.code === text.trim()
    );
    if (exactMatch) {
      this.selectUbigeo(exactMatch);
    }
  }

  protected selectUbigeo(item: UbigeoItem): void {
    this.selectedUbigeo.set(item);
    this.districtSearch.set(item.district);
    this.filteredUbigeos.set([]);
  }

  protected toggleNeed(id: string): void {
    const current = this.selectedNeeds();
    if (current.includes(id)) {
      this.selectedNeeds.set(current.filter((n) => n !== id));
    } else {
      this.selectedNeeds.set([...current, id]);
    }
  }

  protected isNeedSelected(id: string): boolean {
    return this.selectedNeeds().includes(id);
  }

  protected getGpsLocation(): void {
    if (!navigator.geolocation) {
      this.errorMessage.set('La geolocalización no es compatible con este navegador.');
      return;
    }

    this.loading.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.loading.set(false);
        this.gpsLocation.set({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
      },
      () => {
        this.loading.set(false);
        this.errorMessage.set('No se pudo obtener el GPS. Por favor indica tu distrito o referencia.');
        setTimeout(() => this.errorMessage.set(null), 4000);
      },
      { timeout: 8000 }
    );
  }

  protected submitHelpRequest(): void {
    if (this.isBlocked()) {
      this.errorMessage.set(
        'Todavía no puedes enviar otra solicitud. Espera a que termine el bloqueo temporal.'
      );
      return;
    }

    if (!this.contactName.trim() || !this.phone.trim()) {
      this.errorMessage.set('Por favor ingresa tu nombre y un teléfono de contacto.');
      return;
    }

    const ubigeo = this.selectedUbigeo();
    const gps = this.gpsLocation();

    const latitude = gps?.lat ?? ubigeo?.latitude ?? -5.1945;
    const longitude = gps?.lng ?? ubigeo?.longitude ?? -80.6328;

    const payload = {
      description: this.description.trim() || 'Solicitud urgente de ayuda para damnificados',
      type: this.selectedNeeds().includes('rescate') ? 'FLOOD' : 'REFUGE',
      latitude,
      longitude,
      source: 'DAMNIFICADO',
      clientId: this.clientId,
      contactName: this.contactName.trim(),
      phone: this.phone.trim(),
      ubigeo: ubigeo?.code || '200101',
      district: ubigeo?.district || this.districtSearch() || 'Piura',
      address: this.address.trim(),
      needs: this.selectedNeeds(),
      metadata: {
        contactName: this.contactName.trim(),
        phone: this.phone.trim(),
        ubigeo: ubigeo?.code || '200101',
        district: ubigeo?.district || this.districtSearch() || 'Piura',
        address: this.address.trim(),
        needs: this.selectedNeeds(),
        gpsUsed: !!gps
      }
    };

    this.loading.set(true);
    this.errorMessage.set(null);

    // Si el usuario está offline por catástrofe, guardar en cola local y confirmar
    if (!this.network.isOnline()) {
      const offlineTicket = this.network.queueOfflineHelpRequest(payload);
      this.loading.set(false);
      this.isOfflineSubmission.set(true);
      this.successTicket.set(offlineTicket);
      this.submitted.emit({ id: offlineTicket, offline: true });
      return;
    }

    const endpoint = `${environment.apiBaseUrl}${API_ENDPOINTS.map.incidents}`;

    this.http.post<any>(endpoint, payload).subscribe({
      next: (res) => {
        this.loading.set(false);
        this.isOfflineSubmission.set(false);
        this.successTicket.set(res.id || 'REG-' + Math.floor(Math.random() * 90000 + 10000));
        this.refreshLimitStatus();
        this.submitted.emit(res);
      },
      error: (err) => {
        const status = err?.status as number | undefined;
        const body = err?.error as
          | (Partial<HelpRequestStatus> & { message?: string | string[] })
          | null;
        const detail = body?.message;
        const message = Array.isArray(detail) ? detail.join('. ') : detail;

        if (status === 429) {
          if (body && typeof body === 'object') {
            this.limitStatus.set({
              allowed: false,
              attempts: body.attempts ?? 0,
              limit: body.limit ?? 3,
              remaining: body.remaining ?? 0,
              windowSeconds: body.windowSeconds ?? 600,
              blockedUntil: body.blockedUntil ?? null,
              retryAfterSeconds: body.retryAfterSeconds ?? 0,
              warning: body.warning ?? null,
              falseReportCount: body.falseReportCount ?? 0
            });
          }
          this.loading.set(false);
          this.errorMessage.set(
            message || 'Has realizado demasiadas solicitudes. Espera unos minutos.'
          );
          return;
        }

        if (status && status < 500) {
          this.loading.set(false);
          this.errorMessage.set(
            message || 'No se pudo enviar la solicitud. Revisa los datos e inténtalo otra vez.'
          );
          return;
        }

        // Fallback de contingencia: solo para errores de red o del servidor.
        const offlineTicket = this.network.queueOfflineHelpRequest(payload);
        this.loading.set(false);
        this.isOfflineSubmission.set(true);
        this.successTicket.set(offlineTicket);
        this.submitted.emit({ id: offlineTicket, offline: true });
      }
    });
  }

  protected onOverlayClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('modal-backdrop')) {
      this.close.emit();
    }
  }
}

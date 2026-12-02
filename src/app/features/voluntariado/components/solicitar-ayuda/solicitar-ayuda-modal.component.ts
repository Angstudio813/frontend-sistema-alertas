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
import { SessionService } from '@core/auth/services/session.service';
import { UbigeoItem, UBIGEOS_PIURA } from '@core/data/ubigeo-piura.data';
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
  private readonly session = inject(SessionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly clientId = this.resolveClientId();
  protected readonly network = inject(NetworkStatusService);

  @Output() close = new EventEmitter<void>();
  @Output() submitted = new EventEmitter<any>();

  protected readonly districts = [...UBIGEOS_PIURA].sort(
    (a, b) =>
      a.province.localeCompare(b.province) || a.district.localeCompare(b.district)
  );
  protected readonly selectedUbigeo = signal<UbigeoItem | null>(null);
  protected readonly showDetails = signal(false);
  protected readonly gpsStatus = signal<'idle' | 'locating' | 'ok' | 'error'>('idle');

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
  protected readonly locating = signal(false);
  protected readonly successTicket = signal<string | null>(null);
  protected readonly isOfflineSubmission = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly limitStatus = signal<HelpRequestStatus | null>(null);
  protected readonly now = signal(Date.now());
  protected readonly contactFromProfile = signal(false);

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
    const user = this.session.user();
    this.contactName = this.isValidContactName(user?.name) ? user!.name! : '';
    this.phone = user?.phone ?? '';
    this.contactFromProfile.set(
      Boolean(this.contactName.trim() || this.phone.trim())
    );

    this.loadProfileContact();
    this.refreshLimitStatus();

    // En una emergencia, intentamos ubicar al usuario sin un clic extra.
    this.getGpsLocation();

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

  private loadProfileContact(): void {
    if (!this.session.isAuthenticated()) {
      return;
    }

    this.http
      .get<{ name?: string; phone?: string | null }>(
        `${environment.apiBaseUrl}${API_ENDPOINTS.profile.me}`
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profile) => {
          if (this.isValidContactName(profile.name)) {
            this.contactName = profile.name!;
          }
          if (profile.phone?.trim()) {
            this.phone = profile.phone;
          }
          if (
            this.isValidContactName(profile.name) ||
            profile.phone?.trim()
          ) {
            this.contactFromProfile.set(true);
          }
        },
        error: () => undefined
      });
  }

  private isValidContactName(value?: string | null): boolean {
    const name = value?.trim();
    return Boolean(name) && !name!.includes('@');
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

  protected onDistrictSelect(event: Event): void {
    const code = (event.target as HTMLSelectElement).value;
    const item = this.districts.find((district) => district.code === code);
    if (item) {
      this.selectUbigeo(item);
    }
  }

  protected selectUbigeo(item: UbigeoItem): void {
    this.selectedUbigeo.set(item);
    this.gpsLocation.set(null);
    this.gpsStatus.set('idle');
  }

  protected clearGps(): void {
    this.gpsLocation.set(null);
    this.gpsStatus.set('idle');
  }

  protected gpsLabel(): string {
    switch (this.gpsStatus()) {
      case 'locating':
        return 'Obteniendo tu ubicación...';
      case 'ok':
        return 'Ubicación GPS lista';
      case 'error':
        return 'No pudimos usar tu GPS';
      default:
        return 'Puedes usar tu GPS';
    }
  }

  protected gpsIcon(): string {
    switch (this.gpsStatus()) {
      case 'locating':
        return 'sync';
      case 'ok':
        return 'my_location';
      case 'error':
        return 'location_off';
      default:
        return 'location_searching';
    }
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

  protected getGpsLocation(force = false): void {
    if (!navigator.geolocation) {
      this.gpsStatus.set('error');
      return;
    }

    this.locating.set(true);
    this.gpsStatus.set('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.locating.set(false);
        if (!force && this.selectedUbigeo()) {
          this.gpsStatus.set('idle');
          return;
        }
        this.gpsStatus.set('ok');
        this.selectedUbigeo.set(null);
        this.gpsLocation.set({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
      },
      () => {
        this.locating.set(false);
        if (!force && this.selectedUbigeo()) {
          this.gpsStatus.set('idle');
          return;
        }
        this.gpsStatus.set('error');
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  }

  protected submitHelpRequest(): void {
    if (this.isBlocked()) {
      this.errorMessage.set(
        'Todavía no puedes enviar otra solicitud. Espera a que termine el bloqueo temporal.'
      );
      return;
    }

    if (!this.phone.trim()) {
      this.errorMessage.set('Ingresa un teléfono o WhatsApp para que podamos contactarte.');
      return;
    }

    if (this.selectedNeeds().length === 0) {
      this.errorMessage.set('Selecciona al menos una necesidad.');
      return;
    }

    const ubigeo = this.selectedUbigeo();
    const gps = this.gpsLocation();
    if (!gps && !ubigeo) {
      this.errorMessage.set('Usa tu ubicación GPS o selecciona tu distrito.');
      return;
    }

    const contactName = this.contactName.trim() || 'Solicitante';
    const latitude = gps?.lat ?? ubigeo?.latitude ?? -5.1945;
    const longitude = gps?.lng ?? ubigeo?.longitude ?? -80.6328;

    const payload = {
      description: this.description.trim() || 'Solicitud urgente de ayuda para damnificados',
      type: this.selectedNeeds().includes('rescate') ? 'FLOOD' : 'REFUGE',
      latitude,
      longitude,
      source: 'DAMNIFICADO',
      clientId: this.clientId,
      contactName,
      phone: this.phone.trim(),
      ubigeo: ubigeo?.code || '',
      district: ubigeo?.district || 'Ubicación GPS',
      address: this.address.trim(),
      needs: this.selectedNeeds(),
      metadata: {
        contactName,
        phone: this.phone.trim(),
        ubigeo: ubigeo?.code || '',
        district: ubigeo?.district || 'Ubicación GPS',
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

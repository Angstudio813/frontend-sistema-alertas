import { finalize, map, timeout, TimeoutError } from 'rxjs';
import { requestErrorMessage } from '@core/api/request-error';
import { PUBLIC_SOS_ENABLED, SOS_DISABLED_MESSAGE } from '@core/services/sos-availability';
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
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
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

interface HelpRequestPayload {
  requestId: string;
  clientId: string;
  description: string;
  type: 'FLOOD' | 'REFUGE';
  latitude: number;
  longitude: number;
  source: 'DAMNIFICADO';
  contactName: string;
  phone: string;
  ubigeo: string;
  district: string;
  address: string;
  needs: string[];
  metadata: Record<string, string | string[] | boolean>;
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
  protected readonly sosEnabled = inject(PUBLIC_SOS_ENABLED);
  protected readonly sosDisabledMessage = SOS_DISABLED_MESSAGE;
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
  protected readonly retryPayload = signal<HelpRequestPayload | null>(null);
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

    if (!this.sosEnabled) return;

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
    if (!this.sosEnabled || this.loading() || this.retryPayload()) return;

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
    const latitude = gps?.lat ?? ubigeo?.latitude;
    const longitude = gps?.lng ?? ubigeo?.longitude;

    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 ||
      longitude < -180 || longitude > 180
    ) {
      this.errorMessage.set('Selecciona una ubicacion valida.');
      return;
    }

    const payload: HelpRequestPayload = {
      requestId: crypto.randomUUID(),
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

    this.sendHelpRequest(payload);
  }

  protected sendHelpRequest(payload: HelpRequestPayload): void {
    if (!this.sosEnabled || this.loading() || this.isBlocked()) return;
    if (!this.network.isOnline()) {
      this.errorMessage.set('Sin conexión. La solicitud no se ha enviado.');
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    this.http.post<{ id: string }>(
      `${environment.apiBaseUrl}${API_ENDPOINTS.map.incidents}`, payload
    ).pipe(
      timeout(20_000),
      map((receipt) => {
        if (!receipt?.id || typeof receipt.id !== 'string') {
          throw new Error('Confirmación inválida');
        }
        return receipt;
      }),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false))
    ).subscribe({
      next: (receipt) => {
        this.retryPayload.set(null);
        this.successTicket.set(receipt.id);
        this.refreshLimitStatus();
        this.submitted.emit(receipt);
      },
      error: (error: unknown) => {
        const status = error instanceof HttpErrorResponse ? error.status : undefined;
        const uncertain = status === undefined || status === 0 || status === 408 || status >= 500;
        this.retryPayload.set(uncertain ? payload : null);
        if (status === 429) this.refreshLimitStatus();
        const validation = status === 400 && error instanceof HttpErrorResponse
          ? error.error?.message
          : null;
        const message = Array.isArray(validation)
          ? validation.filter((value) => typeof value === 'string').join('. ')
          : typeof validation === 'string' ? validation : '';
        const fallback = status === 400
          ? 'Revisa los datos de la solicitud.'
          : 'No se pudo confirmar el envío de la solicitud.';
        const detail = status === 408 || error instanceof TimeoutError
          ? 'El servicio tardó demasiado en responder.'
          : requestErrorMessage(error, fallback);
        this.errorMessage.set(uncertain ? `${detail} El envío sigue sin confirmar.` : message || detail);
      }
    });
  }

  protected onOverlayClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('modal-backdrop')) {
      this.close.emit();
    }
  }
}

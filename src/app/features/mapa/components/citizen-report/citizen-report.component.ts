import { Component, DestroyRef, ElementRef, afterNextRender, inject, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SessionService } from '@core/auth/services/session.service';
import { LocationPickerComponent } from '@shared/components/location-picker/location-picker.component';
import { CITIZEN_KINDS, CitizenKind } from '../../models/citizen-incident.model';
import { CitizenReportsService } from '../../services/citizen-reports.service';

@Component({
  selector: 'app-citizen-report',
  imports: [FormsModule, RouterLink, LocationPickerComponent],
  templateUrl: './citizen-report.component.html',
  styleUrl: './citizen-report.component.css'
})
export class CitizenReportComponent {
  private readonly reports = inject(CitizenReportsService);
  protected readonly session = inject(SessionService);
  protected readonly blocked = this.reports.remainingSeconds;
  protected readonly blockReason = this.reports.reason;
  protected readonly blockTime = this.reports.blockTime;
  readonly closed = output<void>();
  protected readonly kinds = Object.entries(CITIZEN_KINDS);
  protected readonly position = signal<{ lat: number; lng: number } | null>(null);
  protected readonly pending = signal(false);
  protected readonly locating = signal(false);
  protected readonly locationError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected kind: CitizenKind | '' = '';
  protected description = '';
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private gpsRequest = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => ++this.gpsRequest);
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      this.locate();
    });
  }

  protected locate(): void {
    if (!navigator.geolocation) {
      this.locationError.set('El GPS no está disponible. Marca la ubicación en el mapa.');
      return;
    }
    const request = ++this.gpsRequest;
    this.locating.set(true);
    this.locationError.set(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request === this.gpsRequest) this.select({ lat: coords.latitude, lng: coords.longitude });
      },
      (error) => {
        if (request !== this.gpsRequest) return;
        this.locating.set(false);
        this.locationError.set(error.code === 1
          ? 'No hay permiso de ubicación. Marca el peligro manualmente en el mapa.'
          : 'No se obtuvo la ubicación GPS. Marca el peligro manualmente en el mapa.');
      },
      { timeout: 8000, maximumAge: 10_000 }
    );
  }

  protected select(point: { lat: number; lng: number }): void {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng) ||
        Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return;
    ++this.gpsRequest;
    this.position.set(point);
    this.locating.set(false);
    this.locationError.set(null);
  }

  protected async submit(): Promise<void> {
    if (this.pending() || this.blocked() || !this.session.user()) return;
    const point = this.position();
    const kind = this.kind;
    if (!point || !kind || !Object.hasOwn(CITIZEN_KINDS, kind)) {
      this.error.set('Selecciona el tipo de peligro y marca su ubicación.');
      return;
    }

    this.pending.set(true);
    this.error.set(null);
    try {
      await this.reports.submit({
        requestId: crypto.randomUUID(), kind, latitude: point.lat, longitude: point.lng,
        description: this.description.trim(), observedAt: new Date().toISOString()
      });
      this.closed.emit();
    } catch {
      this.error.set('No se pudo guardar el reporte en este dispositivo. Revisa el almacenamiento e inténtalo de nuevo.');
    } finally {
      this.pending.set(false);
    }
  }
}

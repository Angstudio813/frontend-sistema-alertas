import { PUBLIC_SOS_ENABLED } from '@core/services/sos-availability';
﻿import { Component, DestroyRef, ViewChild, inject, signal } from '@angular/core';
import { forkJoin, Observable } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TopbarComponent, BottomNavComponent } from '@shared/index';
import { MyVolunteer } from '@core/models/community.models';
import { SessionService } from '@core/auth/services/session.service';
import { VolunteerService } from '../../../voluntario/services/volunteer.service';
import { AyudaService } from '../../services/ayuda.service';
import { GoalItem, StockItem, VolunteerRequest } from '../../models/voluntariado.model';
import { VolunteerFormComponent, SubmitState } from '../../components/volunteer-form/volunteer-form.component';
import { StockInventoryComponent } from '../../components/stock-inventory/stock-inventory.component';
import { DonationGoalsComponent } from '../../components/donation-goals/donation-goals.component';
import { SolicitarAyudaModalComponent } from '../../components/solicitar-ayuda/solicitar-ayuda-modal.component';

@Component({
  selector: 'app-voluntariado',
  imports: [
    RouterLink,
    TopbarComponent,
    BottomNavComponent,
    VolunteerFormComponent,
    StockInventoryComponent,
    DonationGoalsComponent,
    SolicitarAyudaModalComponent
  ],
  templateUrl: './voluntariado.component.html',
  styleUrl: './voluntariado.component.css'
})
export class VoluntariadoComponent {
  private readonly ayudaService = inject(AyudaService);
  private readonly volunteerService = inject(VolunteerService);
  protected readonly session = inject(SessionService);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild(VolunteerFormComponent)
  private readonly volunteerFormComponent?: VolunteerFormComponent;

  protected readonly submitState = signal<SubmitState>('idle');
  protected readonly successMessage = signal<string | null>(null);
  protected readonly myVolunteer = signal<MyVolunteer | null>(null);
  protected readonly refreshing = signal(false);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly stockItems = signal<StockItem[]>([]);
  protected readonly goals = signal<GoalItem[]>([]);

  // Modal para que el damnificado pida auxilio
  protected readonly sosEnabled = inject(PUBLIC_SOS_ENABLED);
  protected readonly showHelpModal = signal(false);

  constructor() {
    this.loadData();
    if (this.session.isAuthenticated()) {
      this.refreshMyVolunteer();
    }
  }

  protected onRegister(request: VolunteerRequest): void {
    this.submitState.set('processing');
    const registration: Observable<unknown> = this.session.isAuthenticated()
      ? this.volunteerService.createProfile({
          dni: request.dni,
          habilidad: request.habilidad,
          zoneId: request.zoneId
        })
      : this.ayudaService.registerVolunteer(request);

    registration.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.submitState.set('done');
        this.volunteerFormComponent?.reset();
        this.successMessage.set(
          this.session.isAuthenticated()
            ? 'Solicitud vinculada a tu cuenta. Queda pendiente de aprobación.'
            : 'Solicitud registrada. Crea tu cuenta con el mismo DNI para acceder al panel.'
        );
        this.refreshMyVolunteer();
        setTimeout(() => this.submitState.set('idle'), 5000);
      },
      error: (err: unknown) => {
        this.submitState.set('idle');
        const detail = (err as { error?: { message?: string | string[] } })?.error?.message;
        this.error.set(
          Array.isArray(detail)
            ? detail.join('. ')
            : detail || 'No se pudo registrar el voluntario.'
        );
      }
    });
  }

  private refreshMyVolunteer(): void {
    this.volunteerService
      .getMe()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (volunteer) => this.myVolunteer.set(volunteer),
        error: () => undefined
      });
  }

  protected onRefreshStock(): void {
    this.refreshing.set(true);
    this.ayudaService.getStock().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (stock) => {
        this.stockItems.set(stock);
        this.refreshing.set(false);
      },
      error: () => {
        this.refreshing.set(false);
        this.error.set('No se pudo actualizar el inventario.');
      }
    });
  }

  private loadData(): void {
    forkJoin({ stock: this.ayudaService.getStock(), goals: this.ayudaService.getGoals() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.stockItems.set(data.stock);
          this.goals.set(data.goals);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudo cargar la información de ayuda.');
        }
      });
  }
}

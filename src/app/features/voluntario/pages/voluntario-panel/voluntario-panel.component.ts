import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BottomNavComponent, TopbarComponent } from '@shared/index';
import {
  Mission,
  MissionApplication,
  MissionPriority,
  MissionStatus,
  MyVolunteer,
  NewsPublication,
  Zone
} from '@core/models/community.models';
import { ZonesService } from '@core/services/zones.service';
import { VolunteerService } from '../../services/volunteer.service';

@Component({
  selector: 'app-voluntario-panel',
  imports: [ReactiveFormsModule, TopbarComponent, BottomNavComponent],
  templateUrl: './voluntario-panel.component.html',
  styleUrl: './voluntario-panel.component.css'
})
export class VoluntarioPanelComponent {
  private readonly volunteerService = inject(VolunteerService);
  private readonly zonesService = inject(ZonesService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly profile = signal<MyVolunteer | null>(null);
  protected readonly zones = signal<Zone[]>([]);
  protected readonly missions = signal<Mission[]>([]);
  protected readonly applications = signal<MissionApplication[]>([]);
  protected readonly news = signal<NewsPublication[]>([]);
  protected readonly myProposals = signal<NewsPublication[]>([]);
  protected readonly pendingProposals = signal<NewsPublication[]>([]);
  protected readonly showProposalForm = signal(false);

  protected readonly profileForm = new FormGroup({
    dni: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d{8}$/)]
    }),
    habilidad: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    zoneId: new FormControl('', { nonNullable: true, validators: [Validators.required] })
  });

  protected readonly proposalForm = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3)]
    }),
    content: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(10)]
    }),
    severity: new FormControl<'RED' | 'YELLOW' | 'GREEN'>('YELLOW', { nonNullable: true })
  });

  constructor() {
    this.zonesService
      .getActive()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => this.zones.set(zones),
        error: () => undefined
      });

    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);

    this.volunteerService
      .getMe()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profile) => {
          this.profile.set(profile);
          if (!profile) {
            this.loading.set(false);
            return;
          }
          if (profile.status === 'APPROVED') {
            this.loadApprovedData();
          } else {
            this.loading.set(false);
          }
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudo cargar tu perfil de voluntario.');
        }
      });
  }

  private loadApprovedData(): void {
    forkJoin({
      missions: this.volunteerService.getMyMissions(),
      applications: this.volunteerService.getMyApplications(),
      news: this.volunteerService.getMyZoneNews(),
      proposals: this.volunteerService.getMyProposals()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.missions.set(data.missions);
          this.applications.set(data.applications);
          this.news.set(data.news);
          this.myProposals.set(data.proposals);
          this.loading.set(false);
          if (this.profile()?.isCoordinator) {
            this.loadPendingProposals();
          }
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudieron cargar las misiones y noticias de tu zona.');
        }
      });
  }

  private loadPendingProposals(): void {
    this.volunteerService
      .getPendingProposals()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (proposals) => this.pendingProposals.set(proposals),
        error: () => undefined
      });
  }

  protected createProfile(): void {
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      return;
    }

    const value = this.profileForm.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.volunteerService
      .createProfile({
        dni: value.dni,
        habilidad: value.habilidad,
        zoneId: value.zoneId
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profile) => {
          this.saving.set(false);
          this.profile.set(profile);
          this.showSuccess('Solicitud de voluntario enviada. Espera la aprobación.');
          this.load();
        },
        error: (err) => {
          this.saving.set(false);
          this.error.set(this.errorMessage(err, 'No se pudo crear tu perfil de voluntario.'));
        }
      });
  }

  protected applicationFor(missionId: string): MissionApplication | undefined {
    return this.applications().find((application) => application.missionId === missionId);
  }

  protected apply(mission: Mission): void {
    if (this.applicationFor(mission.id)) {
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    this.volunteerService
      .applyToMission(mission.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.showSuccess('Postulación enviada. El coordinador revisará tu solicitud.');
          this.loadApprovedData();
        },
        error: (err) => {
          this.saving.set(false);
          this.error.set(this.errorMessage(err, 'No se pudo enviar tu postulación.'));
        }
      });
  }

  protected toggleProposalForm(): void {
    this.showProposalForm.update((value) => !value);
  }

  protected submitProposal(): void {
    if (this.proposalForm.invalid) {
      this.proposalForm.markAllAsTouched();
      return;
    }

    const value = this.proposalForm.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.volunteerService
      .proposeNews({
        title: value.title.trim(),
        content: value.content.trim(),
        severity: value.severity
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.showSuccess('Noticia propuesta. Queda pendiente de aprobación.');
          this.proposalForm.reset({ title: '', content: '', severity: 'YELLOW' });
          this.showProposalForm.set(false);
          this.loadApprovedData();
        },
        error: (err) => {
          this.saving.set(false);
          this.error.set(this.errorMessage(err, 'No se pudo proponer la noticia.'));
        }
      });
  }

  protected approveProposal(item: NewsPublication): void {
    if (!confirm(`¿Aprobar la noticia "${item.title}"?`)) {
      return;
    }
    this.reviewProposal(item, 'APPROVED');
  }

  protected rejectProposal(item: NewsPublication): void {
    const note = prompt(`Motivo del rechazo para "${item.title}" (opcional):`);
    if (note === null) {
      return;
    }
    this.reviewProposal(item, 'REJECTED', note);
  }

  private reviewProposal(
    item: NewsPublication,
    status: 'APPROVED' | 'REJECTED',
    note?: string
  ): void {
    this.volunteerService
      .reviewNews(item.id, status, note)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess(status === 'APPROVED' ? 'Noticia aprobada' : 'Noticia rechazada');
          this.loadPendingProposals();
          this.volunteerService
            .getMyZoneNews()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((news) => this.news.set(news));
        },
        error: (err) => this.error.set(this.errorMessage(err, 'No se pudo revisar la noticia.'))
      });
  }

  protected priorityLabel(priority: MissionPriority): string {
    const labels: Record<MissionPriority, string> = {
      LOW: 'Baja',
      MEDIUM: 'Media',
      HIGH: 'Alta',
      CRITICAL: 'Crítica'
    };
    return labels[priority];
  }

  protected missionStatusLabel(status: MissionStatus): string {
    const labels: Record<MissionStatus, string> = {
      OPEN: 'Abierta',
      IN_PROGRESS: 'En curso',
      COMPLETED: 'Completada',
      CANCELLED: 'Cancelada'
    };
    return labels[status];
  }

  protected applicationLabel(status: string): string {
    return status === 'APPROVED'
      ? 'Aprobada'
      : status === 'REJECTED'
        ? 'Rechazada'
        : 'Pendiente';
  }

  protected severityLabel(severity: string): string {
    return severity === 'RED' ? 'Roja' : severity === 'YELLOW' ? 'Precaución' : 'Informativa';
  }

  protected statusLabel(status: string): string {
    return status === 'APPROVED' ? 'Aprobado' : status === 'REJECTED' ? 'Rechazado' : 'Pendiente';
  }

  protected formatDate(value?: string | null): string {
    if (!value) return '—';
    const date = new Date(value);
    return isNaN(date.getTime())
      ? value
      : date.toLocaleDateString('es-PE', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });
  }

  private showSuccess(message: string): void {
    this.success.set(message);
    setTimeout(() => this.success.set(null), 4000);
  }

  private errorMessage(err: unknown, fallback: string): string {
    const detail = (err as { error?: { message?: string | string[] } })?.error?.message;
    if (Array.isArray(detail)) {
      return detail.join('. ');
    }
    return detail || fallback;
  }
}

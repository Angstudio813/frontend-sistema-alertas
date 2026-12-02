import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AdminNavComponent,
  BottomNavComponent,
  TopbarComponent
} from '@shared/index';
import {
  Mission,
  MissionApplication,
  MissionPriority,
  MissionStatus,
  Zone
} from '@core/models/community.models';
import { ZonesService } from '@core/services/zones.service';
import { CommunityAdminService } from '../../services/community-admin.service';

@Component({
  selector: 'app-admin-missions',
  imports: [ReactiveFormsModule, TopbarComponent, AdminNavComponent, BottomNavComponent],
  templateUrl: './admin-missions.component.html',
  styleUrl: './admin-missions.component.css'
})
export class AdminMissionsComponent {
  private readonly admin = inject(CommunityAdminService);
  private readonly zonesService = inject(ZonesService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly missions = signal<Mission[]>([]);
  protected readonly zones = signal<Zone[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly selectedMission = signal<Mission | null>(null);
  protected readonly applications = signal<MissionApplication[]>([]);
  protected readonly loadingApplications = signal(false);

  protected readonly priorities: MissionPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
  protected readonly statuses: MissionStatus[] = [
    'OPEN',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED'
  ];

  protected readonly form = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3)]
    }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(10)]
    }),
    zoneId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    priority: new FormControl<MissionPriority>('MEDIUM', { nonNullable: true }),
    status: new FormControl<MissionStatus>('OPEN', { nonNullable: true }),
    slots: new FormControl(1, { nonNullable: true, validators: [Validators.min(1)] }),
    startsAt: new FormControl('', { nonNullable: true }),
    endsAt: new FormControl('', { nonNullable: true })
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      missions: this.admin.getMissions(),
      zones: this.zonesService.getAll()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.missions.set(data.missions);
          this.zones.set(data.zones);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudieron cargar las misiones.');
        }
      });
  }

  protected edit(mission: Mission): void {
    this.editingId.set(mission.id);
    this.form.patchValue({
      title: mission.title,
      description: mission.description,
      zoneId: mission.zoneId,
      priority: mission.priority,
      status: mission.status,
      slots: mission.slots,
      startsAt: this.toInputDate(mission.startsAt),
      endsAt: this.toInputDate(mission.endsAt)
    });
  }

  protected reset(): void {
    this.editingId.set(null);
    this.form.reset({
      title: '',
      description: '',
      zoneId: this.zones()[0]?.id ?? '',
      priority: 'MEDIUM',
      status: 'OPEN',
      slots: 1,
      startsAt: '',
      endsAt: ''
    });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set('Completa los datos de la misión.');
      return;
    }

    const value = this.form.getRawValue();
    const payload = {
      title: value.title.trim(),
      description: value.description.trim(),
      zoneId: value.zoneId,
      priority: value.priority,
      status: value.status,
      slots: Number(value.slots),
      startsAt: value.startsAt ? new Date(value.startsAt).toISOString() : undefined,
      endsAt: value.endsAt ? new Date(value.endsAt).toISOString() : undefined
    };
    const id = this.editingId();

    this.saving.set(true);
    this.error.set(null);
    const request = id
      ? this.admin.updateMission(id, payload)
      : this.admin.createMission(payload);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.showSuccess(id ? 'Misión actualizada' : 'Misión creada');
        this.reset();
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(this.errorMessage(err, 'No se pudo guardar la misión.'));
      }
    });
  }

  protected remove(mission: Mission): void {
    if (!confirm(`¿Eliminar la misión "${mission.title}"?`)) {
      return;
    }
    this.admin
      .deleteMission(mission.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess('Misión eliminada');
          if (this.selectedMission()?.id === mission.id) {
            this.selectedMission.set(null);
          }
          this.load();
        },
        error: () => this.error.set('No se pudo eliminar la misión.')
      });
  }

  protected openApplications(mission: Mission): void {
    this.selectedMission.set(mission);
    this.loadApplications(mission.id);
  }

  protected closeApplications(): void {
    this.selectedMission.set(null);
    this.applications.set([]);
  }

  protected loadApplications(missionId: string): void {
    this.loadingApplications.set(true);
    this.admin
      .getMissionApplications(missionId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (applications) => {
          this.applications.set(applications);
          this.loadingApplications.set(false);
        },
        error: () => {
          this.loadingApplications.set(false);
          this.error.set('No se pudieron cargar las postulaciones.');
        }
      });
  }

  protected review(
    application: MissionApplication,
    status: 'APPROVED' | 'REJECTED'
  ): void {
    this.admin
      .reviewMissionApplication(application.id, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess(
            status === 'APPROVED' ? 'Postulación aprobada' : 'Postulación rechazada'
          );
          const mission = this.selectedMission();
          if (mission) {
            this.loadApplications(mission.id);
          }
          this.load();
        },
        error: (err) => this.error.set(this.errorMessage(err, 'No se pudo revisar la postulación.'))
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

  protected statusLabel(status: MissionStatus): string {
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

  private toInputDate(value?: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (isNaN(date.getTime())) return '';
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  private showSuccess(message: string): void {
    this.success.set(message);
    setTimeout(() => this.success.set(null), 3500);
  }

  private errorMessage(err: unknown, fallback: string): string {
    const detail = (err as { error?: { message?: string | string[] } })?.error?.message;
    if (Array.isArray(detail)) {
      return detail.join('. ');
    }
    return detail || fallback;
  }
}

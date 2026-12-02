import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AdminNavComponent,
  BottomNavComponent,
  TopbarComponent
} from '@shared/index';
import { Zone } from '@core/models/community.models';
import { ZonesService } from '@core/services/zones.service';

@Component({
  selector: 'app-admin-zones',
  imports: [ReactiveFormsModule, TopbarComponent, AdminNavComponent, BottomNavComponent],
  templateUrl: './admin-zones.component.html',
  styleUrl: './admin-zones.component.css'
})
export class AdminZonesComponent {
  private readonly zonesService = inject(ZonesService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly zones = signal<Zone[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2)]
    }),
    code: new FormControl('', { nonNullable: true }),
    description: new FormControl('', { nonNullable: true })
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.zonesService
      .getAll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => {
          this.zones.set(zones);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudieron cargar las zonas.');
        }
      });
  }

  protected edit(zone: Zone): void {
    this.editingId.set(zone.id);
    this.form.patchValue({
      name: zone.name,
      code: zone.code ?? '',
      description: zone.description ?? ''
    });
  }

  protected reset(): void {
    this.editingId.set(null);
    this.form.reset({ name: '', code: '', description: '' });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    const payload = {
      name: value.name.trim(),
      code: value.code.trim() || undefined,
      description: value.description.trim() || undefined
    };
    const id = this.editingId();

    this.saving.set(true);
    this.error.set(null);
    const request = id
      ? this.zonesService.update(id, payload)
      : this.zonesService.create(payload);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.showSuccess(id ? 'Zona actualizada' : 'Zona creada');
        this.reset();
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(this.errorMessage(err, 'No se pudo guardar la zona.'));
      }
    });
  }

  protected deactivate(zone: Zone): void {
    if (!confirm(`¿Desactivar la zona "${zone.name}"?`)) {
      return;
    }
    this.zonesService
      .deactivate(zone.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess('Zona desactivada');
          this.load();
        },
        error: () => this.error.set('No se pudo desactivar la zona.')
      });
  }

  protected activate(zone: Zone): void {
    this.zonesService
      .update(zone.id, { active: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess('Zona reactivada');
          this.load();
        },
        error: () => this.error.set('No se pudo reactivar la zona.')
      });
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

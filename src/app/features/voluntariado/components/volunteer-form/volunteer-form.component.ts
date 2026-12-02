import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Zone } from '@core/models/community.models';
import { ZonesService } from '@core/services/zones.service';
import { VolunteerRequest } from '../../models/voluntariado.model';

export type SubmitState = 'idle' | 'processing' | 'done';

@Component({
  selector: 'app-volunteer-form',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './volunteer-form.component.html',
  styleUrl: './volunteer-form.component.css'
})
export class VolunteerFormComponent {
  private readonly zonesService = inject(ZonesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly submitState = input<SubmitState>('idle');
  readonly register = output<VolunteerRequest>();

  protected readonly zones = signal<Zone[]>([]);

  protected readonly submitLabel = computed(() => {
    switch (this.submitState()) {
      case 'processing':
        return 'Procesando...';
      case 'done':
        return 'Registrado';
      default:
        return 'Registrar Voluntario';
    }
  });

  protected readonly submitIcon = computed(() => {
    switch (this.submitState()) {
      case 'processing':
        return 'sync';
      case 'done':
        return 'check_circle';
      default:
        return 'how_to_reg';
    }
  });

  protected readonly voluntarioForm = new FormGroup({
    nombre: new FormControl('', [Validators.required]),
    dni: new FormControl('', [Validators.required, Validators.pattern(/^\d{8}$/)]),
    habilidad: new FormControl('', [Validators.required]),
    zoneId: new FormControl('', [Validators.required])
  });

  constructor() {
    this.zonesService
      .getActive()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => this.zones.set(zones),
        error: () => undefined
      });
  }

  protected onSubmit(): void {
    if (this.voluntarioForm.invalid) {
      this.voluntarioForm.markAllAsTouched();
      return;
    }
    this.register.emit({
      nombre: this.voluntarioForm.controls.nombre.value ?? '',
      dni: this.voluntarioForm.controls.dni.value ?? '',
      habilidad: this.voluntarioForm.controls.habilidad.value ?? '',
      zoneId: this.voluntarioForm.controls.zoneId.value ?? ''
    });
  }

  reset(): void {
    this.voluntarioForm.reset();
  }
}

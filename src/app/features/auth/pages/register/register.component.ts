import { Component, DestroyRef, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/services/auth.service';
import { Zone } from '@core/models/community.models';
import { ZonesService } from '@core/services/zones.service';

const PASSWORD_SPECIAL = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;

function passwordMatch(control: AbstractControl): ValidationErrors | null {
  const password = control.get('password')?.value;
  const confirmPassword = control.get('confirmPassword')?.value;
  return password && confirmPassword && password !== confirmPassword
    ? { passwordMismatch: true }
    : null;
}

@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './register.component.html',
  styleUrl: './register.component.css'
})
export class RegisterComponent {
  private readonly authService = inject(AuthService);
  private readonly zonesService = inject(ZonesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly hidePassword = signal(true);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly policyModal = signal<'privacy' | 'sensitive' | null>(null);
  protected readonly isVolunteer = signal(false);
  protected readonly zones = signal<Zone[]>([]);

  protected readonly registerForm = new FormGroup(
    {
      fullName: new FormControl('', [Validators.required, Validators.minLength(3)]),
      email: new FormControl('', [Validators.required, Validators.email]),
      phone: new FormControl('', [Validators.pattern(/^\d{9}$/)]),
      password: new FormControl('', [
        Validators.required,
        Validators.minLength(8),
        Validators.pattern(/[A-Z]/),
        Validators.pattern(PASSWORD_SPECIAL)
      ]),
      confirmPassword: new FormControl('', [Validators.required]),
      acceptPolicies: new FormControl(false, {
        nonNullable: true,
        validators: [Validators.requiredTrue]
      }),
      isVolunteer: new FormControl(false, { nonNullable: true }),
      volunteerZoneId: new FormControl('', { nonNullable: true }),
      volunteerDni: new FormControl('', { nonNullable: true }),
      volunteerSkill: new FormControl('', { nonNullable: true })
    },
    { validators: passwordMatch }
  );

  constructor() {
    this.zonesService
      .getActive()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => this.zones.set(zones),
        error: () => undefined
      });

    this.registerForm.controls.isVolunteer.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.isVolunteer.set(value);
        this.applyVolunteerValidators(value);
      });
  }

  protected get passwordValue(): string {
    return this.registerForm.controls.password.value ?? '';
  }

  protected hasMinLength(): boolean {
    return this.passwordValue.length >= 8;
  }

  protected hasUppercase(): boolean {
    return /[A-Z]/.test(this.passwordValue);
  }

  protected hasSpecial(): boolean {
    return PASSWORD_SPECIAL.test(this.passwordValue);
  }

  protected togglePassword(): void {
    this.hidePassword.update((value) => !value);
  }

  protected onPhoneInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 9);
    this.registerForm.controls.phone.setValue(digits, { emitEvent: false });
    input.value = digits;
  }

  protected openPolicy(policy: 'privacy' | 'sensitive'): void {
    this.policyModal.set(policy);
  }

  protected closePolicy(): void {
    this.policyModal.set(null);
  }

  private applyVolunteerValidators(isVolunteer: boolean): void {
    const zone = this.registerForm.controls.volunteerZoneId;
    const dni = this.registerForm.controls.volunteerDni;
    const skill = this.registerForm.controls.volunteerSkill;

    if (isVolunteer) {
      zone.setValidators([Validators.required]);
      dni.setValidators([Validators.required, Validators.pattern(/^\d{8}$/)]);
      skill.setValidators([Validators.required]);
    } else {
      zone.clearValidators();
      dni.clearValidators();
      skill.clearValidators();
    }

    zone.updateValueAndValidity({ emitEvent: false });
    dni.updateValueAndValidity({ emitEvent: false });
    skill.updateValueAndValidity({ emitEvent: false });
    this.registerForm.updateValueAndValidity({ emitEvent: false });
  }

  protected onSubmit(): void {
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const {
      fullName,
      email,
      phone,
      password,
      isVolunteer,
      volunteerZoneId,
      volunteerDni,
      volunteerSkill
    } = this.registerForm.getRawValue();

    this.authService
      .register({
        fullName: fullName ?? '',
        email: (email ?? '').trim().toLowerCase(),
        phone: phone || undefined,
        password: password ?? '',
        isVolunteer,
        volunteerZoneId: isVolunteer ? volunteerZoneId : undefined,
        volunteerDni: isVolunteer ? volunteerDni : undefined,
        volunteerSkill: isVolunteer ? volunteerSkill : undefined
      })
      .subscribe({
        next: () => {
          this.authService
            .login({ email: (email ?? '').trim().toLowerCase(), password: password ?? '' })
            .subscribe({
              next: () => {
                this.loading.set(false);
                void this.router.navigate(['/feed']);
              },
              error: () => {
                this.loading.set(false);
                void this.router.navigate(['/login']);
              }
            });
        },
        error: (err) => {
          this.loading.set(false);
          const detail = err?.error?.message;
          this.error.set(
            Array.isArray(detail)
              ? detail.join('. ')
              : detail || 'No se pudo crear la cuenta. Verifica los datos.'
          );
        }
      });
  }
}

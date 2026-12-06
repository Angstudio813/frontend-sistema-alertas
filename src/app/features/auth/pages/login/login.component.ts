import { HttpErrorResponse } from '@angular/common/http';
import { requestErrorMessage } from '@core/api/request-error';
import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/services/auth.service';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly hidePassword = signal(true);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(
    inject(ActivatedRoute).snapshot.queryParamMap.get('session') === 'expired'
      ? 'Tu sesión caducó. Vuelve a iniciar sesión.'
      : null
  );

  protected readonly loginForm = new FormGroup({
    email: new FormControl('', [Validators.required, Validators.email]),
    password: new FormControl('', [Validators.required])
  });

  protected togglePassword(): void {
    this.hidePassword.update((value) => !value);
  }

  protected onSubmit(): void {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.authService.login({
      email: this.loginForm.controls.email.value ?? '',
      password: this.loginForm.controls.password.value ?? ''
    }).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigate(['/feed']);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        const invalid = error instanceof HttpErrorResponse && error.status === 401;
        this.error.set(invalid
          ? 'Correo o contraseña incorrectos.'
          : requestErrorMessage(error, 'No se pudo iniciar sesión.'));
      }
    });
  }

  protected onForgotPassword(event: Event): void {
    event.preventDefault();
    const email = this.loginForm.controls.email;
    if (email.invalid) {
      email.markAsTouched();
      this.error.set('Ingresa un correo válido para recuperar tu contraseña.');
      return;
    }
    this.authService.forgotPassword(email.value ?? '').subscribe({
      next: () => this.error.set('Si el correo existe, recibirás instrucciones para recuperar tu contraseña.'),
      error: (error: unknown) => this.error.set(requestErrorMessage(error, 'No se pudo solicitar la recuperación de contraseña.'))
    });
  }
}

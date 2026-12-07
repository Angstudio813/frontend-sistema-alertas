import { InjectionToken } from '@angular/core';

// Candidate for public assistance intake. The API retains its independent operational gate.
export const PUBLIC_SOS_ENABLED = new InjectionToken<boolean>('Public SOS enabled', {
  providedIn: 'root',
  factory: () => true
});

export const SOS_DISABLED_MESSAGE = 'El envío de SOS está temporalmente deshabilitado.';

import { InjectionToken } from '@angular/core';

// Public SOS remains restricted. This flag controls both entry points and submissions.
export const PUBLIC_SOS_ENABLED = new InjectionToken<boolean>('Public SOS enabled', {
  providedIn: 'root',
  factory: () => false
});

export const SOS_DISABLED_MESSAGE = 'El envío de SOS está temporalmente deshabilitado.';

import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

export function requestErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof TimeoutError) return 'El servicio tardó demasiado en responder.';
  if (!(error instanceof HttpErrorResponse)) return fallback;

  switch (error.status) {
    case 0:
      return navigator.onLine
        ? 'No se pudo conectar con el servicio. Inténtalo más tarde.'
        : 'No tienes conexión a internet.';
    case 401:
      return 'La solicitud requiere una sesión válida. Vuelve a iniciar sesión.';
    case 403:
      return 'No tienes permiso para realizar esta acción.';
    case 429:
      return 'Se alcanzó el límite de solicitudes. Espera antes de intentarlo de nuevo.';
    case 504:
      return 'El servicio tardó demasiado en responder (504).';
    default:
      return error.status >= 500 ? 'El servicio no está disponible en este momento.' : fallback;
  }
}

import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { throwError } from 'rxjs';
import { environment } from '@env/environment';
import { FailoverService } from './failover.service';

const paths = new Set([
  '/alerts', '/map/shelters', '/map/flood-zones', '/map/blocked-roads', '/citizen-incidents/active'
]);

export const continuityReadInterceptor: HttpInterceptorFn = (request, next) => {
  const url = new URL(request.url, document.baseURI);
  if (url.origin !== environment.apiBaseUrl) return next(request);
  const continuity = inject(FailoverService);
  const publicRead = request.method === 'GET' && (paths.has(url.pathname) || url.pathname.startsWith('/alerts/'));
  if (!publicRead) return continuity.restricted()
    ? throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Operación en pausa durante contingencia' }))
    : next(request);

  const origin = continuity.publicOrigin();
  if (!origin) return throwError(() => new HttpErrorResponse({ status: 0, statusText: 'Sin API de lectura disponible' }));
  if (origin === url.origin) return next(request);
  return next(request.clone({
    url: origin + url.pathname + url.search, withCredentials: false,
    headers: request.headers.delete('Authorization')
  }));
};

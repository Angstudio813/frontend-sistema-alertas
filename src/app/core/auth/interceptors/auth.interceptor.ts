import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, of, switchMap, throwError } from 'rxjs';
import { API_ENDPOINTS } from '@core/api/api-endpoints';
import { PUBLIC_SOS_ENABLED, SOS_DISABLED_MESSAGE } from '@core/services/sos-availability';
import { environment } from '@env/environment';
import { AuthService } from '../services/auth.service';
import { SessionService } from '../services/session.service';

const AUTH_PATHS: string[] = Object.values(API_ENDPOINTS.auth);

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const url = new URL(request.url, document.baseURI);
  const isApi = url.origin === new URL(environment.apiBaseUrl).origin;
  const incidentSubmission = request.method === 'POST' &&
    url.pathname.replace(/\/+$/, '') === API_ENDPOINTS.map.incidents;
  if (isApi && incidentSubmission && !inject(PUBLIC_SOS_ENABLED)) {
    return throwError(() => new Error(SOS_DISABLED_MESSAGE));
  }

  // SOS is a public, explicit submission: never send a bearer or depend on session renewal.
  if (isApi && (incidentSubmission || (request.method === 'GET' &&
      url.pathname === API_ENDPOINTS.incidents.helpRequestStatus))) {
    return next(request.clone({ headers: request.headers.delete('Authorization') }));
  }

  const read = request.method === 'GET' || request.method === 'HEAD';
  const safeRead = read && url.pathname !== API_ENDPOINTS.coerScraper.sync;
  const publicRead = read && [
    API_ENDPOINTS.citizenIncidents.base + '/active',
    '/alerts', '/map/shelters', '/map/flood-zones', '/map/blocked-roads',
    ...Object.values(API_ENDPOINTS.weather), ...Object.values(API_ENDPOINTS.seismic)
  ].some((path) => url.pathname === path ||
    (path === '/alerts' && url.pathname.startsWith('/alerts/')));
  if (!isApi || AUTH_PATHS.includes(url.pathname) || publicRead) {
    return next(request);
  }

  const session = inject(SessionService);
  const injector = inject(Injector);
  const { accessToken, sessionId } = session;
  if (!accessToken) return next(request);

  const withToken = (token: string) =>
    request.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  const unauthorized = (error: unknown) =>
    error instanceof HttpErrorResponse && error.status === 401;
  const expire = () => {
    session.clear();
    void injector.get(Router).navigate(['/login'], { queryParams: { session: 'expired' } });
  };
  const refresh = () => {
    const tokenUsed = session.refreshToken;
    return injector.get(AuthService).refresh().pipe(
      catchError((error: unknown) => {
        if (session.sessionId === sessionId) {
          // Another tab may have already rotated the token.
          if (session.refreshToken !== tokenUsed && session.accessToken) {
            return of(session.accessToken);
          }
          if (unauthorized(error)) expire();
        }
        return throwError(() => error);
      })
    );
  };
  const useNewToken = (token: string) => {
    if (session.sessionId !== sessionId) {
      return throwError(() => new Error('La sesión cambió durante la solicitud.'));
    }
    return next(withToken(token));
  };

  // Avoid replaying writes; public SOS was handled above.
  if (session.refreshToken && session.shouldRefreshAccessToken()) {
    return refresh().pipe(switchMap(useNewToken));
  }
  return next(withToken(accessToken)).pipe(
    catchError((error: unknown) => {
      if (!unauthorized(error) || session.sessionId !== sessionId) {
        return throwError(() => error);
      }
      if (safeRead && session.accessToken && session.accessToken !== accessToken) {
        return useNewToken(session.accessToken);
      }
      // The legacy scraping endpoint writes despite using GET.
      if (safeRead && session.refreshToken) {
        return refresh().pipe(switchMap(useNewToken));
      }
      if (!session.refreshToken && session.shouldRefreshAccessToken(0)) expire();
      return throwError(() => error);
    })
  );
};

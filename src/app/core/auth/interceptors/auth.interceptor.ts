import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, map, shareReplay, switchMap, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { SessionService } from '../services/session.service';

const AUTH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password'
];

let refreshInFlight$: Observable<string> | null = null;

function refreshOnce(injector: Injector, session: SessionService): Observable<string> {
  if (!refreshInFlight$) {
    refreshInFlight$ = injector.get(AuthService).refresh().pipe(
      map(() => session.accessToken ?? ''),
      finalize(() => {
        refreshInFlight$ = null;
      }),
      shareReplay(1)
    );
  }
  return refreshInFlight$;
}

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const session = inject(SessionService);
  const injector = inject(Injector);
  const isAuthCall = AUTH_PATHS.some((path) => request.url.includes(path));

  const withToken = (req: HttpRequest<unknown>) => {
    const token = session.accessToken;
    return token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  };

  const failAndLogout = (error: unknown) => {
    session.clear();
    void injector.get(Router).navigate(['/login']);
    return throwError(() => error);
  };

  const refreshAndRetry = (error: unknown) => {
    if (!session.refreshToken) {
      return failAndLogout(error);
    }
    return refreshOnce(injector, session).pipe(
      catchError((refreshError) => failAndLogout(refreshError)),
      switchMap(() =>
        next(withToken(request)).pipe(catchError((retryError) => failAndLogout(retryError)))
      )
    );
  };

  const handle401 = (error: unknown) => {
    if (
      error instanceof HttpErrorResponse &&
      error.status === 401 &&
      !isAuthCall &&
      session.accessToken
    ) {
      return refreshAndRetry(error);
    }
    return throwError(() => error);
  };

  if (
    !isAuthCall &&
    session.accessToken &&
    session.refreshToken &&
    session.shouldRefreshAccessToken()
  ) {
    return refreshOnce(injector, session).pipe(
      catchError((refreshError) => failAndLogout(refreshError)),
      switchMap(() => next(withToken(request)).pipe(catchError(handle401)))
    );
  }

  return next(withToken(request)).pipe(catchError(handle401));
};

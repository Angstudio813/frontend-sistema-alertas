import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, finalize, map, Observable, of, shareReplay, tap, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { API_ENDPOINTS } from '@core/api/api-endpoints';
import { AuthResponse, LoginRequest, RegisterRequest } from '../models/auth.models';
import { SessionService } from './session.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly baseUrl = environment.services.auth;
  private refreshing?: {
    sessionId: string | null;
    refreshToken: string;
    response$: Observable<string>;
  };
  private readonly mockUsers = [
    {
      email: 'usuario@correo.com',
      password: 'contraseña',
      response: {
        accessToken: 'mock-token-demo-user-1',
        refreshToken: undefined,
        user: {
          id: 'demo-user-1',
          name: 'Usuario Demo',
          email: 'usuario@correo.com',
          phone: '+51 900 000 000',
          location: 'Piura, Perú',
          joinDate: '2026-09-03'
        }
      }
    }
  ];

  login(credentials: LoginRequest): Observable<AuthResponse> {
    if (environment.useMockAuth) {
      const account = this.mockUsers.find(
        (user) => user.email === credentials.email && user.password === credentials.password
      );
      if (!account) {
        return throwError(() => new Error('Credenciales inválidas'));
      }
      return of(account.response).pipe(
        tap((response) =>
          this.session.setSession(response.accessToken, response.user, response.refreshToken)
        )
      );
    }
    return this.http.post<AuthResponse>(this.url(API_ENDPOINTS.auth.login), credentials).pipe(
      tap((response) =>
        this.session.setSession(
          response.accessToken,
          response.user,
          response.refreshToken,
          response.expiresIn
        )
      )
    );
  }

  register(request: RegisterRequest): Observable<{ message: string; user: { id: string } }> {
    return this.http.post<{ message: string; user: { id: string } }>(
      this.url(API_ENDPOINTS.auth.register),
      request
    );
  }

  refresh(): Observable<string> {
    const { refreshToken, sessionId } = this.session;
    if (!refreshToken) {
      return throwError(() => new Error('Falta el token de renovación.'));
    }
    if (this.refreshing?.sessionId === sessionId && this.refreshing.refreshToken === refreshToken) {
      return this.refreshing.response$;
    }

    const response$ = this.http
      .post<Partial<AuthResponse>>(this.url(API_ENDPOINTS.auth.refresh), { refreshToken })
      .pipe(
        map((response) => {
          if (this.session.sessionId !== sessionId) {
            throw new Error('La sesión cambió durante la renovación.');
          }
          if (this.session.refreshToken !== refreshToken && this.session.accessToken) {
            return this.session.accessToken;
          }
          if (!response?.accessToken) {
            throw new Error('La respuesta de renovación no contiene un token de acceso.');
          }
          this.session.updateTokens(response.accessToken, response.refreshToken, response.expiresIn);
          return response.accessToken;
        }),
        finalize(() => {
          if (this.refreshing?.response$ === response$) this.refreshing = undefined;
        }),
        shareReplay({ bufferSize: 1, refCount: false })
      );
    this.refreshing = { sessionId, refreshToken, response$ };
    return response$;
  }

  logout(): Observable<void> {
    const refreshToken = this.session.refreshToken;
    this.session.clear();
    if (!refreshToken) return of(void 0);

    return this.http
      .post<void>(this.url(API_ENDPOINTS.auth.logout), { refreshToken })
      .pipe(catchError(() => of(void 0)));
  }

  forgotPassword(email: string): Observable<void> {
    return this.http.post<void>(this.url(API_ENDPOINTS.auth.forgotPassword), { email });
  }

  private url(endpoint: string): string {
    return `${this.baseUrl}${endpoint}`;
  }
}

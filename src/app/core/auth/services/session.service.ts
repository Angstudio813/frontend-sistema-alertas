import { Injectable, signal } from '@angular/core';
import { UserProfile } from '../models/auth.models';

const ACCESS_TOKEN_KEY = 'pontealerta_access_token';
const REFRESH_TOKEN_KEY = 'pontealerta_refresh_token';
const SESSION_ID_KEY = 'pontealerta_session_id';
const USER_KEY = 'pontealerta_user';
const EXPIRY_KEY = 'pontealerta_token_expiry';

@Injectable({ providedIn: 'root' })
export class SessionService {
  readonly user = signal<UserProfile | null>(this.readUser());

  get accessToken(): string | null {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  }

  get refreshToken(): string | null {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  }

  get sessionId(): string | null {
    return localStorage.getItem(SESSION_ID_KEY);
  }

  setSession(
    accessToken: string,
    user: UserProfile,
    refreshToken?: string,
    expiresIn?: number
  ): void {
    localStorage.setItem(SESSION_ID_KEY, crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    this.updateTokens(accessToken, refreshToken, expiresIn);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this.user.set(user);
  }

  updateTokens(accessToken: string, refreshToken?: string, expiresIn?: number): void {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    }
    this.storeExpiry(accessToken, expiresIn);
  }

  accessTokenExpiresAt(): number | null {
    const stored = Number(localStorage.getItem(EXPIRY_KEY));
    if (Number.isFinite(stored) && stored > 0) {
      return stored;
    }
    const payload = this.tokenPayload();
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
  }

  shouldRefreshAccessToken(marginMs = 60_000): boolean {
    const expiresAt = this.accessTokenExpiresAt();
    return expiresAt !== null && expiresAt - Date.now() <= marginMs;
  }

  updateUser(user: UserProfile): void {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this.user.set(user);
  }

  clear(): void {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(EXPIRY_KEY);
    localStorage.removeItem(SESSION_ID_KEY);
    this.user.set(null);
  }

  isAuthenticated(): boolean {
    return !!this.accessToken;
  }

  hasRole(role: string): boolean {
    const payload = this.tokenPayload();
    return payload?.realm_access?.roles?.includes(role) ?? false;
  }

  isAdmin(): boolean {
    return this.hasRole('ADMIN');
  }

  isVolunteer(): boolean {
    return this.hasRole('VOLUNTEER');
  }

  private storeExpiry(accessToken: string, expiresIn?: number): void {
    const exp = this.payloadOf(accessToken)?.exp;
    const jwtExpiry = typeof exp === 'number' ? exp * 1000 : Infinity;
    const reportedExpiry = typeof expiresIn === 'number' && expiresIn >= 0
      ? Date.now() + expiresIn * 1000
      : Infinity;
    const expiry = Math.min(jwtExpiry, reportedExpiry);
    if (Number.isFinite(expiry)) {
      localStorage.setItem(EXPIRY_KEY, String(expiry));
    } else {
      localStorage.removeItem(EXPIRY_KEY);
    }
  }

  private payloadOf(token: string): { exp?: number; realm_access?: { roles?: string[] } } | null {
    try {
      const payload = token.split('.')[1];
      const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
      return JSON.parse(decodeURIComponent(escape(atob(padded))));
    } catch {
      return null;
    }
  }

  private tokenPayload(): { exp?: number; realm_access?: { roles?: string[] } } | null {
    const token = this.accessToken;
    if (!token) return null;
    return this.payloadOf(token);
  }

  private readUser(): UserProfile | null {
    const value = localStorage.getItem(USER_KEY);
    if (!value) {
      return null;
    }
    try {
      return JSON.parse(value) as UserProfile;
    } catch {
      localStorage.removeItem(USER_KEY);
      return null;
    }
  }
}

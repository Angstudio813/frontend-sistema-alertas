import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { PUBLIC_SOS_ENABLED, SOS_DISABLED_MESSAGE } from '@core/services/sos-availability';
import { environment } from '@env/environment';
import { AuthService } from '../services/auth.service';
import { SessionService } from '../services/session.service';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  const api = environment.apiBaseUrl;
  const user = { id: 'u1', name: 'Prueba', email: 'test@example.invalid' };
  let client: HttpClient;
  let http: HttpTestingController;
  let session: SessionService;
  let router: jasmine.SpyObj<Router>;
  let sosEnabled: boolean;
  let stored: Map<string, string>;

  beforeEach(() => {
    sosEnabled = false;
    stored = new Map();
    spyOn(localStorage, 'getItem').and.callFake((key) => stored.get(key) ?? null);
    spyOn(localStorage, 'setItem').and.callFake((key, value) => { stored.set(key, value); });
    spyOn(localStorage, 'removeItem').and.callFake((key) => { stored.delete(key); });
    router = jasmine.createSpyObj('Router', ['navigate']);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: PUBLIC_SOS_ENABLED, useFactory: () => sosEnabled },
        { provide: Router, useValue: router }
      ]
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    session = TestBed.inject(SessionService);
  });

  afterEach(() => http.verify());

  it('does not reuse a refresh token omitted by the new login', () => {
    session.setSession('old', user, 'old-refresh', 1);
    TestBed.inject(AuthService).login({ email: user.email, password: 'example' }).subscribe();
    const login = http.expectOne(api + '/auth/login');
    expect(login.request.headers.has('Authorization')).toBeFalse();
    login.flush({ accessToken: 'new', user, expiresIn: 300 });
    expect(session.refreshToken).toBeNull();
    expect(session.accessToken).toBe('new');
  });

  it('honors JWT expiry when it is earlier than expiresIn', () => {
    const exp = Math.floor(Date.now() / 1000) + 20;
    session.setSession('header.' + btoa(JSON.stringify({ exp })) + '.sig', user, 'refresh', 120);
    expect(session.accessTokenExpiresAt()).toBe(exp * 1000);
  });

  it('coalesces concurrent refreshes and ignores a delayed 401 for the previous bearer', () => {
    session.setSession('access', user, 'refresh', 300);
    for (let count = 0; count < 3; count++) client.get(api + '/users/me').subscribe();
    const requests = http.match(api + '/users/me');
    for (const request of requests.slice(0, 2)) {
      request.flush({}, { status: 401, statusText: 'Unauthorized' });
    }
    const refresh = http.expectOne(api + '/auth/refresh');
    expect(refresh.request.body).toEqual({ refreshToken: 'refresh' });
    expect(refresh.request.headers.has('Authorization')).toBeFalse();
    refresh.flush({ accessToken: 'access-2', refreshToken: 'refresh-2', expiresIn: 300 });
    requests[2].flush({}, { status: 401, statusText: 'Unauthorized' });
    const replays = http.match(api + '/users/me');
    expect(replays.length).toBe(3);
    for (const request of replays) {
      expect(request.request.headers.get('Authorization')).toBe('Bearer access-2');
      request.flush({});
    }
    expect(session.refreshToken).toBe('refresh-2');
  });

  it('keeps the new session when the old refresh fails after a new login', () => {
    session.setSession('old', user, 'old-refresh', 1);
    client.get(api + '/users/me').subscribe({ error: () => undefined });
    const previous = http.expectOne(api + '/auth/refresh');
    TestBed.inject(AuthService).login({ email: user.email, password: 'example' }).subscribe();
    http.expectOne(api + '/auth/login').flush({ accessToken: 'new', user, refreshToken: 'new-refresh' });
    previous.flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(session.accessToken).toBe('new');
    expect(session.refreshToken).toBe('new-refresh');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('preserves session on a 504 in refresh and after a successful refresh', () => {
    session.setSession('old', user, 'refresh', 1);
    const failed = jasmine.createSpy('failed');
    client.get(api + '/users/me').subscribe({ error: failed });
    http.expectOne(api + '/auth/refresh').flush({}, { status: 504, statusText: 'Gateway Timeout' });
    expect(session.refreshToken).toBe('refresh');
    client.get(api + '/users/me').subscribe({ error: failed });
    http.expectOne(api + '/auth/refresh').flush({ accessToken: 'new', refreshToken: 'next', expiresIn: 300 });
    http.expectOne(api + '/users/me').flush({}, { status: 504, statusText: 'Gateway Timeout' });
    expect(failed).toHaveBeenCalledTimes(2);
    expect(session.accessToken).toBe('new');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('clears the current session when refresh itself returns 401', () => {
    session.setSession('old', user, 'refresh', 1);
    client.get(api + '/users/me').subscribe({ error: () => undefined });
    http.expectOne(api + '/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(session.accessToken).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { session: 'expired' } });
  });

  it('blocks a legacy SOS payload before it reaches the HTTP backend', () => {
    const failed = jasmine.createSpy('failed');
    client.post(api + '/incidents/', { type: 'OTHER', description: 'Legacy' })
      .subscribe({ error: failed });
    http.expectNone({ method: 'POST' });
    expect(failed).toHaveBeenCalledWith(jasmine.objectContaining({ message: SOS_DISABLED_MESSAGE }));
  });

  it('submits public SOS without a session or authorization header', () => {
    sosEnabled = true;
    client.post(api + '/incidents', { requestId: 'test' }).subscribe();
    const req = http.expectOne({ method: 'POST', url: api + '/incidents' });
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({ id: 'receipt' });
    http.expectNone(api + '/auth/refresh');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('never replays an incident rejected with 401', () => {
    sosEnabled = true;
    session.setSession('old', user, 'refresh', 1);
    client.post(api + '/incidents', { requestId: 'test' }).subscribe({ error: () => undefined });
    const req = http.expectOne({ method: 'POST', url: api + '/incidents' });
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(router.navigate).not.toHaveBeenCalled();
    http.expectNone(api + '/auth/refresh');
    http.expectNone(api + '/incidents');
    expect(session.accessToken).toBe('old');
  });
});

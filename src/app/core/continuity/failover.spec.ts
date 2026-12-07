import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, flushMicrotasks, tick, discardPeriodicTasks } from '@angular/core/testing';
import { environment } from '@env/environment';
import { FailoverService, renderOrigin } from './failover.service';
import { FailoverPolicy, healthy } from './failover-policy';
import { continuityReadInterceptor } from './public-read.interceptor';

const fallback = 'https://test-dr.onrender.com';
const backup = {
  status: 'ok', database: 'up', service: 'contingency', capabilities: { read: true, receive: false }
};
const issuer = 'https://auth.pontealerta.site/realms/Integrador2Realm';

describe('continuity state machine', () => {
  it('requires PostgreSQL health, hysteresis and operator approval before returning', () => {
    expect(healthy({ status: 'degraded', database: 'down' })).toBeFalse();
    const model = new FailoverPolicy();
    model.primary(false);
    model.primary(false);
    expect(model.mode(backup)).toBe('NORMAL');
    model.primary(false);
    expect(model.mode(null)).toBe('OFFLINE');
    expect(model.mode(backup)).toBe('DEGRADED');
    model.primary(true);
    model.primary(true);
    expect(model.mode(backup)).toBe('DEGRADED');
    model.primary(true);
    expect(model.mode(backup)).toBe('RECOVERING');
    expect(model.approve(backup, true)).toBeFalse();
    expect(model.approve({ ...backup, failbackApproved: true }, false)).toBeFalse();
    expect(model.approve({ ...backup, failbackApproved: true }, true)).toBeTrue();
    expect(model.mode(backup)).toBe('NORMAL');
  });

  it('accepts an exact HTTPS Render origin and rejects malformed or foreign targets', () => {
    expect(renderOrigin(fallback)).toBe(fallback);
    for (const url of [fallback + '/foo', 'https://test.onrender.com.evil.test', 'http://test.onrender.com',
      'https://test.onrender.com:8888', 'https://user@test.onrender.com']) {
      expect(renderOrigin(url)).toBeNull();
    }
  });

  it('uses the alternate only for public reads, tolerates a cold start, and supervises failback', fakeAsync(() => {
    spyOnProperty(navigator, 'onLine', 'get').and.returnValue(true);
    spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    spyOn(localStorage, 'getItem').and.returnValue(null);
    spyOn(localStorage, 'setItem');
    spyOn(localStorage, 'removeItem');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([continuityReadInterceptor])), provideHttpClientTesting()]
    });
    const http = TestBed.inject(HttpTestingController);
    const continuity = TestBed.inject(FailoverService);
    const client = TestBed.inject(HttpClient);
    const match = (base: string, path: string) => http.expectOne(r => r.url.startsWith(base + path));
    const health = () => match(environment.apiBaseUrl, '/health');

    void continuity.start();
    match('', '/continuity.json').flush({ contingencyOrigin: fallback, publicMirror: false });
    flushMicrotasks();
    client.get(environment.apiBaseUrl + '/alerts').subscribe({ error: () => undefined });
    match(environment.apiBaseUrl, '/alerts').flush({}, { status: 429, statusText: 'Too many requests' });
    expect(continuity.mode()).toBe('NORMAL');
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) tick(15_000);
      health().flush({ status: 'degraded', database: 'down' });
      flushMicrotasks();
    }
    expect(continuity.mode()).toBe('OFFLINE');
    const cold = match(fallback, '/health');
    tick(15_000);
    health().flush({}, { status: 503, statusText: 'Primary down' });
    cold.flush(backup);
    flushMicrotasks();
    expect(continuity.mode()).toBe('DEGRADED');
    client.get(environment.apiBaseUrl + '/alerts', { headers: { Authorization: 'Bearer fixture' } }).subscribe();
    const read = match(fallback, '/alerts');
    expect(read.request.headers.has('Authorization')).toBeFalse();
    read.flush([]);
    client.post(environment.apiBaseUrl + '/incidents', {}).subscribe({ error: () => undefined });
    http.expectNone(r => r.method === 'POST');

    for (let attempt = 0; attempt < 3; attempt++) {
      tick(15_000);
      health().flush({ status: 'ok', database: 'up' });
      match(fallback, '/health').flush({ ...backup, failbackApproved: true });
      flushMicrotasks();
    }
    match(issuer, '/.well-known/openid-configuration').flush({ issuer });
    flushMicrotasks();
    expect(continuity.mode()).toBe('RECOVERING');
    expect(continuity.canReturn()).toBeTrue();
    const returned = jasmine.createSpy('returned');
    void continuity.returnToPrimary().then(returned);
    health().flush({ status: 'ok', database: 'up' });
    match(fallback, '/health').flush({ ...backup, failbackApproved: true });
    match(issuer, '/.well-known/openid-configuration').flush({ issuer });
    flushMicrotasks();
    expect(returned).toHaveBeenCalledOnceWith(true);
    expect(continuity.mode()).toBe('NORMAL');
    http.verify();
    discardPeriodicTasks();
  }));
});

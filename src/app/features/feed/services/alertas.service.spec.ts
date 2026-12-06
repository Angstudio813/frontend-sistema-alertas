import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '@env/environment';
import { AlertasService } from './alertas.service';

describe('AlertasService offline', () => {
  let http: HttpTestingController;
  let service: AlertasService;

  beforeEach(() => {
    const stored = new Map<string, string>();
    spyOn(localStorage, 'getItem').and.callFake((key) => stored.get(key) ?? null);
    spyOn(localStorage, 'setItem').and.callFake((key, value) => { stored.set(key, value); });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(AlertasService);
  });

  afterEach(() => http.verify());

  function alertsRequest() {
    return http.expectOne(req => req.url === environment.services.alerts + '/alerts');
  }

  it('bypasses the worker and propagates a 504 if no saved copy exists', () => {
    const failed = jasmine.createSpy('failed');
    service.getAlerts().subscribe({ error: failed });
    const request = alertsRequest();
    expect(request.request.params.get('ngsw-bypass')).toBe('true');
    request.flush({}, { status: 504, statusText: 'Gateway Timeout' });
    expect(failed).toHaveBeenCalledWith(jasmine.objectContaining({ status: 504 }));
    expect(service.isUsingOfflineCache()).toBeFalse();
  });

  it('labels a saved copy on a network failure but propagates a refusal', () => {
    service.getAlerts().subscribe();
    alertsRequest().flush([{ id: 'stored', title: 'Aviso de prueba' }]);
    const fallback = jasmine.createSpy('fallback');
    service.getAlerts().subscribe(fallback);
    alertsRequest().error(new ProgressEvent('error'));
    expect(fallback).toHaveBeenCalledWith([jasmine.objectContaining({ id: 'stored' })]);
    expect(service.isUsingOfflineCache()).toBeTrue();
    const failed = jasmine.createSpy('failed');
    service.getAlerts().subscribe({ error: failed });
    alertsRequest().flush({}, { status: 403, statusText: 'Forbidden' });
    expect(failed).toHaveBeenCalledWith(jasmine.objectContaining({ status: 403 }));
    expect(service.isUsingOfflineCache()).toBeFalse();
  });
});

import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SessionService } from '@core/auth/services/session.service';
import { NetworkStatusService } from '@core/services/network-status.service';
import { environment } from '@env/environment';
import { CitizenReport } from '../models/citizen-incident.model';
import { CitizenReportStore, PendingCitizenReport } from './citizen-report-store';
import { CitizenReportsService } from './citizen-reports.service';

describe('Citizen reports offline', () => {
  const base = environment.apiBaseUrl + '/citizen-incidents';
  let service: CitizenReportsService;
  let http: HttpTestingController;
  let online: ReturnType<typeof signal<boolean>>;
  let restored: Subject<void>;
  let stored: Map<string, PendingCitizenReport>;
  const wait = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  const state = (seconds = 0) => ({
    serverTime: new Date().toISOString(), blockedUntil: seconds ? new Date(Date.now() + seconds * 1000).toISOString() : null,
    retryAfterSeconds: seconds, reason: seconds ? 'Límite' : null, warning: null
  });
  const report = (age = 0): CitizenReport => ({
    requestId: crypto.randomUUID(), kind: 'FALLEN_TREE',
    latitude: -5.19, longitude: -80.63, observedAt: new Date(Date.now() - age).toISOString()
  });

  beforeEach(async () => {
    online = signal(false);
    restored = new Subject<void>();
    stored = new Map();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: SessionService, useValue: { user: () => ({ id: 'owner' }), sessionId: 'fixture', isAuthenticated: () => true } },
        { provide: NetworkStatusService, useValue: { isOnline: online, reconnected$: restored } },
        { provide: CitizenReportStore, useValue: {
          list: async () => [...stored.values()],
          change: async (id: string, update: (old?: PendingCitizenReport) => { record?: PendingCitizenReport; result: unknown }) => {
            const { record, result } = update(stored.get(id));
            if (record) stored.set(id, record); else stored.delete(id);
            return result;
          }
        } }
      ]
    });
    service = TestBed.inject(CitizenReportsService);
    http = TestBed.inject(HttpTestingController);
    expect(TestBed.inject(HttpClient)).toBeTruthy();
    await wait();
  });
  afterEach(() => http.verify());

  async function reconnect() {
    online.set(true);
    restored.next();
    await wait();
    http.expectOne(base + '/status').flush(state());
    await wait();
  }

  it('stores the original UUID and observation offline before confirming in the server', async () => {
    const original = report();
    await service.submit(original);
    expect(service.records().length).toBe(1);
    expect(service.message()).toContain('Sin conexión');
    http.expectNone({ method: 'POST' });
    await reconnect();
    const first = http.expectOne({ method: 'POST', url: base });
    expect(first.request.body).toEqual(original);
    first.error(new ProgressEvent('error'));
    await wait();
    expect(service.message()).toContain('pendiente de confirmación');

    const retry = service.retry(service.records()[0]);
    await wait();
    http.expectOne(base + '/status').flush(state());
    await wait();
    const resubmission = http.expectOne({ method: 'POST', url: base });
    expect(resubmission.request.body).toEqual(original);
    resubmission.flush({ id: 'fixture', review: 'PENDING' });
    await retry;
    expect(service.records().length).toBe(0);
    expect(service.message()).toContain('Pendiente de revisión');
  });

  it('pauses automatic retries on 429 and measures the countdown independently of wall clock', async () => {
    const monotonic = spyOn(performance, 'now').and.returnValue(100);
    await service.submit(report());
    await reconnect();
    http.expectOne({ method: 'POST', url: base }).flush(state(900), {
      status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '900' }
    });
    await wait();
    expect(service.records()[0].state).toBe('paused');
    expect(service.remainingSeconds()).toBe(900);
    spyOn(Date, 'now').and.returnValue(new Date('2040-01-01').getTime());
    const update = () => (service as unknown as { updateCountdown(): void }).updateCountdown();
    update();
    expect(service.remainingSeconds()).toBe(900);
    monotonic.and.returnValue(900_101);
    update();
    http.expectOne(base + '/status').flush(state());
    await wait();
    expect(service.remainingSeconds()).toBe(0);
    restored.next();
    http.expectOne(base + '/status').flush(state());
    await wait();
    http.expectNone({ method: 'POST' });
  });

  it('requires confirmation for old observations, permits cancellation and never retries a rejection', async () => {
    const oldReport = report(61 * 60_000);
    await service.submit(oldReport);
    await reconnect();
    expect(service.needsConfirmation(service.records()[0])).toBeTrue();
    http.expectNone({ method: 'POST' });

    const confirmed = service.retry(service.records()[0]);
    await wait();
    http.expectOne(base + '/status').flush(state());
    await wait();
    const sent = http.expectOne({ method: 'POST', url: base });
    expect(sent.request.body).toEqual(oldReport);
    sent.flush({ message: 'Formato inválido' }, { status: 400, statusText: 'Bad Request' });
    await confirmed;
    const rejected = service.records()[0];
    expect(rejected.state).toBe('rejected');
    expect(rejected.message).toBe('Formato inválido');
    await service.retry(rejected);
    http.expectNone({ method: 'POST' });
    await service.cancel(rejected);
    expect(service.records().length).toBe(0);
  });

  it('persists and removes a draft across IndexedDB store instances', async () => {
    // Exercise the actual browser store independently of the queue double.
    const real = new CitizenReportStore();
    const draft = report();
    const entry: PendingCitizenReport = { report: draft, owner: 'test', attempts: 0, nextAttempt: 0, state: 'pending' };
    try {
      await real.change(draft.requestId, () => ({ record: entry, result: undefined }));
      expect((await new CitizenReportStore().list()).find(item => item.report.requestId === draft.requestId)).toEqual(entry);
    } finally {
      await real.change(draft.requestId, () => ({ result: undefined }));
    }
  });
});

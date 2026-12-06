import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NetworkStatusService } from './network-status.service';

describe('NetworkStatusService', () => {
  it('emits reconnection without sending any stored SOS', fakeAsync(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const key = 'pontealerta_offline_sos_queue';
    const saved = localStorage.getItem(key);
    localStorage.setItem(key, JSON.stringify([
      { id: 'legacy', payload: {}, timestamp: new Date().toISOString() },
      { id: 'rejected', state: 'rejected', timestamp: new Date().toISOString() },
      { id: 'OFFLINE-SOS-123e4567-e89b-42d3-a456-426614174000', state: 'pending',
        timestamp: new Date().toISOString(),
        payload: { requestId: '123e4567-e89b-42d3-a456-426614174000', clientId: 'test', needs: ['agua'] } }
    ]));
    try {
      const network = TestBed.inject(NetworkStatusService);
      const http = TestBed.inject(HttpTestingController);
      const reconnect = jasmine.createSpy('reconnect');
      network.reconnected$.subscribe(reconnect);
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
      tick(60_000);
      expect(reconnect).toHaveBeenCalledTimes(1);
      http.expectNone({method: 'POST'});
      http.verify();
    } finally {
      if (saved === null) localStorage.removeItem(key); else localStorage.setItem(key, saved);
    }
  }));
});

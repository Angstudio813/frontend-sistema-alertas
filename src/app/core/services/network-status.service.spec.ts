import {
  TestBed,
  fakeAsync,
  flushMicrotasks,
  tick,
  discardPeriodicTasks
} from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  provideHttpClientTesting,
  HttpTestingController
} from '@angular/common/http/testing';
import { NetworkStatusService } from './network-status.service';

describe('Sincronizacion offline SOS', () => {
  it('conserva la solicitud y su UUID hasta recibir confirmacion', fakeAsync(() => {
    const key = 'pontealerta_offline_sos_queue';
    const previous = localStorage.getItem(key);

    localStorage.removeItem(key);

    try {
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting()
        ]
      });

      const service = TestBed.inject(NetworkStatusService);
      const http = TestBed.inject(HttpTestingController);

      const payload = {
        requestId: '123e4567-e89b-42d3-a456-426614174000',
        clientId: 'dispositivo-prueba',
        description: 'PRUEBA LOCAL',
        type: 'OTHER',
        latitude: -5.19,
        longitude: -80.63,
        needs: ['agua']
      };

      // 1. Sin conexion
      service.isOnline.set(false);
      service.queueOfflineHelpRequest(payload);

      expect(service.pendingCount()).toBe(1);
      expect(localStorage.getItem(key)).toContain(payload.requestId);
      http.expectNone(req => req.method === 'POST');

      // 2. Recuperacion de conexion
      window.dispatchEvent(new Event('online'));

      const first = http.expectOne(req => req.method === 'POST');
      expect(first.request.body.requestId).toBe(payload.requestId);

      // 3. El servidor falla temporalmente
      first.flush('Servicio temporalmente no disponible', {
        status: 503,
        statusText: 'Service Unavailable'
      });

      flushMicrotasks();
      expect(service.pendingCount()).toBe(1);

      // 4. Reintento automatico
      tick(30000);

      const retry = http.expectOne(req => req.method === 'POST');
      expect(retry.request.body.requestId).toBe(payload.requestId);

      // 5. Confirmacion del servidor
      retry.flush({
        id: 'incidente-confirmado',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      });

      flushMicrotasks();

      expect(service.pendingCount()).toBe(0);
      expect(service.lastConfirmedRequest()?.id)
        .toBe('incidente-confirmado');

      http.verify();
    } finally {
      discardPeriodicTasks();

      if (previous === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, previous);
      }
    }
  }));
});

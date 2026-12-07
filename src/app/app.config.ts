import { OPTIONAL_CONTINUITY } from '@core/continuity/continuity-token';
import { FailoverService } from '@core/continuity/failover.service';
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { routes } from './app.routes';
import { continuityReadInterceptor } from '@core/continuity/public-read.interceptor';
import { authInterceptor } from '@core/index';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    { provide: OPTIONAL_CONTINUITY, useExisting: FailoverService },
    provideHttpClient(withInterceptors([continuityReadInterceptor, authInterceptor])),
    provideServiceWorker('pontealerta-worker.js', {
      enabled: !isDevMode(),
      updateViaCache: 'none',
      registrationStrategy: 'registerWhenStable:30000'
    })
  ]
};

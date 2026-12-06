import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class NetworkStatusService {
  readonly isOnline = signal(typeof navigator === 'undefined' || navigator.onLine);
  readonly justReconnected = signal(false);
  readonly reconnected$ = new Subject<void>();

  constructor() {
    if (typeof window === 'undefined') return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const online = () => {
      if (this.isOnline()) return;
      this.isOnline.set(true);
      this.justReconnected.set(true);
      this.reconnected$.next();
      timer = setTimeout(() => this.justReconnected.set(false), 4500);
    };
    const offline = () => {
      clearTimeout(timer);
      this.isOnline.set(false);
      this.justReconnected.set(false);
    };

    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      this.reconnected$.complete();
    });
  }
}

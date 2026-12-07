import { FailoverService } from '@core/continuity/failover.service';
import { DatePipe } from '@angular/common';
import { Component, afterNextRender, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NetworkBannerComponent } from '@shared/index';

@Component({
  selector: 'app-root',
  imports: [DatePipe, RouterOutlet, NetworkBannerComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  protected readonly continuity = inject(FailoverService);
  protected returning = false;
  protected returnError = signal(false);

  constructor() {
    afterNextRender(() => void this.continuity.start());
  }

  async returnToPrimary() {
    this.returning = true;
    this.returnError.set(!await this.continuity.returnToPrimary());
    this.returning = false;
    if (!this.returnError()) window.location.reload();
  }

  protected snapshotMinutes(snapshot: string): number {
    return Math.max(0, Math.floor((Date.now() - Date.parse(snapshot)) / 60_000));
  }

  protected readonly title = signal('frontend-sistema-alertas');
}

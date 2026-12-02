import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { AdminNavComponent, BottomNavComponent, TopbarComponent } from '@shared/index';
import { AdminService } from '../../services/admin.service';
import { MetricsSummary, ServiceState } from '../../models/admin.models';

@Component({
  selector: 'app-admin-metrics',
  imports: [TopbarComponent, AdminNavComponent, BottomNavComponent, RouterLink],
  templateUrl: './admin-metrics.component.html',
  styleUrl: './admin-metrics.component.css'
})
export class AdminMetricsComponent {
  private readonly adminService = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly metrics = signal<MetricsSummary | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly lastUpdated = signal<string>('');

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);

    this.adminService
      .getMetrics()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (metrics) => {
          this.metrics.set(metrics);
          this.lastUpdated.set(
            new Date(metrics.generatedAt).toLocaleTimeString('es-PE', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            })
          );
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudieron cargar las métricas.');
        }
      });
  }

  protected formatUptime(seconds: number): string {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (days > 0) {
      return `${days} d ${hours} h`;
    }
    return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
  }

  protected formatMb(value: number | null): string {
    return value === null ? '—' : `${value.toFixed(0)} MB`;
  }

  protected formatGb(value: number | null): string {
    return value === null ? '—' : `${value.toFixed(1)} GB`;
  }

  protected formatRate(bytesPerSec: number): string {
    if (!bytesPerSec) {
      return '0 B/s';
    }
    const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
    let value = bytesPerSec;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index += 1;
    }
    return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[index]}`;
  }

  protected formatPercent(value: number | null): string {
    return value === null ? '—' : `${value.toFixed(1)}%`;
  }

  protected clamp(value: number | null): number {
    return Math.min(100, Math.max(0, value ?? 0));
  }

  protected isDanger(value: number | null): boolean {
    return value !== null && value >= 90;
  }

  protected isWarning(value: number | null): boolean {
    return value !== null && value >= 75 && value < 90;
  }

  protected serviceDown(status: ServiceState): boolean {
    return status === 'down';
  }

  protected serviceWarning(status: ServiceState): boolean {
    return status === 'degraded' || status === 'unknown';
  }

  protected serviceLabel(status: ServiceState): string {
    const labels: Record<ServiceState, string> = {
      up: 'up',
      down: 'down',
      degraded: 'degraded',
      unknown: 'sin datos'
    };
    return labels[status];
  }

  protected serviceLatency(latencyMs: number | null): string {
    return latencyMs === null ? '—' : `${latencyMs} ms`;
  }
}

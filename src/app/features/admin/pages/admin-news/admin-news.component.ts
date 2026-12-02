import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AdminNavComponent,
  BottomNavComponent,
  TopbarComponent
} from '@shared/index';
import { NewsPublication, Zone } from '@core/models/community.models';
import { ZonesService } from '@core/services/zones.service';
import { CommunityAdminService } from '../../services/community-admin.service';

@Component({
  selector: 'app-admin-news',
  imports: [ReactiveFormsModule, TopbarComponent, AdminNavComponent, BottomNavComponent],
  templateUrl: './admin-news.component.html',
  styleUrl: './admin-news.component.css'
})
export class AdminNewsComponent {
  private readonly admin = inject(CommunityAdminService);
  private readonly zonesService = inject(ZonesService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly zones = signal<Zone[]>([]);
  protected readonly pending = signal<NewsPublication[]>([]);
  protected readonly approved = signal<NewsPublication[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly severities: Array<'RED' | 'YELLOW' | 'GREEN'> = ['RED', 'YELLOW', 'GREEN'];

  protected readonly form = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3)]
    }),
    content: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(10)]
    }),
    severity: new FormControl<'RED' | 'YELLOW' | 'GREEN'>('YELLOW', { nonNullable: true }),
    zoneId: new FormControl('', { nonNullable: true })
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      pending: this.admin.getNews('PENDING'),
      approved: this.admin.getNews('APPROVED'),
      zones: this.zonesService.getAll()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.pending.set(data.pending);
          this.approved.set(data.approved);
          this.zones.set(data.zones);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudieron cargar las noticias.');
        }
      });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set('Completa el título y el contenido de la noticia.');
      return;
    }

    const value = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.admin
      .createNews({
        title: value.title.trim(),
        content: value.content.trim(),
        severity: value.severity,
        zoneId: value.zoneId || null
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.showSuccess('Noticia publicada');
          this.form.reset({
            title: '',
            content: '',
            severity: 'YELLOW',
            zoneId: ''
          });
          this.load();
        },
        error: (err) => {
          this.saving.set(false);
          this.error.set(this.errorMessage(err, 'No se pudo publicar la noticia.'));
        }
      });
  }

  protected approve(item: NewsPublication): void {
    if (!confirm(`¿Aprobar y publicar "${item.title}"?`)) {
      return;
    }
    this.review(item, 'APPROVED');
  }

  protected reject(item: NewsPublication): void {
    const note = prompt(`Motivo del rechazo para "${item.title}" (opcional):`);
    if (note === null) {
      return;
    }
    this.review(item, 'REJECTED', note);
  }

  protected remove(item: NewsPublication): void {
    if (!confirm(`¿Eliminar la noticia "${item.title}"?`)) {
      return;
    }
    this.admin
      .deleteNews(item.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess('Noticia eliminada');
          this.load();
        },
        error: () => this.error.set('No se pudo eliminar la noticia.')
      });
  }

  protected severityLabel(severity: string): string {
    return severity === 'RED' ? 'Roja' : severity === 'YELLOW' ? 'Precaución' : 'Informativa';
  }

  protected formatDate(value: string): string {
    const date = new Date(value);
    return isNaN(date.getTime())
      ? value
      : date.toLocaleDateString('es-PE', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });
  }

  private review(
    item: NewsPublication,
    status: 'APPROVED' | 'REJECTED',
    note?: string
  ): void {
    this.admin
      .reviewNews(item.id, status, note)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess(status === 'APPROVED' ? 'Noticia aprobada' : 'Noticia rechazada');
          this.load();
        },
        error: (err) => this.error.set(this.errorMessage(err, 'No se pudo revisar la noticia.'))
      });
  }

  private showSuccess(message: string): void {
    this.success.set(message);
    setTimeout(() => this.success.set(null), 3500);
  }

  private errorMessage(err: unknown, fallback: string): string {
    const detail = (err as { error?: { message?: string | string[] } })?.error?.message;
    if (Array.isArray(detail)) {
      return detail.join('. ');
    }
    return detail || fallback;
  }
}

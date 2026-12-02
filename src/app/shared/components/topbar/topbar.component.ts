import { Component, inject, input, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { SessionService } from '@core/auth/services/session.service';

interface TopbarNavItem {
  icon: string;
  label: string;
  route: string;
}

@Component({
  selector: 'app-topbar',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './topbar.component.html',
  styleUrl: './topbar.component.css'
})
export class TopbarComponent {
  readonly title = input('');
  readonly showAvatar = input(true);

  protected readonly session = inject(SessionService);
  protected readonly adminMenuOpen = signal(false);

  protected readonly navItems: TopbarNavItem[] = [
    { icon: 'newspaper', label: 'Noticias', route: '/feed' },
    { icon: 'map', label: 'Mapa', route: '/mapa' },
    { icon: 'volunteer_activism', label: 'Ayuda', route: '/voluntariado' },
    { icon: 'monitoring', label: 'Monitoreo', route: '/monitoreo' },
    { icon: 'support_agent', label: 'Soporte', route: '/soporte' }
  ];

  protected readonly adminItems: TopbarNavItem[] = [
    { icon: 'confirmation_number', label: 'Tickets', route: '/admin/tickets' },
    { icon: 'monitoring', label: 'Métricas', route: '/admin/metrics' },
    { icon: 'inventory_2', label: 'Recursos', route: '/admin/recursos' },
    { icon: 'map', label: 'Zonas', route: '/admin/zonas' },
    { icon: 'assignment', label: 'Misiones', route: '/admin/misiones' },
    { icon: 'newspaper', label: 'Noticias', route: '/admin/noticias' }
  ];

  protected toggleAdminMenu(): void {
    this.adminMenuOpen.update((open) => !open);
  }

  protected closeAdminMenu(): void {
    this.adminMenuOpen.set(false);
  }
}

import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

interface AdminNavItem {
  icon: string;
  label: string;
  route: string;
}

@Component({
  selector: 'app-admin-nav',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './admin-nav.component.html',
  styleUrl: './admin-nav.component.css'
})
export class AdminNavComponent {
  protected readonly items: AdminNavItem[] = [
    { icon: 'confirmation_number', label: 'Tickets', route: '/admin/tickets' },
    { icon: 'monitoring', label: 'Métricas', route: '/admin/metrics' },
    { icon: 'inventory_2', label: 'Recursos', route: '/admin/recursos' },
    { icon: 'map', label: 'Zonas', route: '/admin/zonas' },
    { icon: 'assignment', label: 'Misiones', route: '/admin/misiones' },
    { icon: 'newspaper', label: 'Noticias', route: '/admin/noticias' }
  ];
}

import { RouterLink } from '@angular/router';
import { CITIZEN_KINDS, CitizenKind } from '@features/mapa/models/citizen-incident.model';
import { requestErrorMessage } from '@core/api/request-error';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import {
  AdminNavComponent,
  BottomNavComponent,
  LocationPickerComponent,
  MapPoint,
  TopbarComponent
} from '@shared/index';
import { Zone } from '@core/models/community.models';
import { ZonesService } from '@core/services/zones.service';
import {
  FloodZone,
  FloodZonePoint,
  FloodZoneShape,
  Incident,
  InventoryItem,
  ItemCategory,
  RoadBlockade,
  Severity,
  Shelter,
  Volunteer,
  VolunteerStatus
} from '../../models/admin.models';
import { AdminService } from '../../services/admin.service';

type AdminTab = 'inventory' | 'shelters' | 'roads' | 'zones' | 'volunteers' | 'incidents';

@Component({
  selector: 'app-admin-resources',
  imports: [RouterLink, ReactiveFormsModule, TopbarComponent, LocationPickerComponent, AdminNavComponent, BottomNavComponent],
  templateUrl: './admin-resources.component.html',
  styleUrl: './admin-resources.component.css'
})
export class AdminResourcesComponent {
  private readonly adminService = inject(AdminService);
  private readonly zonesService = inject(ZonesService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly tab = signal<AdminTab>('inventory');
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly inventory = signal<InventoryItem[]>([]);
  protected readonly shelters = signal<Shelter[]>([]);
  protected readonly roads = signal<RoadBlockade[]>([]);
  protected readonly zones = signal<FloodZone[]>([]);
  protected readonly volunteers = signal<Volunteer[]>([]);
  protected readonly incidents = signal<Incident[]>([]);
  protected readonly volunteerZones = signal<Zone[]>([]);

  protected readonly editingInventoryId = signal<string | null>(null);
  protected readonly editingShelterId = signal<string | null>(null);
  protected readonly editingRoadId = signal<string | null>(null);
  protected readonly editingZoneId = signal<string | null>(null);

  protected readonly categories: ItemCategory[] = ['FOOD', 'CLOTHING', 'MEDICINE', 'TOOLS'];
  protected readonly severities: Severity[] = ['RED', 'YELLOW', 'GREEN'];

  protected readonly inventoryForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2)]
    }),
    category: new FormControl<ItemCategory>('FOOD', { nonNullable: true }),
    quantity: new FormControl(0, { nonNullable: true, validators: [Validators.min(0)] }),
    unit: new FormControl('unidades', { nonNullable: true, validators: [Validators.required] }),
    location: new FormControl('', { nonNullable: true, validators: [Validators.required] })
  });

  protected readonly shelterForm = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    lat: new FormControl(-5.1945, {
      nonNullable: true,
      validators: [Validators.min(-90), Validators.max(90)]
    }),
    lng: new FormControl(-80.6328, {
      nonNullable: true,
      validators: [Validators.min(-180), Validators.max(180)]
    }),
    capacity: new FormControl(0, { nonNullable: true, validators: [Validators.min(0)] }),
    availableCapacity: new FormControl(0, { nonNullable: true, validators: [Validators.min(0)] }),
    address: new FormControl('', { nonNullable: true })
  });

  protected readonly roadForm = new FormGroup({
    description: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    latitude: new FormControl(-5.18, {
      nonNullable: true,
      validators: [Validators.min(-90), Validators.max(90)]
    }),
    longitude: new FormControl(-80.65, {
      nonNullable: true,
      validators: [Validators.min(-180), Validators.max(180)]
    }),
    severity: new FormControl<Severity>('YELLOW', { nonNullable: true }),
    status: new FormControl<'ACTIVE' | 'RESOLVED'>('ACTIVE', { nonNullable: true })
  });

  protected readonly zoneForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3), Validators.maxLength(120)]
    }),
    lat: new FormControl(-5.21, {
      nonNullable: true,
      validators: [Validators.min(-90), Validators.max(90)]
    }),
    lng: new FormControl(-80.64, {
      nonNullable: true,
      validators: [Validators.min(-180), Validators.max(180)]
    }),
    radius: new FormControl(1000, { nonNullable: true, validators: [Validators.min(0)] }),
    shape: new FormControl<FloodZoneShape>('CIRCLE', { nonNullable: true }),
    polygon: new FormControl<FloodZonePoint[]>([], { nonNullable: true }),
    severity: new FormControl<Severity>('YELLOW', { nonNullable: true })
  });

  constructor() {
    this.loadAll();
  }

  protected setTab(tab: AdminTab): void {
    this.tab.set(tab);
    this.error.set(null);
    this.success.set(null);
  }

  protected loadAll(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      inventory: this.adminService.getInventory(),
      shelters: this.adminService.getShelters(),
      roads: this.adminService.getAllRoads(),
      zones: this.adminService.getFloodZones(),
      volunteers: this.adminService.getVolunteers(),
      incidents: this.adminService.getIncidents(),
      volunteerZones: this.zonesService.getAll()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.inventory.set(data.inventory);
          this.shelters.set(data.shelters);
          this.roads.set(data.roads);
          this.zones.set(data.zones);
          this.volunteers.set(data.volunteers);
          this.incidents.set(data.incidents);
          this.volunteerZones.set(data.volunteerZones);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('No se pudo cargar la información administrativa.');
        }
      });
  }

  protected editInventory(item: InventoryItem): void {
    this.editingInventoryId.set(item.id);
    this.inventoryForm.patchValue({
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      location: item.location
    });
  }

  protected resetInventory(): void {
    this.editingInventoryId.set(null);
    this.inventoryForm.reset({
      name: '',
      category: 'FOOD',
      quantity: 0,
      unit: 'unidades',
      location: ''
    });
  }

  protected saveInventory(): void {
    if (this.inventoryForm.invalid) {
      this.inventoryForm.markAllAsTouched();
      return;
    }
    const value = this.inventoryForm.getRawValue();
    const payload = {
      name: value.name,
      category: value.category,
      quantity: value.quantity,
      unit: value.unit,
      location: value.location
    };
    const id = this.editingInventoryId();
    this.runSave(
      id
        ? this.adminService.updateInventory(id, payload)
        : this.adminService.createInventory(payload),
      'Inventario actualizado'
    );
  }

  protected deleteInventory(item: InventoryItem): void {
    if (!confirm(`¿Eliminar "${item.name}"?`)) return;
    this.runDelete(this.adminService.deleteInventory(item.id), 'Ítem eliminado');
  }

  protected editShelter(item: Shelter): void {
    this.editingShelterId.set(item.id);
    this.shelterForm.patchValue({
      name: item.name,
      lat: item.lat,
      lng: item.lng,
      capacity: item.capacity ?? 0,
      availableCapacity: item.availableCapacity ?? 0,
      address: item.address ?? ''
    });
  }

  protected resetShelter(): void {
    this.editingShelterId.set(null);
    this.shelterForm.reset({
      name: '',
      lat: -5.1945,
      lng: -80.6328,
      capacity: 0,
      availableCapacity: 0,
      address: ''
    });
  }

  protected saveShelter(): void {
    if (this.shelterForm.invalid) {
      this.shelterForm.markAllAsTouched();
      return;
    }
    const value = this.shelterForm.getRawValue();
    const id = this.editingShelterId();
    this.runSave(
      id ? this.adminService.updateShelter(id, value) : this.adminService.createShelter(value),
      'Albergue guardado'
    );
  }

  protected deleteShelter(item: Shelter): void {
    if (!confirm(`¿Eliminar el albergue "${item.name}"?`)) return;
    this.runDelete(this.adminService.deleteShelter(item.id), 'Albergue eliminado');
  }

  protected editRoad(item: RoadBlockade): void {
    this.editingRoadId.set(item.id);
    this.roadForm.patchValue({
      description: item.description,
      latitude: item.latitude,
      longitude: item.longitude,
      severity: item.severity,
      status: item.status
    });
  }

  protected resetRoad(): void {
    this.editingRoadId.set(null);
    this.roadForm.reset({
      description: '',
      latitude: -5.18,
      longitude: -80.65,
      severity: 'YELLOW',
      status: 'ACTIVE'
    });
  }

  protected saveRoad(): void {
    if (this.roadForm.invalid) {
      this.roadForm.markAllAsTouched();
      return;
    }
    const value = this.roadForm.getRawValue();
    const id = this.editingRoadId();
    this.runSave(
      id ? this.adminService.updateRoad(id, value) : this.adminService.createRoad(value),
      'Vía bloqueada guardada'
    );
  }

  protected deleteRoad(item: RoadBlockade): void {
    if (!confirm('¿Eliminar esta vía bloqueada?')) return;
    this.runDelete(this.adminService.deleteRoad(item.id), 'Vía eliminada');
  }

  protected editZone(item: FloodZone): void {
    this.editingZoneId.set(item.id);
    const polygon = Array.isArray(item.polygon)
      ? item.polygon
          .filter((point) => this.isValidPoint(point))
          .map((point) => ({ lat: point.lat, lng: point.lng }))
      : [];

    this.zoneForm.patchValue({
      name: item.name,
      lat: item.lat,
      lng: item.lng,
      radius: item.radius,
      shape: item.shape ?? 'CIRCLE',
      polygon,
      severity: item.severity
    });
  }

  protected resetZone(): void {
    this.editingZoneId.set(null);
    this.zoneForm.reset({
      name: '',
      lat: -5.21,
      lng: -80.64,
      radius: 1000,
      shape: 'CIRCLE',
      polygon: [],
      severity: 'YELLOW'
    });
  }

  protected saveZone(): void {
    if (this.zoneForm.invalid) {
      this.zoneForm.markAllAsTouched();
      this.error.set('Revisa los datos de la zona: el nombre debe tener al menos 3 caracteres.');
      return;
    }

    const value = this.zoneForm.getRawValue();
    if (value.shape === 'POLYGON' && value.polygon.length < 3) {
      this.error.set('Agrega al menos 3 puntos para dibujar la forma libre de la zona.');
      return;
    }
    this.error.set(null);

    const payload = {
      name: value.name,
      lat: value.lat,
      lng: value.lng,
      radius: value.shape === 'POLYGON' ? 0 : value.radius,
      shape: value.shape,
      polygon: value.shape === 'POLYGON' ? value.polygon : null,
      severity: value.severity
    };
    const id = this.editingZoneId();
    this.runSave(
      id
        ? this.adminService.updateFloodZone(id, payload)
        : this.adminService.createFloodZone(payload),
      'Zona inundable guardada'
    );
  }

  protected setZoneShape(shape: FloodZoneShape): void {
    if (this.zoneForm.controls.shape.value === shape) {
      return;
    }

    if (shape === 'POLYGON') {
      const center = {
        lat: this.zoneForm.controls.lat.value,
        lng: this.zoneForm.controls.lng.value
      };
      const radius = Math.max(25, this.zoneForm.controls.radius.value || 1000);
      this.zoneForm.controls.shape.setValue('POLYGON');
      this.zoneForm.controls.radius.setValue(0);
      this.zoneForm.controls.polygon.setValue(this.pointsAround(center, radius));
      return;
    }

    const polygon = this.zoneForm.controls.polygon.value;
    this.zoneForm.controls.shape.setValue('CIRCLE');
    this.zoneForm.controls.polygon.setValue([]);

    if (polygon.length >= 3) {
      const center = this.centroid(polygon);
      const radius = Math.max(
        25,
        Math.round(Math.max(...polygon.map((point) => this.distanceMeters(center, point))))
      );
      this.zoneForm.patchValue({ lat: center.lat, lng: center.lng, radius });
      return;
    }

    if (this.zoneForm.controls.radius.value <= 0) {
      this.zoneForm.controls.radius.setValue(1000);
    }
  }

  protected onShelterPositionChange(point: MapPoint): void {
    this.shelterForm.patchValue({ lat: point.lat, lng: point.lng });
  }

  protected onShelterPlaceSelected(place: string): void {
    this.shelterForm.controls.address.setValue(place);
  }

  protected onRoadPositionChange(point: MapPoint): void {
    this.roadForm.patchValue({ latitude: point.lat, longitude: point.lng });
  }

  protected onZonePositionChange(point: MapPoint): void {
    this.zoneForm.patchValue({ lat: point.lat, lng: point.lng });
  }

  protected onZoneRadiusChange(radius: number): void {
    this.zoneForm.controls.radius.setValue(radius);
  }

  protected onZonePolygonChange(polygon: MapPoint[]): void {
    this.zoneForm.controls.polygon.setValue(
      polygon.map((point) => ({ lat: point.lat, lng: point.lng }))
    );
  }

  protected deleteZone(item: FloodZone): void {
    if (!confirm(`¿Eliminar la zona "${item.name}"?`)) return;
    this.runDelete(this.adminService.deleteFloodZone(item.id), 'Zona eliminada');
  }

  protected setVolunteerStatus(volunteer: Volunteer, status: VolunteerStatus): void {
    this.adminService
      .updateVolunteerStatus(volunteer.id, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess(status === 'APPROVED' ? 'Voluntario aprobado' : 'Voluntario rechazado');
          this.loadAll();
        },
        error: () => this.error.set('No se pudo actualizar el voluntario.')
      });
  }

  protected changeVolunteerZone(volunteer: Volunteer, zoneId: string): void {
    if (!zoneId || zoneId === volunteer.zoneId) {
      return;
    }
    this.adminService
      .updateVolunteer(volunteer.id, { zoneId })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess('Zona del voluntario actualizada');
          this.loadAll();
        },
        error: () => this.error.set('No se pudo actualizar la zona del voluntario.')
      });
  }

  protected toggleCoordinator(volunteer: Volunteer): void {
    this.adminService
      .updateVolunteerCoordinator(volunteer.id, !volunteer.isCoordinator)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess(
            volunteer.isCoordinator
              ? 'Coordinador removido'
              : 'Voluntario designado como coordinador'
          );
          this.loadAll();
        },
        error: () => this.error.set('No se pudo actualizar el coordinador.')
      });
  }

  protected incidentDate(incident: Incident): string {
    const observedAt = incident.metadata?.['observedAt'];
    return this.formatDate(incident.source === 'CITIZEN' && typeof observedAt === 'string' ? observedAt : incident.createdAt);
  }

  protected citizenType(incident: Incident): string {
    return CITIZEN_KINDS[incident.metadata?.['kind'] as CitizenKind] ?? this.incidentTypeLabel(incident.type);
  }

  protected reviewCitizen(incident: Incident, action: 'confirm' | 'resolve' | 'false'): void {
    if (action === 'false' && !confirm('¿Confirmas que el reporte es falso? La cuenta recibirá una advertencia o una sanción.')) return;
    this.adminService.reviewCitizenIncident(incident.id, action)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess(action === 'confirm' ? 'Peligro confirmado y visible en el mapa.'
            : action === 'resolve' ? 'Peligro resuelto y retirado del mapa.' : 'Reporte marcado como falso.');
          this.loadAll();
        },
        error: (error) => this.error.set(requestErrorMessage(error, 'No se pudo revisar el reporte.'))
      });
  }

  protected changeIncidentStatus(incident: Incident, status: 'ACTIVE' | 'RESOLVED'): void {
    this.adminService
      .updateIncidentStatus(incident.id, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showSuccess(
            status === 'RESOLVED' ? 'Incidencia marcada como resuelta' : 'Incidencia reactivada'
          );
          this.loadAll();
        },
        error: () => this.error.set('No se pudo actualizar la incidencia.')
      });
  }

  protected markIncidentAsFalse(incident: Incident): void {
    if (
      !confirm(
        '¿Confirmas que esta solicitud es falsa? Se registrará una advertencia para el usuario y, si acumula otra, se bloqueará su envío.'
      )
    ) {
      return;
    }

    this.adminService
      .markIncidentAsFalse(incident.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.showSuccess(
            res.restriction?.blockedUntil
              ? 'Solicitud marcada como falsa. El usuario quedó bloqueado temporalmente.'
              : 'Solicitud marcada como falsa. Se registró una advertencia al usuario.'
          );
          this.loadAll();
        },
        error: () => this.error.set('No se pudo marcar la solicitud como falsa.')
      });
  }

  protected deleteIncident(incident: Incident): void {
    if (!confirm('¿Eliminar esta incidencia?')) return;
    this.runDelete(this.adminService.deleteIncident(incident.id), 'Incidencia eliminada');
  }

  protected incidentTypeLabel(type: string): string {
    const labels: Record<string, string> = {
      FLOOD: 'Inundación',
      EARTHQUAKE: 'Sismo',
      LANDSLIDE: 'Deslizamiento',
      ROAD_CLOSURE: 'Vía cerrada',
      REFUGE: 'Refugio',
      OTHER: 'Otro'
    };
    return labels[type] ?? type;
  }

  protected statusLabel(status: VolunteerStatus): string {
    return status === 'APPROVED' ? 'Aprobado' : status === 'REJECTED' ? 'Rechazado' : 'Pendiente';
  }

  protected severityLabel(severity: Severity): string {
    return severity === 'RED' ? 'Roja' : severity === 'YELLOW' ? 'Precaución' : 'Informativa';
  }

  protected zoneShapeLabel(zone: FloodZone): string {
    if (zone.shape === 'POLYGON') {
      const points = Array.isArray(zone.polygon) ? zone.polygon.length : 0;
      return `Forma libre · ${points} pts`;
    }
    return `Círculo · ${zone.radius} m`;
  }

  protected formatDate(value: string): string {
    const date = new Date(value);
    return isNaN(date.getTime())
      ? value
      : date.toLocaleDateString('es-PE', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        });
  }

  private isValidPoint(point: FloodZonePoint): boolean {
    return (
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lng) &&
      point.lat >= -90 &&
      point.lat <= 90 &&
      point.lng >= -180 &&
      point.lng <= 180
    );
  }

  private centroid(points: FloodZonePoint[]): FloodZonePoint {
    return {
      lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length,
      lng: points.reduce((sum, point) => sum + point.lng, 0) / points.length
    };
  }

  private pointsAround(center: FloodZonePoint, radius: number): FloodZonePoint[] {
    const toDeg = 180 / Math.PI;
    const earthRadius = 6371000;
    const cosLat = Math.max(Math.cos(center.lat * (Math.PI / 180)), 0.000001);
    const total = 8;

    return Array.from({ length: total }, (_, index) => {
      const angle = (index / total) * Math.PI * 2;
      return {
        lat: center.lat + ((radius * Math.sin(angle)) / earthRadius) * toDeg,
        lng: center.lng + ((radius * Math.cos(angle)) / (earthRadius * cosLat)) * toDeg
      };
    });
  }

  private distanceMeters(a: FloodZonePoint, b: FloodZonePoint): number {
    const toRad = Math.PI / 180;
    const earthRadius = 6371000;
    const dLat = (b.lat - a.lat) * toRad;
    const dLng = (b.lng - a.lng) * toRad;
    const haversine =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
    return 2 * earthRadius * Math.asin(Math.sqrt(haversine));
  }

  private runSave(observable: any, message: string): void {
    this.saving.set(true);
    this.error.set(null);
    observable.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.showSuccess(message);
        this.resetForms();
        this.loadAll();
      },
      error: () => {
        this.saving.set(false);
        this.error.set('No se pudo guardar. Verifica los datos.');
      }
    });
  }

  private runDelete(observable: any, message: string): void {
    this.saving.set(true);
    observable.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.showSuccess(message);
        this.loadAll();
      },
      error: () => {
        this.saving.set(false);
        this.error.set('No se pudo eliminar el registro.');
      }
    });
  }

  private resetForms(): void {
    this.resetInventory();
    this.resetShelter();
    this.resetRoad();
    this.resetZone();
  }

  private showSuccess(message: string): void {
    this.success.set(message);
    setTimeout(() => this.success.set(null), 3500);
  }
}

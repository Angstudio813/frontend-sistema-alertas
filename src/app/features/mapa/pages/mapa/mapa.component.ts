import { OPTIONAL_CONTINUITY } from '@core/continuity/continuity-token';
import { toObservable } from '@angular/core/rxjs-interop';
import { skip } from 'rxjs';
import { DatePipe } from '@angular/common';
import { addMissingSpriteImages } from '@shared/map/missing-sprite-images';
import { requestErrorMessage } from '@core/api/request-error';
import { ActivatedRoute } from '@angular/router';
import { CitizenReportComponent } from '../../components/citizen-report/citizen-report.component';
import { CitizenMarker, CITIZEN_KINDS } from '../../models/citizen-incident.model';
import { PendingCitizenReport } from '../../services/citizen-report-store';
import { CitizenReportsService } from '../../services/citizen-reports.service';
import {
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  ViewChild,
  afterNextRender,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import type * as maplibregl from 'maplibre-gl';
import { TopbarComponent, BottomNavComponent } from '@shared/index';
import { environment } from '@env/environment';
import { NetworkStatusService } from '@core/services/network-status.service';
import { SessionService } from '@core/auth/services/session.service';
import {
  BlockedRoad,
  FloodZone,
  IncidentMarker,
  Shelter
} from '../../models/mapa.model';
import { MapaService } from '../../services/mapa.service';
import { MapControlsComponent } from '../../components/map-controls/map-controls.component';
import { MapLegendComponent } from '../../components/map-legend/map-legend.component';

type StyleKind = 'base' | 'satellite';

@Component({
  selector: 'app-mapa',
  imports: [DatePipe, TopbarComponent, BottomNavComponent, MapControlsComponent, MapLegendComponent, CitizenReportComponent],
  templateUrl: './mapa.component.html',
  styleUrl: './mapa.component.css'
})
export class MapaComponent {
  private readonly mapaService = inject(MapaService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly network = inject(NetworkStatusService);
  private readonly session = inject(SessionService);

  private readonly route = inject(ActivatedRoute);
  protected readonly citizen = inject(CitizenReportsService);
  protected readonly showReport = signal(false);
  protected readonly showPendingReports = signal(false);
  protected readonly citizenKinds = CITIZEN_KINDS;
  protected readonly activeReports = signal<CitizenMarker[]>([]);
  protected readonly citizenLoadError = signal<string | null>(null);
  private citizenMarkers: maplibregl.Marker[] = [];
  protected readonly mapError = signal(false);
  protected readonly loading = signal(true);
  protected readonly reportMessage = signal<string | null>(null);
  protected readonly shelters = signal<Shelter[]>([]);
  protected readonly blockedRoads = signal<BlockedRoad[]>([]);
  protected readonly floodZones = signal<FloodZone[]>([]);
  protected readonly incidents = signal<IncidentMarker[]>([]);

  @ViewChild('canvas')
  private readonly canvas?: ElementRef<HTMLDivElement>;

  private ml?: typeof maplibregl;
  private map?: maplibregl.Map;
  private styleKind: StyleKind = 'base';
  private markersAdded = false;
  private incidentMarkersAdded = false;
  private usingFallbackStyle = false;
  private destroyed = false;

  constructor() {
    const continuity = inject(OPTIONAL_CONTINUITY, { optional: true });
    if (continuity) {
      toObservable(continuity.publicOrigin).pipe(skip(1), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.reloadPublicMap());
    }
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.map?.remove();
      this.map = undefined;
    });
    afterNextRender(() => {
      void this.initMap();
    });
    this.loadMapData();
    this.loadAdminIncidents();
    this.loadCitizenMarkers();
    void this.citizen.refreshStatus();
    inject(NgZone).runOutsideAngular(() => {
      const timer = setInterval(() => {
        if (this.network.isOnline()) this.loadCitizenMarkers();
      }, 30_000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    });
    this.network.reconnected$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.loadMapData();
      this.loadAdminIncidents();
      this.loadCitizenMarkers();
    });
  }

  private reloadPublicMap() {
    this.loadMapData();
    this.loadCitizenMarkers();
  }

  private loadMapData(): void {
    this.mapaService
      .getMapData()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.shelters.set(
            data.shelters.filter((item) => this.isValidCoordinate(item.lat, item.lng))
          );
          this.blockedRoads.set(
            data.blockedRoads.filter((item) => this.isValidCoordinate(item.lat, item.lng))
          );
          this.floodZones.set(
            data.floodZones.filter((item) => this.isValidCoordinate(item.lat, item.lng))
          );
          this.loading.set(false);
          if (this.map?.isStyleLoaded()) {
            this.addZones();
            this.addMarkers();
          }
        },
        error: (error: unknown) => {
          this.loading.set(false);
          this.showReportMessage(requestErrorMessage(error, 'No se pudieron cargar los datos del mapa.'));
        }
      });
  }

  private loadAdminIncidents(): void {
    if (!this.session.isAdmin()) {
      return;
    }

    this.mapaService
      .getAdminIncidents('ACTIVE')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (incidents) => {
          this.incidents.set(
            incidents.filter((incident) =>
              incident.source !== 'CITIZEN' && this.isValidCoordinate(incident.latitude, incident.longitude)
            )
          );
          if (this.map?.isStyleLoaded()) {
            this.addIncidentMarkers();
          }
        },
        error: (error: unknown) =>
          this.showReportMessage(requestErrorMessage(error, 'No se pudieron cargar las incidencias.'))
      });
  }

  private loadCitizenMarkers(): void {
    this.citizen.active().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (items) => {
        this.citizenLoadError.set(null);
        this.activeReports.set(items.filter(item => this.isValidCoordinate(item.latitude, item.longitude)));
        this.drawCitizenMarkers();
      },
      error: (error) => {
        this.citizenLoadError.set(requestErrorMessage(error, 'No se pudieron actualizar los peligros confirmados.'));
      }
    });
  }

  private drawCitizenMarkers(): void {
    if (!this.ml || !this.map) return;
    this.citizenMarkers.forEach(marker => marker.remove());
    const { Marker, Popup } = this.ml;
    const map = this.map;
    this.citizenMarkers = this.activeReports().map(item => new Marker({
      element: this.buildIncidentElement(), anchor: 'bottom'
    }).setLngLat([item.longitude, item.latitude])
      .setPopup(new Popup({ offset: 28 }).setText(CITIZEN_KINDS[item.kind] ?? 'Peligro confirmado'))
      .addTo(map));
  }

  protected openCitizenReport(): void {
    if (this.citizen.remainingSeconds() > 0) return;
    this.showReport.set(true);
    void this.citizen.refreshStatus();
  }

  protected async updatePending(action: 'retry' | 'cancel', item: PendingCitizenReport) {
    try {
      await this.citizen[action](item);
    } catch {
      this.showReportMessage('No se pudo actualizar el reporte guardado en este dispositivo.');
    }
  }

  private isValidCoordinate(lat: number, lng: number): boolean {
    return (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    );
  }

  private styleUrl(kind: StyleKind): string {
    const style = kind === 'base' ? 'streets-v2' : 'satellite';
    return `https://api.maptiler.com/maps/${style}/style.json?key=${environment.maptilerApiKey}`;
  }

  private fallbackStyle(): maplibregl.StyleSpecification {
    return {
      version: 8,
      sources: {
        openstreetmap: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '&copy; OpenStreetMap contributors'
        }
      },
      layers: [
        {
          id: 'openstreetmap',
          type: 'raster',
          source: 'openstreetmap'
        }
      ]
    };
  }

  private async initMap(): Promise<void> {
    const container = this.canvas?.nativeElement;
    if (!container) {
      return;
    }

    try {
      const module = await import('maplibre-gl');
      if (this.destroyed) {
        return;
      }
      this.ml = module;
      module.setWorkerUrl('maplibre-gl/maplibre-gl-worker.mjs');

      const point = this.route.snapshot.queryParamMap;
      const lat = Number(point.get('lat'));
      const lng = Number(point.get('lng'));
      const reviewPoint = this.session.isAdmin() && point.has('lat') && point.has('lng') &&
        this.isValidCoordinate(lat, lng);
      this.map = new module.Map({
        container,
        style: this.styleUrl('base'),
        center: reviewPoint ? [lng, lat] : [-80.6328, -5.1945],
        zoom: reviewPoint ? 17 : 14
      });

      addMissingSpriteImages(this.map);

      this.map.on('error', (event) => {
        console.error('Error del mapa:', event.error);
        if (!this.usingFallbackStyle && this.map) {
          this.usingFallbackStyle = true;
          this.map.setStyle(this.fallbackStyle());
          this.map.once('style.load', () => this.addZones());
          return;
        }
        this.mapError.set(true);
      });

      this.map.on('load', () => {
        this.mapError.set(false);
        this.addZones();
        if (!this.markersAdded) {
          this.addMarkers();
          this.markersAdded = true;
        }
        this.addIncidentMarkers();
        this.drawCitizenMarkers();
        if (reviewPoint && this.map) {
          new module.Marker({ color: '#6844a3' }).setLngLat([lng, lat])
            .setPopup(new module.Popup().setText('Ubicación del reporte para revisar'))
            .addTo(this.map);
        }
      });
    } catch (error) {
      console.error('Error del mapa:', error);
      this.mapError.set(true);
    }
  }

  private buildPinElement(): HTMLElement {
    const pin = document.createElement('div');
    pin.className = 'map-pin';
    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined filled';
    icon.textContent = 'home';
    pin.appendChild(icon);
    return pin;
  }

  private buildBlockElement(): HTMLElement {
    const block = document.createElement('div');
    block.className = 'road-block';
    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined';
    icon.textContent = 'close';
    block.appendChild(icon);
    return block;
  }

  private buildIncidentElement(): HTMLElement {
    const incident = document.createElement('div');
    incident.className = 'map-incident';
    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined filled';
    icon.textContent = 'emergency';
    incident.appendChild(icon);
    return incident;
  }

  private addMarkers(): void {
    if (!this.ml || !this.map) {
      return;
    }
    const { Marker, Popup } = this.ml;

    this.shelters().forEach((shelter) => {
      new Marker({ element: this.buildPinElement(), anchor: 'bottom' })
        .setLngLat([shelter.lng, shelter.lat])
        .setPopup(new Popup({ offset: 28 }).setText(shelter.name))
        .addTo(this.map!);
    });

    this.blockedRoads().forEach((road) => {
      new Marker({ element: this.buildBlockElement() })
        .setLngLat([road.lng, road.lat])
        .addTo(this.map!);
    });
  }

  private addIncidentMarkers(): void {
    if (
      !this.ml ||
      !this.map ||
      this.incidentMarkersAdded ||
      !this.session.isAdmin() ||
      this.incidents().length === 0
    ) {
      return;
    }
    const { Marker, Popup } = this.ml;

    this.incidents().forEach((incident) => {
      new Marker({ element: this.buildIncidentElement(), anchor: 'bottom' })
        .setLngLat([incident.longitude, incident.latitude])
        .setPopup(new Popup({ offset: 28 }).setText(`${incident.type} - ${incident.description}`))
        .addTo(this.map!);
    });

    this.incidentMarkersAdded = true;
  }

  private addZones(): void {
    if (!this.map || !this.map.isStyleLoaded()) {
      return;
    }

    const data: FeatureCollection<Polygon> = {
      type: 'FeatureCollection',
      features: this.zoneFeatures()
    };
    const source = this.map.getSource('flood-zones') as maplibregl.GeoJSONSource | undefined;

    if (source) {
      void source.setData(data);
      return;
    }

    this.map.addSource('flood-zones', { type: 'geojson', data });
    this.map.addLayer({
      id: 'flood-zones-fill',
      type: 'fill',
      source: 'flood-zones',
      paint: {
        'fill-color': '#dc2626',
        'fill-opacity': 0.18
      }
    });
    this.map.addLayer({
      id: 'flood-zones-outline',
      type: 'line',
      source: 'flood-zones',
      paint: {
        'line-color': '#b91c1c',
        'line-width': 1.6
      }
    });
  }

  private zoneFeatures(): Feature<Polygon>[] {
    return this.floodZones().map((zone) => {
      const points = Array.isArray(zone.polygon)
        ? zone.polygon.filter((point) => this.isValidCoordinate(point.lat, point.lng))
        : [];
      const ring =
        zone.shape === 'POLYGON' && points.length >= 3
          ? this.closeRing(points.map<[number, number]>((point) => [point.lng, point.lat]))
          : this.closeRing(this.circleRing(zone.lat, zone.lng, Math.max(zone.radius, 0)));

      return {
        type: 'Feature',
        properties: { id: zone.id, name: zone.name ?? '' },
        geometry: { type: 'Polygon', coordinates: [ring] }
      };
    });
  }

  private circleRing(lat: number, lng: number, radius: number, steps = 64): [number, number][] {
    const earthRadius = 6371000;
    const toDeg = 180 / Math.PI;
    const cosLat = Math.max(Math.cos(lat * (Math.PI / 180)), 0.000001);
    const ring: [number, number][] = [];

    for (let index = 0; index < steps; index += 1) {
      const angle = (index / steps) * Math.PI * 2;
      const dLat = ((radius * Math.sin(angle)) / earthRadius) * toDeg;
      const dLng = ((radius * Math.cos(angle)) / (earthRadius * cosLat)) * toDeg;
      ring.push([lng + dLng, lat + dLat]);
    }

    return ring;
  }

  private closeRing(ring: [number, number][]): [number, number][] {
    if (ring.length === 0) {
      return ring;
    }
    const [firstLng, firstLat] = ring[0];
    const [lastLng, lastLat] = ring[ring.length - 1];
    if (firstLng !== lastLng || firstLat !== lastLat) {
      ring.push([firstLng, firstLat]);
    }
    return ring;
  }

  protected locate(): void {
    if (!this.map || !navigator.geolocation) {
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (this.destroyed) {
          return;
        }
        this.map?.flyTo({
          center: [position.coords.longitude, position.coords.latitude],
          zoom: 16
        });
      },
      () => undefined,
      { timeout: 5000 }
    );
  }

  protected zoomIn(): void {
    this.map?.zoomIn();
  }

  protected zoomOut(): void {
    this.map?.zoomOut();
  }

  protected toggleLayer(): void {
    if (!this.map) {
      return;
    }
    this.styleKind = this.styleKind === 'base' ? 'satellite' : 'base';
    this.usingFallbackStyle = false;
    this.map.setStyle(this.styleUrl(this.styleKind));
    this.map.once('style.load', () => this.addZones());
  }

  private showReportMessage(message: string): void {
    this.reportMessage.set(message);
    setTimeout(() => {
      if (this.reportMessage() === message) {
        this.reportMessage.set(null);
      }
    }, 4500);
  }
}

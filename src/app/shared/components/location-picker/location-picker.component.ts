import { addMissingSpriteImages } from '@shared/map/missing-sprite-images';
import {
  Component,
  DestroyRef,
  ElementRef,
  ViewChild,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal
} from '@angular/core';
import type { Feature, FeatureCollection, Point, Polygon } from 'geojson';
import type * as maplibregl from 'maplibre-gl';
import { environment } from '@env/environment';

export interface MapPoint {
  lat: number;
  lng: number;
}

export type LocationPickerMode = 'point' | 'circle' | 'polygon';

interface PlaceResult extends MapPoint {
  label: string;
  name: string;
}

interface GeocodingFeature {
  geometry: { coordinates: number[] };
  place_name?: string;
  place_name_es?: string;
  text?: string;
  text_es?: string;
  properties?: {
    place_name?: string;
    name?: string;
    text?: string;
  };
}

const PIURA: MapPoint = { lat: -5.1945, lng: -80.6328 };
const EARTH_RADIUS = 6371000;
const MIN_RADIUS = 25;
const MAX_RADIUS = 20000;

@Component({
  selector: 'app-location-picker',
  templateUrl: './location-picker.component.html',
  styleUrl: './location-picker.component.css'
})
export class LocationPickerComponent {
  readonly mode = input<LocationPickerMode>('point');
  readonly lat = input<number | null>(null);
  readonly lng = input<number | null>(null);
  readonly radius = input<number>(1000);
  readonly polygon = input<MapPoint[]>([]);
  readonly height = input('340px');

  readonly positionChange = output<MapPoint>();
  readonly radiusChange = output<number>();
  readonly polygonChange = output<MapPoint[]>();
  readonly placeSelected = output<string>();

  protected readonly searchQuery = signal('');
  protected readonly searchResults = signal<PlaceResult[]>([]);
  protected readonly searching = signal(false);
  protected readonly searchError = signal<string | null>(null);
  protected readonly locating = signal(false);
  protected readonly mapError = signal(false);
  protected readonly mapReady = signal(false);
  protected readonly pointCount = signal(0);
  protected readonly currentRadius = signal(1000);

  @ViewChild('canvas')
  private readonly canvas?: ElementRef<HTMLDivElement>;

  private readonly destroyRef = inject(DestroyRef);

  private ml?: typeof maplibregl;
  private map?: maplibregl.Map;
  private centerMarker?: maplibregl.Marker;
  private radiusMarker?: maplibregl.Marker;
  private vertexMarkers: maplibregl.Marker[] = [];
  private usingFallbackStyle = false;
  private destroyed = false;
  private draggingRadius = false;

  private center: MapPoint | null = null;
  private radiusValue = 1000;
  private polygonValue: MapPoint[] = [];

  private searchTimer?: ReturnType<typeof setTimeout>;
  private reverseGeocodeRequest = 0;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      if (this.searchTimer) {
        clearTimeout(this.searchTimer);
      }
      this.map?.remove();
      this.map = undefined;
    });

    afterNextRender(() => {
      void this.initMap();
    });

    effect(() => {
      this.applyInputs(this.mode(), this.lat(), this.lng(), this.radius(), this.polygon());
    });
  }

  /* ------------------------------ Entrada de datos ------------------------------ */

  private applyInputs(
    mode: LocationPickerMode,
    lat: number | null,
    lng: number | null,
    radius: number,
    polygon: MapPoint[]
  ): void {
    if (lat !== null && lng !== null && this.isValid(lat, lng)) {
      const next = { lat, lng };
      const moved =
        !this.center ||
        Math.abs(this.center.lat - next.lat) > 1e-9 ||
        Math.abs(this.center.lng - next.lng) > 1e-9;
      this.center = next;
      if (moved) {
        this.flyTo(next);
      }
    }

    if (Number.isFinite(radius)) {
      this.radiusValue = Math.max(0, radius);
      this.currentRadius.set(Math.round(this.radiusValue));
    }

    this.polygonValue = Array.isArray(polygon)
      ? polygon
          .filter((point) => this.isValid(point.lat, point.lng))
          .map((point) => ({ lat: point.lat, lng: point.lng }))
      : [];

    this.pointCount.set(this.polygonValue.length);

    if (!this.map) {
      return;
    }

    this.syncCenterMarker(mode);
    this.syncCircle(mode);
    this.syncRadiusHandle(mode);
    this.syncPolygon();
  }

  /* --------------------------------- Mapa base --------------------------------- */

  private styleUrl(): string {
    return `https://api.maptiler.com/maps/streets-v2/style.json?key=${environment.maptilerApiKey}`;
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
      layers: [{ id: 'openstreetmap', type: 'raster', source: 'openstreetmap' }]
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

      const center = this.center ?? PIURA;
      this.map = new module.Map({
        container,
        style: this.styleUrl(),
        center: [center.lng, center.lat],
        zoom: this.center ? 15 : 13,
        attributionControl: false
      });

      this.map.addControl(new module.NavigationControl({ showCompass: false }), 'top-right');

      addMissingSpriteImages(this.map);

      this.map.on('error', (event) => {
        console.error('Error del mapa de selección:', event.error);
        if (!this.usingFallbackStyle && this.map) {
          this.usingFallbackStyle = true;
          this.map.setStyle(this.fallbackStyle());
          return;
        }
        this.mapError.set(true);
      });

      this.map.on('click', (event) => {
        this.handleMapClick(event.lngLat.lat, event.lngLat.lng);
      });

      this.map.on('load', () => this.onStyleReady());
      this.map.on('style.load', () => this.onStyleReady());
    } catch (error) {
      console.error('Error al iniciar el mapa de selección:', error);
      this.mapError.set(true);
    }
  }

  private onStyleReady(): void {
    if (!this.map) {
      return;
    }

    this.mapError.set(false);
    this.mapReady.set(true);
    this.addGeometryLayers();
    this.syncCenterMarker(this.mode());
    this.syncCircle(this.mode());
    this.syncRadiusHandle(this.mode());
    this.syncPolygon();

    if (this.center) {
      this.map.jumpTo({ center: [this.center.lng, this.center.lat] });
    }
  }

  private flyTo(point: MapPoint): void {
    this.map?.flyTo({ center: [point.lng, point.lat], zoom: 16 });
  }

  /* ------------------------------- Capas del mapa ------------------------------- */

  private addGeometryLayers(): void {
    if (!this.map) {
      return;
    }

    if (!this.map.getSource('picker-circle')) {
      this.map.addSource('picker-circle', {
        type: 'geojson',
        data: this.emptyCollection()
      });
      this.map.addLayer({
        id: 'picker-circle-fill',
        type: 'fill',
        source: 'picker-circle',
        paint: { 'fill-color': '#1e3a8a', 'fill-opacity': 0.16 }
      });
      this.map.addLayer({
        id: 'picker-circle-line',
        type: 'line',
        source: 'picker-circle',
        paint: { 'line-color': '#1e3a8a', 'line-width': 2 }
      });
    }

    if (!this.map.getSource('picker-polygon')) {
      this.map.addSource('picker-polygon', {
        type: 'geojson',
        data: this.emptyCollection()
      });
      this.map.addLayer({
        id: 'picker-polygon-fill',
        type: 'fill',
        source: 'picker-polygon',
        paint: { 'fill-color': '#dc2626', 'fill-opacity': 0.18 }
      });
      this.map.addLayer({
        id: 'picker-polygon-line',
        type: 'line',
        source: 'picker-polygon',
        paint: { 'line-color': '#dc2626', 'line-width': 2 }
      });
    }

    if (!this.map.getSource('picker-vertices')) {
      this.map.addSource('picker-vertices', {
        type: 'geojson',
        data: this.emptyCollection()
      });
      this.map.addLayer({
        id: 'picker-vertices-layer',
        type: 'circle',
        source: 'picker-vertices',
        paint: {
          'circle-radius': 6,
          'circle-color': '#dc2626',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff'
        }
      });
    }
  }

  private emptyCollection(): FeatureCollection {
    return { type: 'FeatureCollection', features: [] };
  }

  private syncCircle(mode: LocationPickerMode): void {
    const source = this.map?.getSource('picker-circle') as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      return;
    }

    if (mode !== 'circle' || !this.center || this.radiusValue <= 0) {
      void source.setData(this.emptyCollection());
      return;
    }

    const feature: Feature<Polygon> = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [this.circleRing(this.center, this.radiusValue)]
      }
    };
    void source.setData({ type: 'FeatureCollection', features: [feature] });
  }

  private syncPolygon(): void {
    this.renderPolygonSources();
    this.syncVertexMarkers();
  }

  private renderPolygonSources(): void {
    const polygonSource = this.map?.getSource('picker-polygon') as
      maplibregl.GeoJSONSource | undefined;
    const vertexSource = this.map?.getSource('picker-vertices') as
      maplibregl.GeoJSONSource | undefined;

    if (vertexSource) {
      const vertices: Feature<Point>[] = this.polygonValue.map((point) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [point.lng, point.lat] }
      }));
      void vertexSource.setData({
        type: 'FeatureCollection',
        features: vertices
      });
    }

    if (!polygonSource) {
      return;
    }

    if (this.polygonValue.length < 3) {
      void polygonSource.setData(this.emptyCollection());
      return;
    }

    const ring = this.polygonValue.map<[number, number]>((point) => [point.lng, point.lat]);
    ring.push([...ring[0]]);

    const feature: Feature<Polygon> = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [ring] }
    };
    void polygonSource.setData({
      type: 'FeatureCollection',
      features: [feature]
    });
  }

  private syncVertexMarkers(): void {
    this.vertexMarkers.forEach((marker) => marker.remove());
    this.vertexMarkers = [];

    if (!this.map || !this.ml || this.mode() !== 'polygon') {
      return;
    }

    this.polygonValue.forEach((point, index) => {
      const marker = new this.ml!.Marker({
        element: this.buildVertexHandle(),
        draggable: true
      })
        .setLngLat([point.lng, point.lat])
        .addTo(this.map!);

      marker.on('drag', () => {
        const position = marker.getLngLat();
        this.polygonValue[index] = { lat: position.lat, lng: position.lng };
        this.renderPolygonSources();
      });

      marker.on('dragend', () => {
        const position = marker.getLngLat();
        this.polygonValue[index] = { lat: position.lat, lng: position.lng };
        this.center = this.centroid(this.polygonValue);
        this.polygonChange.emit(this.polygonValue);
        if (this.center) {
          this.positionChange.emit(this.center);
        }
        this.syncPolygon();
      });

      this.vertexMarkers.push(marker);
    });
  }

  private buildVertexHandle(): HTMLElement {
    const handle = document.createElement('div');
    handle.style.cssText =
      'width:14px;height:14px;border-radius:50%;background:#dc2626;border:2px solid #fff;' +
      'box-shadow:0 2px 6px rgb(0 0 0 / 35%);cursor:grab;';
    handle.title = 'Arrastra para ajustar el vértice';
    return handle;
  }

  private syncCenterMarker(mode: LocationPickerMode): void {
    if (!this.map || !this.ml || !this.center || mode === 'polygon') {
      this.centerMarker?.getElement().style.setProperty('display', 'none');
      return;
    }

    const element = this.centerMarker?.getElement();
    if (element) {
      element.style.removeProperty('display');
    }

    if (!this.centerMarker) {
      this.centerMarker = new this.ml.Marker({
        element: this.buildPinElement(),
        anchor: 'bottom',
        draggable: true
      })
        .setLngLat([this.center.lng, this.center.lat])
        .addTo(this.map);

      this.centerMarker.on('dragend', () => {
        if (!this.centerMarker) {
          return;
        }
        const position = this.centerMarker.getLngLat();
        this.setCenter({ lat: position.lat, lng: position.lng }, false, true);
      });
      return;
    }

    this.centerMarker.setLngLat([this.center.lng, this.center.lat]);
  }

  private syncRadiusHandle(mode: LocationPickerMode): void {
    if (!this.map || !this.ml || !this.center || mode !== 'circle') {
      this.radiusMarker?.remove();
      this.radiusMarker = undefined;
      return;
    }

    const handlePoint = this.offsetEast(this.center, this.radiusValue);

    if (!this.radiusMarker) {
      this.radiusMarker = new this.ml.Marker({
        element: this.buildRadiusHandle(),
        draggable: true
      })
        .setLngLat([handlePoint.lng, handlePoint.lat])
        .addTo(this.map);

      this.radiusMarker.on('dragstart', () => {
        this.draggingRadius = true;
      });
      this.radiusMarker.on('drag', () => {
        if (!this.radiusMarker || !this.center) {
          return;
        }
        const position = this.radiusMarker.getLngLat();
        this.radiusValue = this.clampRadius(
          this.distanceMeters(this.center, {
            lat: position.lat,
            lng: position.lng
          })
        );
        this.currentRadius.set(Math.round(this.radiusValue));
        this.syncCircle('circle');
      });
      this.radiusMarker.on('dragend', () => {
        this.draggingRadius = false;
        if (!this.radiusMarker || !this.center) {
          return;
        }
        const position = this.radiusMarker.getLngLat();
        this.radiusValue = this.clampRadius(
          this.distanceMeters(this.center, {
            lat: position.lat,
            lng: position.lng
          })
        );
        this.currentRadius.set(Math.round(this.radiusValue));
        this.syncCircle('circle');
        const snapped = this.offsetEast(this.center, this.radiusValue);
        this.radiusMarker.setLngLat([snapped.lng, snapped.lat]);
        this.radiusChange.emit(Math.round(this.radiusValue));
      });
      return;
    }

    if (!this.draggingRadius) {
      this.radiusMarker.setLngLat([handlePoint.lng, handlePoint.lat]);
    }
  }

  private buildPinElement(): HTMLElement {
    const pin = document.createElement('div');
    pin.style.cssText =
      'width:34px;height:46px;cursor:grab;filter:drop-shadow(0 5px 4px rgb(0 0 0 / 30%));';
    pin.innerHTML =
      '<svg width="34" height="46" viewBox="0 0 34 46" fill="none" ' +
      'xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path d="M17 44.5C17 44.5 32.5 27.2 32.5 16.5C32.5 7.4 25.6 0.5 17 0.5C8.4 0.5 1.5 7.4 1.5 16.5C1.5 27.2 17 44.5 17 44.5Z" ' +
      'fill="#dc2626" stroke="#ffffff" stroke-width="2"/>' +
      '<circle cx="17" cy="16.5" r="5.5" fill="#ffffff"/>' +
      '</svg>';
    return pin;
  }

  private buildRadiusHandle(): HTMLElement {
    const handle = document.createElement('div');
    handle.style.cssText =
      'width:18px;height:18px;border-radius:50%;background:#fff;border:3px solid #1e3a8a;' +
      'box-shadow:0 2px 8px rgb(0 0 0 / 35%);cursor:ew-resize;';
    handle.title = 'Arrastra para ajustar el radio';
    return handle;
  }

  /* ----------------------------- Interacción del mapa ---------------------------- */

  private handleMapClick(lat: number, lng: number): void {
    const point = { lat, lng };
    if (!this.isValid(point.lat, point.lng)) {
      return;
    }

    this.searchResults.set([]);
    this.searchError.set(null);

    if (this.mode() === 'polygon') {
      this.addPolygonPoint(point);
      return;
    }

    this.setCenter(point, false, true);
  }

  private setCenter(point: MapPoint, fly: boolean, resolveAddress = false): void {
    this.center = point;
    if (this.map) {
      this.syncCenterMarker(this.mode());
      this.syncCircle(this.mode());
      this.syncRadiusHandle(this.mode());
    }
    if (fly) {
      this.flyTo(point);
    }
    this.positionChange.emit(point);

    if (resolveAddress && this.mode() === 'point') {
      void this.reverseGeocode(point);
    }
  }

  private addPolygonPoint(point: MapPoint): void {
    this.polygonValue = [...this.polygonValue, point];
    const centroid = this.centroid(this.polygonValue);
    this.center = centroid;
    this.pointCount.set(this.polygonValue.length);

    if (this.map) {
      this.syncPolygon();
    }

    this.polygonChange.emit(this.polygonValue);
    if (centroid) {
      this.positionChange.emit(centroid);
    }
  }

  protected undoPolygonPoint(): void {
    if (this.polygonValue.length === 0) {
      return;
    }
    this.polygonValue = this.polygonValue.slice(0, -1);
    this.center = this.centroid(this.polygonValue);
    this.pointCount.set(this.polygonValue.length);
    this.syncPolygon();
    this.polygonChange.emit(this.polygonValue);
  }

  protected clearPolygon(): void {
    this.polygonValue = [];
    this.pointCount.set(0);
    this.syncPolygon();
    this.polygonChange.emit([]);
  }

  /* --------------------------------- Búsqueda ---------------------------------- */

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
    this.searchError.set(null);

    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }

    if (value.trim().length < 3) {
      this.searchResults.set([]);
      return;
    }

    this.searchTimer = setTimeout(() => {
      void this.search();
    }, 450);
  }

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
    void this.search();
  }

  protected closeSearch(): void {
    this.searchResults.set([]);
    this.searchError.set(null);
  }

  private async search(): Promise<void> {
    const query = this.searchQuery().trim();
    if (query.length < 2) {
      return;
    }

    const reference = this.center ?? PIURA;
    this.searching.set(true);
    this.searchError.set(null);

    try {
      const url =
        `https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json` +
        `?key=${environment.maptilerApiKey}&language=es&limit=6&autocomplete=true` +
        `&proximity=${reference.lng},${reference.lat}`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Geocoding HTTP ${response.status}`);
      }

      const data = (await response.json()) as { features?: GeocodingFeature[] };
      const results: PlaceResult[] = (data.features ?? [])
        .map((feature) => {
          const [lng, lat] = feature.geometry.coordinates;
          const label = this.featureLabel(feature) ?? 'Resultado';
          const name =
            feature.text_es ??
            feature.text ??
            feature.place_name_es ??
            feature.place_name ??
            feature.properties?.name ??
            feature.properties?.text ??
            label;
          return { label, name, lat, lng };
        })
        .filter((result) => this.isValid(result.lat, result.lng));

      this.searchResults.set(results);
      if (results.length === 0) {
        this.searchError.set('No se encontraron resultados para esa búsqueda.');
      }
    } catch (error) {
      console.error('Error al buscar la dirección:', error);
      this.searchError.set('No se pudo buscar la dirección. Intenta nuevamente.');
    } finally {
      this.searching.set(false);
    }
  }

  protected selectResult(result: PlaceResult): void {
    this.searchResults.set([]);
    this.searchError.set(null);
    this.searchQuery.set(result.label);
    this.flyTo(result);
    this.placeSelected.emit(result.label);

    if (this.mode() === 'polygon') {
      return;
    }

    this.setCenter(result, false);
  }

  /* ------------------------------ Ubicación actual ------------------------------ */

  protected locate(): void {
    if (!navigator.geolocation) {
      this.searchError.set('Tu navegador no permite obtener la ubicación.');
      return;
    }

    this.locating.set(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.locating.set(false);
        const point = {
          lat: position.coords.latitude,
          lng: position.coords.longitude
        };
        this.flyTo(point);

        if (this.mode() === 'polygon') {
          this.addPolygonPoint(point);
        } else {
          this.setCenter(point, false);
        }

        void this.reverseGeocode(point);
      },
      () => {
        this.locating.set(false);
        this.searchError.set(
          'No se pudo obtener tu ubicación. Activa el GPS y los permisos del navegador.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }

  private async reverseGeocode(point: MapPoint): Promise<void> {
    const requestId = ++this.reverseGeocodeRequest;

    try {
      const url =
        `https://api.maptiler.com/geocoding/${point.lng},${point.lat}.json` +
        `?key=${environment.maptilerApiKey}&language=es`;
      const response = await fetch(url);
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as { features?: GeocodingFeature[] };

      if (requestId !== this.reverseGeocodeRequest) {
        return;
      }

      const label = this.featureLabel(data.features?.[0]);
      if (label) {
        this.searchQuery.set(label);
        this.placeSelected.emit(label);
      }
    } catch {
      // La dirección es opcional: si falla se conserva la que escribió el usuario.
    }
  }

  private featureLabel(feature?: GeocodingFeature): string | null {
    if (!feature) {
      return null;
    }

    return (
      feature.place_name_es ??
      feature.place_name ??
      feature.text_es ??
      feature.text ??
      feature.properties?.place_name ??
      feature.properties?.name ??
      feature.properties?.text ??
      null
    );
  }

  /* --------------------------------- Radio ------------------------------------- */

  protected onRadiusInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value)) {
      return;
    }
    this.radiusValue = this.clampRadius(value);
    this.currentRadius.set(Math.round(this.radiusValue));
    this.syncCircle('circle');
    this.radiusChange.emit(Math.round(this.radiusValue));
  }

  /* --------------------------------- Utilidades -------------------------------- */

  protected latText(): string {
    return this.center ? this.center.lat.toFixed(6) : 'Sin seleccionar';
  }

  protected lngText(): string {
    return this.center ? this.center.lng.toFixed(6) : 'Sin seleccionar';
  }

  private isValid(lat: number, lng: number): boolean {
    return (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    );
  }

  private clampRadius(value: number): number {
    return Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, value));
  }

  private distanceMeters(a: MapPoint, b: MapPoint): number {
    const toRad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * toRad;
    const dLng = (b.lng - a.lng) * toRad;
    const haversine =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(haversine));
  }

  private offsetEast(point: MapPoint, meters: number): MapPoint {
    const toDeg = 180 / Math.PI;
    const cosLat = Math.max(Math.cos(point.lat * (Math.PI / 180)), 0.000001);
    return {
      lat: point.lat,
      lng: point.lng + (meters / (EARTH_RADIUS * cosLat)) * toDeg
    };
  }

  private circleRing(center: MapPoint, radius: number): [number, number][] {
    const steps = 64;
    const toDeg = 180 / Math.PI;
    const cosLat = Math.max(Math.cos(center.lat * (Math.PI / 180)), 0.000001);
    const ring: [number, number][] = [];

    for (let index = 0; index <= steps; index += 1) {
      const angle = (index / steps) * Math.PI * 2;
      const dLat = ((radius * Math.sin(angle)) / EARTH_RADIUS) * toDeg;
      const dLng = ((radius * Math.cos(angle)) / (EARTH_RADIUS * cosLat)) * toDeg;
      ring.push([center.lng + dLng, center.lat + dLat]);
    }

    return ring;
  }

  private centroid(points: MapPoint[]): MapPoint | null {
    if (points.length === 0) {
      return null;
    }
    const lat = points.reduce((sum, point) => sum + point.lat, 0) / points.length;
    const lng = points.reduce((sum, point) => sum + point.lng, 0) / points.length;
    return { lat, lng };
  }
}

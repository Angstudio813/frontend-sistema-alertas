import { CitizenReportsService } from '../../services/citizen-reports.service';
import { signal } from '@angular/core';
import { EMPTY } from 'rxjs';
import { NetworkStatusService } from '@core/services/network-status.service';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { MapaComponent } from './mapa.component';
import { MapaService } from '../../services/mapa.service';
import { MapData } from '../../models/mapa.model';

describe('MapaComponent', () => {
  const mockMapData: MapData = {
    shelters: [{ id: 's1', lat: -5.1945, lng: -80.6328, name: 'Albergue Central' }],
    blockedRoads: [{ id: 'r1', lat: -5.195, lng: -80.633, name: 'Av. Grau' }],
    floodZones: [{ id: 'z1', lat: -5.196, lng: -80.634, radius: 100, name: 'Zona Bajo Piura' }]
  };

  beforeEach(async () => {
    spyOn<any>(MapaComponent.prototype, 'initMap').and.callFake(async () => {});
    const mapaServiceMock = {
      getMapData: () => of(mockMapData)
    };

    await TestBed.configureTestingModule({
      imports: [MapaComponent],
      providers: [
        provideRouter([]),
        {
          provide: NetworkStatusService,
          useFactory: () => ({
            isOnline: signal(true),
            wasOffline: signal(false),
            justReconnected: signal(false),
            reconnected$: EMPTY,
            pendingCount: signal(0),
            rejectedCount: signal(0),
            legacyCount: signal(0),
            lastConfirmedRequest: signal(null)
          })
        },
        { provide: MapaService, useValue: mapaServiceMock },
        { provide: CitizenReportsService, useValue: {
          active: () => of([]), refreshStatus: async () => undefined, remainingSeconds: signal(0), blockTime: signal('0:20'),
          warning: signal(null), reason: signal(null), message: signal(null), storageError: signal(false),
          records: signal([])
        } }
      ]
    }).compileComponents();
  });

  it('should create the component', () => {
    const fixture = TestBed.createComponent(MapaComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render the app bar title', () => {
    const fixture = TestBed.createComponent(MapaComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.topbar-title')?.textContent).toContain('PonteAlerta Piura');
  });

  it('should render the map canvas and legend', () => {
    const fixture = TestBed.createComponent(MapaComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.map-canvas')).toBeTruthy();
    expect(compiled.querySelector('.legend')?.textContent).toContain('Leyenda de Mapa');
  });

  it('enables citizen reporting unless the backend has reported a block', () => {
    const fixture = TestBed.createComponent(MapaComponent);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.fab') as HTMLButtonElement;
    expect(button.disabled).toBeFalse();
    expect(button.getAttribute('aria-label')).toBe('Reportar incidencia');
    TestBed.inject(CitizenReportsService).remainingSeconds.set(20);
    fixture.detectChanges();
    expect(button.disabled).toBeTrue();
  });

  it('should render the bottom navigation', () => {
    const fixture = TestBed.createComponent(MapaComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-bottom-nav')).toBeTruthy();
  });
});

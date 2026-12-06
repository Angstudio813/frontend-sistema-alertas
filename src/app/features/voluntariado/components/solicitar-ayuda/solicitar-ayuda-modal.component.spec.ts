import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SessionService } from '@core/auth/services/session.service';
import { UBIGEOS_PIURA } from '@core/data/ubigeo-piura.data';
import { NetworkStatusService } from '@core/services/network-status.service';
import { PUBLIC_SOS_ENABLED } from '@core/services/sos-availability';
import { environment } from '@env/environment';
import { SolicitarAyudaModalComponent } from './solicitar-ayuda-modal.component';

describe('Solicitud de ayuda pública', () => {
  const endpoint = environment.apiBaseUrl + '/incidents';
  let fixture: ComponentFixture<SolicitarAyudaModalComponent>;
  let http: HttpTestingController;
  let online: ReturnType<typeof signal<boolean>>;

  function create(enabled: boolean) {
    online = signal(true);
    spyOn(navigator.geolocation, 'getCurrentPosition').and.stub();
    TestBed.configureTestingModule({
      imports: [SolicitarAyudaModalComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: PUBLIC_SOS_ENABLED, useValue: enabled },
        { provide: NetworkStatusService, useValue: { isOnline: online } },
        { provide: SessionService, useValue: { user: () => null, isAuthenticated: () => false } }
      ]
    });
    fixture = TestBed.createComponent(SolicitarAyudaModalComponent);
    http = TestBed.inject(HttpTestingController);
    if (enabled) {
      http.expectOne(req => req.url.startsWith(endpoint + '/help-request-status?')).flush({
        allowed: true, limit: 3, remaining: 3
      });
    }
    const form = fixture.componentInstance as unknown as {
      phone: string;
      selectUbigeo: (item: typeof UBIGEOS_PIURA[number]) => void;
      submitHelpRequest: () => void;
    };
    form.phone = '900000000';
    form.selectUbigeo(UBIGEOS_PIURA[0]);
    fixture.detectChanges();
    return form;
  }

  afterEach(() => http.verify());

  it('does not send even if the restricted form is submitted directly', () => {
    create(false).submitHelpRequest();
    expect(fixture.nativeElement.textContent).toContain('temporalmente deshabilitado');
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
    http.expectNone(() => true);
  });

  it('shows a 504 as unconfirmed and only retries on click with the same requestId', () => {
    const form = create(true);
    form.submitHelpRequest();
    const first = http.expectOne({ method: 'POST', url: endpoint });
    expect(first.request.body.requestId).toMatch(/^[a-f0-9-]{36}$/);
    expect(first.request.body.clientId).toBeTruthy();
    expect(first.request.body.needs).toEqual(['agua', 'alimentos']);
    first.flush({}, { status: 504, statusText: 'Gateway Timeout' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('El envío sigue sin confirmar');
    http.expectNone({ method: 'POST', url: endpoint });
    (fixture.nativeElement.querySelector('.modal-footer .primary-btn') as HTMLButtonElement).click();
    const retry = http.expectOne({ method: 'POST', url: endpoint });
    expect(retry.request.body).toEqual(first.request.body);
    retry.flush({ id: 'confirmado' });
    http.expectOne(req => req.url.startsWith(endpoint + '/help-request-status?')).flush({ allowed: true });
  });

  it('shows the actual refusal and leaves no retry pending', () => {
    create(true).submitHelpRequest();
    http.expectOne({ method: 'POST', url: endpoint })
      .flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No tienes permiso');
    expect(fixture.nativeElement.textContent).not.toContain('Reintentar envío');
  });

  it('never submits offline', () => {
    const form = create(true);
    online.set(false);
    form.submitHelpRequest();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('La solicitud no se ha enviado');
    http.expectNone({ method: 'POST', url: endpoint });
  });
});

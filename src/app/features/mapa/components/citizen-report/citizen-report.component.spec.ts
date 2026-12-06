import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '@core/auth/services/session.service';
import { LocationPickerComponent } from '@shared/components/location-picker/location-picker.component';
import { CitizenReportsService } from '../../services/citizen-reports.service';
import { CitizenReportComponent } from './citizen-report.component';

@Component({ selector: 'app-location-picker', template: '' })
class Picker {
  lat = input<number | null>(null);
  lng = input<number | null>(null);
  height = input('');
  positionChange = output<{ lat: number; lng: number }>();
}

describe('Citizen report form', () => {
  it('uses GPS, accepts an adjusted point, and prevents parallel submits', async () => {
    let finish!: () => void;
    const submit = jasmine.createSpy('submit').and.returnValue(new Promise<void>(resolve => { finish = resolve; }));
    spyOn(navigator.geolocation, 'getCurrentPosition').and.callFake(callback =>
      callback({ coords: { latitude: -5.19, longitude: -80.63 } } as GeolocationPosition));
    await TestBed.configureTestingModule({
      imports: [CitizenReportComponent],
      providers: [
        provideRouter([]),
        { provide: SessionService, useValue: { user: () => ({ id: 'test' }) } },
        { provide: CitizenReportsService, useValue: { submit, remainingSeconds: signal(0) } }
      ]
    }).overrideComponent(CitizenReportComponent, {
      remove: { imports: [LocationPickerComponent] }, add: { imports: [Picker] }
    }).compileComponents();
    const fixture = TestBed.createComponent(CitizenReportComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('-5.19000');
    const form = fixture.componentInstance as unknown as {
      kind: string; select(point: { lat: number; lng: number }): void; submit(): Promise<void>;
    };
    form.select({ lat: -5.21, lng: -80.64 });
    form.kind = 'POTHOLE';
    const first = form.submit();
    await form.submit();
    expect(submit).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      kind: 'POTHOLE', latitude: -5.21, longitude: -80.64, requestId: jasmine.any(String)
    }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBeTrue();
    finish();
    await first;
  });
});

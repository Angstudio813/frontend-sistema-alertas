import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '@env/environment';
import { API_ENDPOINTS } from '@core/api/api-endpoints';
import { Zone } from '@core/models/community.models';

@Injectable({ providedIn: 'root' })
export class ZonesService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.services.users;

  getActive(): Observable<Zone[]> {
    return this.http.get<Zone[]>(this.url(API_ENDPOINTS.zones.list));
  }

  getAll(): Observable<Zone[]> {
    return this.http.get<Zone[]>(this.url(API_ENDPOINTS.zones.admin));
  }

  create(payload: { name: string; code?: string; description?: string }): Observable<Zone> {
    return this.http.post<Zone>(this.url(API_ENDPOINTS.zones.create), payload);
  }

  update(id: string, payload: Partial<Zone>): Observable<Zone> {
    return this.http.patch<Zone>(this.url(API_ENDPOINTS.zones.detail(id)), payload);
  }

  deactivate(id: string): Observable<Zone> {
    return this.http.delete<Zone>(this.url(API_ENDPOINTS.zones.detail(id)));
  }

  private url(endpoint: string): string {
    return `${this.baseUrl}${endpoint}`;
  }
}

import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '@env/environment';
import { API_ENDPOINTS } from '@core/api/api-endpoints';
import {
  Mission,
  MissionApplication,
  MyVolunteer,
  NewsPublication
} from '@core/models/community.models';

export interface ProposeNewsPayload {
  title: string;
  content: string;
  severity: 'RED' | 'YELLOW' | 'GREEN';
}

@Injectable({ providedIn: 'root' })
export class VolunteerService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.services.users;

  getMe(): Observable<MyVolunteer | null> {
    return this.http.get<MyVolunteer | null>(this.url(API_ENDPOINTS.volunteers.me));
  }

  createProfile(payload: {
    dni: string;
    habilidad: string;
    zoneId: string;
  }): Observable<MyVolunteer> {
    return this.http.post<MyVolunteer>(this.url(API_ENDPOINTS.volunteers.me), payload);
  }

  getMyMissions(): Observable<Mission[]> {
    return this.http.get<Mission[]>(this.url(API_ENDPOINTS.missions.myZone));
  }

  applyToMission(id: string, note?: string): Observable<MissionApplication> {
    return this.http.post<MissionApplication>(this.url(API_ENDPOINTS.missions.apply(id)), {
      note
    });
  }

  getMyApplications(): Observable<MissionApplication[]> {
    return this.http.get<MissionApplication[]>(
      this.url(API_ENDPOINTS.missions.myApplications)
    );
  }

  getMyZoneNews(): Observable<NewsPublication[]> {
    return this.http.get<NewsPublication[]>(this.url(API_ENDPOINTS.publications.myZone));
  }

  getMyProposals(): Observable<NewsPublication[]> {
    return this.http.get<NewsPublication[]>(
      this.url(API_ENDPOINTS.publications.myProposals)
    );
  }

  getPendingProposals(): Observable<NewsPublication[]> {
    return this.http.get<NewsPublication[]>(this.url(API_ENDPOINTS.publications.proposals));
  }

  proposeNews(payload: ProposeNewsPayload): Observable<NewsPublication> {
    return this.http.post<NewsPublication>(this.url(API_ENDPOINTS.publications.proposals), payload);
  }

  reviewNews(
    id: string,
    status: 'APPROVED' | 'REJECTED',
    note?: string
  ): Observable<NewsPublication> {
    return this.http.patch<NewsPublication>(this.url(API_ENDPOINTS.publications.review(id)), {
      status,
      note
    });
  }

  private url(endpoint: string): string {
    return `${this.baseUrl}${endpoint}`;
  }
}

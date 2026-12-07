import { Injectable } from '@angular/core';
import { CitizenReport } from '../models/citizen-incident.model';

export interface PendingCitizenReport {
  owner: string;
  receiver?: string | null;
  report: CitizenReport;
  attempts: number;
  nextAttempt: number;
  confirmedAt?: number;
  state: 'pending' | 'sending' | 'paused' | 'rejected';
  message?: string;
}

@Injectable({ providedIn: 'root' })
export class CitizenReportStore {
  private database?: Promise<IDBDatabase>;

  private open(): Promise<IDBDatabase> {
    return this.database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('pontealerta-citizen-reports', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('reports', { keyPath: 'report.requestId' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async list(): Promise<PendingCitizenReport[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const request = db.transaction('reports').objectStore('reports').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async change<T>(id: string, update: (previous?: PendingCitizenReport) => {
    record?: PendingCitizenReport;
    result: T;
  }): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('reports', 'readwrite');
      const records = tx.objectStore('reports');
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      const request = records.get(id);
      request.onsuccess = () => {
        const next = update(request.result);
        result = next.result;
        if (next.record) records.put(next.record);
        else records.delete(id);
      };
    });
  }
}

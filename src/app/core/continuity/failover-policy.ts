export type OperatingMode = 'NORMAL' | 'DEGRADED' | 'OFFLINE' | 'RECOVERING';

export interface ContingencyHealth {
  status?: string;
  database?: string;
  service?: string;
  capabilities?: { read?: boolean; receive?: boolean };
  snapshotAt?: string | null;
  failbackApproved?: boolean;
}

export function healthy(body: ContingencyHealth | null): boolean {
  return body?.status === 'ok' && body.database === 'up';
}

export class FailoverPolicy {
  failures = 0;
  stable = 0;
  constructor(public latched = false) {}

  primary(ok: boolean) {
    this.failures = ok ? 0 : this.failures + 1;
    this.stable = ok ? this.stable + 1 : 0;
    if (this.failures >= 3) this.latched = true;
  }

  mode(backup: ContingencyHealth | null): OperatingMode {
    if (!this.latched) return 'NORMAL';
    if (this.stable >= 3) return 'RECOVERING';
    return healthy(backup) && backup?.service === 'contingency' &&
      backup.capabilities?.read === true ? 'DEGRADED' : 'OFFLINE';
  }

  approve(backup: ContingencyHealth | null, keycloak: boolean): boolean {
    if (this.stable < 3 || !healthy(backup) || backup?.service !== 'contingency' ||
        !backup.failbackApproved || backup.capabilities?.receive || !keycloak) return false;
    this.latched = false;
    return true;
  }
}

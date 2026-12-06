export const CITIZEN_KINDS = {
  FLOOD: 'Calle inundada',
  ROAD_CLOSURE: 'Carretera o ruta bloqueada',
  POTHOLE: 'Bache peligroso',
  LANDSLIDE: 'Derrumbe',
  EARTHQUAKE: 'Daño provocado por un sismo',
  FALLEN_TREE: 'Árbol caído',
  OTHER: 'Otro peligro'
} as const;

export type CitizenKind = keyof typeof CITIZEN_KINDS;

export interface CitizenReport {
  requestId: string;
  kind: CitizenKind;
  latitude: number;
  longitude: number;
  description?: string;
  observedAt: string;
}

export interface CitizenMarker {
  id: string;
  kind: CitizenKind;
  latitude: number;
  longitude: number;
}

export interface CitizenRestriction {
  serverTime: string;
  blockedUntil: string | null;
  retryAfterSeconds: number;
  reason: string | null;
  warning: string | null;
}

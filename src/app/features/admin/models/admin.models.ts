export type ItemCategory = 'FOOD' | 'CLOTHING' | 'MEDICINE' | 'TOOLS';
export type Severity = 'RED' | 'YELLOW' | 'GREEN';
export type VolunteerStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type FloodZoneShape = 'CIRCLE' | 'POLYGON';

export interface FloodZonePoint {
  lat: number;
  lng: number;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: ItemCategory;
  quantity: number;
  unit: string;
  location: string;
  createdAt: string;
  updatedAt: string;
}

export interface Shelter {
  id: string;
  name: string;
  lat: number;
  lng: number;
  capacity?: number | null;
  availableCapacity?: number | null;
  address?: string | null;
}

export interface FloodZone {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius: number;
  shape: FloodZoneShape;
  polygon?: FloodZonePoint[] | null;
  severity: Severity;
}

export interface RoadBlockade {
  id: string;
  latitude: number;
  longitude: number;
  description: string;
  severity: Severity;
  status: 'ACTIVE' | 'RESOLVED';
  source: 'SUTRAN' | 'CITIZEN';
  createdAt: string;
  updatedAt: string;
}

export interface Incident {
  id: string;
  description: string;
  type: string;
  status: 'ACTIVE' | 'RESOLVED';
  source: string;
  latitude: number;
  longitude: number;
  metadata?: Record<string, unknown> | null;
  isFalseReport?: boolean;
  falseReportedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Volunteer {
  id: string;
  nombre: string;
  dni: string;
  habilidad: string;
  email?: string | null;
  phone?: string | null;
  status: VolunteerStatus;
  isCoordinator: boolean;
  zoneId?: string | null;
  zone?: { id: string; name: string } | null;
  createdAt: string;
}

export type ServiceState = 'up' | 'down' | 'degraded' | 'unknown';

export interface ServiceStatus {
  key: string;
  name: string;
  status: ServiceState;
  latencyMs: number | null;
  detail: string | null;
  lastCheck: string;
}

export interface ServerMetrics {
  hostname: string;
  platform: string;
  cpuCores: number;
  cpuUsagePercent: number;
  load1: number;
  load5: number;
  load15: number;
  memoryTotalMb: number;
  memoryUsedMb: number;
  memoryFreeMb: number;
  memoryUsedPercent: number;
  swapTotalMb: number | null;
  swapUsedMb: number | null;
  swapUsedPercent: number | null;
  diskTotalGb: number | null;
  diskUsedGb: number | null;
  diskFreeGb: number | null;
  diskUsedPercent: number | null;
  networkRxBytesPerSec: number;
  networkTxBytesPerSec: number;
  networkRxBytesTotal: number;
  networkTxBytesTotal: number;
  eventLoopLagMs: number;
  openFileDescriptors: number | null;
  threads: number | null;
}

export interface HttpMetrics {
  totalRequests: number;
  requestsPerSecond: number;
  errors4xx: number;
  errors5xx: number;
  rateLimited: number;
  errorRatePercent: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
}

/** Métricas de infraestructura y disponibilidad (monitoreo). */
export interface MonitoringMetrics {
  server: ServerMetrics;
  process: { rssMb: number; heapUsedMb: number; heapTotalMb: number };
  http: HttpMetrics;
  services: ServiceStatus[];
}

/** Métricas de la gestión de tickets (ITSM), separadas del monitoreo. */
export interface TicketMetricsSummary {
  open: number;
  resolved: number;
  total: number;
  overdue: number;
  slaCompliancePercent: number;
  averageResolutionHours: number;
}

/** Conteos operativos del sistema (no son monitoreo de servidor). */
export interface OperationsMetrics {
  activeIncidents: number;
  pendingVolunteers: number;
  volunteersTotal: number;
  inventoryItems: number;
  shelters: number;
  floodZones: number;
  blockedRoads: number;
}

export interface MetricsSummary {
  generatedAt: string;
  version: string;
  uptimeSeconds: number;
  platform: { hostname: string; os: string; nodeVersion: string };
  monitoring: MonitoringMetrics;
  tickets: TicketMetricsSummary;
  operations: OperationsMetrics;
}

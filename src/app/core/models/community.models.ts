export interface Zone {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  active?: boolean;
  _count?: {
    volunteers: number;
    missions: number;
  };
}

export type MissionStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type MissionPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type MissionApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Mission {
  id: string;
  title: string;
  description: string;
  zoneId: string;
  zone: { id: string; name: string };
  status: MissionStatus;
  priority: MissionPriority;
  startsAt?: string | null;
  endsAt?: string | null;
  slots: number;
  createdBy?: { id: string; fullName: string } | null;
  createdAt: string;
  _count?: { applications: number };
  applications?: Array<{ id: string; status: MissionApplicationStatus }>;
}

export interface MissionApplication {
  id: string;
  missionId: string;
  volunteerId: string;
  status: MissionApplicationStatus;
  note?: string | null;
  createdAt: string;
  mission?: Mission;
  volunteer?: {
    id: string;
    nombre: string;
    dni: string;
    habilidad: string;
    zone?: { id: string; name: string } | null;
  };
}

export type NewsStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface NewsPublication {
  id: string;
  title: string;
  content: string;
  description?: string;
  severity: 'RED' | 'YELLOW' | 'GREEN';
  status?: NewsStatus;
  zoneId?: string | null;
  zone?: { id: string; name: string } | null;
  zoneName?: string | null;
  proposedBy?: { id: string; fullName: string } | null;
  reviewedBy?: { id: string; fullName: string } | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  dateFormatted?: string;
  label?: string;
  kind?: string;
}

export interface MyVolunteer {
  id: string;
  nombre: string;
  dni: string;
  habilidad: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  isCoordinator: boolean;
  zoneId?: string | null;
  zone?: { id: string; name: string } | null;
  createdAt: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
  isVolunteer?: boolean;
  volunteerZoneId?: string;
  volunteerDni?: string;
  volunteerSkill?: string;
}

export interface UserVolunteerSummary {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  isCoordinator: boolean;
  zone?: { id: string; name: string } | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  location?: string;
  joinDate?: string;
  avatar?: string;
  volunteer?: UserVolunteerSummary | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  tokenType?: string;
  user: UserProfile;
}

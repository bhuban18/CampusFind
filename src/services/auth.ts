import { UserAccount } from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';

export interface AuthStatusResponse {
  authenticated: boolean;
  user: UserAccount | null;
  adminSetupRequired: boolean;
}

export interface RegisterChallengeResponse {
  challengeToken: string;
  question: string;
}

export interface RegisterResponse {
  ok: boolean;
  verificationRequired: boolean;
  email: string;
  previewVerificationLink?: string;
  message: string;
}

export interface VerifyEmailResponse {
  ok: boolean;
  token: string;
  user: UserAccount;
  message: string;
}

export interface LoginResponse {
  ok: boolean;
  token: string;
  user: UserAccount;
}

export interface ChangeEmailResponse {
  ok: boolean;
  verificationRequired: boolean;
  user: UserAccount;
  previewVerificationLink?: string;
  message: string;
}

export interface RegisteredStudentsStats {
  totalRegisteredStudents: number;
  verifiedStudents: number;
  pendingVerificationStudents: number;
  recentRegistrations24h: number;
}

export interface AdminRegisteredStudentsResponse {
  stats: RegisteredStudentsStats;
  students: UserAccount[];
}

export async function fetchAuthStatus(token: string | null): Promise<AuthStatusResponse> {
  return safeFetchJson<AuthStatusResponse>('/api/auth/status', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function fetchRegisterChallenge(): Promise<RegisterChallengeResponse> {
  return safeFetchJson<RegisterChallengeResponse>('/api/auth/register-challenge');
}

export async function registerTezuAccount(payload: {
  name: string;
  rollNo: string;
  department: string;
  hostel: string;
  email: string;
  password: string;
  challengeToken: string;
  challengeAnswer: string;
  website?: string;
}): Promise<RegisterResponse> {
  return safeFetchJson<RegisterResponse>('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function verifyInstitutionalEmail(token: string): Promise<VerifyEmailResponse> {
  return safeFetchJson<VerifyEmailResponse>('/api/auth/verify-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
}

export async function resendVerificationLink(email: string): Promise<RegisterResponse> {
  return safeFetchJson<RegisterResponse>('/api/auth/resend-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

export async function loginTezuAccount(
  email: string,
  password: string
): Promise<LoginResponse & { code?: string }> {
  return safeFetchJson<LoginResponse & { code?: string }>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

export async function setupInitialAdmin(
  email: string,
  password: string
): Promise<LoginResponse> {
  return safeFetchJson<LoginResponse>('/api/auth/admin-setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

export async function changeInstitutionalEmail(
  token: string,
  newEmail: string
): Promise<ChangeEmailResponse> {
  return safeFetchJson<ChangeEmailResponse>('/api/auth/change-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ newEmail }),
  });
}

export async function fetchAdminRegisteredStudents(
  token: string
): Promise<AdminRegisteredStudentsResponse> {
  return safeFetchJson<AdminRegisteredStudentsResponse>('/api/admin/registered-students', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

export async function deleteAdminRegisteredStudent(
  token: string,
  studentId: string
): Promise<{ ok: boolean } & AdminRegisteredStudentsResponse> {
  return safeFetchJson<{ ok: boolean } & AdminRegisteredStudentsResponse>(
    `/api/admin/registered-students/${encodeURIComponent(studentId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );
}

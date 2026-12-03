import { AdminAuditLogEntry, UserAccount } from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';

export interface AuthStatusResponse {
  authenticated: boolean;
  user: UserAccount | null;
}

export interface RegisterChallengeResponse {
  challengeToken: string;
  question: string;
}

export interface RequestOtpResponse {
  ok: boolean;
  email: string;
  message: string;
}

export interface VerifyOtpResponse {
  ok: boolean;
  email: string;
  verifiedEmailGrant: string;
  message: string;
}

export interface LoginResponse {
  ok: boolean;
  token: string;
  refreshToken?: string;
  user: UserAccount;
  message?: string;
}

export interface ChangeEmailResponse {
  ok: boolean;
  email: string;
  verificationRequired: boolean;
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

export interface AdminRoleSummary {
  user_id: string;
  email: string;
  role: 'super_admin' | 'admin';
  is_founder: boolean;
  permissions: string[];
  provisioned_at: string;
}

export async function fetchAuthStatus(token: string | null): Promise<AuthStatusResponse> {
  return safeFetchJson<AuthStatusResponse>('/api/auth/status', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function fetchRegisterChallenge(): Promise<RegisterChallengeResponse> {
  return safeFetchJson<RegisterChallengeResponse>('/api/auth/register-challenge');
}

export async function requestRegistrationOtp(payload: {
  email: string;
  challengeToken: string;
  challengeAnswer: string;
  website?: string;
}): Promise<RequestOtpResponse> {
  return safeFetchJson<RequestOtpResponse>('/api/auth/register/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function verifyRegistrationOtp(
  email: string,
  otp: string
): Promise<VerifyOtpResponse> {
  return safeFetchJson<VerifyOtpResponse>('/api/auth/register/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
  });
}

export async function completeRegistration(payload: {
  verifiedEmailGrant: string;
  name: string;
  rollNo: string;
  department: string;
  hostel: string;
  password: string;
}): Promise<LoginResponse> {
  return safeFetchJson<LoginResponse>('/api/auth/register/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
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

export async function refreshTezuSession(refreshToken: string): Promise<LoginResponse> {
  return safeFetchJson<LoginResponse>('/api/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
}

export async function logoutTezuAccount(token: string | null): Promise<void> {
  await safeFetchJson<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).catch(() => undefined);
}

export async function requestPasswordResetOtp(
  email: string
): Promise<{ ok: boolean; email: string; message: string }> {
  return safeFetchJson<{ ok: boolean; email: string; message: string }>(
    '/api/auth/password-reset/request',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }
  );
}

export async function confirmPasswordReset(
  email: string,
  otp: string,
  newPassword: string
): Promise<{ ok: boolean; message: string }> {
  return safeFetchJson<{ ok: boolean; message: string }>(
    '/api/auth/password-reset/confirm',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otp, newPassword }),
    }
  );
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

export async function verifyEmailChangeOtp(
  email: string,
  otp: string
): Promise<LoginResponse> {
  return safeFetchJson<LoginResponse>('/api/auth/change-email/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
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

export async function fetchAdminRoles(token: string): Promise<{ admins: AdminRoleSummary[] }> {
  return safeFetchJson<{ admins: AdminRoleSummary[] }>('/api/admin/admins', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function grantAdminRole(
  token: string,
  email: string
): Promise<{ ok: boolean; message: string }> {
  return safeFetchJson<{ ok: boolean; message: string }>('/api/admin/admins', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ email }),
  });
}

export async function revokeAdminRole(
  token: string,
  userId: string
): Promise<{ ok: boolean }> {
  return safeFetchJson<{ ok: boolean }>(
    `/api/admin/admins/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export async function fetchAdminAuditLogs(
  token: string
): Promise<{ logs: AdminAuditLogEntry[] }> {
  return safeFetchJson<{ logs: AdminAuditLogEntry[] }>('/api/admin/audit-logs', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

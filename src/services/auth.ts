import { UserAccount } from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';

export interface AuthStatusResponse {
  authenticated: boolean;
  user: UserAccount | null;
  adminSetupRequired: boolean;
  users: UserAccount[];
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
  users: UserAccount[];
  message: string;
}

export interface LoginResponse {
  ok: boolean;
  token: string;
  user: UserAccount;
  users: UserAccount[];
}

export interface ChangeEmailResponse {
  ok: boolean;
  verificationRequired: boolean;
  user: UserAccount;
  previewVerificationLink?: string;
  message: string;
}

export async function fetchAuthStatus(token: string | null): Promise<AuthStatusResponse> {
  return safeFetchJson<AuthStatusResponse>('/api/auth/status', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function registerTezuAccount(payload: {
  name: string;
  rollNo: string;
  department: string;
  hostel: string;
  email: string;
  password: string;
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

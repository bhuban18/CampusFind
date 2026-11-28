import { UserAccount } from '../types';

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
  const res = await fetch('/api/auth/status', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to check authentication status.');
  }
  return data as AuthStatusResponse;
}

export async function registerTezuAccount(payload: {
  name: string;
  rollNo: string;
  department: string;
  hostel: string;
  email: string;
  password: string;
}): Promise<RegisterResponse> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Registration failed.');
  }
  return data as RegisterResponse;
}

export async function verifyInstitutionalEmail(token: string): Promise<VerifyEmailResponse> {
  const res = await fetch('/api/auth/verify-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Email verification failed.');
  }
  return data as VerifyEmailResponse;
}

export async function resendVerificationLink(email: string): Promise<RegisterResponse> {
  const res = await fetch('/api/auth/resend-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to resend verification link.');
  }
  return data as RegisterResponse;
}

export async function loginTezuAccount(
  email: string,
  password: string
): Promise<LoginResponse & { code?: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || 'Login failed.') as Error & { code?: string };
    err.code = data.code;
    throw err;
  }
  return data as LoginResponse;
}

export async function setupInitialAdmin(
  email: string,
  password: string
): Promise<LoginResponse> {
  const res = await fetch('/api/auth/admin-setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Administrator setup failed.');
  }
  return data as LoginResponse;
}

export async function demoSignIn(userId: string): Promise<LoginResponse> {
  const res = await fetch('/api/auth/demo-signin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Demo sign-in failed.');
  }
  return data as LoginResponse;
}

export async function changeInstitutionalEmail(
  token: string,
  newEmail: string
): Promise<ChangeEmailResponse> {
  const res = await fetch('/api/auth/change-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ newEmail }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to change email.');
  }
  return data as ChangeEmailResponse;
}

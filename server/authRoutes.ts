import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  FOUNDER_ADMIN_EMAIL,
  FOUNDER_ADMIN_NAME,
  TEZU_EMAIL_ERROR_MESSAGE,
  validateTezuEmail,
} from '../src/utils/emailValidation.ts';
import type { UserAccount, UserRole } from '../src/types.ts';
import {
  checkRateLimit,
  getSupabaseAdminClient,
  getSupabaseAnonClient,
  recordAdminAuditLog,
} from './supabase.ts';

const BOT_OR_DEMO_LOCALPART_REGEX =
  /^(demo|bot|testbot|spambot|fake|dummy|noreply|crawler|scraper|test\.student|autobot)([._-]?\d*)?$/i;
const BOT_OR_DEMO_NAME_REGEX = /^(test user|demo user|bot user|bot|demo|fake user)$/i;

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

const usedNonces = new Map<string, number>();

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function constantTimeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signTokenPayload(payload: Record<string, unknown>): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyTokenPayload<T extends { exp?: number; nonce?: string }>(
  token: string,
  consumeNonce = true
): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(payloadB64)
      .digest('base64url');
    if (!constantTimeCompare(sig, expectedSig)) return null;
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as T;
    const now = Date.now();
    if (!parsed.exp || now > parsed.exp) return null;
    if (parsed.nonce) {
      if (usedNonces.has(parsed.nonce)) return null;
      if (consumeNonce) {
        for (const [k, expTime] of usedNonces.entries()) {
          if (now > expTime) usedNonces.delete(k);
        }
        usedNonces.set(parsed.nonce, parsed.exp);
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createRegistrationChallenge(): { challengeToken: string; question: string } {
  const a = crypto.randomInt(2, 10);
  const b = crypto.randomInt(2, 10);
  const now = Date.now();
  const challengeToken = signTokenPayload({
    purpose: 'reg_challenge',
    ans: String(a + b),
    nonce: crypto.randomBytes(12).toString('hex'),
    iat: now,
    exp: now + 15 * 60 * 1000,
  });
  return {
    challengeToken,
    question: `What is ${a} + ${b}?`,
  };
}

function verifyRegistrationChallenge(
  token: string,
  answer: string
): { ok: boolean; error?: string } {
  const parsed = verifyTokenPayload<{
    purpose: string;
    ans: string;
    nonce: string;
    iat: number;
    exp: number;
  }>(token, true);
  if (!parsed || parsed.purpose !== 'reg_challenge') {
    return { ok: false, error: 'Human verification challenge invalid or expired. Please refresh and try again.' };
  }
  if (parsed.iat && Date.now() - parsed.iat < 600) {
    return {
      ok: false,
      error: 'Automated submission detected. Please complete the human verification challenge.',
    };
  }
  if (answer.trim() !== parsed.ans) {
    return { ok: false, error: 'Incorrect human verification answer. Please try again.' };
  }
  return { ok: true };
}

export interface ProfileRow {
  id: string;
  email: string;
  full_name: string;
  initials: string;
  roll_no: string;
  department: string;
  hostel: string;
  steward_points: number;
  email_verified: boolean;
  created_at: string;
}

export interface AdminRoleRow {
  user_id: string;
  email: string;
  role: 'super_admin' | 'admin';
  permissions: string[];
  is_founder: boolean;
  provisioned_at: string;
}

export function buildUserAccount(
  profile: ProfileRow,
  adminRole?: AdminRoleRow | null
): UserAccount {
  let resolvedRole: UserRole = 'student';
  let isFounder = false;
  let permissions: string[] | undefined;

  if (adminRole && profile.email_verified) {
    if (
      adminRole.role === 'super_admin' &&
      adminRole.is_founder &&
      profile.email.toLowerCase() === FOUNDER_ADMIN_EMAIL
    ) {
      resolvedRole = 'super_admin';
      isFounder = true;
      permissions = adminRole.permissions;
    } else if (adminRole.role === 'admin') {
      resolvedRole = 'admin';
      isFounder = false;
      permissions = adminRole.permissions;
    }
  }

  return {
    id: profile.id,
    name: profile.full_name,
    initials: profile.initials,
    rollNo: profile.roll_no,
    department: profile.department,
    hostel: profile.hostel,
    email: profile.email.toLowerCase(),
    emailVerified: profile.email_verified,
    role: resolvedRole,
    isFounder,
    permissions,
    stewardPoints: profile.steward_points ?? 0,
    registeredAt: profile.created_at,
  };
}

export async function loadAuthenticatedUserByToken(
  adminClient: SupabaseClient,
  token: string
): Promise<{
  user: UserAccount | null;
  errorStatus?: number;
  errorMessage?: string;
  errorCode?: string;
}> {
  const { data: authData, error: authErr } = await adminClient.auth.getUser(token);
  if (authErr || !authData?.user) {
    return {
      user: null,
      errorStatus: 401,
      errorMessage: 'Invalid or expired authentication session. Please sign in again.',
    };
  }

  const authUser = authData.user;
  const emailCheck = validateTezuEmail(authUser.email || '');
  if (!emailCheck.valid) {
    return {
      user: null,
      errorStatus: 403,
      errorMessage: TEZU_EMAIL_ERROR_MESSAGE,
      errorCode: 'INVALID_TEZU_DOMAIN',
    };
  }

  if (!authUser.email_confirmed_at) {
    return {
      user: null,
      errorStatus: 403,
      errorMessage:
        'Your @tezu.ac.in institutional email address has not been verified yet.',
      errorCode: 'EMAIL_NOT_VERIFIED',
    };
  }

  const { data: profile, error: profErr } = await adminClient
    .from('student_profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();

  if (profErr || !profile) {
    return {
      user: null,
      errorStatus: 403,
      errorMessage:
        'Account registration is incomplete. Please verify your @tezu.ac.in OTP and complete profile setup.',
      errorCode: 'PROFILE_INCOMPLETE',
    };
  }

  const typedProfile = profile as ProfileRow;
  if (!typedProfile.email_verified) {
    return {
      user: null,
      errorStatus: 403,
      errorMessage:
        'Your @tezu.ac.in institutional email address must be verified before continuing.',
      errorCode: 'EMAIL_NOT_VERIFIED',
    };
  }

  const { data: adminRole } = await adminClient
    .from('admin_roles')
    .select('*')
    .eq('user_id', authUser.id)
    .maybeSingle();

  return {
    user: buildUserAccount(typedProfile, (adminRole as AdminRoleRow | null) || null),
  };
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserAccount;
  accessToken?: string;
}

export async function optionalTezuAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const adminClient = getSupabaseAdminClient();
        const result = await loadAuthenticatedUserByToken(adminClient, token);
        if (result.user) {
          req.authUser = result.user;
          req.accessToken = token;
        }
      } catch {
        // Ignore invalid optional token
      }
    }
  }
  next();
}

export async function requireVerifiedTezuAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authentication required. Please sign in with a verified @tezu.ac.in account.',
    });
  }
  const token = authHeader.slice(7).trim();
  const adminClient = getSupabaseAdminClient();
  const result = await loadAuthenticatedUserByToken(adminClient, token);
  if (!result.user) {
    return res.status(result.errorStatus || 401).json({
      error: result.errorMessage || 'Authentication failed.',
      code: result.errorCode,
    });
  }
  req.authUser = result.user;
  req.accessToken = token;
  next();
}

export function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  void requireVerifiedTezuAuth(req, res, () => {
    if (
      !req.authUser ||
      (req.authUser.role !== 'admin' && req.authUser.role !== 'super_admin')
    ) {
      return res.status(403).json({
        error:
          'Restricted: Only authorized CampusFind Administrators may perform this action.',
        code: 'ADMIN_ONLY',
      });
    }
    next();
  });
}

export function requireSuperAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  void requireVerifiedTezuAuth(req, res, () => {
    if (
      !req.authUser ||
      req.authUser.role !== 'super_admin' ||
      !req.authUser.isFounder ||
      req.authUser.email !== FOUNDER_ADMIN_EMAIL
    ) {
      return res.status(403).json({
        error: `Restricted: Only Founder & Super Administrator ${FOUNDER_ADMIN_NAME} (${FOUNDER_ADMIN_EMAIL}) may perform this operation.`,
        code: 'SUPER_ADMIN_ONLY',
      });
    }
    next();
  });
}

function getProvisionSecretFromEnv(): string | null {
  const secret = (process.env.ADMIN_PROVISION_SECRET || '').trim();
  if (secret.length < 24) return null;
  return secret;
}

function verifyProvisionSecretHeader(req: Request): boolean {
  const envSecret = getProvisionSecretFromEnv();
  if (!envSecret) return false;
  const headerVal = req.headers['x-admin-provision-secret'];
  const provided = typeof headerVal === 'string' ? headerVal.trim() : '';
  if (!provided) return false;
  return constantTimeCompare(provided, envSecret);
}

async function buildAdminStudentSnapshot(adminClient: SupabaseClient) {
  const [{ data: profiles, error: pErr }, { data: adminRows }] = await Promise.all([
    adminClient
      .from('student_profiles')
      .select('*')
      .order('created_at', { ascending: false }),
    adminClient.from('admin_roles').select('*'),
  ]);

  if (pErr) {
    throw new Error(`Failed to fetch student registrations: ${pErr.message}`);
  }

  const adminMap = new Map<string, AdminRoleRow>();
  for (const row of (adminRows || []) as AdminRoleRow[]) {
    adminMap.set(row.user_id, row);
  }

  const allProfiles = (profiles || []) as ProfileRow[];
  const students = allProfiles
    .filter((p) => {
      const adminRow = adminMap.get(p.id);
      if (adminRow) return false;
      if (p.email.toLowerCase() === FOUNDER_ADMIN_EMAIL) return false;
      return true;
    })
    .map((p) => buildUserAccount(p, null));

  const nowMs = Date.now();
  const verifiedStudents = students.filter((s) => s.emailVerified).length;
  const pendingVerificationStudents = students.filter((s) => !s.emailVerified).length;
  const recentRegistrations24h = students.filter(
    (s) => s.registeredAt && nowMs - Date.parse(s.registeredAt) <= 24 * 60 * 60 * 1000
  ).length;

  return {
    stats: {
      totalRegisteredStudents: students.length,
      verifiedStudents,
      pendingVerificationStudents,
      recentRegistrations24h,
    },
    students,
  };
}

export function registerAuthRoutes(app: Express): void {
  // Check active session status (NEVER exposes admin setup prompts or provisioning state publicly)
  app.get('/api/auth/status', async (req: AuthenticatedRequest, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        const adminClient = getSupabaseAdminClient();
        const result = await loadAuthenticatedUserByToken(adminClient, token);
        if (result.user) {
          return res.json({
            authenticated: true,
            user: result.user,
          });
        }
      }
    }

    return res.json({
      authenticated: false,
      user: null,
    });
  });

  app.get('/api/auth/register-challenge', (_req, res) => {
    return res.json(createRegistrationChallenge());
  });

  // Step 1 of Registration: Validate @tezu.ac.in & send real Supabase email OTP (NO account profile or password yet)
  app.post('/api/auth/register/request-otp', async (req, res) => {
    try {
      const { email, challengeToken, challengeAnswer, website } = req.body as {
        email?: string;
        challengeToken?: string;
        challengeAnswer?: string;
        website?: string;
      };

      if (typeof website === 'string' && website.trim().length > 0) {
        return res.status(400).json({ error: 'Automated registration rejected.', code: 'BOT_DETECTED' });
      }

      const validation = validateTezuEmail(email);
      if (!validation.valid) {
        return res.status(400).json({
          error: TEZU_EMAIL_ERROR_MESSAGE,
          code: 'INVALID_TEZU_DOMAIN',
        });
      }

      const normalizedEmail = validation.normalizedEmail;
      if (normalizedEmail === FOUNDER_ADMIN_EMAIL) {
        return res.status(403).json({
          error:
            'This institutional email is reserved for the CampusFind Founder & Super Administrator and cannot be registered through student registration.',
          code: 'ADMIN_EMAIL_RESERVED',
        });
      }

      const localPart = normalizedEmail.split('@')[0] || '';
      if (BOT_OR_DEMO_LOCALPART_REGEX.test(localPart)) {
        return res.status(400).json({
          error:
            'Demo or automated email addresses are not permitted. Please use your personal @tezu.ac.in address.',
          code: 'DEMO_OR_BOT_REJECTED',
        });
      }

      if (!challengeToken || !challengeAnswer) {
        return res.status(400).json({
          error: 'Please complete the human verification question first.',
          code: 'CHALLENGE_REQUIRED',
        });
      }
      const chResult = verifyRegistrationChallenge(challengeToken, challengeAnswer);
      if (!chResult.ok) {
        return res.status(400).json({
          error: chResult.error || 'Human verification failed.',
          code: 'CHALLENGE_FAILED',
        });
      }

      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);

      const ipLimit = await checkRateLimit(adminClient, `reg_otp_ip:${ip}`, 5, 10 * 60 * 1000);
      if (!ipLimit.allowed) {
        return res.status(429).json({
          error: `Too many verification requests from this network. Try again in ${ipLimit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
        });
      }

      const emailLimit = await checkRateLimit(
        adminClient,
        `reg_otp_email:${normalizedEmail}`,
        3,
        10 * 60 * 1000
      );
      if (!emailLimit.allowed) {
        return res.status(429).json({
          error: `Too many OTP requests for this email. Please wait ${emailLimit.retryAfterSeconds}s before requesting another code.`,
          code: 'RATE_LIMITED',
        });
      }

      // Check if user already completed registration
      const { data: existingProfile } = await adminClient
        .from('student_profiles')
        .select('id, email_verified')
        .eq('email', normalizedEmail)
        .maybeSingle();

      if (existingProfile?.email_verified) {
        return res.status(409).json({
          error:
            'An active CampusFind account already exists for this @tezu.ac.in email address. Please sign in or reset your password.',
          code: 'ALREADY_REGISTERED',
        });
      }

      const anonClient = getSupabaseAnonClient();
      const { error: otpErr } = await anonClient.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          shouldCreateUser: true,
        },
      });

      if (otpErr) {
        return res.status(400).json({
          error: otpErr.message || 'Unable to send verification OTP to your @tezu.ac.in email.',
        });
      }

      return res.json({
        ok: true,
        email: normalizedEmail,
        message: `A 6-digit verification code has been emailed to ${normalizedEmail}. Enter it below to verify ownership of your institutional email before setting your password.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to send verification OTP.';
      return res.status(500).json({ error: msg });
    }
  });

  // Step 2 of Registration: Verify email OTP ownership BEFORE allowing password creation
  app.post('/api/auth/register/verify-otp', async (req, res) => {
    try {
      const { email, otp } = req.body as { email?: string; otp?: string };
      const validation = validateTezuEmail(email);
      if (!validation.valid) {
        return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE, code: 'INVALID_TEZU_DOMAIN' });
      }
      const normalizedEmail = validation.normalizedEmail;
      if (normalizedEmail === FOUNDER_ADMIN_EMAIL) {
        return res.status(403).json({ error: 'Reserved founder administrator email.', code: 'ADMIN_EMAIL_RESERVED' });
      }
      if (!otp || typeof otp !== 'string' || !/^\d{6,8}$/.test(otp.trim())) {
        return res.status(400).json({ error: 'Please enter the 6-digit verification code sent to your @tezu.ac.in email.' });
      }

      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);
      const limit = await checkRateLimit(adminClient, `reg_verify:${ip}:${normalizedEmail}`, 6, 10 * 60 * 1000);
      if (!limit.allowed) {
        return res.status(429).json({
          error: `Too many verification attempts. Please wait ${limit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
        });
      }

      const anonClient = getSupabaseAnonClient();
      const { data, error } = await anonClient.auth.verifyOtp({
        email: normalizedEmail,
        token: otp.trim(),
        type: 'email',
      });

      if (error || !data?.user || !data.user.email_confirmed_at) {
        return res.status(400).json({
          error:
            error?.message ||
            'Invalid or expired verification code. Account creation remains locked until your @tezu.ac.in email is verified.',
          code: 'OTP_VERIFICATION_FAILED',
        });
      }

      const grantExp = Date.now() + 15 * 60 * 1000;
      const verifiedEmailGrant = signTokenPayload({
        purpose: 'register_complete',
        sub: data.user.id,
        email: normalizedEmail,
        nonce: crypto.randomBytes(16).toString('hex'),
        exp: grantExp,
      });

      return res.json({
        ok: true,
        email: normalizedEmail,
        verifiedEmailGrant,
        message: 'Institutional email verified! You may now create your password and student profile.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to verify OTP.';
      return res.status(500).json({ error: msg });
    }
  });

  // Step 3 of Registration: Create password + student profile ONLY with valid verifiedEmailGrant
  app.post('/api/auth/register/complete', async (req, res) => {
    try {
      const body = req.body as {
        verifiedEmailGrant?: string;
        name?: string;
        rollNo?: string;
        department?: string;
        hostel?: string;
        password?: string;
        role?: string;
      };

      // Reject any client-side attempt to inject or elevate role
      if (body.role !== undefined && body.role !== 'student') {
        return res.status(403).json({
          error: 'Unauthorized: Student registration cannot assign or elevate administrator roles.',
          code: 'ROLE_ESCALATION_BLOCKED',
        });
      }

      if (!body.verifiedEmailGrant || typeof body.verifiedEmailGrant !== 'string') {
        return res.status(403).json({
          error: 'Email verification must be completed before creating a password or account.',
          code: 'EMAIL_VERIFICATION_REQUIRED',
        });
      }

      const grant = verifyTokenPayload<{
        purpose: string;
        sub: string;
        email: string;
        nonce: string;
        exp: number;
      }>(body.verifiedEmailGrant, false);

      if (!grant || grant.purpose !== 'register_complete' || !grant.sub || !grant.email) {
        return res.status(403).json({
          error: 'Email verification token is invalid or expired. Please verify your @tezu.ac.in OTP again.',
          code: 'EMAIL_VERIFICATION_REQUIRED',
        });
      }

      const emailCheck = validateTezuEmail(grant.email);
      if (!emailCheck.valid || emailCheck.normalizedEmail === FOUNDER_ADMIN_EMAIL) {
        return res.status(403).json({ error: TEZU_EMAIL_ERROR_MESSAGE });
      }

      const cleanName = (body.name || '').trim();
      const cleanRollNo = (body.rollNo || '').trim().toUpperCase();
      if (!cleanName || cleanName.length < 2 || !/[a-zA-Z]{2,}/.test(cleanName)) {
        return res.status(400).json({ error: 'Please enter your full name.' });
      }
      if (BOT_OR_DEMO_NAME_REGEX.test(cleanName)) {
        return res.status(400).json({ error: 'Placeholder or bot names are not permitted.' });
      }
      if (!cleanRollNo || !/^[A-Z0-9/_-]{3,24}$/.test(cleanRollNo)) {
        return res.status(400).json({ error: 'Please enter a valid Tezpur University Roll No.' });
      }
      if (!body.password || body.password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }

      const adminClient = getSupabaseAdminClient();
      const { data: authRecord, error: userFetchErr } = await adminClient.auth.admin.getUserById(
        grant.sub
      );

      if (
        userFetchErr ||
        !authRecord?.user ||
        !authRecord.user.email_confirmed_at ||
        (authRecord.user.email || '').toLowerCase() !== emailCheck.normalizedEmail
      ) {
        return res.status(403).json({
          error: 'Institutional email ownership could not be confirmed on Supabase Auth.',
          code: 'EMAIL_NOT_VERIFIED',
        });
      }

      // Consume the grant nonce only once input validation & auth state checks pass
      verifyTokenPayload(body.verifiedEmailGrant, true);

      const { error: pwdErr } = await adminClient.auth.admin.updateUserById(grant.sub, {
        password: body.password,
        email_confirm: true,
        user_metadata: {
          full_name: cleanName,
          roll_no: cleanRollNo,
        },
      });
      if (pwdErr) {
        return res.status(400).json({ error: pwdErr.message || 'Unable to save password securely.' });
      }

      const initials =
        cleanName
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0]?.toUpperCase() || '')
          .join('') || 'TU';

      const { data: savedProfile, error: profErr } = await adminClient
        .from('student_profiles')
        .upsert({
          id: grant.sub,
          email: emailCheck.normalizedEmail,
          full_name: cleanName,
          initials,
          roll_no: cleanRollNo,
          department: (body.department || 'Tezpur University').trim(),
          hostel: (body.hostel || "Kanchanjungha Men's Hostel").trim(),
          email_verified: true,
        })
        .select('*')
        .single();

      if (profErr || !savedProfile) {
        return res.status(500).json({ error: profErr?.message || 'Unable to create student profile.' });
      }

      const anonClient = getSupabaseAnonClient();
      const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
        email: emailCheck.normalizedEmail,
        password: body.password,
      });

      if (signInErr || !signInData?.session) {
        return res.status(500).json({
          error: signInErr?.message || 'Profile saved, but initial login session failed.',
        });
      }

      return res.status(201).json({
        ok: true,
        token: signInData.session.access_token,
        refreshToken: signInData.session.refresh_token,
        user: buildUserAccount(savedProfile as ProfileRow, null),
        message: `Welcome, ${cleanName}! Your @tezu.ac.in account is now active.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to complete registration.';
      return res.status(500).json({ error: msg });
    }
  });

  // Explicitly block legacy unverified registration route & public first-run admin setup
  app.post('/api/auth/admin-setup', (_req, res) => {
    return res.status(410).json({
      error:
        'Public first-run administrator setup has been permanently disabled for security. Super Administrator provisioning is controlled exclusively server-side.',
      code: 'ADMIN_SETUP_DISABLED',
    });
  });

  // Secure login through Supabase Auth + database-enforced role lookup
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      const validation = validateTezuEmail(email);
      if (!validation.valid) {
        return res.status(400).json({
          error: TEZU_EMAIL_ERROR_MESSAGE,
          code: 'INVALID_TEZU_DOMAIN',
        });
      }
      if (!password || typeof password !== 'string') {
        return res.status(400).json({ error: 'Password is required.' });
      }

      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);
      const ipLimit = await checkRateLimit(adminClient, `login_ip:${ip}`, 15, 10 * 60 * 1000);
      if (!ipLimit.allowed) {
        return res.status(429).json({
          error: `Too many login attempts. Please wait ${ipLimit.retryAfterSeconds}s and try again.`,
          code: 'RATE_LIMITED',
        });
      }

      const emailLimit = await checkRateLimit(
        adminClient,
        `login_email:${validation.normalizedEmail}`,
        8,
        10 * 60 * 1000
      );
      if (!emailLimit.allowed) {
        return res.status(429).json({
          error: `Account temporarily rate-limited due to repeated login attempts. Try again in ${emailLimit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
        });
      }

      const anonClient = getSupabaseAnonClient();
      const { data: authRes, error: signInErr } = await anonClient.auth.signInWithPassword({
        email: validation.normalizedEmail,
        password,
      });

      if (signInErr || !authRes?.session || !authRes.user) {
        return res.status(401).json({
          error: 'Invalid institutional email or password.',
        });
      }

      if (!authRes.user.email_confirmed_at) {
        return res.status(403).json({
          error: 'Your @tezu.ac.in email is not verified yet.',
          code: 'EMAIL_NOT_VERIFIED',
        });
      }

      const resolved = await loadAuthenticatedUserByToken(
        adminClient,
        authRes.session.access_token
      );
      if (!resolved.user) {
        return res.status(resolved.errorStatus || 403).json({
          error: resolved.errorMessage || 'Account registration is incomplete.',
          code: resolved.errorCode,
        });
      }

      return res.json({
        ok: true,
        token: authRes.session.access_token,
        refreshToken: authRes.session.refresh_token,
        user: resolved.user,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      return res.status(500).json({ error: msg });
    }
  });

  app.post('/api/auth/refresh', async (req, res) => {
    try {
      const { refreshToken } = req.body as { refreshToken?: string };
      if (!refreshToken || typeof refreshToken !== 'string') {
        return res.status(400).json({ error: 'Refresh token is required.' });
      }
      const anonClient = getSupabaseAnonClient();
      const { data, error } = await anonClient.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error || !data?.session) {
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }
      const adminClient = getSupabaseAdminClient();
      const resolved = await loadAuthenticatedUserByToken(
        adminClient,
        data.session.access_token
      );
      if (!resolved.user) {
        return res.status(401).json({ error: 'Account could not be verified.' });
      }
      return res.json({
        ok: true,
        token: data.session.access_token,
        refreshToken: data.session.refresh_token,
        user: resolved.user,
      });
    } catch {
      return res.status(401).json({ error: 'Unable to refresh session.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      try {
        const adminClient = getSupabaseAdminClient();
        await adminClient.auth.admin.signOut(token);
      } catch {
        // Best-effort server token revocation
      }
    }
    return res.json({ ok: true });
  });

  // Password Reset via Verified Institutional Email OTP
  app.post('/api/auth/password-reset/request', async (req, res) => {
    try {
      const { email } = req.body as { email?: string };
      const validation = validateTezuEmail(email);
      if (!validation.valid) {
        return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE, code: 'INVALID_TEZU_DOMAIN' });
      }

      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);
      const limit = await checkRateLimit(
        adminClient,
        `pw_reset_req:${ip}:${validation.normalizedEmail}`,
        3,
        15 * 60 * 1000
      );
      if (!limit.allowed) {
        return res.status(429).json({
          error: `Too many password reset requests. Try again in ${limit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
        });
      }

      const { data: profile } = await adminClient
        .from('student_profiles')
        .select('id, email_verified')
        .eq('email', validation.normalizedEmail)
        .maybeSingle();

      if (profile?.email_verified) {
        const anonClient = getSupabaseAnonClient();
        await anonClient.auth.resetPasswordForEmail(validation.normalizedEmail);
      }

      return res.json({
        ok: true,
        email: validation.normalizedEmail,
        message: `If a verified CampusFind account exists for ${validation.normalizedEmail}, a password recovery OTP has been emailed.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to process password reset request.';
      return res.status(500).json({ error: msg });
    }
  });

  app.post('/api/auth/password-reset/confirm', async (req, res) => {
    try {
      const { email, otp, newPassword } = req.body as {
        email?: string;
        otp?: string;
        newPassword?: string;
      };
      const validation = validateTezuEmail(email);
      if (!validation.valid) {
        return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE });
      }
      if (!otp || typeof otp !== 'string' || !/^\d{6,8}$/.test(otp.trim())) {
        return res.status(400).json({ error: 'Please enter the 6-digit recovery OTP sent to your email.' });
      }
      if (!newPassword || newPassword.length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      }

      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);
      const limit = await checkRateLimit(
        adminClient,
        `pw_reset_confirm:${ip}:${validation.normalizedEmail}`,
        5,
        15 * 60 * 1000
      );
      if (!limit.allowed) {
        return res.status(429).json({
          error: `Too many verification attempts. Try again in ${limit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
        });
      }

      const anonClient = getSupabaseAnonClient();
      const { data: verifyData, error: verifyErr } = await anonClient.auth.verifyOtp({
        email: validation.normalizedEmail,
        token: otp.trim(),
        type: 'recovery',
      });

      if (verifyErr || !verifyData?.user) {
        return res.status(400).json({
          error: verifyErr?.message || 'Invalid or expired recovery OTP.',
        });
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(
        verifyData.user.id,
        { password: newPassword }
      );
      if (updateErr) {
        return res.status(400).json({ error: updateErr.message || 'Unable to update password.' });
      }

      return res.json({
        ok: true,
        message: 'Your password has been updated securely. You may now sign in with your new password.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reset password.';
      return res.status(500).json({ error: msg });
    }
  });

  // Profile self-update (students may update display profile fields ONLY — NEVER role)
  app.patch('/api/profile', requireVerifiedTezuAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser!;
      const body = req.body as {
        name?: string;
        department?: string;
        hostel?: string;
        role?: unknown;
        isFounder?: unknown;
      };

      if (body.role !== undefined || body.isFounder !== undefined) {
        return res.status(403).json({
          error: 'Unauthorized: Account roles cannot be modified from student profile updates.',
          code: 'ROLE_ESCALATION_BLOCKED',
        });
      }

      const updates: Record<string, string> = {};
      if (typeof body.name === 'string' && body.name.trim().length >= 2) {
        updates.full_name = body.name.trim();
        updates.initials =
          updates.full_name
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('') || 'TU';
      }
      if (typeof body.department === 'string' && body.department.trim()) {
        updates.department = body.department.trim();
      }
      if (typeof body.hostel === 'string' && body.hostel.trim()) {
        updates.hostel = body.hostel.trim();
      }

      const adminClient = getSupabaseAdminClient();
      const { data: updated, error } = await adminClient
        .from('student_profiles')
        .update(updates)
        .eq('id', authUser.id)
        .select('*')
        .single();

      if (error || !updated) {
        return res.status(400).json({ error: error?.message || 'Unable to update profile.' });
      }

      const { data: adminRole } = await adminClient
        .from('admin_roles')
        .select('*')
        .eq('user_id', authUser.id)
        .maybeSingle();

      return res.json({
        ok: true,
        user: buildUserAccount(updated as ProfileRow, (adminRole as AdminRoleRow | null) || null),
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Profile update failed.' });
    }
  });

  // Change institutional email (strictly blocks founder admin & unverified domains)
  app.post(
    '/api/auth/change-email',
    requireVerifiedTezuAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const authUser = req.authUser!;
        if (authUser.role === 'super_admin' || authUser.email === FOUNDER_ADMIN_EMAIL) {
          return res.status(403).json({
            error: `Founder & Super Administrator (${FOUNDER_ADMIN_EMAIL}) institutional email cannot be changed.`,
          });
        }

        const { newEmail } = req.body as { newEmail?: string };
        const validation = validateTezuEmail(newEmail);
        if (!validation.valid) {
          return res.status(400).json({
            error: TEZU_EMAIL_ERROR_MESSAGE,
            code: 'INVALID_TEZU_DOMAIN',
          });
        }
        if (validation.normalizedEmail === FOUNDER_ADMIN_EMAIL) {
          return res.status(403).json({ error: 'Reserved founder email.' });
        }

        const adminClient = getSupabaseAdminClient();
        const { data: existing } = await adminClient
          .from('student_profiles')
          .select('id')
          .eq('email', validation.normalizedEmail)
          .neq('id', authUser.id)
          .maybeSingle();

        if (existing) {
          return res.status(409).json({
            error: 'Another CampusFind account already uses that @tezu.ac.in address.',
          });
        }

        const { error: updAuthErr } = await adminClient.auth.admin.updateUserById(authUser.id, {
          email: validation.normalizedEmail,
          email_confirm: false,
        });
        if (updAuthErr) {
          return res.status(400).json({ error: updAuthErr.message });
        }

        await adminClient
          .from('student_profiles')
          .update({ email: validation.normalizedEmail, email_verified: false })
          .eq('id', authUser.id);

        const anonClient = getSupabaseAnonClient();
        await anonClient.auth.signInWithOtp({
          email: validation.normalizedEmail,
          options: { shouldCreateUser: false },
        });

        return res.json({
          ok: true,
          email: validation.normalizedEmail,
          verificationRequired: true,
          message: `Verification OTP emailed to ${validation.normalizedEmail}. Access is paused until the new @tezu.ac.in address is verified.`,
        });
      } catch (err: unknown) {
        return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update email.' });
      }
    }
  );

  app.post('/api/auth/change-email/verify-otp', async (req, res) => {
    try {
      const { email, otp } = req.body as { email?: string; otp?: string };
      const validation = validateTezuEmail(email);
      if (!validation.valid) {
        return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE, code: 'INVALID_TEZU_DOMAIN' });
      }
      if (!otp || typeof otp !== 'string' || !/^\d{6,8}$/.test(otp.trim())) {
        return res.status(400).json({ error: 'Please enter the 6-digit verification OTP sent to your new @tezu.ac.in email.' });
      }

      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);
      const limit = await checkRateLimit(
        adminClient,
        `change_email_verify:${ip}:${validation.normalizedEmail}`,
        6,
        10 * 60 * 1000
      );
      if (!limit.allowed) {
        return res.status(429).json({
          error: `Too many verification attempts. Please wait ${limit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
        });
      }

      const anonClient = getSupabaseAnonClient();
      const { data: otpData, error: otpErr } = await anonClient.auth.verifyOtp({
        email: validation.normalizedEmail,
        token: otp.trim(),
        type: 'email',
      });

      if (otpErr || !otpData?.user || !otpData.session) {
        return res.status(400).json({
          error: otpErr?.message || 'Invalid or expired verification OTP.',
          code: 'OTP_VERIFICATION_FAILED',
        });
      }

      await adminClient
        .from('student_profiles')
        .update({ email: validation.normalizedEmail, email_verified: true })
        .eq('id', otpData.user.id);

      const resolved = await loadAuthenticatedUserByToken(adminClient, otpData.session.access_token);
      if (!resolved.user) {
        return res.status(403).json({ error: resolved.errorMessage || 'Unable to verify updated account.' });
      }

      return res.json({
        ok: true,
        token: otpData.session.access_token,
        refreshToken: otpData.session.refresh_token,
        user: resolved.user,
        message: `Institutional email (${validation.normalizedEmail}) verified and updated.`,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to verify email change.' });
    }
  });

  // ==========================================================================
  // Protected One-Time Founder Super Administrator Provisioning (Server-Only Secret + Email OTP)
  // ==========================================================================

  app.post('/api/internal/admin-provision/request-otp', async (req, res) => {
    try {
      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);
      const limit = await checkRateLimit(adminClient, `admin_prov_req:${ip}`, 3, 15 * 60 * 1000);
      if (!limit.allowed) {
        return res.status(429).json({
          error: `Provisioning rate limit exceeded. Wait ${limit.retryAfterSeconds}s.`,
        });
      }

      if (!verifyProvisionSecretHeader(req)) {
        return res.status(403).json({
          error: 'Unauthorized: Valid server-side ADMIN_PROVISION_SECRET is required.',
          code: 'PROVISION_SECRET_INVALID',
        });
      }

      const { email } = req.body as { email?: string };
      const validation = validateTezuEmail(email);
      if (!validation.valid || validation.normalizedEmail !== FOUNDER_ADMIN_EMAIL) {
        return res.status(403).json({
          error: `Provisioning is restricted exclusively to Founder & Super Administrator ${FOUNDER_ADMIN_NAME} (${FOUNDER_ADMIN_EMAIL}).`,
        });
      }

      const { data: lockRow } = await adminClient
        .from('admin_provisioning_state')
        .select('*')
        .eq('id', true)
        .single();

      if (lockRow?.provisioned) {
        return res.status(410).json({
          error: 'Founder Super Administrator provisioning has already been completed and permanently locked.',
          code: 'ALREADY_PROVISIONED',
        });
      }

      const anonClient = getSupabaseAnonClient();
      const { error: otpErr } = await anonClient.auth.signInWithOtp({
        email: FOUNDER_ADMIN_EMAIL,
        options: { shouldCreateUser: true },
      });

      if (otpErr) {
        return res.status(400).json({ error: otpErr.message });
      }

      await recordAdminAuditLog(
        adminClient,
        { email: FOUNDER_ADMIN_EMAIL },
        'FOUNDER_PROVISION_OTP_ISSUED',
        'admin_provisioning_state',
        'true',
        { ip }
      );

      return res.json({
        ok: true,
        email: FOUNDER_ADMIN_EMAIL,
        message: `One-time verification OTP sent to ${FOUNDER_ADMIN_EMAIL}.`,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Provisioning failed.' });
    }
  });

  app.post('/api/internal/admin-provision/complete', async (req, res) => {
    try {
      const adminClient = getSupabaseAdminClient();
      const ip = getClientIp(req);
      const limit = await checkRateLimit(adminClient, `admin_prov_complete:${ip}`, 3, 15 * 60 * 1000);
      if (!limit.allowed) {
        return res.status(429).json({
          error: `Provisioning rate limit exceeded. Wait ${limit.retryAfterSeconds}s.`,
        });
      }

      if (!verifyProvisionSecretHeader(req)) {
        return res.status(403).json({
          error: 'Unauthorized: Valid server-side ADMIN_PROVISION_SECRET is required.',
          code: 'PROVISION_SECRET_INVALID',
        });
      }

      const { email, otp, password } = req.body as {
        email?: string;
        otp?: string;
        password?: string;
      };

      const validation = validateTezuEmail(email);
      if (!validation.valid || validation.normalizedEmail !== FOUNDER_ADMIN_EMAIL) {
        return res.status(403).json({
          error: `Provisioning is restricted exclusively to ${FOUNDER_ADMIN_NAME} (${FOUNDER_ADMIN_EMAIL}).`,
        });
      }
      if (!otp || !/^\d{6,8}$/.test(otp.trim())) {
        return res.status(400).json({ error: 'Valid email verification OTP is required.' });
      }
      if (!password || password.length < 10) {
        return res.status(400).json({
          error: 'Founder Super Administrator password must be at least 10 characters long.',
        });
      }

      const { data: lockRow } = await adminClient
        .from('admin_provisioning_state')
        .select('*')
        .eq('id', true)
        .single();

      if (lockRow?.provisioned) {
        return res.status(410).json({
          error: 'Founder Super Administrator provisioning is already completed and permanently locked.',
          code: 'ALREADY_PROVISIONED',
        });
      }

      const anonClient = getSupabaseAnonClient();
      const { data: otpData, error: otpErr } = await anonClient.auth.verifyOtp({
        email: FOUNDER_ADMIN_EMAIL,
        token: otp.trim(),
        type: 'email',
      });

      if (otpErr || !otpData?.user || !otpData.user.email_confirmed_at) {
        return res.status(403).json({
          error: 'Email ownership verification for csbcs26a017@tezu.ac.in failed.',
        });
      }

      const founderId = otpData.user.id;
      await adminClient.auth.admin.updateUserById(founderId, {
        password,
        email_confirm: true,
        user_metadata: {
          full_name: FOUNDER_ADMIN_NAME,
          roll_no: 'FOUNDER-ADMIN',
        },
      });

      await adminClient.from('student_profiles').upsert({
        id: founderId,
        email: FOUNDER_ADMIN_EMAIL,
        full_name: FOUNDER_ADMIN_NAME,
        initials: 'BB',
        roll_no: 'CSBCS26A017',
        department: 'Computer Science & Engineering',
        hostel: 'Tezpur University Campus',
        email_verified: true,
      });

      await adminClient.from('admin_roles').upsert({
        user_id: founderId,
        email: FOUNDER_ADMIN_EMAIL,
        role: 'super_admin',
        is_founder: true,
        granted_by: founderId,
        permissions: [
          'manage_students',
          'manage_reports',
          'manage_matches',
          'manage_admins',
          'view_audit_logs',
        ],
      });

      const nowIso = new Date().toISOString();
      await adminClient
        .from('admin_provisioning_state')
        .update({
          provisioned: true,
          founder_user_id: founderId,
          provisioned_at: nowIso,
          locked_at: nowIso,
        })
        .eq('id', true)
        .eq('provisioned', false);

      await recordAdminAuditLog(
        adminClient,
        { id: founderId, email: FOUNDER_ADMIN_EMAIL },
        'FOUNDER_SUPER_ADMIN_PROVISIONED',
        'admin_roles',
        founderId,
        { founderName: FOUNDER_ADMIN_NAME, ip }
      );

      return res.json({
        ok: true,
        message: `Founder & Super Administrator ${FOUNDER_ADMIN_NAME} (${FOUNDER_ADMIN_EMAIL}) provisioned and provisioning lock engaged.`,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Provisioning failed.' });
    }
  });

  // ==========================================================================
  // Administrator Student Analytics, Delegation & Audit Routes (Server-Authorized)
  // ==========================================================================

  app.get('/api/admin/registered-students', requireAdminAuth, async (_req, res) => {
    try {
      const adminClient = getSupabaseAdminClient();
      const snapshot = await buildAdminStudentSnapshot(adminClient);
      return res.json(snapshot);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load student registrations.',
      });
    }
  });

  app.delete(
    '/api/admin/registered-students/:id',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const targetId = req.params.id;
        const actor = req.authUser!;
        const adminClient = getSupabaseAdminClient();

        const { data: targetAdmin } = await adminClient
          .from('admin_roles')
          .select('role, is_founder, email')
          .eq('user_id', targetId)
          .maybeSingle();

        if (targetAdmin?.is_founder || targetAdmin?.email === FOUNDER_ADMIN_EMAIL) {
          return res.status(403).json({
            error: 'Cannot remove the Founder & Super Administrator account.',
          });
        }

        const { data: targetProfile } = await adminClient
          .from('student_profiles')
          .select('email, roll_no')
          .eq('id', targetId)
          .maybeSingle();

        if (!targetProfile) {
          return res.status(404).json({ error: 'Student registration not found.' });
        }

        await adminClient.auth.admin.deleteUser(targetId);

        await recordAdminAuditLog(
          adminClient,
          { id: actor.id, email: actor.email },
          'DELETE_STUDENT_ACCOUNT',
          'student_profiles',
          targetId,
          { removedEmail: targetProfile.email, rollNo: targetProfile.roll_no }
        );

        const snapshot = await buildAdminStudentSnapshot(adminClient);
        return res.json({ ok: true, ...snapshot });
      } catch (err: unknown) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to delete student account.',
        });
      }
    }
  );

  // Only Founder & Super Administrator (Bhuban Bhandari) may authorize or revoke delegated admins
  app.get('/api/admin/admins', requireSuperAdminAuth, async (_req, res) => {
    try {
      const adminClient = getSupabaseAdminClient();
      const { data: rows, error } = await adminClient
        .from('admin_roles')
        .select('user_id, email, role, is_founder, permissions, provisioned_at')
        .order('provisioned_at', { ascending: true });

      if (error) return res.status(500).json({ error: error.message });
      return res.json({ admins: rows || [] });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load admin roles.' });
    }
  });

  app.post('/api/admin/admins', requireSuperAdminAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const { email } = req.body as { email?: string };
      const validation = validateTezuEmail(email);
      if (!validation.valid) {
        return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE });
      }
      if (validation.normalizedEmail === FOUNDER_ADMIN_EMAIL) {
        return res.status(400).json({ error: 'Founder Super Administrator already holds super_admin privilege.' });
      }

      const adminClient = getSupabaseAdminClient();
      const { data: targetProfile } = await adminClient
        .from('student_profiles')
        .select('id, email, email_verified, full_name')
        .eq('email', validation.normalizedEmail)
        .maybeSingle();

      if (!targetProfile || !targetProfile.email_verified) {
        return res.status(404).json({
          error:
            'Target account must already exist and have a verified @tezu.ac.in institutional email before administrator access can be granted.',
        });
      }

      const { error } = await adminClient.from('admin_roles').upsert({
        user_id: targetProfile.id,
        email: validation.normalizedEmail,
        role: 'admin',
        is_founder: false,
        granted_by: actor.id,
        permissions: ['manage_students', 'manage_reports', 'manage_matches', 'view_audit_logs'],
      });

      if (error) return res.status(400).json({ error: error.message });

      await recordAdminAuditLog(
        adminClient,
        { id: actor.id, email: actor.email },
        'GRANT_ADMIN_ROLE',
        'admin_roles',
        targetProfile.id,
        { targetEmail: validation.normalizedEmail, role: 'admin' }
      );

      return res.status(201).json({
        ok: true,
        message: `Administrator privileges granted to ${targetProfile.full_name} (${validation.normalizedEmail}).`,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to grant admin role.' });
    }
  });

  app.delete(
    '/api/admin/admins/:userId',
    requireSuperAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const actor = req.authUser!;
        const targetUserId = req.params.userId;
        if (targetUserId === actor.id) {
          return res.status(400).json({ error: 'Founder Super Administrator cannot revoke their own role.' });
        }

        const adminClient = getSupabaseAdminClient();
        const { data: existing } = await adminClient
          .from('admin_roles')
          .select('email, is_founder')
          .eq('user_id', targetUserId)
          .maybeSingle();

        if (!existing) {
          return res.status(404).json({ error: 'Administrator role entry not found.' });
        }
        if (existing.is_founder) {
          return res.status(403).json({ error: 'Founder Super Administrator role cannot be revoked.' });
        }

        await adminClient.from('admin_roles').delete().eq('user_id', targetUserId);

        await recordAdminAuditLog(
          adminClient,
          { id: actor.id, email: actor.email },
          'REVOKE_ADMIN_ROLE',
          'admin_roles',
          targetUserId,
          { targetEmail: existing.email }
        );

        return res.json({ ok: true });
      } catch (err: unknown) {
        return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to revoke admin role.' });
      }
    }
  );

  app.get('/api/admin/audit-logs', requireAdminAuth, async (_req, res) => {
    try {
      const adminClient = getSupabaseAdminClient();
      const { data: logs, error } = await adminClient
        .from('admin_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) return res.status(500).json({ error: error.message });
      return res.json({
        logs: (logs || []).map((row) => ({
          id: row.id,
          actorUserId: row.actor_user_id,
          actorEmail: row.actor_email,
          action: row.action,
          targetType: row.target_type,
          targetId: row.target_id,
          details: row.details || {},
          createdAt: row.created_at,
        })),
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load audit logs.' });
    }
  });
}

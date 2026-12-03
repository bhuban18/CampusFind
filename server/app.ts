import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  INITIAL_ADMIN_EMAIL,
  TEZU_EMAIL_ERROR_MESSAGE,
  validateTezuEmail,
} from '../src/utils/emailValidation.ts';

function resolveRootDir(): string {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    }
  } catch {
    // Fallback below when bundled as CommonJS (e.g., Netlify Functions)
  }
  if (typeof __dirname !== 'undefined') {
    return path.resolve(__dirname, '..');
  }
  return process.cwd();
}

const ROOT_DIR = resolveRootDir();
const IS_SERVERLESS = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
);

function resolveWritableDataPath(filename: string): string {
  if (IS_SERVERLESS) {
    return path.resolve(os.tmpdir(), filename);
  }
  const localPath = path.resolve(ROOT_DIR, filename);
  try {
    fs.accessSync(ROOT_DIR, fs.constants.W_OK);
    return localPath;
  } catch {
    return path.resolve(os.tmpdir(), filename);
  }
}

const DB_FILE_PATH = resolveWritableDataPath('.campusfind-db.json');
const AUTH_FILE_PATH = resolveWritableDataPath('.campusfind-auth.json');
const SECRET_FILE_PATH = resolveWritableDataPath('.campusfind-secret');

function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_FILE_PATH)) {
      const existing = fs.readFileSync(SECRET_FILE_PATH, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE_PATH, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

// ============================================================================
// Server-Side Institutional Auth Store & Crypto Helpers
// ============================================================================

export interface StoredUserRecord {
  id: string;
  name: string;
  initials: string;
  rollNo: string;
  department: string;
  hostel: string;
  email: string;
  emailVerified: boolean;
  pendingEmail?: string;
  role: 'student' | 'staff' | 'admin';
  stewardPoints: number;
  passwordHash?: string;
  verificationToken?: string;
  verificationExpiresAt?: number;
}

interface AuthStoreData {
  users: StoredUserRecord[];
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash?: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signSessionToken(user: StoredUserRecord): string {
  const payload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(
  token: string
): { sub: string; email: string; role: string; exp: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      sub: string;
      email: string;
      role: string;
      exp: number;
    };
    if (!parsed.sub || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const INITIAL_ADMIN_RECORD: StoredUserRecord = {
  id: 'user-admin',
  name: 'CampusFind Administrator',
  initials: 'AD',
  rollNo: 'TU-ADMIN-01',
  department: 'Dean of Students Welfare (DSW)',
  hostel: 'Administration Wing',
  email: INITIAL_ADMIN_EMAIL,
  emailVerified: true,
  role: 'admin',
  stewardPoints: 0,
};

export function loadAuthStore(): AuthStoreData {
  let store: AuthStoreData = { users: [] };
  if (fs.existsSync(AUTH_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(AUTH_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as AuthStoreData;
      if (parsed && Array.isArray(parsed.users)) {
        store = parsed;
      }
    } catch {
      store = { users: [] };
    }
  }

  let changed = false;

  // Purge any legacy demo accounts so no demo users exist
  const beforeLen = store.users.length;
  store.users = store.users.filter((u) => {
    const legacy = u as StoredUserRecord & { isDemoAccount?: boolean };
    if (legacy.isDemoAccount === true) return false;
    if (['user-ananya', 'user-saikia', 'user-pranjal'].includes(u.id)) return false;
    return validateTezuEmail(u.email).valid;
  });
  if (store.users.length !== beforeLen) {
    changed = true;
  }

  // Ensure the backend-initialized Administrator account exists
  const existingAdmin = store.users.find((u) => u.id === 'user-admin');
  if (!existingAdmin) {
    store.users.unshift({ ...INITIAL_ADMIN_RECORD });
    changed = true;
  } else {
    if (
      existingAdmin.email !== INITIAL_ADMIN_EMAIL ||
      existingAdmin.role !== 'admin' ||
      !existingAdmin.emailVerified
    ) {
      existingAdmin.email = INITIAL_ADMIN_EMAIL;
      existingAdmin.role = 'admin';
      existingAdmin.emailVerified = true;
      changed = true;
    }
  }

  // Enforce strict domain & role invariant: only csbcs26a017@tezu.ac.in may hold admin role
  for (const u of store.users) {
    if (u.id !== 'user-admin' && u.email !== INITIAL_ADMIN_EMAIL && u.role === 'admin') {
      u.role = 'student';
      changed = true;
    }
  }

  if (changed || !fs.existsSync(AUTH_FILE_PATH)) {
    saveAuthStore(store);
  }
  return store;
}

function saveAuthStore(store: AuthStoreData): void {
  fs.writeFileSync(AUTH_FILE_PATH, JSON.stringify(store, null, 2), 'utf-8');
}

function toPublicUser(u: StoredUserRecord) {
  return {
    id: u.id,
    name: u.name,
    initials: u.initials,
    rollNo: u.rollNo,
    department: u.department,
    hostel: u.hostel,
    email: u.email,
    emailVerified: u.emailVerified,
    pendingEmail: u.pendingEmail,
    role: u.role,
    stewardPoints: u.stewardPoints,
  };
}

function getAppOrigin(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

interface AuthenticatedRequest extends Request {
  authUser?: StoredUserRecord;
}

function requireVerifiedTezuAuth(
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
  const decoded = verifySessionToken(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }

  const store = loadAuthStore();
  const user = store.users.find((u) => u.id === decoded.sub);
  if (!user) {
    return res.status(401).json({ error: 'Account not found.' });
  }
  if (!validateTezuEmail(user.email).valid) {
    return res.status(403).json({ error: TEZU_EMAIL_ERROR_MESSAGE });
  }
  if (!user.emailVerified) {
    return res.status(403).json({
      error:
        'Your @tezu.ac.in email address is not verified yet. Please verify your email before accessing CampusFind.',
      code: 'EMAIL_NOT_VERIFIED',
    });
  }
  req.authUser = user;
  next();
}

function isAdminSetupRequired(store: AuthStoreData): boolean {
  const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  if (envAdminPass) return false;
  const admin = store.users.find((u) => u.id === 'user-admin' && u.email === INITIAL_ADMIN_EMAIL);
  return !admin?.passwordHash;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface CandidatePayload {
  id: string;
  refCode: string;
  type: 'lost' | 'found';
  title: string;
  category: string;
  location: string;
  subLocation: string;
  dateLabel: string;
  description: string;
  imageUrl?: string;
}

function computeMetadataMatches(newItem: CandidatePayload, candidates: CandidatePayload[]) {
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2)
    );

  const newTokens = tokenize(`${newItem.title} ${newItem.description} ${newItem.location}`);

  return candidates
    .map((cand) => {
      const candTokens = tokenize(`${cand.title} ${cand.description} ${cand.location}`);
      let overlap = 0;
      newTokens.forEach((t) => {
        if (candTokens.has(t)) overlap += 1;
      });
      const sameCategory = cand.category === newItem.category;
      const sameLocation =
        cand.location.toLowerCase().includes(newItem.location.toLowerCase()) ||
        newItem.location.toLowerCase().includes(cand.location.toLowerCase());

      let score = 38 + overlap * 11;
      if (sameCategory) score += 24;
      if (sameLocation) score += 14;
      score = Math.min(93, Math.max(25, score));

      return {
        candidateId: cand.id,
        overallScore: score,
        explanation: `Metadata match: ${sameCategory ? 'same category' : 'related category'}${
          sameLocation ? ', matching campus zone' : ''
        } with ${overlap} shared keyword traits.`,
        shapeScore: sameCategory ? 78 : 48,
        shapeReasoning: `Compared category (${cand.category}) and title attributes.`,
        spatiotemporalScore: sameLocation ? 85 : 55,
        spatiotemporalReasoning: `Reported at ${cand.location} vs ${newItem.location}.`,
        textureScore: Math.min(84, 45 + overlap * 10),
        textureReasoning: `Matched ${overlap} descriptive keyword(s) between reports.`,
      };
    })
    .filter((m) => m.overallScore >= 55)
    .sort((a, b) => b.overallScore - a.overallScore)
    .slice(0, 3);
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Ensure every /api/* response always carries JSON content type
  app.use('/api', (_req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  // ==========================================================================
  // Authentication & @tezu.ac.in Verification Routes
  // ==========================================================================

  app.get('/api/auth/status', (req: AuthenticatedRequest, res) => {
    const store = loadAuthStore();
    const adminSetupRequired = isAdminSetupRequired(store);
    const publicDirectory = store.users.map(toPublicUser);

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const decoded = verifySessionToken(authHeader.slice(7).trim());
      if (decoded) {
        const user = store.users.find((u) => u.id === decoded.sub);
        if (user && user.emailVerified && validateTezuEmail(user.email).valid) {
          return res.json({
            authenticated: true,
            user: toPublicUser(user),
            adminSetupRequired,
            users: publicDirectory,
          });
        }
      }
    }

    return res.json({
      authenticated: false,
      user: null,
      adminSetupRequired,
      users: publicDirectory,
    });
  });

  app.post('/api/auth/register', (req, res) => {
    const { name, rollNo, department, hostel, email, password } = req.body as {
      name?: string;
      rollNo?: string;
      department?: string;
      hostel?: string;
      email?: string;
      password?: string;
    };

    const validation = validateTezuEmail(email);
    if (!validation.valid) {
      return res.status(400).json({
        error: TEZU_EMAIL_ERROR_MESSAGE,
        code: 'INVALID_TEZU_DOMAIN',
      });
    }

    const normalizedEmail = validation.normalizedEmail;
    if (normalizedEmail === INITIAL_ADMIN_EMAIL) {
      return res.status(403).json({
        error:
          'This email address is reserved for the securely initialized CampusFind Administrator account and cannot be registered through student registration.',
        code: 'ADMIN_EMAIL_RESERVED',
      });
    }

    if (!name || !name.trim() || !rollNo || !rollNo.trim()) {
      return res.status(400).json({ error: 'Full name and University Roll No. are required.' });
    }
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const store = loadAuthStore();
    const existing = store.users.find((u) => u.email === normalizedEmail);
    if (existing && existing.emailVerified) {
      return res.status(409).json({
        error: 'An activated account already exists for this @tezu.ac.in email address. Please sign in.',
      });
    }

    const cleanName = name.trim();
    const parts = cleanName.split(/\s+/);
    const initials =
      parts
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'TU';

    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationExpiresAt = Date.now() + 24 * 60 * 60 * 1000;

    if (existing && !existing.emailVerified) {
      existing.name = cleanName;
      existing.initials = initials;
      existing.rollNo = rollNo.trim().toUpperCase();
      existing.department = (department || 'Tezpur University').trim();
      existing.hostel = (hostel || 'Campus Hostel').trim();
      existing.role = 'student';
      existing.passwordHash = hashPassword(password);
      existing.verificationToken = verificationToken;
      existing.verificationExpiresAt = verificationExpiresAt;
    } else {
      const newRecord: StoredUserRecord = {
        id: `user-${crypto.randomUUID()}`,
        name: cleanName,
        initials,
        rollNo: rollNo.trim().toUpperCase(),
        department: (department || 'Tezpur University').trim(),
        hostel: (hostel || 'Campus Hostel').trim(),
        email: normalizedEmail,
        emailVerified: false, // Activated ONLY after email verification
        role: 'student', // Ordinary registrations strictly receive Student role
        stewardPoints: 0,
        passwordHash: hashPassword(password),
        verificationToken,
        verificationExpiresAt,
      };
      store.users.push(newRecord);
    }

    saveAuthStore(store);

    const previewVerificationLink = `${getAppOrigin(req)}/?verifyToken=${verificationToken}`;
    console.log(`[CampusFind Auth] Verification link issued for ${normalizedEmail}`);

    return res.status(201).json({
      ok: true,
      verificationRequired: true,
      email: normalizedEmail,
      previewVerificationLink,
      message: `Verification link generated for ${normalizedEmail}. Your account will activate only after verifying this email.`,
    });
  });

  app.post('/api/auth/verify-email', (req, res) => {
    const { token } = req.body as { token?: string };
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'Verification token is required.' });
    }

    const store = loadAuthStore();
    const user = store.users.find((u) => u.verificationToken === token.trim());
    if (!user) {
      return res.status(400).json({ error: 'Invalid or already used email verification link.' });
    }
    if (!user.verificationExpiresAt || Date.now() > user.verificationExpiresAt) {
      return res.status(400).json({
        error: 'Verification link has expired. Please request a new one.',
      });
    }

    if (user.pendingEmail) {
      const check = validateTezuEmail(user.pendingEmail);
      if (!check.valid) {
        return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE });
      }
      user.email = check.normalizedEmail;
      user.pendingEmail = undefined;
    }

    if (!validateTezuEmail(user.email).valid) {
      return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE });
    }

    user.emailVerified = true;
    user.verificationToken = undefined;
    user.verificationExpiresAt = undefined;
    saveAuthStore(store);

    const sessionToken = signSessionToken(user);
    return res.json({
      ok: true,
      token: sessionToken,
      user: toPublicUser(user),
      users: store.users.map(toPublicUser),
      message: `Institutional email ${user.email} verified! Your CampusFind account is now active.`,
    });
  });

  app.post('/api/auth/resend-verification', (req, res) => {
    const { email } = req.body as { email?: string };
    const validation = validateTezuEmail(email);
    if (!validation.valid) {
      return res.status(400).json({ error: TEZU_EMAIL_ERROR_MESSAGE });
    }

    const store = loadAuthStore();
    const user = store.users.find((u) => u.email === validation.normalizedEmail);
    if (!user) {
      return res.status(404).json({ error: 'No registration found for that @tezu.ac.in address.' });
    }
    if (user.emailVerified) {
      return res.status(400).json({ error: 'This @tezu.ac.in account is already verified.' });
    }

    const verificationToken = crypto.randomBytes(32).toString('hex');
    user.verificationToken = verificationToken;
    user.verificationExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
    saveAuthStore(store);

    const previewVerificationLink = `${getAppOrigin(req)}/?verifyToken=${verificationToken}`;
    return res.json({
      ok: true,
      email: user.email,
      previewVerificationLink,
      message: `A new verification link was issued for ${user.email}.`,
    });
  });

  app.post('/api/auth/admin-setup', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const validation = validateTezuEmail(email);
    if (!validation.valid || validation.normalizedEmail !== INITIAL_ADMIN_EMAIL) {
      return res.status(403).json({
        error: `Only the designated administrator account (${INITIAL_ADMIN_EMAIL}) can complete initial administrator setup.`,
      });
    }

    if (!password || password.length < 8) {
      return res.status(400).json({
        error: 'Administrator password must be at least 8 characters.',
      });
    }

    const store = loadAuthStore();
    if (!isAdminSetupRequired(store)) {
      return res.status(409).json({
        error: 'Administrator password is already initialized. Please sign in normally.',
      });
    }

    const admin = store.users.find(
      (u) => u.id === 'user-admin' && u.email === INITIAL_ADMIN_EMAIL
    );
    if (!admin) {
      return res.status(500).json({ error: 'Administrator seed record missing.' });
    }

    admin.passwordHash = hashPassword(password);
    admin.role = 'admin';
    admin.emailVerified = true;
    saveAuthStore(store);

    const sessionToken = signSessionToken(admin);
    return res.json({
      ok: true,
      token: sessionToken,
      user: toPublicUser(admin),
      users: store.users.map(toPublicUser),
      message: `Administrator account (${INITIAL_ADMIN_EMAIL}) initialized securely.`,
    });
  });

  app.post('/api/auth/login', (req, res) => {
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

    const store = loadAuthStore();
    const user = store.users.find((u) => u.email === validation.normalizedEmail);
    if (!user) {
      return res.status(401).json({ error: 'Invalid institutional email or password.' });
    }

    if (!user.emailVerified) {
      return res.status(403).json({
        error:
          'Your account is pending verification. Please verify your @tezu.ac.in email address before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    if (user.email === INITIAL_ADMIN_EMAIL) {
      const envPass = process.env.ADMIN_INITIAL_PASSWORD?.trim();
      if (envPass) {
        if (password !== envPass) {
          return res.status(401).json({ error: 'Invalid administrator credentials.' });
        }
      } else if (!user.passwordHash) {
        return res.status(428).json({
          error: 'Administrator password has not been initialized yet. Complete first-run setup.',
          code: 'ADMIN_SETUP_REQUIRED',
        });
      } else if (!verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ error: 'Invalid administrator credentials.' });
      }
    } else {
      if (!user.passwordHash || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ error: 'Invalid institutional email or password.' });
      }
    }

    const sessionToken = signSessionToken(user);
    return res.json({
      ok: true,
      token: sessionToken,
      user: toPublicUser(user),
      users: store.users.map(toPublicUser),
    });
  });

  app.post(
    '/api/auth/change-email',
    requireVerifiedTezuAuth,
    (req: AuthenticatedRequest, res) => {
      const authUser = req.authUser!;
      if (authUser.role === 'admin' && authUser.email === INITIAL_ADMIN_EMAIL) {
        return res.status(403).json({
          error: 'The backend-initialized Administrator email address cannot be modified.',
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

      const normalized = validation.normalizedEmail;
      if (normalized === INITIAL_ADMIN_EMAIL) {
        return res.status(403).json({
          error: 'That email address is reserved for the administrator.',
        });
      }

      const store = loadAuthStore();
      const conflict = store.users.find((u) => u.email === normalized && u.id !== authUser.id);
      if (conflict) {
        return res.status(409).json({
          error: 'Another account already uses that @tezu.ac.in email.',
        });
      }

      const target = store.users.find((u) => u.id === authUser.id);
      if (!target) {
        return res.status(404).json({ error: 'Account not found.' });
      }

      const verificationToken = crypto.randomBytes(32).toString('hex');
      target.email = normalized;
      target.emailVerified = false;
      target.pendingEmail = undefined;
      target.verificationToken = verificationToken;
      target.verificationExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
      saveAuthStore(store);

      const previewVerificationLink = `${getAppOrigin(req)}/?verifyToken=${verificationToken}`;
      return res.json({
        ok: true,
        verificationRequired: true,
        user: toPublicUser(target),
        previewVerificationLink,
        message: `Email updated to ${normalized}. Access requires verifying this new @tezu.ac.in email address.`,
      });
    }
  );

  // ==========================================================================
  // Gemini AI & Campus Data Persistence Routes
  // ==========================================================================

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'CampusFind Tezpur University Portal',
      geminiConfigured: Boolean(getAiClient()),
    });
  });

  app.get('/api/state', (_req, res) => {
    try {
      const store = loadAuthStore();
      if (!fs.existsSync(DB_FILE_PATH)) {
        return res.json({ exists: false, users: store.users.map(toPublicUser) });
      }
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      return res.json({
        exists: true,
        data: {
          items: Array.isArray(parsed.items) ? parsed.items : [],
          matches: Array.isArray(parsed.matches) ? parsed.matches : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          contactRequests: Array.isArray(parsed.contactRequests) ? parsed.contactRequests : [],
          users: store.users.map(toPublicUser),
        },
      });
    } catch (err: unknown) {
      console.error('Failed to read server state:', err);
      return res.status(500).json({ error: 'Unable to load server state.' });
    }
  });

  app.put('/api/state', (req, res) => {
    try {
      const payload = req.body;
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ error: 'Invalid state payload.' });
      }
      const sanitizedState = {
        items: Array.isArray(payload.items) ? payload.items : [],
        matches: Array.isArray(payload.matches) ? payload.matches : [],
        notifications: Array.isArray(payload.notifications) ? payload.notifications : [],
        contactRequests: Array.isArray(payload.contactRequests) ? payload.contactRequests : [],
      };
      fs.writeFileSync(DB_FILE_PATH, JSON.stringify(sanitizedState, null, 2), 'utf-8');
      return res.json({ ok: true });
    } catch (err: unknown) {
      console.error('Failed to persist server state:', err);
      return res.status(500).json({ error: 'Unable to save server state.' });
    }
  });

  app.post('/api/analyze-item', async (req, res) => {
    try {
      const { imageBase64, mimeType, fileName } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        fileName?: string;
      };

      if (!imageBase64 || !mimeType) {
        return res.status(400).json({ error: 'Missing imageBase64 or mimeType.' });
      }

      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini API key is not configured on the server. Using manual entry mode.',
          code: 'NO_API_KEY',
        });
      }

      const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text: `You are an AI vision assistant for CampusFind at Tezpur University. Analyze this photograph of a lost or found campus item (filename: ${fileName || 'upload.jpg'}) and extract concise structured metadata for an official lost-and-found report.`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedTitle: { type: Type.STRING },
              category: { type: Type.STRING },
              categoryLabel: { type: Type.STRING },
              description: { type: Type.STRING },
              clarityLabel: { type: Type.STRING },
            },
            required: ['suggestedTitle', 'category', 'categoryLabel', 'description', 'clarityLabel'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({ ...parsed, mode: 'gemini-ai' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to analyze item photograph.';
      console.error('Gemini analyze-item error:', message);
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/match-report', async (req, res) => {
    try {
      const { newItem, candidates } = req.body as {
        newItem?: CandidatePayload;
        candidates?: CandidatePayload[];
      };

      if (!newItem || !Array.isArray(candidates)) {
        return res.status(400).json({ error: 'newItem and candidates array are required.' });
      }

      if (candidates.length === 0) {
        return res.json({ mode: getAiClient() ? 'gemini-ai' : 'demo-metadata', matches: [] });
      }

      const ai = getAiClient();
      if (!ai) {
        return res.json({
          mode: 'demo-metadata',
          notice: 'GEMINI_API_KEY is not configured; using metadata matching.',
          matches: computeMetadataMatches(newItem, candidates),
        });
      }

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (newItem.imageUrl && newItem.imageUrl.startsWith('data:image/')) {
        const [header, data] = newItem.imageUrl.split(',');
        const mimeType = header.match(/data:(image\/[a-zA-Z0-9+.-]+);/)?.[1] || 'image/jpeg';
        if (data) {
          parts.push({ inlineData: { mimeType, data } });
        }
      }

      const candidateSummary = candidates
        .slice(0, 12)
        .map(
          (c) =>
            `- ID: ${c.id} | Title: ${c.title} | Category: ${c.category} | Location: ${c.location} (${c.subLocation}) | Date: ${c.dateLabel} | Description: ${c.description}`
        )
        .join('\n');

      parts.push({
        text: `You are the CampusFind AI matching agent for Tezpur University.
Compare this newly submitted ${newItem.type.toUpperCase()} item against the existing opposite-type campus reports below. Consider visual traits (from the attached image if present), item shape, color, visible identifying features, category, description, location, and date.

NEW ${newItem.type.toUpperCase()} ITEM:
- ID: ${newItem.id}
- Title: ${newItem.title}
- Category: ${newItem.category}
- Location: ${newItem.location} (${newItem.subLocation})
- Date: ${newItem.dateLabel}
- Description: ${newItem.description}

CANDIDATE ${newItem.type === 'lost' ? 'FOUND' : 'LOST'} ITEMS:
${candidateSummary}

Return ONLY plausible potential matches (confidence >= 60). Do not invent matches if none are plausible.`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                candidateId: { type: Type.STRING },
                overallScore: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                shapeScore: { type: Type.INTEGER },
                shapeReasoning: { type: Type.STRING },
                spatiotemporalScore: { type: Type.INTEGER },
                spatiotemporalReasoning: { type: Type.STRING },
                textureScore: { type: Type.INTEGER },
                textureReasoning: { type: Type.STRING },
              },
              required: [
                'candidateId',
                'overallScore',
                'explanation',
                'shapeScore',
                'shapeReasoning',
                'spatiotemporalScore',
                'spatiotemporalReasoning',
                'textureScore',
                'textureReasoning',
              ],
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '[]').trim());
      return res.json({ mode: 'gemini-ai', matches: Array.isArray(parsed) ? parsed : [] });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to run Gemini match evaluation.';
      console.error('Gemini match-report error:', message);
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/evaluate-match', async (req, res) => {
    try {
      const { lostItem, foundItem } = req.body as {
        lostItem?: {
          title: string;
          category: string;
          location: string;
          dateLabel: string;
          description: string;
        };
        foundItem?: {
          title: string;
          category: string;
          location: string;
          dateLabel: string;
          description: string;
        };
      };

      if (!lostItem || !foundItem) {
        return res.status(400).json({ error: 'Both lostItem and foundItem details are required.' });
      }

      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'NO_API_KEY',
        });
      }

      const prompt = `Evaluate whether these two Tezpur University campus lost-and-found reports refer to the same physical item.

LOST ITEM REPORT:
- Title: ${lostItem.title}
- Category: ${lostItem.category}
- Location: ${lostItem.location}
- Time: ${lostItem.dateLabel}
- Details: ${lostItem.description}

FOUND ITEM REPORT:
- Title: ${foundItem.title}
- Category: ${foundItem.category}
- Location: ${foundItem.location}
- Time: ${foundItem.dateLabel}
- Details: ${foundItem.description}

Return realistic confidence percentages (0-100) and clear reasoning for Visual Shape & Chassis Geometry, Spatiotemporal Correlation, and Color & Texture Alignment. Note: You are only suggesting a potential match for the finder to verify.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallScore: { type: Type.INTEGER },
              badgeText: { type: Type.STRING },
              shapeScore: { type: Type.INTEGER },
              shapeReasoning: { type: Type.STRING },
              spatiotemporalScore: { type: Type.INTEGER },
              spatiotemporalReasoning: { type: Type.STRING },
              textureScore: { type: Type.INTEGER },
              textureReasoning: { type: Type.STRING },
            },
            required: [
              'overallScore',
              'badgeText',
              'shapeScore',
              'shapeReasoning',
              'spatiotemporalScore',
              'spatiotemporalReasoning',
              'textureScore',
              'textureReasoning',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({ ...parsed, mode: 'gemini-ai' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to evaluate potential match.';
      console.error('Gemini evaluate-match error:', message);
      return res.status(500).json({ error: message });
    }
  });

  // Never let unknown /api/* requests fall through to HTML
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
      code: 'API_ROUTE_NOT_FOUND',
    });
  });

  // Always return JSON errors instead of Express HTML error pages
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API Error:', err);
    if (res.headersSent) return;
    res.status(500).json({
      error: 'An unexpected server error occurred. Please try again.',
    });
  });

  return app;
}

import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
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
  registeredAt?: string;
  passwordHash?: string;
  verificationToken?: string;
  verificationExpiresAt?: number;
}

interface AuthStoreData {
  users: StoredUserRecord[];
}

const BOT_OR_DEMO_LOCALPART_REGEX =
  /^(demo|bot|testbot|spambot|fake|dummy|noreply|crawler|scraper|test\.student|autobot)([._-]?\d*)?$/i;
const BOT_OR_DEMO_NAME_REGEX = /^(test user|demo user|bot user|bot|demo|fake user)$/i;

const usedChallengeNonces = new Map<string, number>();
const registerRateLimitByIp = new Map<string, number[]>();

function isBotOrDemoRecord(u: StoredUserRecord & { isDemoAccount?: boolean; isBot?: boolean }): boolean {
  if (u.id === 'user-admin' && u.email === INITIAL_ADMIN_EMAIL) return false;
  if (u.isDemoAccount === true || u.isBot === true) return true;
  if (['user-ananya', 'user-saikia', 'user-pranjal', 'user-borgohain', 'user-kalita'].includes(u.id)) {
    return true;
  }
  const localPart = (u.email || '').split('@')[0] || '';
  if (BOT_OR_DEMO_LOCALPART_REGEX.test(localPart)) return true;
  if (BOT_OR_DEMO_NAME_REGEX.test((u.name || '').trim())) return true;
  if (!u.emailVerified && u.verificationExpiresAt && Date.now() > u.verificationExpiresAt) {
    return true;
  }
  return false;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function createRegistrationChallenge(): { challengeToken: string; question: string } {
  const a = crypto.randomInt(2, 10);
  const b = crypto.randomInt(2, 10);
  const answer = String(a + b);
  const nonce = crypto.randomBytes(12).toString('hex');
  const iat = Date.now();
  const payload = {
    ans: answer,
    nonce,
    iat,
    exp: iat + 15 * 60 * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return {
    challengeToken: `${payloadB64}.${sig}`,
    question: `What is ${a} + ${b}?`,
  };
}

function verifyRegistrationChallenge(
  token: string,
  answer: string
): { ok: boolean; error?: string } {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) {
      return { ok: false, error: 'Invalid human verification challenge. Please refresh and try again.' };
    }
    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { ok: false, error: 'Human verification check failed. Please refresh and try again.' };
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      ans: string;
      nonce: string;
      iat: number;
      exp: number;
    };
    const now = Date.now();
    if (!parsed.exp || now > parsed.exp) {
      return { ok: false, error: 'Verification challenge expired. Please try again.' };
    }
    if (usedChallengeNonces.has(parsed.nonce)) {
      return { ok: false, error: 'Verification challenge already used. Please refresh and try again.' };
    }
    if (parsed.iat && now - parsed.iat < 800) {
      return {
        ok: false,
        error: 'Automated submission detected. Please complete the form and human verification.',
      };
    }
    if (answer.trim() !== parsed.ans) {
      return { ok: false, error: 'Incorrect human verification answer. Please try again.' };
    }
    // Prune expired nonces and mark current nonce used
    for (const [k, expTime] of usedChallengeNonces.entries()) {
      if (now > expTime) usedChallengeNonces.delete(k);
    }
    usedChallengeNonces.set(parsed.nonce, parsed.exp);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Invalid human verification check. Please try again.' };
  }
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

  // Purge all bot, demo, expired, or non-@tezu.ac.in accounts so only legitimate registrations exist
  const beforeLen = store.users.length;
  store.users = store.users.filter((u) => {
    if (isBotOrDemoRecord(u)) return false;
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
    registeredAt: u.registeredAt,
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

function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  requireVerifiedTezuAuth(req, res, () => {
    if (
      !req.authUser ||
      req.authUser.role !== 'admin' ||
      req.authUser.email !== INITIAL_ADMIN_EMAIL
    ) {
      return res.status(403).json({
        error:
          'Restricted: Only the CampusFind Administrator may access registered student records.',
        code: 'ADMIN_ONLY',
      });
    }
    next();
  });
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
  dateISO?: string;
  dateLabel: string;
  reportedDate?: string;
  description: string;
  imageUrl?: string;
  status?: string;
  reporterId?: string;
  reporterName?: string;
  reporterMeta?: string;
  confidentialProof?: string;
  handoverPref?: 'security_desk' | 'library_counter' | 'direct_supervised';
  matchId?: string;
  matchScore?: number;
  views?: number;
  isDemoSample?: boolean;
}

interface StoredMatchDiagnostic {
  id: string;
  title: string;
  icon: string;
  score: number;
  scoreLabel: string;
  reasoning: string;
}

interface StoredMatchPair {
  id: string;
  sessionId: string;
  lostItemId: string;
  foundItemId: string;
  finderUserId: string;
  ownerUserId: string;
  overallScore: number;
  scoreSummary: string;
  explanation: string;
  headline: string;
  subtitleLocation: string;
  modelVersion: string;
  aiMode: 'gemini-ai';
  diagnostics: StoredMatchDiagnostic[];
  status: 'pending' | 'accepted' | 'rejected' | 'contacted' | 'returned';
  createdAt: string;
}

interface StoredNotification {
  id: string;
  recipientUserId: string;
  matchId: string;
  lostItemId: string;
  foundItemId: string;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}

interface StoredContactRequest {
  id: string;
  matchId: string;
  lostItemId: string;
  foundItemId: string;
  finderUserId: string;
  finderName: string;
  ownerUserId: string;
  ownerName: string;
  meetingLocation: string;
  status: 'Sent' | 'Acknowledged' | 'Returned';
  createdAt: string;
  messages: {
    id: string;
    senderId: string;
    senderName: string;
    text: string;
    time: string;
  }[];
}

interface CampusDbState {
  items: CandidatePayload[];
  matches: StoredMatchPair[];
  notifications: StoredNotification[];
  contactRequests: StoredContactRequest[];
}

const LEGACY_DEMO_ITEM_IDS = new Set([
  'lost-casio-1',
  'lost-backpack-2',
  'lost-notebook-3',
  'lost-umbrella-4',
  'lost-usb-5',
  'found-casio-1',
  'found-bluebottle-2',
  'found-keys-3',
  'found-folder-4',
  'found-id-5',
  'ret-clicker-1',
]);

const LEGACY_DEMO_MATCH_IDS = new Set(['TU-8841', 'TU-8843', 'TU-8801']);
const LEGACY_DEMO_NOTIF_IDS = new Set(['notif-1', 'notif-2']);
const LEGACY_DEMO_REQUEST_IDS = new Set(['req-demo-1']);

function sanitizeDbState(raw: Partial<CampusDbState> | null | undefined): CampusDbState {
  const rawItems = Array.isArray(raw?.items) ? raw.items : [];
  const items = rawItems
    .filter(
      (item): item is CandidatePayload =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        item.isDemoSample !== true &&
        !LEGACY_DEMO_ITEM_IDS.has(item.id)
    )
    .map((item) => {
      const { isDemoSample: _ignored, ...clean } = item;
      return clean;
    });

  const validItemIds = new Set(items.map((i) => i.id));

  const rawMatches = Array.isArray(raw?.matches) ? raw.matches : [];
  const matches = rawMatches
    .filter(
      (m): m is StoredMatchPair =>
        Boolean(m) &&
        typeof m.id === 'string' &&
        !LEGACY_DEMO_MATCH_IDS.has(m.id) &&
        validItemIds.has(m.lostItemId) &&
        validItemIds.has(m.foundItemId)
    )
    .map((m) => ({
      ...m,
      aiMode: 'gemini-ai' as const,
    }));

  const validMatchIds = new Set(matches.map((m) => m.id));

  const rawNotifications = Array.isArray(raw?.notifications) ? raw.notifications : [];
  const notifications = rawNotifications.filter(
    (n): n is StoredNotification =>
      Boolean(n) &&
      typeof n.id === 'string' &&
      !LEGACY_DEMO_NOTIF_IDS.has(n.id) &&
      validMatchIds.has(n.matchId)
  );

  const rawContactRequests = Array.isArray(raw?.contactRequests) ? raw.contactRequests : [];
  const contactRequests = rawContactRequests.filter(
    (r): r is StoredContactRequest =>
      Boolean(r) &&
      typeof r.id === 'string' &&
      !LEGACY_DEMO_REQUEST_IDS.has(r.id) &&
      validItemIds.has(r.lostItemId) &&
      validItemIds.has(r.foundItemId)
  );

  return { items, matches, notifications, contactRequests };
}

function loadDbState(): CampusDbState {
  try {
    if (!fs.existsSync(DB_FILE_PATH)) {
      return { items: [], matches: [], notifications: [], contactRequests: [] };
    }
    const raw = fs.readFileSync(DB_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CampusDbState>;
    return sanitizeDbState(parsed);
  } catch (err: unknown) {
    console.error('[CampusFind][DB] Failed to load database state:', err);
    return { items: [], matches: [], notifications: [], contactRequests: [] };
  }
}

function saveDbState(state: CampusDbState): CampusDbState {
  const sanitized = sanitizeDbState(state);
  fs.writeFileSync(DB_FILE_PATH, JSON.stringify(sanitized, null, 2), 'utf-8');
  return sanitized;
}

interface DecodedImagePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
  byteLength: number;
  sha256: string;
}

function resolveItemImagePart(imageUrl?: string): DecodedImagePart | null {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  const trimmed = imageUrl.trim();

  if (trimmed.startsWith('data:image/')) {
    const match = trimmed.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s);
    if (!match) return null;
    const mimeType = match[1].toLowerCase();
    const cleanBase64 = match[2].replace(/\s+/g, '');
    if (!cleanBase64) return null;
    const buf = Buffer.from(cleanBase64, 'base64');
    if (buf.length === 0) return null;
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return {
      inlineData: { mimeType, data: cleanBase64 },
      byteLength: buf.length,
      sha256,
    };
  }

  if (trimmed.startsWith('/src/assets/')) {
    const assetsRoot = path.resolve(ROOT_DIR, 'src', 'assets');
    const resolved = path.resolve(ROOT_DIR, trimmed.slice(1));
    if (!resolved.startsWith(assetsRoot + path.sep) || !fs.existsSync(resolved)) {
      return null;
    }
    const buf = fs.readFileSync(resolved);
    if (buf.length === 0) return null;
    const ext = path.extname(resolved).toLowerCase();
    const mimeType =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return {
      inlineData: { mimeType, data: buf.toString('base64') },
      byteLength: buf.length,
      sha256,
    };
  }

  return null;
}

interface GeminiPairEvaluation {
  candidateId: string;
  isPotentialMatch: boolean;
  overallScore: number;
  explanation: string;
  shapeScore: number;
  shapeReasoning: string;
  spatiotemporalScore: number;
  spatiotemporalReasoning: string;
  textureScore: number;
  textureReasoning: string;
}

function parseGeminiJson<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  return JSON.parse(cleaned) as T;
}

async function evaluateImagePairWithGemini(
  ai: GoogleGenAI,
  newItem: CandidatePayload,
  newImg: DecodedImagePart | null,
  candidate: CandidatePayload,
  candImg: DecodedImagePart | null
): Promise<GeminiPairEvaluation> {
  const exactByteMatch = Boolean(newImg && candImg && newImg.sha256 === candImg.sha256);

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (newImg) {
    parts.push({
      text: `IMAGE A — NEWLY SUBMITTED ${newItem.type.toUpperCase()} ITEM (ID: ${newItem.id}):`,
    });
    parts.push({ inlineData: newImg.inlineData });
  } else {
    parts.push({
      text: `IMAGE A — NEWLY SUBMITTED ${newItem.type.toUpperCase()} ITEM (ID: ${newItem.id}): No image attached.`,
    });
  }

  if (candImg) {
    parts.push({
      text: `IMAGE B — EXISTING CANDIDATE ${candidate.type.toUpperCase()} ITEM (ID: ${candidate.id}):`,
    });
    parts.push({ inlineData: candImg.inlineData });
  } else {
    parts.push({
      text: `IMAGE B — EXISTING CANDIDATE ${candidate.type.toUpperCase()} ITEM (ID: ${candidate.id}): No image attached.`,
    });
  }

  parts.push({
    text: `You are the CampusFind AI visual matching agent for Tezpur University.
Your task is to determine whether the newly reported ${newItem.type.toUpperCase()} item (IMAGE A) and the existing candidate ${candidate.type.toUpperCase()} item (IMAGE B) could be the SAME physical item.

CRITICAL VISUAL MATCHING RULES:
1. Prioritize comparing the visual appearance of IMAGE A and IMAGE B directly: object type, silhouette/shape, brand/model cues, colors, surface finish, ports/buttons/hinges, stickers, scratches, straps, or distinctive details.
2. Recognize when IMAGE A and IMAGE B are the EXACT SAME photograph (CRYPTOGRAPHIC_IMAGE_HASH_MATCH: ${
      exactByteMatch ? 'YES' : 'NO'
    }) -> this is a very strong visual match (set isPotentialMatch: true and overallScore between 92 and 99 unless descriptions unmistakably contradict it).
3. Recognize when IMAGE A and IMAGE B show the SAME physical item photographed from different angles, lighting, or backgrounds -> set isPotentialMatch: true and overallScore between 65 and 92.
4. Do NOT fail a visual match solely because the two students chose different categories (e.g. Electronics vs Accessories), slightly different titles/wording, or different campus locations.
5. Reject mismatches: if IMAGE A and IMAGE B clearly show completely different object types (e.g., a laptop vs. a water bottle, keys vs. a backpack) or clearly incompatible items, set isPotentialMatch: false and overallScore below 35.
6. You ONLY suggest potential matches for the finder to review. Never state ownership is confirmed.

NEW ${newItem.type.toUpperCase()} ITEM DETAILS:
- ID: ${newItem.id}
- Title: ${newItem.title}
- Category: ${newItem.category}
- Location: ${newItem.location} (${newItem.subLocation})
- Date: ${newItem.dateLabel}
- Description: ${newItem.description}

CANDIDATE ${candidate.type.toUpperCase()} ITEM DETAILS:
- ID: ${candidate.id}
- Title: ${candidate.title}
- Category: ${candidate.category}
- Location: ${candidate.location} (${candidate.subLocation})
- Date: ${candidate.dateLabel}
- Description: ${candidate.description}`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isPotentialMatch: { type: Type.BOOLEAN },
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
          'isPotentialMatch',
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
  });

  const parsed = parseGeminiJson<Omit<GeminiPairEvaluation, 'candidateId'>>(response.text, {
    isPotentialMatch: false,
    overallScore: 0,
    explanation: 'Unable to parse visual match result.',
    shapeScore: 0,
    shapeReasoning: 'No structured output.',
    spatiotemporalScore: 0,
    spatiotemporalReasoning: 'No structured output.',
    textureScore: 0,
    textureReasoning: 'No structured output.',
  });

  return {
    candidateId: candidate.id,
    isPotentialMatch: Boolean(parsed.isPotentialMatch),
    overallScore: Math.min(100, Math.max(0, Number(parsed.overallScore) || 0)),
    explanation: parsed.explanation || 'Visual comparison completed.',
    shapeScore: Math.min(100, Math.max(0, Number(parsed.shapeScore) || 0)),
    shapeReasoning: parsed.shapeReasoning || 'Evaluated visual shape and form factor.',
    spatiotemporalScore: Math.min(100, Math.max(0, Number(parsed.spatiotemporalScore) || 0)),
    spatiotemporalReasoning:
      parsed.spatiotemporalReasoning || 'Evaluated campus location and timeline.',
    textureScore: Math.min(100, Math.max(0, Number(parsed.textureScore) || 0)),
    textureReasoning: parsed.textureReasoning || 'Evaluated color, markings, and surface traits.',
  };
}

const POTENTIAL_MATCH_THRESHOLD = 55;

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;
  const runWorker = async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx]);
    }
  };
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

async function runServerMatchingForItem(targetItem: CandidatePayload): Promise<{
  matchingStatus: 'matched' | 'no_match' | 'no_candidates' | 'error';
  matchingError?: string;
  matchedPairs: StoredMatchPair[];
  createdNotifications: StoredNotification[];
  state: CampusDbState;
}> {
  const dbState = loadDbState();
  const oppositeType = targetItem.type === 'lost' ? 'found' : 'lost';
  const targetImg = resolveItemImagePart(targetItem.imageUrl);

  const candidates = dbState.items.filter(
    (item) =>
      item.type === oppositeType &&
      item.status !== 'Returned' &&
      item.id !== targetItem.id
  );

  console.info(
    `[CampusFind][Match] Report ${targetItem.id} (${targetItem.type}) retrieved ${candidates.length} active ${oppositeType} report(s) for comparison.`
  );

  if (candidates.length === 0) {
    return {
      matchingStatus: 'no_candidates',
      matchedPairs: [],
      createdNotifications: [],
      state: dbState,
    };
  }

  const ai = getAiClient();
  if (!ai) {
    const errMsg =
      'Gemini AI image matching failed to run because GEMINI_API_KEY is not configured on the server.';
    console.error(`[CampusFind][Match][ERROR] ${errMsg} Report ${targetItem.id} was saved.`);
    return {
      matchingStatus: 'error',
      matchingError: errMsg,
      matchedPairs: [],
      createdNotifications: [],
      state: dbState,
    };
  }

  // Prioritize exact image hash matches and same-category candidates while keeping all active items up to 20
  const prioritized = [...candidates]
    .sort((a, b) => {
      const aImg = resolveItemImagePart(a.imageUrl);
      const bImg = resolveItemImagePart(b.imageUrl);
      const aExact = targetImg && aImg && targetImg.sha256 === aImg.sha256 ? 1 : 0;
      const bExact = targetImg && bImg && targetImg.sha256 === bImg.sha256 ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aCat = a.category === targetItem.category ? 1 : 0;
      const bCat = b.category === targetItem.category ? 1 : 0;
      if (aCat !== bCat) return bCat - aCat;
      return (b.dateISO || '').localeCompare(a.dateISO || '');
    })
    .slice(0, 20);

  let errorCount = 0;
  let lastErrorMsg = '';
  const evalResults: GeminiPairEvaluation[] = [];

  await runWithConcurrency(prioritized, 3, async (candidate) => {
    try {
      const candImg = resolveItemImagePart(candidate.imageUrl);
      const result = await evaluateImagePairWithGemini(
        ai,
        targetItem,
        targetImg,
        candidate,
        candImg
      );
      console.info(
        `[CampusFind][Match][AI] Pair (new=${targetItem.id}, cand=${candidate.id}): isPotentialMatch=${result.isPotentialMatch}, score=${result.overallScore}`
      );
      evalResults.push(result);
    } catch (err: unknown) {
      errorCount += 1;
      lastErrorMsg = err instanceof Error ? err.message : 'Gemini visual comparison failed.';
      console.error(
        `[CampusFind][Match][ERROR] Pair (new=${targetItem.id}, cand=${candidate.id}): ${lastErrorMsg}`
      );
    }
  });

  if (evalResults.length === 0 && errorCount > 0) {
    return {
      matchingStatus: 'error',
      matchingError: `AI image matching encountered an error: ${lastErrorMsg}`,
      matchedPairs: [],
      createdNotifications: [],
      state: dbState,
    };
  }

  const qualified = evalResults
    .filter((r) => r.isPotentialMatch && r.overallScore >= POTENTIAL_MATCH_THRESHOLD)
    .sort((a, b) => b.overallScore - a.overallScore);

  if (qualified.length === 0) {
    return {
      matchingStatus: errorCount > 0 ? 'error' : 'no_match',
      matchingError:
        errorCount > 0
          ? `Some AI image comparisons failed (${lastErrorMsg}).`
          : undefined,
      matchedPairs: [],
      createdNotifications: [],
      state: dbState,
    };
  }

  const matchedPairs: StoredMatchPair[] = [];
  const createdNotifications: StoredNotification[] = [];

  for (const res of qualified) {
    const candidate = dbState.items.find((i) => i.id === res.candidateId);
    if (!candidate) continue;

    const lostItem = targetItem.type === 'lost' ? targetItem : candidate;
    const foundItem = targetItem.type === 'found' ? targetItem : candidate;

    const existingIdx = dbState.matches.findIndex(
      (m) => m.lostItemId === lostItem.id && m.foundItemId === foundItem.id
    );

    if (existingIdx >= 0 && dbState.matches[existingIdx].status === 'rejected') {
      // Do not resurrect or re-notify a match the finder already rejected
      continue;
    }

    const diagnostics: StoredMatchDiagnostic[] = [
      {
        id: 'shape',
        title: 'Visual Shape & Feature Alignment',
        icon: 'crop_free',
        score: res.shapeScore,
        scoreLabel: `${res.shapeScore}% Confidence`,
        reasoning: res.shapeReasoning,
      },
      {
        id: 'spatiotemporal',
        title: 'Spatiotemporal Correlation (Location & Date)',
        icon: 'schedule',
        score: res.spatiotemporalScore,
        scoreLabel: `${res.spatiotemporalScore}% Correlation`,
        reasoning: res.spatiotemporalReasoning,
      },
      {
        id: 'color',
        title: 'Color, Markings & Surface Analysis',
        icon: 'palette',
        score: res.textureScore,
        scoreLabel: `${res.textureScore}% Alignment`,
        reasoning: res.textureReasoning,
      },
    ];

    let matchRecord: StoredMatchPair;
    if (existingIdx >= 0) {
      const existing = dbState.matches[existingIdx];
      matchRecord = {
        ...existing,
        overallScore: res.overallScore,
        explanation: res.explanation,
        diagnostics,
        scoreSummary: 'Gemini Vision & Context Similarity',
        modelVersion: 'Gemini 4 Hydrogen VisionNet',
        aiMode: 'gemini-ai',
      };
      dbState.matches[existingIdx] = matchRecord;
      console.info(
        `[CampusFind][Match] Updated existing match ${matchRecord.id} (lost=${lostItem.id}, found=${foundItem.id}, score=${matchRecord.overallScore}%).`
      );
    } else {
      matchRecord = {
        id: `TU-${crypto.randomInt(1000, 9999)}-${Date.now().toString().slice(-3)}`,
        sessionId: `TU-NET-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`,
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        finderUserId: foundItem.reporterId || '',
        ownerUserId: lostItem.reporterId || '',
        overallScore: res.overallScore,
        scoreSummary: 'Gemini Vision & Context Similarity',
        explanation: res.explanation,
        headline: `Potential Match Detected: ${lostItem.title}`,
        subtitleLocation: `Lost at ${lostItem.location} • Found logged by ${foundItem.reporterName || 'Finder'}`,
        modelVersion: 'Gemini 4 Hydrogen VisionNet',
        aiMode: 'gemini-ai',
        diagnostics,
        status: 'pending',
        createdAt: new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
      };
      dbState.matches.unshift(matchRecord);
      console.info(
        `[CampusFind][Match] Created new match ${matchRecord.id} (lost=${lostItem.id}, found=${foundItem.id}, score=${matchRecord.overallScore}%).`
      );
    }

    matchedPairs.push(matchRecord);

    // Ensure the finder receives exactly one notification per (matchId, finderUserId)
    const finderId = foundItem.reporterId || '';
    const alreadyNotified =
      finderId &&
      dbState.notifications.some(
        (n) => n.matchId === matchRecord.id && n.recipientUserId === finderId
      );

    if (finderId && !alreadyNotified) {
      const notif: StoredNotification = {
        id: `notif-${Date.now()}-${crypto.randomInt(100, 999)}`,
        recipientUserId: finderId,
        matchId: matchRecord.id,
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        title: 'Potential Match Detected!',
        message: `Lost Item: "${lostItem.title}" ↔ Found Item: "${foundItem.title}". AI Explanation: ${res.explanation} (${res.overallScore}% confidence). Status: Awaiting Finder Review.`,
        createdAt: 'Just now',
        read: false,
      };
      dbState.notifications.unshift(notif);
      createdNotifications.push(notif);
    }

    // Associate match with BOTH reports
    dbState.items = dbState.items.map((item) => {
      if (item.id !== lostItem.id && item.id !== foundItem.id) return item;
      if (item.status === 'Returned' || item.status === 'Contacted') return item;
      const shouldReplaceTop = !item.matchScore || matchRecord.overallScore >= item.matchScore;
      return {
        ...item,
        status: 'Potential Match',
        matchId: shouldReplaceTop ? matchRecord.id : item.matchId,
        matchScore: shouldReplaceTop ? matchRecord.overallScore : item.matchScore,
      };
    });
  }

  const savedState = saveDbState(dbState);
  return {
    matchingStatus: matchedPairs.length > 0 ? 'matched' : 'no_match',
    matchedPairs,
    createdNotifications,
    state: savedState,
  };
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const addOrigin = (candidate?: string) => {
    if (!candidate || candidate === 'MY_APP_URL') return;
    try {
      origins.add(new URL(candidate.trim()).origin);
    } catch {
      const cleaned = candidate.trim().replace(/\/+$/, '');
      if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
        origins.add(cleaned);
      }
    }
  };

  addOrigin(process.env.APP_URL);
  addOrigin(process.env.URL);
  addOrigin(process.env.DEPLOY_PRIME_URL);
  if (process.env.ALLOWED_ORIGINS) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      addOrigin(entry);
    }
  }
  return origins;
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Allowlisted CORS & preflight handling for separate frontend/backend deployments (VITE_API_BASE_URL)
  app.use('/api', (req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const origin = req.headers.origin;
    if (origin) {
      const allowedOrigins = getAllowedOrigins();
      const isLocalOrigin =
        process.env.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
      const isSameHostOrigin = (() => {
        const host = (req.headers['x-forwarded-host'] as string) || req.get('host');
        if (!host) return false;
        try {
          return new URL(origin).host === host;
        } catch {
          return false;
        }
      })();
      if (isLocalOrigin || isSameHostOrigin || allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  // ==========================================================================
  // Authentication & @tezu.ac.in Verification Routes
  // ==========================================================================

  app.get('/api/auth/status', (req: AuthenticatedRequest, res) => {
    const store = loadAuthStore();
    const adminSetupRequired = isAdminSetupRequired(store);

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
          });
        }
      }
    }

    return res.json({
      authenticated: false,
      user: null,
      adminSetupRequired,
    });
  });

  app.get('/api/auth/register-challenge', (_req, res) => {
    return res.json(createRegistrationChallenge());
  });

  app.post('/api/auth/register', (req, res) => {
    const {
      name,
      rollNo,
      department,
      hostel,
      email,
      password,
      challengeToken,
      challengeAnswer,
      website,
    } = req.body as {
      name?: string;
      rollNo?: string;
      department?: string;
      hostel?: string;
      email?: string;
      password?: string;
      challengeToken?: string;
      challengeAnswer?: string;
      website?: string;
    };

    // Anti-bot honeypot check: bots that auto-fill hidden fields are rejected immediately
    if (typeof website === 'string' && website.trim().length > 0) {
      return res.status(400).json({
        error: 'Automated registration rejected.',
        code: 'BOT_DETECTED',
      });
    }

    // Per-IP rate limit (max 5 registration attempts per 10 minutes)
    const clientIp = getClientIp(req);
    const now = Date.now();
    const recentAttempts = (registerRateLimitByIp.get(clientIp) || []).filter(
      (ts) => now - ts < 10 * 60 * 1000
    );
    if (recentAttempts.length >= 5) {
      return res.status(429).json({
        error: 'Too many registration attempts from this network. Please wait a few minutes and try again.',
        code: 'RATE_LIMITED',
      });
    }
    recentAttempts.push(now);
    registerRateLimitByIp.set(clientIp, recentAttempts);

    // Human verification challenge check
    if (!challengeToken || typeof challengeToken !== 'string' || !challengeAnswer || typeof challengeAnswer !== 'string') {
      return res.status(400).json({
        error: 'Please complete the human verification question before registering.',
        code: 'CHALLENGE_REQUIRED',
      });
    }
    const challengeCheck = verifyRegistrationChallenge(challengeToken, challengeAnswer);
    if (!challengeCheck.ok) {
      return res.status(400).json({
        error: challengeCheck.error || 'Human verification failed.',
        code: 'CHALLENGE_FAILED',
      });
    }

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

    const localPart = normalizedEmail.split('@')[0] || '';
    if (BOT_OR_DEMO_LOCALPART_REGEX.test(localPart)) {
      return res.status(400).json({
        error: 'Demo or automated bot email addresses are not permitted. Please register with your personal @tezu.ac.in address.',
        code: 'DEMO_OR_BOT_REJECTED',
      });
    }

    const cleanName = (name || '').trim();
    const cleanRollNo = (rollNo || '').trim().toUpperCase();
    if (!cleanName || cleanName.length < 2 || !/[a-zA-Z]{2,}/.test(cleanName)) {
      return res.status(400).json({ error: 'Please enter your valid full name.' });
    }
    if (BOT_OR_DEMO_NAME_REGEX.test(cleanName)) {
      return res.status(400).json({
        error: 'Demo or bot placeholder names are not allowed. Please enter your real name.',
        code: 'DEMO_OR_BOT_REJECTED',
      });
    }
    if (!cleanRollNo || !/^[A-Z0-9/_-]{3,24}$/.test(cleanRollNo)) {
      return res.status(400).json({ error: 'Please enter a valid Tezpur University Roll No.' });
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

    const parts = cleanName.split(/\s+/);
    const initials =
      parts
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'TU';

    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
    const registeredAt = new Date().toISOString();

    if (existing && !existing.emailVerified) {
      existing.name = cleanName;
      existing.initials = initials;
      existing.rollNo = cleanRollNo;
      existing.department = (department || 'Tezpur University').trim();
      existing.hostel = (hostel || 'Campus Hostel').trim();
      existing.role = 'student';
      existing.registeredAt = existing.registeredAt || registeredAt;
      existing.passwordHash = hashPassword(password);
      existing.verificationToken = verificationToken;
      existing.verificationExpiresAt = verificationExpiresAt;
    } else {
      const newRecord: StoredUserRecord = {
        id: `user-${crypto.randomUUID()}`,
        name: cleanName,
        initials,
        rollNo: cleanRollNo,
        department: (department || 'Tezpur University').trim(),
        hostel: (hostel || 'Campus Hostel').trim(),
        email: normalizedEmail,
        emailVerified: false, // Activated ONLY after email verification
        role: 'student', // Ordinary registrations strictly receive Student role
        stewardPoints: 0,
        registeredAt,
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
  // Admin-Only Registered Students Analytics & Moderation Routes
  // ==========================================================================

  function buildAdminStudentSnapshot(store: AuthStoreData) {
    const students = store.users
      .filter((u) => u.id !== 'user-admin' && u.email !== INITIAL_ADMIN_EMAIL && u.role !== 'admin')
      .map(toPublicUser)
      .sort((a, b) => {
        const ta = a.registeredAt ? Date.parse(a.registeredAt) : 0;
        const tb = b.registeredAt ? Date.parse(b.registeredAt) : 0;
        return tb - ta;
      });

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

  app.get('/api/admin/registered-students', requireAdminAuth, (_req, res) => {
    const store = loadAuthStore();
    return res.json(buildAdminStudentSnapshot(store));
  });

  app.delete('/api/admin/registered-students/:id', requireAdminAuth, (req, res) => {
    const targetId = req.params.id;
    if (!targetId || targetId === 'user-admin') {
      return res.status(400).json({ error: 'Cannot delete the Administrator account.' });
    }
    const store = loadAuthStore();
    const before = store.users.length;
    store.users = store.users.filter((u) => u.id !== targetId);
    if (store.users.length === before) {
      return res.status(404).json({ error: 'Student registration not found.' });
    }
    saveAuthStore(store);
    return res.json({
      ok: true,
      ...buildAdminStudentSnapshot(store),
    });
  });

  // ==========================================================================
  // Gemini AI & Campus Data Persistence Routes
  // ==========================================================================

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'CampusFind Tezpur University Portal',
      runtime: IS_SERVERLESS ? 'netlify-serverless' : 'node-express',
      geminiConfigured: Boolean(getAiClient()),
      sessionSecretConfigured: Boolean(
        process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
      ),
    });
  });

  app.get('/api/state', (_req, res) => {
    try {
      const dbState = loadDbState();
      return res.json({
        exists: fs.existsSync(DB_FILE_PATH),
        data: dbState,
      });
    } catch (err: unknown) {
      console.error('Failed to read server state:', err);
      return res.status(500).json({ error: 'Unable to load server state.' });
    }
  });

  app.put('/api/state', requireVerifiedTezuAuth, (req: AuthenticatedRequest, res) => {
    try {
      const payload = req.body as Partial<CampusDbState>;
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ error: 'Invalid state payload.' });
      }
      const saved = saveDbState(payload as CampusDbState);
      return res.json({ ok: true, data: saved });
    } catch (err: unknown) {
      console.error('Failed to persist server state:', err);
      return res.status(500).json({ error: 'Unable to save server state.' });
    }
  });

  app.post('/api/reports', requireVerifiedTezuAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser!;
      const body = req.body as Partial<CandidatePayload>;

      const type = body.type === 'lost' || body.type === 'found' ? body.type : null;
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const category = typeof body.category === 'string' ? body.category.trim() : '';
      const location = typeof body.location === 'string' ? body.location.trim() : '';
      const subLocation =
        typeof body.subLocation === 'string' && body.subLocation.trim()
          ? body.subLocation.trim()
          : `${location} Main Area`;
      const dateISO =
        typeof body.dateISO === 'string' && body.dateISO.trim()
          ? body.dateISO.trim()
          : new Date().toISOString().slice(0, 10);
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';

      if (!type || !title || !category || !location || description.length < 10) {
        return res.status(400).json({
          error:
            'Report type, title, category, campus location, and a clear description (10+ characters) are required.',
        });
      }

      const decodedImage = resolveItemImagePart(imageUrl);
      if (!decodedImage) {
        return res.status(400).json({
          error: 'Please upload a valid JPG, PNG, or WEBP photograph of the item.',
        });
      }

      const formattedDate =
        typeof body.reportedDate === 'string' && body.reportedDate.trim()
          ? body.reportedDate.trim()
          : new Date(`${dateISO}T12:00:00`).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });

      const newItem: CandidatePayload = {
        id: `${type}-${Date.now()}-${crypto.randomInt(100, 999)}`,
        refCode: `${type === 'lost' ? '#LS' : '#FD'}-${crypto.randomInt(4300, 9999)}`,
        type,
        title,
        category,
        location,
        subLocation,
        dateISO,
        dateLabel:
          typeof body.dateLabel === 'string' && body.dateLabel.trim()
            ? body.dateLabel.trim()
            : formattedDate,
        reportedDate: formattedDate,
        description,
        imageUrl,
        status: 'Active',
        reporterId: authUser.id,
        reporterName: authUser.name,
        reporterMeta:
          authUser.role === 'staff' ? authUser.department : `Roll #${authUser.rollNo}`,
        confidentialProof:
          typeof body.confidentialProof === 'string' && body.confidentialProof.trim()
            ? body.confidentialProof.trim()
            : undefined,
        handoverPref:
          body.handoverPref === 'security_desk' ||
          body.handoverPref === 'library_counter' ||
          body.handoverPref === 'direct_supervised'
            ? body.handoverPref
            : 'security_desk',
        views: 1,
      };

      console.info(
        `[CampusFind][Upload] Persisting ${newItem.type} report id=${newItem.id}, mime=${decodedImage.inlineData.mimeType}, bytes=${decodedImage.byteLength}, sha256=${decodedImage.sha256.slice(0, 12)}`
      );

      const dbState = loadDbState();
      dbState.items.unshift(newItem);
      saveDbState(dbState);

      const matchRun = await runServerMatchingForItem(newItem);
      const updatedItem =
        matchRun.state.items.find((i) => i.id === newItem.id) || newItem;

      return res.status(201).json({
        ok: true,
        item: updatedItem,
        matches: matchRun.matchedPairs,
        notifications: matchRun.createdNotifications,
        matchingStatus: matchRun.matchingStatus,
        matchingError: matchRun.matchingError,
        state: matchRun.state,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to save report.';
      console.error('[CampusFind][Upload][ERROR]', message);
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/analyze-item', requireVerifiedTezuAuth, async (req, res) => {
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

      const parsed = parseGeminiJson<Record<string, string>>(response.text, {});
      return res.json({ ...parsed, mode: 'gemini-ai' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to analyze item photograph.';
      console.error('Gemini analyze-item error:', message);
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/match-report', requireVerifiedTezuAuth, async (req, res) => {
    try {
      const { itemId, newItem, candidates } = req.body as {
        itemId?: string;
        newItem?: CandidatePayload;
        candidates?: CandidatePayload[];
      };

      const dbState = loadDbState();
      const targetItem =
        (itemId ? dbState.items.find((i) => i.id === itemId) : undefined) || newItem;

      if (!targetItem) {
        return res.status(400).json({ error: 'target itemId or newItem payload is required.' });
      }

      // If caller passed an ad-hoc newItem not yet persisted, evaluate against server DB + provided candidates
      if (targetItem && Array.isArray(candidates) && !dbState.items.some((i) => i.id === targetItem.id)) {
        const ai = getAiClient();
        if (!ai) {
          return res.status(503).json({
            error: 'GEMINI_API_KEY is not configured on the server.',
            code: 'NO_API_KEY',
          });
        }
        const oppositeType = targetItem.type === 'lost' ? 'found' : 'lost';
        const mergedCandidates = [
          ...dbState.items.filter((i) => i.type === oppositeType && i.status !== 'Returned'),
          ...candidates.filter(
            (c) =>
              c.type === oppositeType &&
              c.status !== 'Returned' &&
              !dbState.items.some((s) => s.id === c.id)
          ),
        ];
        if (mergedCandidates.length === 0) {
          return res.json({ mode: 'gemini-ai', matches: [] });
        }
        const newImg = resolveItemImagePart(targetItem.imageUrl);
        const evals = await runWithConcurrency(mergedCandidates.slice(0, 20), 3, async (cand) => {
          const candImg = resolveItemImagePart(cand.imageUrl);
          return evaluateImagePairWithGemini(ai, targetItem, newImg, cand, candImg);
        });
        const qualified = evals
          .filter((r) => r.isPotentialMatch && r.overallScore >= POTENTIAL_MATCH_THRESHOLD)
          .sort((a, b) => b.overallScore - a.overallScore);
        return res.json({ mode: 'gemini-ai', matches: qualified });
      }

      const matchRun = await runServerMatchingForItem(targetItem);
      if (matchRun.matchingStatus === 'error') {
        return res.status(503).json({
          error: matchRun.matchingError || 'AI visual matching is unavailable.',
          code: getAiClient() ? 'MATCHING_ERROR' : 'NO_API_KEY',
        });
      }

      return res.json({
        mode: 'gemini-ai',
        matches: matchRun.matchedPairs,
        notifications: matchRun.createdNotifications,
        state: matchRun.state,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to run Gemini match evaluation.';
      console.error('Gemini match-report error:', message);
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/evaluate-match', requireVerifiedTezuAuth, async (req, res) => {
    try {
      const { lostItemId, foundItemId, lostItem, foundItem } = req.body as {
        lostItemId?: string;
        foundItemId?: string;
        lostItem?: Partial<CandidatePayload>;
        foundItem?: Partial<CandidatePayload>;
      };

      const dbState = loadDbState();
      const resolvedLost =
        (lostItemId ? dbState.items.find((i) => i.id === lostItemId) : undefined) ||
        (lostItem as CandidatePayload | undefined);
      const resolvedFound =
        (foundItemId ? dbState.items.find((i) => i.id === foundItemId) : undefined) ||
        (foundItem as CandidatePayload | undefined);

      if (!resolvedLost || !resolvedFound) {
        return res.status(400).json({ error: 'Both lostItem and foundItem details are required.' });
      }

      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'NO_API_KEY',
        });
      }

      const lostImg = resolveItemImagePart(resolvedLost.imageUrl);
      const foundImg = resolveItemImagePart(resolvedFound.imageUrl);
      const evalRes = await evaluateImagePairWithGemini(
        ai,
        {
          id: resolvedLost.id || 'lost-eval',
          refCode: resolvedLost.refCode || '#LS',
          type: 'lost',
          title: resolvedLost.title || 'Lost Item',
          category: resolvedLost.category || 'Other',
          location: resolvedLost.location || '',
          subLocation: resolvedLost.subLocation || '',
          dateLabel: resolvedLost.dateLabel || '',
          description: resolvedLost.description || '',
        },
        lostImg,
        {
          id: resolvedFound.id || 'found-eval',
          refCode: resolvedFound.refCode || '#FD',
          type: 'found',
          title: resolvedFound.title || 'Found Item',
          category: resolvedFound.category || 'Other',
          location: resolvedFound.location || '',
          subLocation: resolvedFound.subLocation || '',
          dateLabel: resolvedFound.dateLabel || '',
          description: resolvedFound.description || '',
        },
        foundImg
      );

      return res.json({
        overallScore: evalRes.overallScore,
        badgeText: evalRes.isPotentialMatch
          ? 'Gemini Vision Potential Match'
          : 'Low Visual Alignment',
        explanation: evalRes.explanation,
        shapeScore: evalRes.shapeScore,
        shapeReasoning: evalRes.shapeReasoning,
        spatiotemporalScore: evalRes.spatiotemporalScore,
        spatiotemporalReasoning: evalRes.spatiotemporalReasoning,
        textureScore: evalRes.textureScore,
        textureReasoning: evalRes.textureReasoning,
        mode: 'gemini-ai',
      });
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
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      return res.status(400).json({
        error: 'Invalid JSON request payload.',
        code: 'INVALID_JSON_PAYLOAD',
      });
    }
    res.status(500).json({
      error: 'An unexpected server error occurred. Please try again.',
    });
  });

  return app;
}

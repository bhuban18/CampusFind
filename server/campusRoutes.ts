import crypto from 'crypto';
import type { Express, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  CampusItem,
  ContactRequest,
  ItemCategory,
  ItemHandoverRecord,
  ItemStatus,
  MatchDiagnostic,
  MatchNotification,
  MatchStatus,
  PersistedAppState,
  PotentialMatchPair,
  UserAccount,
} from '../src/types.ts';
import {
  type AuthenticatedRequest,
  buildUserAccount,
  optionalTezuAuth,
  type ProfileRow,
  requireAdminAuth,
  requireVerifiedTezuAuth,
} from './authRoutes.ts';
import {
  deleteItemImageFromStorage,
  type GeminiImagePart,
  getSupabaseAdminClient,
  getSupabaseAnonClient,
  getSupabaseUserClient,
  parseUploadedDataUrlImage,
  recordAdminAuditLog,
  resolveImagePartForGemini,
  uploadItemImageToStorage,
} from './supabase.ts';

const POTENTIAL_MATCH_THRESHOLD = 55;

export interface DbItemRow {
  id: string;
  ref_code: string;
  reporter_id: string;
  reporter_display_name: string;
  title: string;
  category: string;
  campus_zone: string;
  sub_location: string;
  date_lost?: string;
  date_found?: string;
  date_label: string;
  reported_date: string;
  description: string;
  image_storage_path: string;
  image_url: string;
  image_sha256: string | null;
  handover_pref: 'security_desk' | 'library_counter' | 'direct_supervised';
  status: ItemStatus;
  top_match_id: string | null;
  top_match_score: number | null;
  views: number;
  created_at: string;
}

export interface DbMatchRow {
  id: string;
  match_code: string;
  session_id: string;
  lost_item_id: string;
  found_item_id: string;
  finder_user_id: string;
  owner_user_id: string;
  overall_score: number;
  score_summary: string;
  explanation: string;
  headline: string;
  subtitle_location: string;
  model_version: string;
  diagnostics: MatchDiagnostic[];
  status: MatchStatus;
  created_at: string;
}

export interface DbContactRow {
  id: string;
  match_id: string;
  lost_item_id: string;
  found_item_id: string;
  finder_user_id: string;
  finder_name: string;
  owner_user_id: string;
  owner_name: string;
  meeting_location: string;
  status: 'Sent' | 'Acknowledged' | 'Returned';
  messages: ContactRequest['messages'];
  created_at: string;
}

export interface DbNotificationRow {
  id: string;
  recipient_user_id: string;
  match_id: string;
  lost_item_id: string;
  found_item_id: string;
  title: string;
  message: string;
  read: boolean;
  created_at: string;
}

export interface DbHandoverRow {
  id: string;
  match_id: string;
  lost_item_id: string;
  found_item_id: string;
  contact_request_id: string | null;
  finder_user_id: string;
  owner_user_id: string;
  verified_by_user_id: string | null;
  handover_location: string;
  verification_notes: string | null;
  handed_over_at: string;
}

function mapDbItemToCampusItem(
  row: DbItemRow,
  type: 'lost' | 'found',
  privateProof?: string
): CampusItem {
  const dateISO = (type === 'lost' ? row.date_lost : row.date_found) || row.created_at.slice(0, 10);
  return {
    id: row.id,
    refCode: row.ref_code,
    type,
    title: row.title,
    category: row.category as ItemCategory,
    location: row.campus_zone,
    subLocation: row.sub_location,
    dateISO,
    dateLabel: row.date_label,
    reportedDate: row.reported_date,
    description: row.description,
    imageUrl: row.image_url,
    imageStoragePath: row.image_storage_path,
    status: row.status,
    reporterId: row.reporter_id,
    reporterName: row.reporter_display_name,
    // Public item responses never leak email or roll number
    reporterMeta: 'Verified TU Member',
    confidentialProof: privateProof,
    handoverPref: row.handover_pref,
    matchId: row.top_match_id || undefined,
    matchScore: row.top_match_score ?? undefined,
    views: row.views ?? 1,
  };
}

function mapDbMatchToPair(row: DbMatchRow): PotentialMatchPair {
  return {
    id: row.id,
    matchCode: row.match_code,
    sessionId: row.session_id,
    lostItemId: row.lost_item_id,
    foundItemId: row.found_item_id,
    finderUserId: row.finder_user_id,
    ownerUserId: row.owner_user_id,
    overallScore: row.overall_score,
    scoreSummary: row.score_summary,
    explanation: row.explanation,
    headline: row.headline,
    subtitleLocation: row.subtitle_location,
    modelVersion: row.model_version,
    aiMode: 'gemini-ai',
    diagnostics: Array.isArray(row.diagnostics) ? row.diagnostics : [],
    status: row.status,
    createdAt: new Date(row.created_at).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  };
}

function mapDbNotification(row: DbNotificationRow): MatchNotification {
  return {
    id: row.id,
    recipientUserId: row.recipient_user_id,
    matchId: row.match_id,
    lostItemId: row.lost_item_id,
    foundItemId: row.found_item_id,
    title: row.title,
    message: row.message,
    createdAt: new Date(row.created_at).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
    read: Boolean(row.read),
  };
}

function mapDbContactRequest(row: DbContactRow): ContactRequest {
  return {
    id: row.id,
    matchId: row.match_id,
    lostItemId: row.lost_item_id,
    foundItemId: row.found_item_id,
    finderUserId: row.finder_user_id,
    finderName: row.finder_name,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    meetingLocation: row.meeting_location,
    status: row.status,
    createdAt: new Date(row.created_at).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
    messages: Array.isArray(row.messages) ? row.messages : [],
  };
}

function mapDbHandover(row: DbHandoverRow): ItemHandoverRecord {
  return {
    id: row.id,
    matchId: row.match_id,
    lostItemId: row.lost_item_id,
    foundItemId: row.found_item_id,
    contactRequestId: row.contact_request_id || undefined,
    finderUserId: row.finder_user_id,
    ownerUserId: row.owner_user_id,
    verifiedByUserId: row.verified_by_user_id || undefined,
    handoverLocation: row.handover_location,
    verificationNotes: row.verification_notes || undefined,
    handedOverAt: row.handed_over_at,
  };
}

export function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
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

function parseGeminiJson<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  return JSON.parse(cleaned) as T;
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

async function evaluateImagePairWithGemini(
  ai: GoogleGenAI,
  newItem: CampusItem,
  newImg: GeminiImagePart | null,
  candidate: CampusItem,
  candImg: GeminiImagePart | null,
  exactShaMatch: boolean
): Promise<GeminiPairEvaluation> {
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
      exactShaMatch ? 'YES' : 'NO'
    }) -> this is a very strong visual match (set isPotentialMatch: true and overallScore between 92 and 99 unless descriptions unmistakably contradict it).
3. Recognize when IMAGE A and IMAGE B show the SAME physical item photographed from different angles, lighting, or backgrounds -> set isPotentialMatch: true and overallScore between 65 and 92.
4. Do NOT fail a visual match solely because categories, wording, or campus zones differ slightly.
5. Reject mismatches: if IMAGE A and IMAGE B clearly show completely different object types, set isPotentialMatch: false and overallScore below 35.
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
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => runWorker()));
  return results;
}

export async function loadVisibleAppState(
  authUser?: UserAccount,
  accessToken?: string
): Promise<PersistedAppState> {
  // Public item listings strictly use anon client (never service role) under RLS
  const publicClient = getSupabaseAnonClient();
  const [{ data: lostRows, error: lErr }, { data: foundRows, error: fErr }] = await Promise.all([
    publicClient.from('lost_items').select('*').order('created_at', { ascending: false }),
    publicClient.from('found_items').select('*').order('created_at', { ascending: false }),
  ]);

  if (lErr) throw new Error(`Failed to fetch lost items: ${lErr.message}`);
  if (fErr) throw new Error(`Failed to fetch found items: ${fErr.message}`);

  const privateProofMap = new Map<string, string>();

  if (!authUser || !accessToken) {
    const publicItems: CampusItem[] = [
      ...((lostRows || []) as DbItemRow[]).map((r) => mapDbItemToCampusItem(r, 'lost')),
      ...((foundRows || []) as DbItemRow[]).map((r) => mapDbItemToCampusItem(r, 'found')),
    ];
    return {
      items: publicItems,
      matches: [],
      notifications: [],
      contactRequests: [],
      handovers: [],
      users: [],
      currentUserId: '',
    };
  }

  // Authenticated operations execute through RLS-scoped user JWT client
  const userClient = getSupabaseUserClient(accessToken);
  const [
    { data: privRows },
    { data: matchRows },
    { data: notifRows },
    { data: contactRows },
    { data: handoverRows },
    { data: profileRows },
  ] = await Promise.all([
    userClient.from('item_private_details').select('item_id, confidential_proof'),
    userClient.from('ai_potential_matches').select('*').order('created_at', { ascending: false }),
    userClient.from('notifications').select('*').order('created_at', { ascending: false }),
    userClient.from('contact_requests').select('*').order('created_at', { ascending: false }),
    userClient.from('item_handover_records').select('*').order('handed_over_at', { ascending: false }),
    userClient.from('student_profiles').select('*'),
  ]);

  for (const row of privRows || []) {
    if (row.confidential_proof) {
      privateProofMap.set(row.item_id, row.confidential_proof);
    }
  }

  const items: CampusItem[] = [
    ...((lostRows || []) as DbItemRow[]).map((r) =>
      mapDbItemToCampusItem(r, 'lost', privateProofMap.get(r.id))
    ),
    ...((foundRows || []) as DbItemRow[]).map((r) =>
      mapDbItemToCampusItem(r, 'found', privateProofMap.get(r.id))
    ),
  ];

  const users: UserAccount[] = ((profileRows || []) as ProfileRow[]).map((p) =>
    p.id === authUser.id ? authUser : buildUserAccount(p, null)
  );

  return {
    items,
    matches: ((matchRows || []) as DbMatchRow[]).map(mapDbMatchToPair),
    notifications: ((notifRows || []) as DbNotificationRow[]).map(mapDbNotification),
    contactRequests: ((contactRows || []) as DbContactRow[]).map(mapDbContactRequest),
    handovers: ((handoverRows || []) as DbHandoverRow[]).map(mapDbHandover),
    users,
    currentUserId: authUser.id,
  };
}

async function runPostgreSqlGeminiMatching(
  adminClient: SupabaseClient,
  targetItem: CampusItem,
  targetRow: DbItemRow,
  rootDir: string
): Promise<{
  matchingStatus: 'matched' | 'no_match' | 'no_candidates' | 'error';
  matchingError?: string;
  matchedPairs: PotentialMatchPair[];
  createdNotifications: MatchNotification[];
}> {
  const oppositeTable = targetItem.type === 'lost' ? 'found_items' : 'lost_items';
  const oppositeType: 'lost' | 'found' = targetItem.type === 'lost' ? 'found' : 'lost';

  const { data: candRows, error: candErr } = await adminClient
    .from(oppositeTable)
    .select('*')
    .neq('status', 'Returned')
    .order('created_at', { ascending: false })
    .limit(20);

  if (candErr) {
    return {
      matchingStatus: 'error',
      matchingError: `Database query failed during AI matching: ${candErr.message}`,
      matchedPairs: [],
      createdNotifications: [],
    };
  }

  const candidates = (candRows || []) as DbItemRow[];
  if (candidates.length === 0) {
    return {
      matchingStatus: 'no_candidates',
      matchedPairs: [],
      createdNotifications: [],
    };
  }

  const ai = getAiClient();
  if (!ai) {
    return {
      matchingStatus: 'error',
      matchingError:
        'Gemini AI image matching is unavailable because GEMINI_API_KEY is not configured on the server.',
      matchedPairs: [],
      createdNotifications: [],
    };
  }

  const targetImg = await resolveImagePartForGemini(
    adminClient,
    targetRow.image_storage_path,
    targetRow.image_url,
    rootDir
  );

  const prioritized = [...candidates].sort((a, b) => {
    const aExact = targetRow.image_sha256 && a.image_sha256 === targetRow.image_sha256 ? 1 : 0;
    const bExact = targetRow.image_sha256 && b.image_sha256 === targetRow.image_sha256 ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    const aCat = a.category === targetRow.category ? 1 : 0;
    const bCat = b.category === targetRow.category ? 1 : 0;
    if (aCat !== bCat) return bCat - aCat;
    return b.created_at.localeCompare(a.created_at);
  });

  let errorCount = 0;
  let lastErrorMsg = '';
  const evalResults: GeminiPairEvaluation[] = [];

  await runWithConcurrency(prioritized, 3, async (candRow) => {
    try {
      const candItem = mapDbItemToCampusItem(candRow, oppositeType);
      const candImg = await resolveImagePartForGemini(
        adminClient,
        candRow.image_storage_path,
        candRow.image_url,
        rootDir
      );
      const exactSha = Boolean(
        (targetRow.image_sha256 && candRow.image_sha256 === targetRow.image_sha256) ||
          (targetImg && candImg && targetImg.sha256 === candImg.sha256)
      );

      const result = await evaluateImagePairWithGemini(
        ai,
        targetItem,
        targetImg,
        candItem,
        candImg,
        exactSha
      );
      evalResults.push(result);
    } catch (err: unknown) {
      errorCount += 1;
      lastErrorMsg = err instanceof Error ? err.message : 'Gemini visual comparison failed.';
      console.error(`[CampusFind][Match][ERROR] cand=${candRow.id}:`, lastErrorMsg);
    }
  });

  if (evalResults.length === 0 && errorCount > 0) {
    return {
      matchingStatus: 'error',
      matchingError: `AI image matching encountered an error: ${lastErrorMsg}`,
      matchedPairs: [],
      createdNotifications: [],
    };
  }

  const qualified = evalResults
    .filter((r) => r.isPotentialMatch && r.overallScore >= POTENTIAL_MATCH_THRESHOLD)
    .sort((a, b) => b.overallScore - a.overallScore);

  if (qualified.length === 0) {
    return {
      matchingStatus: errorCount > 0 ? 'error' : 'no_match',
      matchingError:
        errorCount > 0 ? `Some AI image comparisons failed (${lastErrorMsg}).` : undefined,
      matchedPairs: [],
      createdNotifications: [],
    };
  }

  const matchedPairs: PotentialMatchPair[] = [];
  const createdNotifications: MatchNotification[] = [];

  for (const res of qualified) {
    const candRow = candidates.find((c) => c.id === res.candidateId);
    if (!candRow) continue;

    const lostRow = targetItem.type === 'lost' ? targetRow : candRow;
    const foundRow = targetItem.type === 'found' ? targetRow : candRow;

    const { data: existingPair } = await adminClient
      .from('ai_potential_matches')
      .select('*')
      .eq('lost_item_id', lostRow.id)
      .eq('found_item_id', foundRow.id)
      .maybeSingle();

    if (existingPair?.status === 'rejected') {
      continue;
    }

    const diagnostics: MatchDiagnostic[] = [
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

    const matchCode =
      existingPair?.match_code || `TU-${crypto.randomInt(1000, 9999)}-${Date.now().toString().slice(-3)}`;
    const sessionId =
      existingPair?.session_id || `TU-NET-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;

    const { data: savedMatch, error: upsertMatchErr } = await adminClient
      .from('ai_potential_matches')
      .upsert(
        {
          match_code: matchCode,
          session_id: sessionId,
          lost_item_id: lostRow.id,
          found_item_id: foundRow.id,
          finder_user_id: foundRow.reporter_id,
          owner_user_id: lostRow.reporter_id,
          overall_score: res.overallScore,
          score_summary: 'Gemini Vision & Context Similarity',
          explanation: res.explanation,
          headline: `Potential Match Detected: ${lostRow.title}`,
          subtitle_location: `Lost at ${lostRow.campus_zone} • Found at ${foundRow.campus_zone}`,
          model_version: 'Gemini 4 Hydrogen VisionNet',
          diagnostics,
          status: existingPair?.status || 'pending',
        },
        { onConflict: 'lost_item_id,found_item_id' }
      )
      .select('*')
      .single();

    if (upsertMatchErr || !savedMatch) {
      console.error('[CampusFind][Match][DB_ERR]', upsertMatchErr?.message);
      continue;
    }

    const typedMatch = savedMatch as DbMatchRow;
    matchedPairs.push(mapDbMatchToPair(typedMatch));

    // Notify finder once per match_id (UNIQUE(recipient_user_id, match_id) prevents duplicates)
    const { data: notifRow } = await adminClient
      .from('notifications')
      .upsert(
        {
          recipient_user_id: foundRow.reporter_id,
          match_id: typedMatch.id,
          lost_item_id: lostRow.id,
          found_item_id: foundRow.id,
          title: 'Potential Match Detected!',
          message: `Lost Item: "${lostRow.title}" ↔ Found Item: "${foundRow.title}". AI Explanation: ${res.explanation} (${res.overallScore}% confidence). Status: Awaiting Finder Review.`,
          read: false,
        },
        { onConflict: 'recipient_user_id,match_id', ignoreDuplicates: true }
      )
      .select('*')
      .maybeSingle();

    if (notifRow) {
      createdNotifications.push(mapDbNotification(notifRow as DbNotificationRow));
    }

    // Associate top match metadata with both reports (never confirming ownership automatically)
    for (const [table, row] of [
      ['lost_items', lostRow],
      ['found_items', foundRow],
    ] as const) {
      if (row.status === 'Returned' || row.status === 'Contacted') continue;
      if (!row.top_match_score || typedMatch.overall_score >= row.top_match_score) {
        await adminClient
          .from(table)
          .update({
            status: 'Potential Match',
            top_match_id: typedMatch.id,
            top_match_score: typedMatch.overall_score,
          })
          .eq('id', row.id);
      }
    }
  }

  return {
    matchingStatus: matchedPairs.length > 0 ? 'matched' : 'no_match',
    matchedPairs,
    createdNotifications,
  };
}

export function registerCampusRoutes(app: Express, rootDir: string): void {
  // Public / Authenticated State Snapshot (RLS enforced)
  app.get('/api/state', optionalTezuAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const state = await loadVisibleAppState(req.authUser, req.accessToken);
      return res.json({
        exists: true,
        data: state,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load CampusFind database.';
      return res.status(500).json({ error: msg });
    }
  });

  // Legacy bulk-overwrite route explicitly rejected so clients cannot overwrite database state
  app.put('/api/state', (_req, res) => {
    return res.status(410).json({
      error: 'Direct bulk state overwrites are disabled. Use dedicated RLS-enforced resource endpoints.',
    });
  });

  // Create Lost or Found Report + Permanent Supabase Storage Upload + Gemini AI Visual Matching
  app.post('/api/reports', requireVerifiedTezuAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser!;
      const userClient = getSupabaseUserClient(req.accessToken!);
      const adminClient = getSupabaseAdminClient();
      const body = req.body as Partial<CampusItem> & { confidentialProof?: string };

      const type = body.type === 'lost' || body.type === 'found' ? body.type : null;
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const category = typeof body.category === 'string' ? body.category.trim() : '';
      const location = typeof body.location === 'string' ? body.location.trim() : '';
      const subLocation =
        typeof body.subLocation === 'string' && body.subLocation.trim()
          ? body.subLocation.trim()
          : `${location} Main Area`;
      const dateISO =
        typeof body.dateISO === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateISO.trim())
          ? body.dateISO.trim()
          : new Date().toISOString().slice(0, 10);
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';

      if (!type || !title || !category || !location || description.length < 10) {
        return res.status(400).json({
          error:
            'Report type, title, category, campus zone, and clear description (10+ characters) are required.',
        });
      }

      const decodedImage = parseUploadedDataUrlImage(imageUrl);
      if (!decodedImage) {
        return res.status(400).json({
          error: 'Please upload a valid JPG, PNG, or WEBP photograph (max 5 MB).',
        });
      }

      const itemId = crypto.randomUUID();
      const refCode = `${type === 'lost' ? '#LS' : '#FD'}-${crypto.randomInt(4300, 9999)}-${Date.now().toString().slice(-2)}`;

      // Upload photograph to persistent Supabase Storage
      const uploaded = await uploadItemImageToStorage(
        adminClient,
        type,
        authUser.id,
        itemId,
        decodedImage
      );

      const formattedDate =
        typeof body.reportedDate === 'string' && body.reportedDate.trim()
          ? body.reportedDate.trim()
          : new Date(`${dateISO}T12:00:00`).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
      const dateLabel =
        typeof body.dateLabel === 'string' && body.dateLabel.trim()
          ? body.dateLabel.trim()
          : formattedDate;
      const handoverPref =
        body.handoverPref === 'security_desk' ||
        body.handoverPref === 'library_counter' ||
        body.handoverPref === 'direct_supervised'
          ? body.handoverPref
          : 'security_desk';

      const targetTable = type === 'lost' ? 'lost_items' : 'found_items';
      const insertPayload: Record<string, unknown> = {
        id: itemId,
        ref_code: refCode,
        reporter_id: authUser.id,
        reporter_display_name: authUser.name,
        title,
        category,
        campus_zone: location,
        sub_location: subLocation,
        [type === 'lost' ? 'date_lost' : 'date_found']: dateISO,
        date_label: dateLabel,
        reported_date: formattedDate,
        description,
        image_storage_path: uploaded.storagePath,
        image_url: uploaded.publicUrl,
        image_sha256: decodedImage.sha256,
        handover_pref: handoverPref,
        status: 'Active',
        views: 1,
      };

      // Insert strictly via RLS-scoped user JWT client (auth.uid() = reporter_id)
      const { data: insertedRow, error: insertErr } = await userClient
        .from(targetTable)
        .insert(insertPayload)
        .select('*')
        .single();

      if (insertErr || !insertedRow) {
        await deleteItemImageFromStorage(adminClient, uploaded.storagePath);
        return res.status(400).json({
          error: insertErr?.message || 'Unable to save report to PostgreSQL.',
        });
      }

      if (typeof body.confidentialProof === 'string' && body.confidentialProof.trim()) {
        await userClient.from('item_private_details').insert({
          item_id: itemId,
          item_type: type,
          reporter_id: authUser.id,
          confidential_proof: body.confidentialProof.trim(),
        });
      }

      const typedRow = insertedRow as DbItemRow;
      const newItem = mapDbItemToCampusItem(
        typedRow,
        type,
        typeof body.confidentialProof === 'string' ? body.confidentialProof.trim() : undefined
      );

      // Run Gemini AI visual matching against active opposite-category items
      const matchRun = await runPostgreSqlGeminiMatching(adminClient, newItem, typedRow, rootDir);
      const updatedState = await loadVisibleAppState(authUser, req.accessToken);
      const updatedItem = updatedState.items.find((i) => i.id === itemId) || newItem;

      return res.status(201).json({
        ok: true,
        item: updatedItem,
        matches: matchRun.matchedPairs,
        notifications: matchRun.createdNotifications,
        matchingStatus: matchRun.matchingStatus,
        matchingError: matchRun.matchingError,
        state: updatedState,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to submit report.';
      return res.status(500).json({ error: message });
    }
  });

  // Update Own Report (or Admin) via RLS-scoped user client
  app.patch('/api/reports/:id', requireVerifiedTezuAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const itemId = req.params.id;
      const authUser = req.authUser!;
      const userClient = getSupabaseUserClient(req.accessToken!);
      const body = req.body as Partial<CampusItem> & { type?: 'lost' | 'found' };

      const updates: Record<string, unknown> = {};
      if (typeof body.title === 'string' && body.title.trim()) updates.title = body.title.trim();
      if (typeof body.category === 'string' && body.category.trim()) updates.category = body.category.trim();
      if (typeof body.location === 'string' && body.location.trim()) updates.campus_zone = body.location.trim();
      if (typeof body.subLocation === 'string' && body.subLocation.trim()) {
        updates.sub_location = body.subLocation.trim();
      }
      if (typeof body.description === 'string' && body.description.trim()) {
        updates.description = body.description.trim();
      }

      const { data: lostHit } = await userClient
        .from('lost_items')
        .select('id, reporter_id')
        .eq('id', itemId)
        .maybeSingle();
      const targetTable = lostHit ? 'lost_items' : 'found_items';

      const { data: updatedRow, error } = await userClient
        .from(targetTable)
        .update(updates)
        .eq('id', itemId)
        .select('*')
        .maybeSingle();

      if (error) {
        return res.status(403).json({ error: error.message });
      }
      if (!updatedRow) {
        return res.status(404).json({ error: 'Report not found or you do not have permission to edit it.' });
      }

      if (typeof body.confidentialProof === 'string') {
        await userClient.from('item_private_details').upsert({
          item_id: itemId,
          item_type: targetTable === 'lost_items' ? 'lost' : 'found',
          reporter_id: (updatedRow as DbItemRow).reporter_id,
          confidential_proof: body.confidentialProof.trim() || null,
        });
      }

      const state = await loadVisibleAppState(authUser, req.accessToken);
      return res.json({ ok: true, state });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Update failed.' });
    }
  });

  // Delete Own Report (or Admin) via RLS + Storage cleanup + Audit log if Admin
  app.delete('/api/reports/:id', requireVerifiedTezuAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const itemId = req.params.id;
      const authUser = req.authUser!;
      const userClient = getSupabaseUserClient(req.accessToken!);
      const adminClient = getSupabaseAdminClient();

      const [{ data: lostRow }, { data: foundRow }] = await Promise.all([
        userClient.from('lost_items').select('*').eq('id', itemId).maybeSingle(),
        userClient.from('found_items').select('*').eq('id', itemId).maybeSingle(),
      ]);

      const row = (lostRow || foundRow) as DbItemRow | null;
      const targetTable = lostRow ? 'lost_items' : foundRow ? 'found_items' : null;
      if (!row || !targetTable) {
        return res.status(404).json({ error: 'Report not found.' });
      }

      const isAdmin = authUser.role === 'admin' || authUser.role === 'super_admin';
      if (row.reporter_id !== authUser.id && !isAdmin) {
        return res.status(403).json({ error: 'You can only remove your own reports.' });
      }

      const { error: delErr } = await userClient.from(targetTable).delete().eq('id', itemId);
      if (delErr) {
        return res.status(403).json({ error: delErr.message });
      }

      await userClient
        .from('item_private_details')
        .delete()
        .eq('item_id', itemId);

      await deleteItemImageFromStorage(adminClient, row.image_storage_path);

      if (isAdmin && row.reporter_id !== authUser.id) {
        await recordAdminAuditLog(
          adminClient,
          { id: authUser.id, email: authUser.email },
          'ADMIN_DELETE_REPORT',
          targetTable,
          itemId,
          { refCode: row.ref_code, title: row.title }
        );
      }

      const state = await loadVisibleAppState(authUser, req.accessToken);
      return res.json({ ok: true, state });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Delete failed.' });
    }
  });

  // Admin Resolve Report + Audit Log
  app.patch(
    '/api/admin/reports/:id/resolve',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const itemId = req.params.id;
        const authUser = req.authUser!;
        const adminClient = getSupabaseAdminClient();

        const [{ data: lostRow }, { data: foundRow }] = await Promise.all([
          adminClient.from('lost_items').select('id, ref_code, title').eq('id', itemId).maybeSingle(),
          adminClient.from('found_items').select('id, ref_code, title').eq('id', itemId).maybeSingle(),
        ]);

        const targetTable = lostRow ? 'lost_items' : foundRow ? 'found_items' : null;
        const targetRow = lostRow || foundRow;
        if (!targetTable || !targetRow) {
          return res.status(404).json({ error: 'Report not found.' });
        }

        await adminClient.from(targetTable).update({ status: 'Returned' }).eq('id', itemId);

        await recordAdminAuditLog(
          adminClient,
          { id: authUser.id, email: authUser.email },
          'ADMIN_MARK_REPORT_RETURNED',
          targetTable,
          itemId,
          { refCode: targetRow.ref_code, title: targetRow.title }
        );

        const state = await loadVisibleAppState(authUser, req.accessToken);
        return res.json({ ok: true, state });
      } catch (err: unknown) {
        return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to resolve report.' });
      }
    }
  );

  // Finder Accept / Reject Potential Match
  app.post(
    '/api/matches/:id/decision',
    requireVerifiedTezuAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const matchId = req.params.id;
        const authUser = req.authUser!;
        const { decision } = req.body as { decision?: 'accept' | 'reject' };
        if (decision !== 'accept' && decision !== 'reject') {
          return res.status(400).json({ error: 'Decision must be "accept" or "reject".' });
        }

        const adminClient = getSupabaseAdminClient();
        const { data: matchRow } = await adminClient
          .from('ai_potential_matches')
          .select('*')
          .eq('id', matchId)
          .maybeSingle();

        if (!matchRow) {
          return res.status(404).json({ error: 'Match record not found.' });
        }

        const typedMatch = matchRow as DbMatchRow;
        const isAdmin = authUser.role === 'admin' || authUser.role === 'super_admin';
        if (typedMatch.finder_user_id !== authUser.id && !isAdmin) {
          return res.status(403).json({
            error: 'Only the finder who logged the found item (or an Administrator) may decide this match.',
          });
        }

        const nextStatus: MatchStatus = decision === 'accept' ? 'accepted' : 'rejected';
        await adminClient
          .from('ai_potential_matches')
          .update({ status: nextStatus })
          .eq('id', matchId);

        if (decision === 'reject') {
          for (const [table, col, itemId] of [
            ['lost_items', 'lost_item_id', typedMatch.lost_item_id],
            ['found_items', 'found_item_id', typedMatch.found_item_id],
          ] as const) {
            const { data: remaining } = await adminClient
              .from('ai_potential_matches')
              .select('id, overall_score')
              .eq(col, itemId)
              .not('status', 'in', '("rejected","returned")')
              .order('overall_score', { ascending: false })
              .limit(1);

            if (!remaining || remaining.length === 0) {
              await adminClient
                .from(table)
                .update({ status: 'Active', top_match_id: null, top_match_score: null })
                .eq('id', itemId)
                .neq('status', 'Returned');
            } else {
              await adminClient
                .from(table)
                .update({
                  top_match_id: remaining[0].id,
                  top_match_score: remaining[0].overall_score,
                })
                .eq('id', itemId);
            }
          }
        }

        const state = await loadVisibleAppState(authUser, req.accessToken);
        return res.json({ ok: true, state });
      } catch (err: unknown) {
        return res.status(500).json({ error: err instanceof Error ? err.message : 'Match decision failed.' });
      }
    }
  );

  // Authorized Contact Request Workflow
  app.post(
    '/api/matches/:id/contact',
    requireVerifiedTezuAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const matchId = req.params.id;
        const authUser = req.authUser!;
        const { meetingLocation, messageText } = req.body as {
          meetingLocation?: string;
          messageText?: string;
        };

        if (!meetingLocation?.trim() || !messageText?.trim()) {
          return res.status(400).json({ error: 'Meeting location and message are required.' });
        }

        const adminClient = getSupabaseAdminClient();
        const { data: matchRow } = await adminClient
          .from('ai_potential_matches')
          .select('*')
          .eq('id', matchId)
          .maybeSingle();

        if (!matchRow) {
          return res.status(404).json({ error: 'Match not found.' });
        }

        const typedMatch = matchRow as DbMatchRow;
        const isAdmin = authUser.role === 'admin' || authUser.role === 'super_admin';
        if (typedMatch.finder_user_id !== authUser.id && !isAdmin) {
          return res.status(403).json({
            error: 'Only the finder (after reviewing the potential match) may initiate handover contact.',
          });
        }

        const [{ data: finderProfile }, { data: ownerProfile }] = await Promise.all([
          adminClient
            .from('student_profiles')
            .select('full_name')
            .eq('id', typedMatch.finder_user_id)
            .maybeSingle(),
          adminClient
            .from('student_profiles')
            .select('full_name')
            .eq('id', typedMatch.owner_user_id)
            .maybeSingle(),
        ]);

        const initialMsg = {
          id: `msg-${Date.now()}`,
          senderId: authUser.id,
          senderName: `${finderProfile?.full_name || authUser.name} (Finder)`,
          text: messageText.trim(),
          time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        };

        await adminClient.from('contact_requests').upsert(
          {
            match_id: typedMatch.id,
            lost_item_id: typedMatch.lost_item_id,
            found_item_id: typedMatch.found_item_id,
            finder_user_id: typedMatch.finder_user_id,
            finder_name: finderProfile?.full_name || authUser.name,
            owner_user_id: typedMatch.owner_user_id,
            owner_name: ownerProfile?.full_name || 'Item Owner',
            meeting_location: meetingLocation.trim(),
            status: 'Sent',
            messages: [initialMsg],
          },
          { onConflict: 'match_id' }
        );

        await Promise.all([
          adminClient.from('ai_potential_matches').update({ status: 'contacted' }).eq('id', typedMatch.id),
          adminClient.from('lost_items').update({ status: 'Contacted' }).eq('id', typedMatch.lost_item_id),
          adminClient.from('found_items').update({ status: 'Contacted' }).eq('id', typedMatch.found_item_id),
        ]);

        const state = await loadVisibleAppState(authUser, req.accessToken);
        return res.status(201).json({ ok: true, state });
      } catch (err: unknown) {
        return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to send contact request.' });
      }
    }
  );

  app.post(
    '/api/contact-requests/:id/reply',
    requireVerifiedTezuAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const requestId = req.params.id;
        const authUser = req.authUser!;
        const userClient = getSupabaseUserClient(req.accessToken!);
        const { text } = req.body as { text?: string };

        if (!text?.trim()) {
          return res.status(400).json({ error: 'Reply message cannot be empty.' });
        }

        const { data: reqRow } = await userClient
          .from('contact_requests')
          .select('*')
          .eq('id', requestId)
          .maybeSingle();

        if (!reqRow) {
          return res.status(404).json({ error: 'Contact request not found or access denied.' });
        }

        const typedReq = reqRow as DbContactRow;
        const newMsg = {
          id: `msg-${Date.now()}`,
          senderId: authUser.id,
          senderName: authUser.name,
          text: text.trim(),
          time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        };

        const { error: updErr } = await userClient
          .from('contact_requests')
          .update({
            status: typedReq.status === 'Sent' ? 'Acknowledged' : typedReq.status,
            messages: [...(typedReq.messages || []), newMsg],
          })
          .eq('id', requestId);

        if (updErr) {
          return res.status(403).json({ error: updErr.message });
        }

        const state = await loadVisibleAppState(authUser, req.accessToken);
        return res.json({ ok: true, state });
      } catch (err: unknown) {
        return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to send reply.' });
      }
    }
  );

  // Mark Match Returned + Create Persistent Handover Record + Award Steward Points
  app.post(
    '/api/matches/:id/return',
    requireVerifiedTezuAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const matchId = req.params.id;
        const authUser = req.authUser!;
        const { handoverLocation, verificationNotes } = req.body as {
          handoverLocation?: string;
          verificationNotes?: string;
        };

        const adminClient = getSupabaseAdminClient();
        const { data: matchRow } = await adminClient
          .from('ai_potential_matches')
          .select('*')
          .eq('id', matchId)
          .maybeSingle();

        if (!matchRow) {
          return res.status(404).json({ error: 'Match record not found.' });
        }

        const typedMatch = matchRow as DbMatchRow;
        const isAdmin = authUser.role === 'admin' || authUser.role === 'super_admin';
        if (
          typedMatch.finder_user_id !== authUser.id &&
          typedMatch.owner_user_id !== authUser.id &&
          !isAdmin
        ) {
          return res.status(403).json({ error: 'Only participants or an Administrator can confirm item return.' });
        }

        const { data: contactRow } = await adminClient
          .from('contact_requests')
          .select('id, meeting_location')
          .eq('match_id', matchId)
          .maybeSingle();

        await Promise.all([
          adminClient.from('ai_potential_matches').update({ status: 'returned' }).eq('id', matchId),
          adminClient
            .from('ai_potential_matches')
            .update({ status: 'rejected' })
            .neq('id', matchId)
            .neq('status', 'returned')
            .or(`lost_item_id.eq.${typedMatch.lost_item_id},found_item_id.eq.${typedMatch.found_item_id}`),
          adminClient.from('lost_items').update({ status: 'Returned' }).eq('id', typedMatch.lost_item_id),
          adminClient.from('found_items').update({ status: 'Returned' }).eq('id', typedMatch.found_item_id),
          adminClient.from('contact_requests').update({ status: 'Returned' }).eq('match_id', matchId),
          adminClient.from('item_handover_records').upsert(
            {
              match_id: typedMatch.id,
              lost_item_id: typedMatch.lost_item_id,
              found_item_id: typedMatch.found_item_id,
              contact_request_id: contactRow?.id || null,
              finder_user_id: typedMatch.finder_user_id,
              owner_user_id: typedMatch.owner_user_id,
              verified_by_user_id: authUser.id,
              handover_location:
                handoverLocation?.trim() || contactRow?.meeting_location || 'Central Library Ground Desk',
              verification_notes: verificationNotes?.trim() || null,
            },
            { onConflict: 'match_id' }
          ),
        ]);

        // Increment steward points cleanly
        for (const uid of new Set([typedMatch.finder_user_id, typedMatch.owner_user_id])) {
          const { data: p } = await adminClient
            .from('student_profiles')
            .select('steward_points')
            .eq('id', uid)
            .maybeSingle();
          if (p) {
            await adminClient
              .from('student_profiles')
              .update({ steward_points: (p.steward_points || 0) + 10 })
              .eq('id', uid);
          }
        }

        if (isAdmin) {
          await recordAdminAuditLog(
            adminClient,
            { id: authUser.id, email: authUser.email },
            'ADMIN_CONFIRM_HANDOVER',
            'item_handover_records',
            matchId,
            { lostItemId: typedMatch.lost_item_id, foundItemId: typedMatch.found_item_id }
          );
        }

        const state = await loadVisibleAppState(authUser, req.accessToken);
        return res.json({ ok: true, state });
      } catch (err: unknown) {
        return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to record handover.' });
      }
    }
  );

  // Mark Notification Read (RLS-scoped)
  app.patch(
    '/api/notifications/:id/read',
    requireVerifiedTezuAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const userClient = getSupabaseUserClient(req.accessToken!);
        await userClient
          .from('notifications')
          .update({ read: true })
          .eq('id', req.params.id);
        return res.json({ ok: true });
      } catch {
        return res.status(500).json({ error: 'Unable to update notification.' });
      }
    }
  );

  // Gemini AI Photo Auto-Fill Analysis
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
            { inlineData: { mimeType, data: cleanBase64 } },
            {
              text: `You are an AI vision assistant for CampusFind at Tezpur University. Analyze this photograph of a lost or found campus item (filename: ${
                fileName || 'upload.jpg'
              }) and extract concise structured metadata for an official lost-and-found report.`,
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
      return res.status(500).json({ error: message });
    }
  });

  // Manual Re-Evaluation of a Match Pair (Finder or Admin)
  app.post('/api/evaluate-match', requireVerifiedTezuAuth, async (req, res) => {
    try {
      const { lostItemId, foundItemId } = req.body as {
        lostItemId?: string;
        foundItemId?: string;
      };
      if (!lostItemId || !foundItemId) {
        return res.status(400).json({ error: 'Both lostItemId and foundItemId are required.' });
      }

      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'NO_API_KEY',
        });
      }

      const adminClient = getSupabaseAdminClient();
      const [{ data: lostRow }, { data: foundRow }] = await Promise.all([
        adminClient.from('lost_items').select('*').eq('id', lostItemId).maybeSingle(),
        adminClient.from('found_items').select('*').eq('id', foundItemId).maybeSingle(),
      ]);

      if (!lostRow || !foundRow) {
        return res.status(404).json({ error: 'Lost or found report could not be found in PostgreSQL.' });
      }

      const typedLost = lostRow as DbItemRow;
      const typedFound = foundRow as DbItemRow;
      const [lostImg, foundImg] = await Promise.all([
        resolveImagePartForGemini(adminClient, typedLost.image_storage_path, typedLost.image_url, rootDir),
        resolveImagePartForGemini(adminClient, typedFound.image_storage_path, typedFound.image_url, rootDir),
      ]);
      const exactSha = Boolean(
        (typedLost.image_sha256 && typedFound.image_sha256 === typedLost.image_sha256) ||
          (lostImg && foundImg && lostImg.sha256 === foundImg.sha256)
      );

      const evalRes = await evaluateImagePairWithGemini(
        ai,
        mapDbItemToCampusItem(typedLost, 'lost'),
        lostImg,
        mapDbItemToCampusItem(typedFound, 'found'),
        foundImg,
        exactSha
      );

      return res.json({
        overallScore: evalRes.overallScore,
        badgeText: evalRes.isPotentialMatch ? 'Gemini Vision Potential Match' : 'Low Visual Alignment',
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
      return res.status(500).json({ error: message });
    }
  });
}

export function respondDatabaseNotConfigured(_res: Response, missing: string[]) {
  return _res.status(503).json({
    error: `CampusFind persistent Supabase database is not configured (${missing.join(', ')} missing).`,
    code: 'SUPABASE_NOT_CONFIGURED',
    missing,
  });
}

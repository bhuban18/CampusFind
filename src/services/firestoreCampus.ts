import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AdminAuditLogEntry,
  CampusItem,
  ContactRequest,
  ItemCategory,
  ItemHandoverRecord,
  ItemStatus,
  MatchConfidenceBand,
  MatchDiagnostic,
  MatchNotification,
  MatchStatus,
  MatchVisualComparison,
  PersistedAppState,
  PotentialMatchPair,
  UserAccount,
  VisualAnalysisProfile,
} from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';
import type { AdminRoleSummary, RegisteredStudentsStats } from './auth';

function safeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function makeRefCode(type: 'lost' | 'found'): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  const tag = type === 'lost' ? 'LST' : 'FND';
  const yr = new Date().getFullYear().toString().slice(-2);
  return `TU-${tag}-${yr}${num}`;
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function toShortTime(val: unknown): string {
  const iso = toIso(val);
  try {
    return new Date(iso).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

function clip(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const s = (val ?? '').trim();
  if (!s) return fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function sanitizeVisualAnalysis(
  va?: VisualAnalysisProfile | null
): Record<string, string> | undefined {
  if (!va || !va.objectName) return undefined;
  return {
    objectCategory: clip(va.objectCategory, 80, 'Other'),
    objectName: clip(va.objectName, 140, 'Campus Item'),
    brand: clip(va.brand, 100, 'Unknown'),
    model: clip(va.model, 140, 'Unknown'),
    colorAndAppearance: clip(va.colorAndAppearance, 300, 'Not noted'),
    shapeAndDimensions: clip(va.shapeAndDimensions, 250, 'Standard'),
    buttonsLabelsFeatures: clip(va.buttonsLabelsFeatures, 350, 'None noted'),
    distinguishingMarks: clip(va.distinguishingMarks, 350, 'None visible'),
    otherCharacteristics: clip(va.otherCharacteristics, 300, 'Standard photo'),
    extractedAt: clip(va.extractedAt, 40, new Date().toISOString()),
  };
}

function sanitizeVisualComparison(
  vc?: MatchVisualComparison | null
): Record<string, unknown> | undefined {
  if (!vc) return undefined;
  const out: Record<string, unknown> = {
    sameBrandAndModel: Boolean(vc.sameBrandAndModel),
    marksCompatibility:
      vc.marksCompatibility === 'matching_unique_marks' ||
      vc.marksCompatibility === 'conflicting_unique_marks'
        ? vc.marksCompatibility
        : 'compatible_or_unclear',
    marksConflictDetected: Boolean(vc.marksConflictDetected),
    marksSummary: clip(vc.marksSummary, 500, 'No detailed marks summary.'),
    brandModelAndTypeScore: Math.min(100, Math.max(0, Math.round(vc.brandModelAndTypeScore || 0))),
    physicalMarksScore: Math.min(100, Math.max(0, Math.round(vc.physicalMarksScore || 0))),
    spatiotemporalScore: Math.min(100, Math.max(0, Math.round(vc.spatiotemporalScore || 0))),
    confidenceBandLabel: clip(vc.confidenceBandLabel, 80, 'Possible match'),
  };
  if (vc.safeguardNote) {
    out.safeguardNote = clip(vc.safeguardNote, 500);
  }
  return out;
}

function sanitizeDiagnostics(diagnostics?: MatchDiagnostic[]): MatchDiagnostic[] {
  if (!Array.isArray(diagnostics)) return [];
  return diagnostics.slice(0, 6).map((d, idx) => ({
    id: clip(d.id, 40, `diag_${idx}`),
    title: clip(d.title, 120, 'Visual Check'),
    icon: clip(d.icon, 40, 'auto_awesome'),
    score: Math.min(100, Math.max(0, Math.round(d.score || 0))),
    scoreLabel: clip(d.scoreLabel, 60, `${Math.round(d.score || 0)}%`),
    reasoning: clip(d.reasoning, 600, ''),
  }));
}

function mapItemDoc(id: string, d: Record<string, unknown>): CampusItem & { imageSha256?: string } {
  return {
    id,
    refCode: String(d.refCode || id),
    type: d.type === 'found' ? 'found' : 'lost',
    title: String(d.title || ''),
    category: String(d.category || 'Other') as ItemCategory,
    location: String(d.location || ''),
    subLocation: String(d.subLocation || ''),
    dateISO: String(d.dateISO || ''),
    dateLabel: String(d.dateLabel || ''),
    reportedDate: String(d.reportedDate || ''),
    description: String(d.description || ''),
    imageUrl: String(d.imageUrl || ''),
    imageSha256: typeof d.imageSha256 === 'string' ? d.imageSha256 : undefined,
    status: (d.status || 'Active') as ItemStatus,
    reporterId: String(d.reporterId || ''),
    reporterName: String(d.reporterName || 'TU Student'),
    reporterMeta: String(d.reporterMeta || 'Tezpur University'),
    handoverPref: (d.handoverPref || 'security_desk') as CampusItem['handoverPref'],
    matchId: typeof d.matchId === 'string' ? d.matchId : undefined,
    matchScore: typeof d.matchScore === 'number' ? d.matchScore : undefined,
    visualAnalysis: d.visualAnalysis as VisualAnalysisProfile | undefined,
    views: Number(d.views || 0),
  };
}

function mapMatchDoc(id: string, d: Record<string, unknown>): PotentialMatchPair {
  return {
    id,
    matchCode: typeof d.matchCode === 'string' ? d.matchCode : undefined,
    sessionId: String(d.sessionId || ''),
    lostItemId: String(d.lostItemId || ''),
    foundItemId: String(d.foundItemId || ''),
    finderUserId: String(d.finderUserId || ''),
    ownerUserId: String(d.ownerUserId || ''),
    overallScore: Number(d.overallScore || 0),
    confidenceBand: (d.confidenceBand || 'low_priority') as MatchConfidenceBand,
    scoreSummary: String(d.scoreSummary || 'Low-priority candidate'),
    explanation: String(d.explanation || ''),
    headline: String(d.headline || 'Potential Match'),
    subtitleLocation: String(d.subtitleLocation || ''),
    modelVersion: String(d.modelVersion || 'Gemini 4 Hydrogen VisionNet'),
    aiMode: 'gemini-ai',
    diagnostics: Array.isArray(d.diagnostics) ? (d.diagnostics as MatchDiagnostic[]) : [],
    visualComparison: d.visualComparison as MatchVisualComparison | undefined,
    status: (d.status || 'pending') as MatchStatus,
    createdAt: toIso(d.createdAt),
  };
}

function mapNotificationDoc(id: string, d: Record<string, unknown>): MatchNotification {
  return {
    id,
    recipientUserId: String(d.recipientUserId || ''),
    matchId: String(d.matchId || ''),
    lostItemId: String(d.lostItemId || ''),
    foundItemId: String(d.foundItemId || ''),
    title: String(d.title || ''),
    message: String(d.message || ''),
    read: Boolean(d.read),
    createdAt: toShortTime(d.createdAt),
  };
}

export async function sha256FromDataUrl(dataUrl: string): Promise<string | undefined> {
  try {
    const match = dataUrl.match(/^data:[^;]+;base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match || typeof crypto === 'undefined' || !crypto.subtle) return undefined;
    const bin = atob(match[1].replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

export async function loadCampusAppStateFromFirestore(
  currentUser: UserAccount | null
): Promise<PersistedAppState> {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'super_admin';
  const uid = currentUser?.id || '';

  let lostItems: CampusItem[] = [];
  let foundItems: CampusItem[] = [];

  try {
    const [lostSnap, foundSnap] = await Promise.all([
      getDocs(query(collection(db, 'lostItems'), orderBy('createdAt', 'desc'), limit(60))),
      getDocs(query(collection(db, 'foundItems'), orderBy('createdAt', 'desc'), limit(60))),
    ]);
    lostItems = lostSnap.docs.map((docSnap) =>
      mapItemDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
    );
    foundItems = foundSnap.docs.map((docSnap) =>
      mapItemDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'lostItems|foundItems');
  }

  let items: CampusItem[] = [...lostItems, ...foundItems];
  let matches: PotentialMatchPair[] = [];
  let notifications: MatchNotification[] = [];
  let contactRequests: ContactRequest[] = [];
  let handovers: ItemHandoverRecord[] = [];

  if (currentUser && uid) {
    // Load own private item proofs (or all for admin)
    try {
      const privQuery = isAdmin
        ? query(collection(db, 'itemPrivateDetails'), limit(100))
        : query(
            collection(db, 'itemPrivateDetails'),
            where('reporterId', '==', uid),
            limit(60)
          );
      const privSnap = await getDocs(privQuery);
      const proofByItemId = new Map<string, string>();
      for (const s of privSnap.docs) {
        const pd = s.data() as { itemId?: string; confidentialProof?: string };
        if (pd.itemId && pd.confidentialProof) {
          proofByItemId.set(pd.itemId, pd.confidentialProof);
        }
      }
      items = items.map((it) =>
        proofByItemId.has(it.id) ? { ...it, confidentialProof: proofByItemId.get(it.id) } : it
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'itemPrivateDetails');
    }

    // Load matches (dual scoped queries for non-admins)
    try {
      const matchMap = new Map<string, PotentialMatchPair>();
      if (isAdmin) {
        const snap = await getDocs(query(collection(db, 'matches'), limit(100)));
        for (const s of snap.docs) {
          matchMap.set(s.id, mapMatchDoc(s.id, s.data() as Record<string, unknown>));
        }
      } else {
        const [asFinder, asOwner] = await Promise.all([
          getDocs(query(collection(db, 'matches'), where('finderUserId', '==', uid), limit(50))),
          getDocs(query(collection(db, 'matches'), where('ownerUserId', '==', uid), limit(50))),
        ]);
        for (const s of [...asFinder.docs, ...asOwner.docs]) {
          matchMap.set(s.id, mapMatchDoc(s.id, s.data() as Record<string, unknown>));
        }
      }
      matches = Array.from(matchMap.values()).sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'matches');
    }

    // Load notifications
    try {
      const notifQuery = isAdmin
        ? query(collection(db, 'notifications'), limit(100))
        : query(
            collection(db, 'notifications'),
            where('recipientUserId', '==', uid),
            limit(50)
          );
      const nSnap = await getDocs(notifQuery);
      notifications = nSnap.docs.map((s) =>
        mapNotificationDoc(s.id, s.data() as Record<string, unknown>)
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'notifications');
    }

    // Load contact requests + messages subcollection
    try {
      const reqMap = new Map<string, Record<string, unknown>>();
      if (isAdmin) {
        const snap = await getDocs(query(collection(db, 'contactRequests'), limit(100)));
        for (const s of snap.docs) reqMap.set(s.id, { id: s.id, ...s.data() });
      } else {
        const [asFinder, asOwner] = await Promise.all([
          getDocs(
            query(collection(db, 'contactRequests'), where('finderUserId', '==', uid), limit(50))
          ),
          getDocs(
            query(collection(db, 'contactRequests'), where('ownerUserId', '==', uid), limit(50))
          ),
        ]);
        for (const s of [...asFinder.docs, ...asOwner.docs]) {
          reqMap.set(s.id, { id: s.id, ...s.data() });
        }
      }

      const hydrated: ContactRequest[] = [];
      for (const [reqId, r] of reqMap.entries()) {
        let messages: ContactRequest['messages'] = [];
        try {
          const msgSnap = await getDocs(
            query(
              collection(db, 'contactRequests', reqId, 'messages'),
              orderBy('createdAt', 'asc'),
              limit(50)
            )
          );
          messages = msgSnap.docs.map((ms) => {
            const md = ms.data() as Record<string, unknown>;
            return {
              id: ms.id,
              senderId: String(md.senderId || ''),
              senderName: String(md.senderName || ''),
              text: String(md.text || ''),
              time: String(md.time || toShortTime(md.createdAt)),
            };
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, `contactRequests/${reqId}/messages`);
        }
        hydrated.push({
          id: reqId,
          matchId: String(r.matchId || reqId),
          lostItemId: String(r.lostItemId || ''),
          foundItemId: String(r.foundItemId || ''),
          finderUserId: String(r.finderUserId || ''),
          finderName: String(r.finderName || 'Finder'),
          ownerUserId: String(r.ownerUserId || ''),
          ownerName: String(r.ownerName || 'Owner'),
          meetingLocation: String(r.meetingLocation || ''),
          status: (r.status || 'Sent') as ContactRequest['status'],
          createdAt: toShortTime(r.createdAt),
          messages,
        });
      }
      contactRequests = hydrated;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'contactRequests');
    }

    // Load handover records
    try {
      const hoMap = new Map<string, ItemHandoverRecord>();
      const toHo = (id: string, d: Record<string, unknown>): ItemHandoverRecord => ({
        id,
        matchId: String(d.matchId || ''),
        lostItemId: String(d.lostItemId || ''),
        foundItemId: String(d.foundItemId || ''),
        finderUserId: String(d.finderUserId || ''),
        ownerUserId: String(d.ownerUserId || ''),
        verifiedByUserId: typeof d.verifiedByUserId === 'string' ? d.verifiedByUserId : undefined,
        handoverLocation: String(d.handoverLocation || ''),
        verificationNotes:
          typeof d.verificationNotes === 'string' ? d.verificationNotes : undefined,
        handedOverAt: toIso(d.handedOverAt),
      });
      if (isAdmin) {
        const snap = await getDocs(query(collection(db, 'handovers'), limit(100)));
        for (const s of snap.docs) hoMap.set(s.id, toHo(s.id, s.data() as Record<string, unknown>));
      } else {
        const [asFinder, asOwner] = await Promise.all([
          getDocs(query(collection(db, 'handovers'), where('finderUserId', '==', uid), limit(50))),
          getDocs(query(collection(db, 'handovers'), where('ownerUserId', '==', uid), limit(50))),
        ]);
        for (const s of [...asFinder.docs, ...asOwner.docs]) {
          hoMap.set(s.id, toHo(s.id, s.data() as Record<string, unknown>));
        }
      }
      handovers = Array.from(hoMap.values());
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'handovers');
    }
  }

  return {
    items,
    matches,
    notifications,
    contactRequests,
    handovers,
    users: currentUser ? [currentUser] : [],
    currentUserId: uid,
  };
}

export interface CreateFirestoreReportInput {
  type: 'lost' | 'found';
  title: string;
  category: ItemCategory;
  location: string;
  subLocation: string;
  dateISO: string;
  dateLabel: string;
  reportedDate: string;
  description: string;
  imageUrl: string;
  confidentialProof?: string;
  handoverPref?: 'security_desk' | 'library_counter' | 'direct_supervised';
  visualAnalysis?: VisualAnalysisProfile;
}

interface AiCandidateMatchResponse {
  targetVisualAnalysis: VisualAnalysisProfile | null;
  targetImageSha256?: string | null;
  matchingStatus: 'matched' | 'no_match' | 'no_candidates';
  modelVersion: string;
  matches: Array<{
    lostItemId: string;
    foundItemId: string;
    ownerUserId: string;
    finderUserId: string;
    overallScore: number;
    confidenceBand: MatchConfidenceBand;
    confidenceBandLabel: string;
    scoreSummary: string;
    explanation: string;
    headline: string;
    subtitleLocation: string;
    modelVersion: string;
    diagnostics: MatchDiagnostic[];
    visualComparison?: MatchVisualComparison;
  }>;
}

export async function createReportAndRunFirestoreMatching(
  input: CreateFirestoreReportInput,
  currentUser: UserAccount,
  allItems: CampusItem[]
): Promise<{
  item: CampusItem;
  matches: PotentialMatchPair[];
  notifications: MatchNotification[];
  matchingStatus: 'matched' | 'no_match' | 'no_candidates' | 'error';
  matchingError?: string;
  state: PersistedAppState;
}> {
  if (input.imageUrl.length > 350000) {
    throw new Error('Compressed photograph exceeds Firestore document size limit (350 KB). Please try a smaller photo.');
  }

  const colName = input.type === 'lost' ? 'lostItems' : 'foundItems';
  const itemId = safeId(input.type);
  const refCode = makeRefCode(input.type);
  const imageSha256 = await sha256FromDataUrl(input.imageUrl);
  const sanitizedVa = sanitizeVisualAnalysis(input.visualAnalysis);

  const itemPayload: Record<string, unknown> = {
    id: itemId,
    refCode,
    type: input.type,
    title: clip(input.title, 160),
    category: input.category,
    location: clip(input.location, 120),
    subLocation: clip(input.subLocation, 160, `${input.location} Main Area`),
    dateISO: clip(input.dateISO, 20),
    dateLabel: clip(input.dateLabel, 80),
    reportedDate: clip(input.reportedDate, 60),
    description: clip(input.description, 2000),
    imageUrl: input.imageUrl,
    handoverPref: input.handoverPref || 'security_desk',
    status: 'Active',
    reporterId: currentUser.id,
    reporterName: clip(currentUser.name, 120, 'TU Student'),
    reporterMeta: clip(`${currentUser.department} • ${currentUser.hostel}`, 160, 'Tezpur University'),
    views: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (imageSha256) itemPayload.imageSha256 = imageSha256;
  if (sanitizedVa) itemPayload.visualAnalysis = sanitizedVa;

  const batch = writeBatch(db);
  batch.set(doc(db, colName, itemId), itemPayload);
  if (input.confidentialProof && input.confidentialProof.trim()) {
    batch.set(doc(db, 'itemPrivateDetails', itemId), {
      itemId,
      reporterId: currentUser.id,
      itemType: input.type,
      confidentialProof: clip(input.confidentialProof, 1000),
      createdAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${itemId}`);
  }

  const savedItem: CampusItem & { imageSha256?: string } = {
    id: itemId,
    refCode,
    type: input.type,
    title: String(itemPayload.title),
    category: input.category,
    location: String(itemPayload.location),
    subLocation: String(itemPayload.subLocation),
    dateISO: String(itemPayload.dateISO),
    dateLabel: String(itemPayload.dateLabel),
    reportedDate: String(itemPayload.reportedDate),
    description: String(itemPayload.description),
    imageUrl: input.imageUrl,
    imageSha256,
    status: 'Active',
    reporterId: currentUser.id,
    reporterName: String(itemPayload.reporterName),
    reporterMeta: String(itemPayload.reporterMeta),
    confidentialProof: input.confidentialProof?.trim() || undefined,
    handoverPref: input.handoverPref || 'security_desk',
    visualAnalysis: sanitizedVa as VisualAnalysisProfile | undefined,
    views: 0,
  };

  // Query opposite-category active items from Firestore for real AI comparison
  const oppCol = input.type === 'lost' ? 'foundItems' : 'lostItems';
  let candidates: Array<CampusItem & { imageSha256?: string }> = [];
  try {
    const oppSnap = await getDocs(
      query(collection(db, oppCol), where('status', '!=', 'Returned'), limit(60))
    );
    candidates = oppSnap.docs
      .map((s) => mapItemDoc(s.id, s.data() as Record<string, unknown>))
      .filter((c) => c.id !== itemId && c.status !== 'Returned');
  } catch {
    candidates = allItems.filter(
      (it) => it.type !== input.type && it.status !== 'Returned' && it.id !== itemId
    );
  }

  const createdMatches: PotentialMatchPair[] = [];
  const createdNotifs: MatchNotification[] = [];
  let matchingStatus: 'matched' | 'no_match' | 'no_candidates' | 'error' = 'no_candidates';
  let matchingError: string | undefined;

  if (candidates.length > 0) {
    try {
      const aiRes = await safeFetchJson<AiCandidateMatchResponse>('/api/ai/match-candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetItem: savedItem,
          targetImageSha256: imageSha256,
          candidates,
        }),
      });

      const updatedTargetVa = sanitizeVisualAnalysis(aiRes.targetVisualAnalysis);
      if (updatedTargetVa && !sanitizedVa) {
        await updateDoc(doc(db, colName, itemId), {
          visualAnalysis: updatedTargetVa,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      matchingStatus = aiRes.matchingStatus;

      if (Array.isArray(aiRes.matches) && aiRes.matches.length > 0) {
        const sessionId = safeId('sess').slice(0, 24);
        const matchBatch = writeBatch(db);
        const top = aiRes.matches[0];
        const topMatchId = `${top.lostItemId}_${top.foundItemId}`;

        for (const m of aiRes.matches.slice(0, 8)) {
          const matchId = `${m.lostItemId}_${m.foundItemId}`;
          if (matchId.length > 128) continue;

          const cleanScore = Math.min(100, Math.max(0, Math.round(m.overallScore)));
          const matchData: Record<string, unknown> = {
            id: matchId,
            matchCode: `MCH-${Math.floor(1000 + Math.random() * 9000)}`,
            sessionId,
            lostItemId: m.lostItemId,
            foundItemId: m.foundItemId,
            finderUserId: m.finderUserId,
            ownerUserId: m.ownerUserId,
            overallScore: cleanScore,
            confidenceBand: m.confidenceBand,
            scoreSummary: clip(m.scoreSummary || m.confidenceBandLabel, 100),
            explanation: clip(m.explanation, 2000),
            headline: clip(m.headline, 240),
            subtitleLocation: clip(m.subtitleLocation, 240),
            modelVersion: clip(m.modelVersion || aiRes.modelVersion, 100),
            aiMode: 'gemini-ai',
            diagnostics: sanitizeDiagnostics(m.diagnostics),
            status: 'pending',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          const sanitizedVc = sanitizeVisualComparison(m.visualComparison);
          if (sanitizedVc) matchData.visualComparison = sanitizedVc;

          matchBatch.set(doc(db, 'matches', matchId), matchData);

          const notifId = `${m.finderUserId}_${matchId}`.slice(0, 128);
          matchBatch.set(doc(db, 'notifications', notifId), {
            id: notifId,
            recipientUserId: m.finderUserId,
            matchId,
            lostItemId: m.lostItemId,
            foundItemId: m.foundItemId,
            title: clip(`${m.scoreSummary} (${cleanScore}%)`, 160),
            message: clip(
              `Gemini AI suggested a candidate pair: ${m.headline}. Review photos and unique marks before contacting the owner.`,
              1000
            ),
            read: false,
            createdAt: serverTimestamp(),
          });

          createdMatches.push({
            id: matchId,
            matchCode: String(matchData.matchCode),
            sessionId,
            lostItemId: m.lostItemId,
            foundItemId: m.foundItemId,
            finderUserId: m.finderUserId,
            ownerUserId: m.ownerUserId,
            overallScore: cleanScore,
            confidenceBand: m.confidenceBand,
            scoreSummary: String(matchData.scoreSummary),
            explanation: String(matchData.explanation),
            headline: String(matchData.headline),
            subtitleLocation: String(matchData.subtitleLocation),
            modelVersion: String(matchData.modelVersion),
            aiMode: 'gemini-ai',
            diagnostics: matchData.diagnostics as MatchDiagnostic[],
            visualComparison: sanitizedVc as MatchVisualComparison | undefined,
            status: 'pending',
            createdAt: new Date().toISOString(),
          });

          createdNotifs.push({
            id: notifId,
            recipientUserId: m.finderUserId,
            matchId,
            lostItemId: m.lostItemId,
            foundItemId: m.foundItemId,
            title: `${m.scoreSummary} (${cleanScore}%)`,
            message: `Gemini AI suggested a candidate pair: ${m.headline}.`,
            createdAt: new Date().toLocaleString('en-IN'),
            read: false,
          });
        }

        // Update top match pointers atomically with match creation
        const topScore = Math.min(100, Math.max(0, Math.round(top.overallScore)));
        matchBatch.update(doc(db, 'lostItems', top.lostItemId), {
          status: 'Potential Match',
          matchId: topMatchId,
          matchScore: topScore,
          updatedAt: serverTimestamp(),
        });
        matchBatch.update(doc(db, 'foundItems', top.foundItemId), {
          status: 'Potential Match',
          matchId: topMatchId,
          matchScore: topScore,
          updatedAt: serverTimestamp(),
        });

        try {
          await matchBatch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'matches');
        }
      }
    } catch (err: unknown) {
      matchingStatus = 'error';
      matchingError = err instanceof Error ? err.message : 'AI matching unavailable.';
    }
  }

  const nextState = await loadCampusAppStateFromFirestore(currentUser);
  return {
    item: savedItem,
    matches: createdMatches,
    notifications: createdNotifs,
    matchingStatus,
    matchingError,
    state: nextState,
  };
}

export async function updateMatchDecisionInFirestore(
  matchId: string,
  decision: 'accept' | 'reject',
  currentUser: UserAccount
): Promise<PersistedAppState> {
  const path = `matches/${matchId}`;
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      status: decision === 'accept' ? 'accepted' : 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return loadCampusAppStateFromFirestore(currentUser);
}

export async function updateMatchEvaluationInFirestore(
  matchId: string,
  update: {
    overallScore: number;
    confidenceBand: MatchConfidenceBand;
    scoreSummary: string;
    explanation: string;
    diagnostics: MatchDiagnostic[];
    visualComparison?: MatchVisualComparison;
    modelVersion: string;
  }
): Promise<void> {
  const path = `matches/${matchId}`;
  const payload: Record<string, unknown> = {
    overallScore: Math.min(100, Math.max(0, Math.round(update.overallScore))),
    confidenceBand: update.confidenceBand,
    scoreSummary: clip(update.scoreSummary, 100),
    explanation: clip(update.explanation, 2000),
    diagnostics: sanitizeDiagnostics(update.diagnostics),
    modelVersion: clip(update.modelVersion, 100),
    updatedAt: serverTimestamp(),
  };
  const vc = sanitizeVisualComparison(update.visualComparison);
  if (vc) payload.visualComparison = vc;
  try {
    await updateDoc(doc(db, 'matches', matchId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function sendContactRequestInFirestore(
  match: PotentialMatchPair,
  lostItem: CampusItem,
  meetingLocation: string,
  messageText: string,
  currentUser: UserAccount
): Promise<PersistedAppState> {
  const requestId = match.id;
  const msgId = safeId('msg');
  const nowTime = new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'contactRequests', requestId), {
    id: requestId,
    matchId: match.id,
    lostItemId: match.lostItemId,
    foundItemId: match.foundItemId,
    finderUserId: match.finderUserId,
    finderName: clip(currentUser.name, 120, 'Finder'),
    ownerUserId: match.ownerUserId,
    ownerName: clip(lostItem.reporterName, 120, 'Owner'),
    meetingLocation: clip(meetingLocation, 160),
    status: 'Sent',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'contactRequests', requestId, 'messages', msgId), {
    id: msgId,
    senderId: currentUser.id,
    senderName: clip(currentUser.name, 120, 'Finder'),
    text: clip(messageText, 1500),
    time: nowTime,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'matches', match.id), {
    status: 'contacted',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'lostItems', match.lostItemId), {
    status: 'Contacted',
    matchId: match.id,
    matchScore: match.overallScore,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'foundItems', match.foundItemId), {
    status: 'Contacted',
    matchId: match.id,
    matchScore: match.overallScore,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `contactRequests/${requestId}`);
  }
  return loadCampusAppStateFromFirestore(currentUser);
}

export async function replyContactRequestInFirestore(
  requestId: string,
  text: string,
  currentUser: UserAccount,
  currentStatus?: ContactRequest['status']
): Promise<PersistedAppState> {
  const msgId = safeId('msg');
  const path = `contactRequests/${requestId}/messages/${msgId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'contactRequests', requestId, 'messages', msgId), {
      id: msgId,
      senderId: currentUser.id,
      senderName: clip(currentUser.name, 120),
      text: clip(text, 1500),
      time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      createdAt: serverTimestamp(),
    });
    if (!currentStatus || currentStatus === 'Sent') {
      batch.update(doc(db, 'contactRequests', requestId), {
        status: 'Acknowledged',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return loadCampusAppStateFromFirestore(currentUser);
}

export async function markMatchReturnedInFirestore(
  match: PotentialMatchPair,
  meetingLocation: string,
  currentUser: UserAccount,
  hasContactRequest: boolean
): Promise<PersistedAppState> {
  const handoverId = `ho_${match.id}`.slice(0, 128);
  const batch = writeBatch(db);

  batch.set(doc(db, 'handovers', handoverId), {
    id: handoverId,
    matchId: match.id,
    lostItemId: match.lostItemId,
    foundItemId: match.foundItemId,
    finderUserId: match.finderUserId,
    ownerUserId: match.ownerUserId,
    verifiedByUserId: currentUser.id,
    handoverLocation: clip(meetingLocation, 160, 'Campus Security Gate 1'),
    verificationNotes: 'Physical verification completed via CampusFind portal.',
    handedOverAt: serverTimestamp(),
  });
  batch.update(doc(db, 'matches', match.id), {
    status: 'returned',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'lostItems', match.lostItemId), {
    status: 'Returned',
    matchId: match.id,
    matchScore: match.overallScore,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'foundItems', match.foundItemId), {
    status: 'Returned',
    matchId: match.id,
    matchScore: match.overallScore,
    updatedAt: serverTimestamp(),
  });
  if (hasContactRequest) {
    batch.update(doc(db, 'contactRequests', match.id), {
      status: 'Returned',
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `handovers/${handoverId}`);
  }
  return loadCampusAppStateFromFirestore(currentUser);
}

export async function updateReportItemInFirestore(
  updated: CampusItem,
  currentUser: UserAccount
): Promise<PersistedAppState> {
  const colName = updated.type === 'lost' ? 'lostItems' : 'foundItems';
  const path = `${colName}/${updated.id}`;
  const payload: Record<string, unknown> = {
    title: clip(updated.title, 160),
    category: updated.category,
    location: clip(updated.location, 120),
    subLocation: clip(updated.subLocation, 160),
    dateISO: clip(updated.dateISO, 20),
    dateLabel: clip(updated.dateLabel, 80),
    reportedDate: clip(updated.reportedDate, 60),
    description: clip(updated.description, 2000),
    handoverPref: updated.handoverPref || 'security_desk',
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(doc(db, colName, updated.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return loadCampusAppStateFromFirestore(currentUser);
}

export async function deleteReportItemInFirestore(
  item: CampusItem,
  currentUser: UserAccount
): Promise<PersistedAppState> {
  const colName = item.type === 'lost' ? 'lostItems' : 'foundItems';
  const path = `${colName}/${item.id}`;
  try {
    await deleteDoc(doc(db, colName, item.id));
    await deleteDoc(doc(db, 'itemPrivateDetails', item.id)).catch(() => undefined);
    if (currentUser.role === 'admin' || currentUser.role === 'super_admin') {
      await appendAdminAuditLog(currentUser, 'DELETE_REPORT', colName, item.id, {
        title: item.title,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
  return loadCampusAppStateFromFirestore(currentUser);
}

export async function adminResolveItemInFirestore(
  item: CampusItem,
  currentUser: UserAccount
): Promise<PersistedAppState> {
  const colName = item.type === 'lost' ? 'lostItems' : 'foundItems';
  const path = `${colName}/${item.id}`;
  try {
    await updateDoc(doc(db, colName, item.id), {
      status: 'Returned',
      updatedAt: serverTimestamp(),
    });
    await appendAdminAuditLog(currentUser, 'RESOLVE_REPORT', colName, item.id, {
      title: item.title,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return loadCampusAppStateFromFirestore(currentUser);
}

export async function markNotificationReadInFirestore(notifId: string): Promise<void> {
  const path = `notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function appendAdminAuditLog(
  actor: UserAccount,
  action: string,
  targetType: string,
  targetId?: string,
  details?: Record<string, unknown>
): Promise<void> {
  const logId = safeId('log');
  const payload: Record<string, unknown> = {
    id: logId,
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: clip(action, 100),
    targetType: clip(targetType, 80),
    createdAt: serverTimestamp(),
  };
  if (targetId) payload.targetId = clip(targetId, 128);
  if (details) payload.details = details;
  try {
    await setDoc(doc(db, 'auditLogs', logId), payload);
  } catch {
    // Non-blocking audit write
  }
}

// -----------------------------------------------------------------------------
// Admin-Only Queries (Firestore Rules strictly enforce isAdmin() / isSuperAdmin())
// -----------------------------------------------------------------------------
export async function fetchAdminStudentsFromFirestore(): Promise<{
  stats: RegisteredStudentsStats;
  students: UserAccount[];
}> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    const students: UserAccount[] = snap.docs.map((s) => {
      const d = s.data() as Record<string, unknown>;
      return {
        id: s.id,
        name: String(d.name || 'Student'),
        initials: String(d.initials || 'TU'),
        rollNo: String(d.rollNo || ''),
        department: String(d.department || ''),
        hostel: String(d.hostel || ''),
        email: String(d.email || ''),
        emailVerified: Boolean(d.emailVerified),
        role: 'student',
        stewardPoints: Number(d.stewardPoints || 0),
        registeredAt: toIso(d.createdAt),
      };
    });
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    return {
      students,
      stats: {
        totalRegisteredStudents: students.length,
        verifiedStudents: students.filter((s) => s.emailVerified).length,
        pendingVerificationStudents: students.filter((s) => !s.emailVerified).length,
        recentRegistrations24h: students.filter(
          (s) => s.registeredAt && new Date(s.registeredAt).getTime() >= cutoff24h
        ).length,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function deleteAdminStudentFromFirestore(
  studentId: string,
  actor: UserAccount
): Promise<{ stats: RegisteredStudentsStats; students: UserAccount[] }> {
  try {
    await deleteDoc(doc(db, 'users', studentId));
    await appendAdminAuditLog(actor, 'DELETE_STUDENT_PROFILE', 'users', studentId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${studentId}`);
  }
  return fetchAdminStudentsFromFirestore();
}

export async function fetchAdminRolesFromFirestore(): Promise<AdminRoleSummary[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((s) => {
      const d = s.data() as Record<string, unknown>;
      return {
        user_id: s.id,
        email: String(d.email || ''),
        role: d.role === 'super_admin' ? 'super_admin' : 'admin',
        is_founder: Boolean(d.isFounder),
        permissions: Array.isArray(d.permissions) ? (d.permissions as string[]) : [],
        provisioned_at: toIso(d.provisionedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }
}

export async function grantAdminRoleInFirestore(
  email: string,
  actor: UserAccount
): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const snap = await getDocs(
    query(collection(db, 'users'), where('email', '==', normalized), limit(1))
  );
  if (snap.empty) {
    throw new Error(
      `No registered student profile found for ${normalized}. Ask them to sign in with Google once first.`
    );
  }
  const targetId = snap.docs[0].id;
  try {
    await setDoc(doc(db, 'admins', targetId), {
      userId: targetId,
      email: normalized,
      role: 'admin',
      isFounder: false,
      permissions: ['manage_reports', 'manage_students', 'view_audit_logs'],
      provisionedAt: serverTimestamp(),
    });
    await appendAdminAuditLog(actor, 'GRANT_ADMIN_ROLE', 'admins', targetId, { email: normalized });
    return `Granted administrator access to ${normalized}.`;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${targetId}`);
  }
}

export async function revokeAdminRoleInFirestore(
  targetUserId: string,
  actor: UserAccount
): Promise<void> {
  const targetDoc = await getDoc(doc(db, 'admins', targetUserId));
  if (targetDoc.exists() && targetDoc.data()?.isFounder === true) {
    throw new Error('Founder Super Admin role cannot be revoked.');
  }
  try {
    await deleteDoc(doc(db, 'admins', targetUserId));
    await appendAdminAuditLog(actor, 'REVOKE_ADMIN_ROLE', 'admins', targetUserId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${targetUserId}`);
  }
}

export async function fetchAdminAuditLogsFromFirestore(): Promise<AdminAuditLogEntry[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(50))
    );
    return snap.docs.map((s) => {
      const d = s.data() as Record<string, unknown>;
      return {
        id: s.id,
        actorUserId: typeof d.actorUserId === 'string' ? d.actorUserId : undefined,
        actorEmail: String(d.actorEmail || ''),
        action: String(d.action || ''),
        targetType: String(d.targetType || ''),
        targetId: typeof d.targetId === 'string' ? d.targetId : undefined,
        details: (d.details as Record<string, unknown>) || {},
        createdAt: toIso(d.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'auditLogs');
  }
}

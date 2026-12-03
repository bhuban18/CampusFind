import { INITIAL_STATE } from '../data/mockData';
import {
  CampusItem,
  ContactRequest,
  MatchNotification,
  PersistedAppState,
  PotentialMatchPair,
} from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';

const LOCAL_STORAGE_KEY = 'campusfind_tu_portal_v3';
const LEGACY_STORAGE_KEYS = ['campusfind_tu_prototype_v2'];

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

export function sanitizePersistedState(
  raw: Partial<PersistedAppState> | null | undefined
): PersistedAppState {
  const rawItems = Array.isArray(raw?.items) ? raw.items : [];
  const items: CampusItem[] = rawItems.filter(
    (item): item is CampusItem =>
      Boolean(item) &&
      typeof item.id === 'string' &&
      !(item as CampusItem & { isDemoSample?: boolean }).isDemoSample &&
      !LEGACY_DEMO_ITEM_IDS.has(item.id)
  );
  const validItemIds = new Set(items.map((i) => i.id));

  const rawMatches = Array.isArray(raw?.matches) ? raw.matches : [];
  const matches: PotentialMatchPair[] = rawMatches
    .filter(
      (m): m is PotentialMatchPair =>
        Boolean(m) &&
        typeof m.id === 'string' &&
        !LEGACY_DEMO_MATCH_IDS.has(m.id) &&
        validItemIds.has(m.lostItemId) &&
        validItemIds.has(m.foundItemId)
    )
    .map((m) => ({ ...m, aiMode: 'gemini-ai' as const }));

  const validMatchIds = new Set(matches.map((m) => m.id));

  const rawNotifications = Array.isArray(raw?.notifications) ? raw.notifications : [];
  const notifications: MatchNotification[] = rawNotifications.filter(
    (n): n is MatchNotification =>
      Boolean(n) &&
      typeof n.id === 'string' &&
      !LEGACY_DEMO_NOTIF_IDS.has(n.id) &&
      validMatchIds.has(n.matchId)
  );

  const rawContactRequests = Array.isArray(raw?.contactRequests) ? raw.contactRequests : [];
  const contactRequests: ContactRequest[] = rawContactRequests.filter(
    (r): r is ContactRequest =>
      Boolean(r) &&
      typeof r.id === 'string' &&
      !LEGACY_DEMO_REQUEST_IDS.has(r.id) &&
      validItemIds.has(r.lostItemId) &&
      validItemIds.has(r.foundItemId)
  );

  return {
    items,
    matches,
    notifications,
    contactRequests,
    users: Array.isArray(raw?.users) ? raw.users : [],
    currentUserId: typeof raw?.currentUserId === 'string' ? raw.currentUserId : '',
  };
}

export async function loadAppState(): Promise<{
  state: PersistedAppState;
  storageSource: 'server-json' | 'localStorage' | 'empty';
}> {
  try {
    for (const oldKey of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(oldKey);
    }
  } catch {
    // ignore storage access issues
  }

  // Always load authoritative data from server first
  try {
    const json = await safeFetchJson<{
      exists: boolean;
      data?: Partial<PersistedAppState>;
    }>('/api/state');

    if (json.data) {
      return {
        state: sanitizePersistedState(json.data),
        storageSource: json.exists ? 'server-json' : 'empty',
      };
    }
  } catch {
    // Fallback to localStorage only if server unreachable
  }

  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedAppState>;
      return {
        state: sanitizePersistedState(parsed),
        storageSource: 'localStorage',
      };
    }
  } catch {
    // ignore
  }

  return { state: INITIAL_STATE, storageSource: 'empty' };
}

export async function saveAppState(
  state: PersistedAppState,
  sessionToken?: string | null
): Promise<void> {
  const sanitized = sanitizePersistedState(state);
  const domainPayload = {
    items: sanitized.items,
    matches: sanitized.matches,
    notifications: sanitized.notifications,
    contactRequests: sanitized.contactRequests,
  };

  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(domainPayload));
  } catch {
    // ignore storage quota errors
  }

  if (!sessionToken) return;

  try {
    await safeFetchJson<{ ok: boolean }>('/api/state', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(domainPayload),
    });
  } catch {
    // non-fatal if offline; localStorage still saved
  }
}

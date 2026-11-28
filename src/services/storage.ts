import { INITIAL_STATE } from '../data/mockData';
import { PersistedAppState } from '../types';

const LOCAL_STORAGE_KEY = 'campusfind_tu_prototype_v2';

export async function loadAppState(): Promise<{
  state: PersistedAppState;
  storageSource: 'server-json' | 'localStorage' | 'seed';
}> {
  // Try server persistence first
  try {
    const res = await fetch('/api/state');
    if (res.ok) {
      const json = (await res.json()) as {
        exists: boolean;
        users?: PersistedAppState['users'];
        data?: Partial<PersistedAppState>;
      };
      if (json.exists && json.data && Array.isArray(json.data.items)) {
        const merged: PersistedAppState = {
          items: json.data.items,
          matches: json.data.matches || INITIAL_STATE.matches,
          notifications: json.data.notifications || INITIAL_STATE.notifications,
          contactRequests: json.data.contactRequests || INITIAL_STATE.contactRequests,
          users: json.data.users || json.users || INITIAL_STATE.users,
          currentUserId: INITIAL_STATE.currentUserId,
        };
        return { state: merged, storageSource: 'server-json' };
      }
      if (json.users && Array.isArray(json.users)) {
        return {
          state: { ...INITIAL_STATE, users: json.users },
          storageSource: 'seed',
        };
      }
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedAppState;
      if (parsed && Array.isArray(parsed.items)) {
        return {
          state: { ...parsed, users: INITIAL_STATE.users },
          storageSource: 'localStorage',
        };
      }
    }
  } catch {
    // Fallback to initial seed
  }

  return { state: INITIAL_STATE, storageSource: 'seed' };
}

export async function saveAppState(state: PersistedAppState): Promise<void> {
  const domainPayload = {
    items: state.items,
    matches: state.matches,
    notifications: state.notifications,
    contactRequests: state.contactRequests,
  };

  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(domainPayload));
  } catch {
    // ignore storage quota errors
  }

  try {
    await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(domainPayload),
    });
  } catch {
    // non-fatal if offline; localStorage still saved
  }
}

export function resetAppState(): PersistedAppState {
  try {
    localStorage.removeItem(LOCAL_STORAGE_KEY);
  } catch {
    // ignore
  }
  void saveAppState(INITIAL_STATE);
  return INITIAL_STATE;
}

import { INITIAL_STATE } from '../data/mockData';
import { CampusItem, PersistedAppState } from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';

export async function loadAppState(sessionToken?: string | null): Promise<{
  state: PersistedAppState;
  backendConfigured: boolean;
  errorMessage?: string;
}> {
  try {
    const json = await safeFetchJson<{
      exists: boolean;
      data?: Partial<PersistedAppState>;
    }>('/api/state', {
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
    });

    return {
      state: {
        items: Array.isArray(json.data?.items) ? json.data!.items : [],
        matches: Array.isArray(json.data?.matches) ? json.data!.matches : [],
        notifications: Array.isArray(json.data?.notifications) ? json.data!.notifications : [],
        contactRequests: Array.isArray(json.data?.contactRequests)
          ? json.data!.contactRequests
          : [],
        handovers: Array.isArray(json.data?.handovers) ? json.data!.handovers : [],
        users: Array.isArray(json.data?.users) ? json.data!.users : [],
        currentUserId:
          typeof json.data?.currentUserId === 'string' ? json.data!.currentUserId : '',
      },
      backendConfigured: true,
    };
  } catch (err: unknown) {
    const typed = err as Error & { code?: string };
    return {
      state: INITIAL_STATE,
      backendConfigured: typed.code !== 'SUPABASE_NOT_CONFIGURED',
      errorMessage: typed.message || 'Unable to load CampusFind database.',
    };
  }
}

export async function updateReportItem(
  itemId: string,
  updates: Partial<CampusItem>,
  sessionToken: string
): Promise<PersistedAppState> {
  const res = await safeFetchJson<{ ok: boolean; state: PersistedAppState }>(
    `/api/reports/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(updates),
    }
  );
  return res.state;
}

export async function deleteReportItem(
  itemId: string,
  sessionToken: string
): Promise<PersistedAppState> {
  const res = await safeFetchJson<{ ok: boolean; state: PersistedAppState }>(
    `/api/reports/${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
      },
    }
  );
  return res.state;
}

export async function adminResolveReportItem(
  itemId: string,
  sessionToken: string
): Promise<PersistedAppState> {
  const res = await safeFetchJson<{ ok: boolean; state: PersistedAppState }>(
    `/api/admin/reports/${encodeURIComponent(itemId)}/resolve`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
      },
    }
  );
  return res.state;
}

export async function submitMatchDecision(
  matchId: string,
  decision: 'accept' | 'reject',
  sessionToken: string
): Promise<PersistedAppState> {
  const res = await safeFetchJson<{ ok: boolean; state: PersistedAppState }>(
    `/api/matches/${encodeURIComponent(matchId)}/decision`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ decision }),
    }
  );
  return res.state;
}

export async function sendMatchContactRequest(
  matchId: string,
  meetingLocation: string,
  messageText: string,
  sessionToken: string
): Promise<PersistedAppState> {
  const res = await safeFetchJson<{ ok: boolean; state: PersistedAppState }>(
    `/api/matches/${encodeURIComponent(matchId)}/contact`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ meetingLocation, messageText }),
    }
  );
  return res.state;
}

export async function replyToContactRequest(
  requestId: string,
  text: string,
  sessionToken: string
): Promise<PersistedAppState> {
  const res = await safeFetchJson<{ ok: boolean; state: PersistedAppState }>(
    `/api/contact-requests/${encodeURIComponent(requestId)}/reply`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ text }),
    }
  );
  return res.state;
}

export async function markMatchReturned(
  matchId: string,
  sessionToken: string,
  verificationNotes?: string
): Promise<PersistedAppState> {
  const res = await safeFetchJson<{ ok: boolean; state: PersistedAppState }>(
    `/api/matches/${encodeURIComponent(matchId)}/return`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ verificationNotes }),
    }
  );
  return res.state;
}

export async function markNotificationReadOnServer(
  notifId: string,
  sessionToken: string
): Promise<void> {
  await safeFetchJson<{ ok: boolean }>(
    `/api/notifications/${encodeURIComponent(notifId)}/read`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
      },
    }
  );
}

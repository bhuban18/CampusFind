export interface SafeApiError extends Error {
  status?: number;
  code?: string;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (!API_BASE_URL) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function safeFetchJson<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const url = resolveApiUrl(path);
  let res: Response;

  try {
    res = await fetch(url, init);
  } catch {
    throw new Error(
      'Unable to reach the CampusFind authentication server. Please check your network connection and try again.'
    );
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();

  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html');

  if (looksLikeHtml) {
    const err: SafeApiError = new Error(
      'The CampusFind API endpoint returned a web page instead of JSON. Please ensure the backend API server or Netlify Function for /api/* is running.'
    );
    err.status = res.status;
    err.code = 'HTML_RESPONSE_RECEIVED';
    throw err;
  }

  if (!contentType.includes('application/json') && !trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    const err: SafeApiError = new Error(
      res.ok
        ? 'Received an unexpected non-JSON response from the server.'
        : `Server request failed (status ${res.status}). Please try again.`
    );
    err.status = res.status;
    err.code = 'NON_JSON_RESPONSE';
    throw err;
  }

  let parsed: unknown;
  try {
    parsed = trimmed ? JSON.parse(trimmed) : {};
  } catch {
    const err: SafeApiError = new Error(
      'Received an unreadable response from the CampusFind server. Please try again.'
    );
    err.status = res.status;
    err.code = 'INVALID_JSON_RESPONSE';
    throw err;
  }

  if (!res.ok) {
    const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      error?: string;
      message?: string;
      code?: string;
    };
    const err: SafeApiError = new Error(
      obj.error || obj.message || `Request failed with status ${res.status}.`
    );
    err.status = res.status;
    err.code = obj.code;
    throw err;
  }

  return parsed as T;
}

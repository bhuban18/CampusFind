import serverless from 'serverless-http';
import { createApiApp, loadAuthStore } from '../../server/app.ts';

try {
  loadAuthStore();
} catch (err) {
  console.error('[CampusFind Netlify Init Error]', err);
}

const app = createApiApp();

function normalizeApiUrl(rawUrl?: string): string {
  const url = rawUrl || '/';
  if (url.startsWith('/.netlify/functions/api')) {
    const remainder = url.slice('/.netlify/functions/api'.length);
    if (!remainder || remainder === '/') {
      return '/api';
    }
    if (remainder.startsWith('?')) {
      return `/api${remainder}`;
    }
    if (remainder === '/api' || remainder.startsWith('/api/') || remainder.startsWith('/api?')) {
      return remainder;
    }
    return `/api${remainder.startsWith('/') ? remainder : `/${remainder}`}`;
  }
  if (url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')) {
    return url;
  }
  if (url.startsWith('?')) {
    return `/api${url}`;
  }
  return `/api${url.startsWith('/') ? url : `/${url}`}`;
}

const serverlessHandler = serverless(app, {
  request(req: { url?: string }) {
    req.url = normalizeApiUrl(req.url);
  },
});

type ServerlessArgs = Parameters<typeof serverlessHandler>;

export const handler = async (event: ServerlessArgs[0], context: ServerlessArgs[1] = {}) => {
  try {
    return await serverlessHandler(event, context);
  } catch (err) {
    console.error('[CampusFind Netlify API Error]', err);
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        error: 'The CampusFind backend encountered an unexpected error. Please try again.',
      }),
    };
  }
};

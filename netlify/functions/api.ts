import serverless from 'serverless-http';
import { createApiApp } from '../../server/app.ts';

const app = createApiApp();

const serverlessHandler = serverless(app, {
  request(req: { url?: string }) {
    const url = req.url || '/';
    if (url.startsWith('/.netlify/functions/api')) {
      const remainder = url.slice('/.netlify/functions/api'.length) || '/';
      req.url = remainder.startsWith('/api')
        ? remainder
        : `/api${remainder.startsWith('/') ? remainder : `/${remainder}`}`;
    } else if (!url.startsWith('/api')) {
      req.url = `/api${url.startsWith('/') ? url : `/${url}`}`;
    }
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

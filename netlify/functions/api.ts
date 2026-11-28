import serverless from 'serverless-http';
import { createApiApp } from '../../server/app.ts';

const app = createApiApp();

export const handler = serverless(app, {
  request(req: { url?: string }) {
    // Normalize Netlify function path prefix so Express routes (/api/...) always match
    if (req.url && req.url.startsWith('/.netlify/functions/api')) {
      req.url = '/api' + req.url.slice('/.netlify/functions/api'.length);
    }
  },
});

import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { registerStatelessAiRoutes } from './aiRoutes.ts';
import { registerAuthRoutes } from './authRoutes.ts';
import { getAiClient, registerCampusRoutes, respondDatabaseNotConfigured } from './campusRoutes.ts';
import { getSupabaseMissingConfig, isSupabaseConfigured } from './supabase.ts';

function resolveRootDir(): string {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    }
  } catch {
    // Fallback when bundled as CommonJS (Netlify Functions)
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
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, x-admin-provision-secret'
        );
      }
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const missing = getSupabaseMissingConfig();
    res.json({
      status: 'ok',
      service: 'CampusFind Tezpur University Portal',
      runtime: IS_SERVERLESS ? 'netlify-serverless' : 'node-express',
      firebaseConfigured: true,
      supabaseConfigured: isSupabaseConfigured(),
      missingConfig: missing,
      geminiConfigured: Boolean(getAiClient()),
    });
  });

  // Stateless Gemini Vision AI routes (work directly with Firebase Firestore)
  registerStatelessAiRoutes(app);

  // Require real Supabase configuration only for legacy Supabase backend routes
  app.use('/api', (req, res, next) => {
    if (
      req.path === '/health' ||
      req.path.startsWith('/ai/') ||
      req.path === '/auth/register-challenge' ||
      req.path === '/auth/admin-setup'
    ) {
      return next();
    }
    const missing = getSupabaseMissingConfig();
    if (missing.length > 0) {
      return respondDatabaseNotConfigured(res, missing);
    }
    next();
  });

  registerAuthRoutes(app);
  registerCampusRoutes(app, ROOT_DIR);

  // Never let unknown /api/* requests fall through to HTML
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
      code: 'API_ROUTE_NOT_FOUND',
    });
  });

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

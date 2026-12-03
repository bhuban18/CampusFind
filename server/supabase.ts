import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'campusfind-item-images';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceRoleKey };
}

export function getSupabaseMissingConfig(): string[] {
  const { url, anonKey, serviceRoleKey } = getSupabaseConfig();
  const missing: string[] = [];
  if (!url || !/^https?:\/\//i.test(url)) missing.push('SUPABASE_URL');
  if (!anonKey) missing.push('SUPABASE_ANON_KEY');
  if (!serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  return missing;
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseMissingConfig().length === 0;
}

export function getSupabaseAnonClient(): SupabaseClient {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) {
    throw new Error(
      `Supabase is not configured. Missing environment variables: ${getSupabaseMissingConfig().join(', ')}`
    );
  }
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function getSupabaseUserClient(accessToken: string): SupabaseClient {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) {
    throw new Error(
      `Supabase is not configured. Missing environment variables: ${getSupabaseMissingConfig().join(', ')}`
    );
  }
  return createClient(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function getSupabaseAdminClient(): SupabaseClient {
  const { url, serviceRoleKey } = getSupabaseConfig();
  if (!url || !serviceRoleKey) {
    throw new Error(
      `Supabase service-role access is not configured. Missing environment variables: ${getSupabaseMissingConfig().join(', ')}`
    );
  }
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export interface DecodedUploadImage {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  byteLength: number;
  sha256: string;
}

export function parseUploadedDataUrlImage(dataUrl: string): DecodedUploadImage | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;

  const rawMime = match[1].toLowerCase();
  const mimeType: 'image/jpeg' | 'image/png' | 'image/webp' =
    rawMime === 'image/png'
      ? 'image/png'
      : rawMime === 'image/webp'
      ? 'image/webp'
      : 'image/jpeg';
  const ext: 'jpg' | 'png' | 'webp' =
    mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';

  const cleanBase64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return null;
  }
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    buffer,
    mimeType,
    ext,
    byteLength: buffer.length,
    sha256,
  };
}

export async function ensureStorageBucketExists(adminClient: SupabaseClient): Promise<void> {
  const { data: existing } = await adminClient.storage.getBucket(STORAGE_BUCKET);
  if (!existing) {
    await adminClient.storage.createBucket(STORAGE_BUCKET, {
      public: true,
      fileSizeLimit: MAX_IMAGE_BYTES,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
  }
}

export async function uploadItemImageToStorage(
  adminClient: SupabaseClient,
  type: 'lost' | 'found',
  reporterId: string,
  itemId: string,
  decoded: DecodedUploadImage
): Promise<{ storagePath: string; publicUrl: string }> {
  await ensureStorageBucketExists(adminClient);
  const storagePath = `${type}/${reporterId}/${itemId}.${decoded.ext}`;

  const { error } = await adminClient.storage.from(STORAGE_BUCKET).upload(storagePath, decoded.buffer, {
    contentType: decoded.mimeType,
    upsert: true,
    cacheControl: '31536000',
  });
  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }

  const { data } = adminClient.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
  if (!data?.publicUrl) {
    throw new Error('Unable to obtain persistent Supabase Storage public URL.');
  }
  return { storagePath, publicUrl: data.publicUrl };
}

export async function deleteItemImageFromStorage(
  adminClient: SupabaseClient,
  storagePath?: string | null
): Promise<void> {
  if (!storagePath) return;
  await adminClient.storage.from(STORAGE_BUCKET).remove([storagePath]).catch(() => undefined);
}

export interface GeminiImagePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
  byteLength: number;
  sha256: string;
}

export async function resolveImagePartForGemini(
  adminClient: SupabaseClient,
  imageStoragePath?: string | null,
  imageUrl?: string | null,
  rootDir?: string
): Promise<GeminiImagePart | null> {
  // 1. Preferred: download directly from persistent Supabase Storage via authenticated SDK
  if (imageStoragePath && !imageStoragePath.startsWith('legacy:')) {
    const { data, error } = await adminClient.storage
      .from(STORAGE_BUCKET)
      .download(imageStoragePath);
    if (!error && data) {
      const arrayBuf = await data.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (buf.length > 0) {
        const lower = imageStoragePath.toLowerCase();
        const mimeType = lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
        return {
          inlineData: { mimeType, data: buf.toString('base64') },
          byteLength: buf.length,
          sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        };
      }
    }
  }

  if (!imageUrl || typeof imageUrl !== 'string') return null;
  const trimmed = imageUrl.trim();

  // 2. Data URL fallback (e.g., analyze-item before submit)
  const parsedData = parseUploadedDataUrlImage(trimmed);
  if (parsedData) {
    return {
      inlineData: {
        mimeType: parsedData.mimeType,
        data: parsedData.buffer.toString('base64'),
      },
      byteLength: parsedData.byteLength,
      sha256: parsedData.sha256,
    };
  }

  // 3. Strict SSRF-safe HTTPS fetch restricted strictly to configured SUPABASE_URL host
  const { url: supabaseUrl } = getSupabaseConfig();
  if (supabaseUrl && /^https:\/\//i.test(trimmed)) {
    try {
      const targetUrl = new URL(trimmed);
      const allowedHost = new URL(supabaseUrl).hostname;
      if (targetUrl.hostname === allowedHost && targetUrl.pathname.includes('/storage/v1/object/')) {
        const res = await fetch(targetUrl.toString());
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0 && buf.length <= MAX_IMAGE_BYTES) {
            const ct = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
            return {
              inlineData: { mimeType: ct, data: buf.toString('base64') },
              byteLength: buf.length,
              sha256: crypto.createHash('sha256').update(buf).digest('hex'),
            };
          }
        }
      }
    } catch {
      return null;
    }
  }

  // 4. Local bundled asset fallback (path-confined)
  if (rootDir && trimmed.startsWith('/src/assets/')) {
    const assetsRoot = path.resolve(rootDir, 'src', 'assets');
    const resolved = path.resolve(rootDir, trimmed.slice(1));
    if (resolved.startsWith(assetsRoot + path.sep) && fs.existsSync(resolved)) {
      const buf = fs.readFileSync(resolved);
      if (buf.length > 0) {
        const ext = path.extname(resolved).toLowerCase();
        const mimeType =
          ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        return {
          inlineData: { mimeType, data: buf.toString('base64') },
          byteLength: buf.length,
          sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        };
      }
    }
  }

  return null;
}

function sanitizeAuditDetails(details: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (/password|secret|token|key|hash|otp/i.test(k)) continue;
    safe[k] = v;
  }
  return safe;
}

export async function recordAdminAuditLog(
  adminClient: SupabaseClient,
  actor: { id?: string | null; email: string },
  action: string,
  targetType: string,
  targetId?: string | null,
  details: Record<string, unknown> = {}
): Promise<void> {
  try {
    await adminClient.from('admin_audit_logs').insert({
      actor_user_id: actor.id || null,
      actor_email: actor.email,
      action,
      target_type: targetType,
      target_id: targetId || null,
      details: sanitizeAuditDetails(details),
    });
  } catch (err) {
    console.error('[CampusFind][Audit] Failed to record admin audit log:', err);
  }
}

export async function checkRateLimit(
  adminClient: SupabaseClient,
  bucketKey: string,
  maxAttempts: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = Date.now();
  const cutoff = now - windowMs;

  const { data: existing } = await adminClient
    .from('auth_rate_limits')
    .select('attempts')
    .eq('bucket_key', bucketKey)
    .maybeSingle();

  const recentAttempts = Array.isArray(existing?.attempts)
    ? (existing.attempts as number[]).filter((ts) => Number(ts) > cutoff)
    : [];

  if (recentAttempts.length >= maxAttempts) {
    const oldest = Math.min(...recentAttempts);
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  recentAttempts.push(now);
  await adminClient.from('auth_rate_limits').upsert({
    bucket_key: bucketKey,
    attempts: recentAttempts,
    updated_at: new Date().toISOString(),
  });

  return { allowed: true, retryAfterSeconds: 0 };
}

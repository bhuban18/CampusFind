import 'dotenv/config';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  FOUNDER_ADMIN_EMAIL,
  FOUNDER_ADMIN_NAME,
} from '../src/utils/emailValidation.ts';
import {
  getSupabaseMissingConfig,
  isSupabaseConfigured,
} from '../server/supabase.ts';

async function main() {
  if (!isSupabaseConfigured()) {
    console.error(
      `[provision-founder] Missing Supabase configuration: ${getSupabaseMissingConfig().join(', ')}`
    );
    process.exit(1);
  }

  const provisionSecret = (process.env.ADMIN_PROVISION_SECRET || '').trim();
  if (provisionSecret.length < 24) {
    console.error(
      '[provision-founder] ADMIN_PROVISION_SECRET must be set (minimum 24 characters) before provisioning the Founder Super Administrator.'
    );
    process.exit(1);
  }

  const baseUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const rl = readline.createInterface({ input, output });

  try {
    console.log('');
    console.log('=== CampusFind Founder Super Administrator Provisioning ===');
    console.log(`Founder Name : ${FOUNDER_ADMIN_NAME}`);
    console.log(`Founder Email: ${FOUNDER_ADMIN_EMAIL}`);
    console.log(`Target API   : ${baseUrl}`);
    console.log('');

    const reqRes = await fetch(`${baseUrl}/api/internal/admin-provision/request-otp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-provision-secret': provisionSecret,
      },
      body: JSON.stringify({ email: FOUNDER_ADMIN_EMAIL }),
    });

    const reqJson = (await reqRes.json()) as { ok?: boolean; error?: string; message?: string };
    if (!reqRes.ok) {
      console.error(`[provision-founder] OTP request failed (${reqRes.status}): ${reqJson.error}`);
      process.exit(1);
    }

    console.log(`[provision-founder] ${reqJson.message}`);
    const otp = (await rl.question(`Enter the 6-digit OTP sent to ${FOUNDER_ADMIN_EMAIL}: `)).trim();
    if (!/^\d{6,8}$/.test(otp)) {
      console.error('[provision-founder] Invalid OTP format.');
      process.exit(1);
    }

    const password = (
      await rl.question('Create Founder Super Administrator password (min 10 chars): ')
    ).trim();
    if (password.length < 10) {
      console.error('[provision-founder] Password must be at least 10 characters.');
      process.exit(1);
    }

    const compRes = await fetch(`${baseUrl}/api/internal/admin-provision/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-provision-secret': provisionSecret,
      },
      body: JSON.stringify({
        email: FOUNDER_ADMIN_EMAIL,
        otp,
        password,
      }),
    });

    const compJson = (await compRes.json()) as { ok?: boolean; error?: string; message?: string };
    if (!compRes.ok) {
      console.error(`[provision-founder] Provisioning failed (${compRes.status}): ${compJson.error}`);
      process.exit(1);
    }

    console.log('');
    console.log(`[provision-founder] SUCCESS: ${compJson.message}`);
    console.log('[provision-founder] One-time provisioning lock is now permanently engaged.');
  } finally {
    rl.close();
  }
}

void main();

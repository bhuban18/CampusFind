import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  FOUNDER_ADMIN_EMAIL,
  validateTezuEmail,
} from '../src/utils/emailValidation.ts';
import {
  getSupabaseAdminClient,
  getSupabaseMissingConfig,
  isSupabaseConfigured,
  parseUploadedDataUrlImage,
  uploadItemImageToStorage,
} from '../server/supabase.ts';

interface LegacyUser {
  id: string;
  name: string;
  initials?: string;
  rollNo: string;
  department: string;
  hostel: string;
  email: string;
  emailVerified: boolean;
  role: string;
  stewardPoints?: number;
  registeredAt?: string;
}

interface LegacyAuthFile {
  users?: LegacyUser[];
}

interface LegacyItem {
  id: string;
  refCode: string;
  type: 'lost' | 'found';
  title: string;
  category: string;
  location: string;
  subLocation: string;
  dateISO?: string;
  dateLabel?: string;
  reportedDate?: string;
  description: string;
  imageUrl: string;
  status?: string;
  reporterId: string;
  reporterName?: string;
  confidentialProof?: string;
  handoverPref?: string;
  views?: number;
}

interface LegacyDbFile {
  items?: LegacyItem[];
}

const BOT_LOCALPART_REGEX =
  /^(demo|bot|testbot|spambot|fake|dummy|noreply|crawler|scraper|test\.student|autobot)([._-]?\d*)?$/i;

function readJsonIfExists<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as T;
}

async function main() {
  if (!isSupabaseConfigured()) {
    console.error(
      `[migrate-legacy] Missing Supabase configuration: ${getSupabaseMissingConfig().join(', ')}`
    );
    process.exit(1);
  }

  const cwd = process.cwd();
  const authPath = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(cwd, '.campusfind-auth.json');
  const dbPath = process.argv[3]
    ? path.resolve(process.argv[3])
    : path.join(cwd, '.campusfind-db.json');

  const adminClient = getSupabaseAdminClient();
  const legacyAuth = readJsonIfExists<LegacyAuthFile>(authPath);
  const legacyDb = readJsonIfExists<LegacyDbFile>(dbPath);

  console.log(`[migrate-legacy] Inspecting ${authPath} and ${dbPath}...`);

  const legacyIdToSupabaseId = new Map<string, string>();
  let migratedUsers = 0;
  let skippedFounderOrDemo = 0;

  for (const user of legacyAuth?.users || []) {
    const emailCheck = validateTezuEmail(user.email);
    if (!emailCheck.valid) {
      skippedFounderOrDemo += 1;
      continue;
    }
    const email = emailCheck.normalizedEmail;
    const localPart = email.split('@')[0] || '';
    if (BOT_LOCALPART_REGEX.test(localPart)) {
      skippedFounderOrDemo += 1;
      continue;
    }

    // Never auto-provision Founder Super Admin without real OTP verification
    if (email === FOUNDER_ADMIN_EMAIL || user.role === 'admin' || user.role === 'super_admin') {
      console.log(
        `[migrate-legacy] Skipping privileged legacy record (${email}) — provision founder via 'npm run provision:founder' with OTP verification.`
      );
      skippedFounderOrDemo += 1;
      continue;
    }

    if (!user.emailVerified) {
      skippedFounderOrDemo += 1;
      continue;
    }

    const { data: existingProfile } = await adminClient
      .from('student_profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    let supabaseUserId = existingProfile?.id as string | undefined;

    if (!supabaseUserId) {
      // Create Auth user with random unguessable password; user resets via @tezu.ac.in OTP before first sign-in
      const tempPassword = crypto.randomBytes(24).toString('base64url');
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          full_name: user.name,
          roll_no: user.rollNo,
        },
      });
      if (createErr || !created?.user) {
        console.warn(`[migrate-legacy] Could not create auth user for ${email}: ${createErr?.message}`);
        continue;
      }
      supabaseUserId = created.user.id;
    }

    const initials =
      user.initials ||
      user.name
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') ||
      'TU';

    await adminClient.from('student_profiles').upsert({
      id: supabaseUserId,
      email,
      full_name: user.name,
      initials,
      roll_no: user.rollNo || 'TU-STUDENT',
      department: user.department || 'Tezpur University',
      hostel: user.hostel || "Kanchanjungha Men's Hostel",
      steward_points: user.stewardPoints ?? 0,
      email_verified: true,
    });

    legacyIdToSupabaseId.set(user.id, supabaseUserId);
    migratedUsers += 1;
  }

  let migratedItems = 0;
  for (const item of legacyDb?.items || []) {
    const mappedReporterId = legacyIdToSupabaseId.get(item.reporterId);
    if (!mappedReporterId) {
      continue;
    }

    const tableName = item.type === 'found' ? 'found_items' : 'lost_items';
    const { data: exists } = await adminClient
      .from(tableName)
      .select('id')
      .eq('ref_code', item.refCode)
      .maybeSingle();

    if (exists) continue;

    let imageUrl = item.imageUrl || '';
    let imageStoragePath = `legacy/${item.refCode}`;
    let imageSha256: string | null = null;

    if (imageUrl.startsWith('data:image/')) {
      const parsed = parseUploadedDataUrlImage(imageUrl);
      if (parsed) {
        const legacyItemUuid = crypto.randomUUID();
        const uploaded = await uploadItemImageToStorage(
          adminClient,
          item.type,
          mappedReporterId,
          legacyItemUuid,
          parsed
        );
        imageUrl = uploaded.publicUrl;
        imageStoragePath = uploaded.storagePath;
        imageSha256 = parsed.sha256;
      }
    }

    const dateColumn = item.type === 'found' ? 'date_found' : 'date_lost';
    const { data: inserted, error: insErr } = await adminClient
      .from(tableName)
      .insert({
        ref_code: item.refCode,
        reporter_id: mappedReporterId,
        reporter_display_name: item.reporterName || 'TU Student',
        title: item.title,
        category: item.category || 'Other',
        campus_zone: item.location || 'Central Campus',
        sub_location: item.subLocation || item.location || 'Campus',
        [dateColumn]: item.dateISO || new Date().toISOString().slice(0, 10),
        date_label: item.dateLabel || 'Migrated Report',
        reported_date: item.reportedDate || new Date().toLocaleDateString('en-IN'),
        description: item.description || '',
        image_storage_path: imageStoragePath,
        image_url: imageUrl,
        image_sha256: imageSha256,
        handover_pref:
          item.handoverPref === 'library_counter' || item.handoverPref === 'direct_supervised'
            ? item.handoverPref
            : 'security_desk',
        status: item.status || 'Active',
        views: item.views ?? 1,
      })
      .select('id')
      .single();

    if (insErr || !inserted) {
      console.warn(`[migrate-legacy] Failed migrating item ${item.refCode}: ${insErr?.message}`);
      continue;
    }

    if (item.confidentialProof?.trim()) {
      await adminClient.from('item_private_details').upsert({
        item_id: inserted.id,
        item_type: item.type,
        reporter_id: mappedReporterId,
        confidential_proof: item.confidentialProof.trim(),
      });
    }

    migratedItems += 1;
  }

  console.log('');
  console.log('[migrate-legacy] Summary:');
  console.log(`  Verified @tezu.ac.in students migrated : ${migratedUsers}`);
  console.log(`  Privileged/unverified/demo records skipped: ${skippedFounderOrDemo}`);
  console.log(`  Lost/Found items migrated               : ${migratedItems}`);
  console.log(
    '[migrate-legacy] Migrated students should sign in via "Forgot password? Reset via @tezu.ac.in OTP" to set a new Supabase Auth password.'
  );
}

void main();

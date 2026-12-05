# CampusFind — Supabase Persistence, Security & Netlify Deployment Guide

## 1. Architecture Summary
CampusFind now persists all authentication, student profiles, lost/found reports, photographs, AI potential matches, contact requests, handover records, notifications, administrator roles, and audit logs in **Supabase** (PostgreSQL + Auth + Storage), accessed via Express / Netlify Functions:

- **PostgreSQL + Row Level Security (RLS)** (`supabase/migrations/001_campusfind_schema.sql`):
  - `student_profiles`, `admin_roles`, `admin_provisioning_state`, `admin_audit_logs`, `auth_rate_limits`
  - `lost_items`, `found_items`, `item_private_details`, `ai_potential_matches`, `contact_requests`, `item_handover_records`, `notifications`
  - Public item reads strip student emails, roll numbers, and `confidential_proof` (`item_private_details` is strictly restricted to the owning reporter and verified administrators).
- **Supabase Auth (Verified-First `@tezu.ac.in` Registration)**:
  1. Student submits `@tezu.ac.in` email + anti-bot challenge -> server requests a real 6-digit email OTP (`POST /api/auth/register/request-otp`).
  2. Student enters the emailed OTP -> server verifies email ownership (`POST /api/auth/register/verify-otp`) and returns a short-lived `verifiedEmailGrant`.
  3. Only after email verification is password creation and profile completion unlocked (`POST /api/auth/register/complete`).
- **Supabase Storage (`campusfind-item-images`)**:
  - Uploaded lost/found photographs are validated server-side (max 5 MB, image MIME only), stored persistently in Supabase Storage with SHA-256 checksums, and served from durable Supabase URLs across redeployments.
- **Founder & Super Administrator Governance**:
  - **Founder & Super Administrator**: **Bhuban Bhandari** (`csbcs26a017@tezu.ac.in`, `super_admin`, `is_founder = true`).
  - Public first-run admin setup (`/api/auth/admin-setup` and frontend UI prompt) is permanently disabled (`410 Gone`).
  - Provisioning requires **both** a 24+ char server secret (`ADMIN_PROVISION_SECRET`) **and** real email OTP ownership verification of `csbcs26a017@tezu.ac.in`, permanently locked afterward by `admin_provisioning_state.provisioned = true`.

---

## 2. Environment Variables (Local & Netlify)

### Server-Only Variables (Set in `.env` locally and Netlify Dashboard -> Site Settings -> Environment Variables — NEVER expose via `VITE_*` or frontend bundles)
| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL (`https://<ref>.supabase.co`) |
| `SUPABASE_ANON_KEY` | Supabase anon/publishable key used for Auth OTP/login flows & per-user RLS clients |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service-role key (Storage writes, audit logging, server-side provisioning) |
| `SUPABASE_STORAGE_BUCKET` | Storage bucket name (defaults to `campusfind-item-images`) |
| `ADMIN_PROVISION_SECRET` | High-entropy secret (24+ chars) required for one-time Founder Super Admin CLI provisioning |
| `SESSION_SECRET` | Secret (16+ chars) used to HMAC-sign short-lived OTP verification grants & math challenges |
| `GEMINI_API_KEY` | Google Gemini API key for server-side image analysis and AI visual matching |
| `APP_URL` | Deployed origin (e.g. `https://campusfind-tezu.netlify.app` or `http://localhost:3000`) |
| `ALLOWED_ORIGINS` | Comma-separated allowed CORS origins for API requests |

### Optional Frontend Variable
| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Optional API origin override if frontend and backend are deployed on separate domains (leave blank for same-origin Netlify Functions `/api/*`) |

---

## 3. Supabase Project Setup Steps

1. **Create Supabase Project** and copy `Project URL`, `anon public key`, and `service_role secret key`.
2. **Apply Database Schema & Storage Bucket**:
   - Open Supabase Dashboard -> **SQL Editor**, execute `/supabase/migrations/001_campusfind_schema.sql`, and if upgrading an existing database also execute `/supabase/migrations/002_ai_matching_upgrade.sql` (adds `visual_analysis`, `confidence_band`, and `visual_comparison`).
   - Verify all 12 tables have RLS enabled (`Table Editor` / `Authentication -> Policies`) and that the `campusfind-item-images` bucket exists under **Storage**.
3. **Configure Supabase Auth Email OTP Template** (Required for 6-digit OTP registration, password reset, and founder provisioning):
   - Go to **Authentication -> Email Templates** in Supabase Dashboard.
   - Edit **Magic Link / Confirm Signup / Email OTP** and **Reset Password** templates to include `{{ .Token }}` (the 6-digit OTP code) clearly in the email body so students receive a 6-digit code in their `@tezu.ac.in` inbox.
   - Under **Authentication -> Providers -> Email**, ensure **Email** and **Confirm email** are enabled.

---

## 4. Provisioning Founder Super Administrator (`Bhuban Bhandari`)

1. Ensure `.env` (or deployed Netlify site) has `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`, and `ADMIN_PROVISION_SECRET` configured.
2. Start the server (`npm run dev`) or point `APP_URL` to your deployed Netlify site URL.
3. Run the protected provisioning script:
   ```bash
   npm run provision:founder
   ```
4. Check `csbcs26a017@tezu.ac.in` for the 6-digit OTP, enter it in the prompt, and choose a strong password (minimum 10 characters).
5. Once complete, `admin_provisioning_state.provisioned` is permanently set to `true` and future calls to `/api/internal/admin-provision/*` return `410 Gone`.

---

## 5. Legacy Data Migration & Backups

- **Migrating legacy `.campusfind-auth.json` / `.campusfind-db.json` (if present)**:
  ```bash
  npm run migrate:legacy
  ```
  Verified `@tezu.ac.in` student profiles, lost/found reports, confidential proofs, and base64 images are migrated into Supabase PostgreSQL and Supabase Storage (`campusfind-item-images`). Demo/bot entries are skipped, and privileged founder setup still enforces OTP verification.
- **Database Backups & Recovery**:
  - Enable **Supabase Daily Automated Backups** and **Point-in-Time Recovery (PITR)** in Supabase Dashboard -> **Database -> Backups**.
  - Schedule periodic logical dumps if external archival is desired:
    ```bash
    pg_dump "$SUPABASE_DB_CONNECTION_STRING" --schema=public --no-owner --format=custom > campusfind_backup.dump
    ```
  - Storage objects reside in `campusfind-item-images` independently of Netlify builds and persist across frontend redeployments.

---

## 6. Netlify Deployment Steps

1. Connect the repository to Netlify (`netlify.toml` already configures `npm run build`, publish dir `dist`, and routes `/api/*` -> `/.netlify/functions/api`).
2. Add all server environment variables listed in Section 2 in Netlify Dashboard (`Site Configuration -> Environment Variables`).
3. Deploy the site (`netlify deploy --prod` or push to your connected branch).
4. Verify `GET /api/health` returns `{ "ok": true, "supabaseConfigured": true, ... }`.

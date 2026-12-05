-- ============================================================================
-- CampusFind (Tezpur University) — Production PostgreSQL Schema, RLS & Storage
-- Founder & Initial Super Administrator: Bhuban Bhandari (csbcs26a017@tezu.ac.in)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Student Profiles (exclusive to verified @tezu.ac.in users)
--    Notice: NO mutable role column on student_profiles. Roles live strictly in admin_roles.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  initials text NOT NULL DEFAULT 'TU',
  roll_no text NOT NULL,
  department text NOT NULL DEFAULT 'Tezpur University',
  hostel text NOT NULL DEFAULT 'Kanchanjungha Men''s Hostel',
  steward_points integer NOT NULL DEFAULT 0 CHECK (steward_points >= 0),
  email_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_profiles_tezu_email_chk CHECK (lower(email) ~ '^[^@\s]+@tezu\.ac\.in$')
);

CREATE INDEX IF NOT EXISTS idx_student_profiles_email ON public.student_profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_student_profiles_created_at ON public.student_profiles (created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Administrator Roles & Permissions (server-managed; never client-writable)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_roles (
  user_id uuid PRIMARY KEY REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('super_admin', 'admin')),
  permissions text[] NOT NULL DEFAULT ARRAY[
    'manage_students',
    'manage_reports',
    'manage_matches',
    'view_audit_logs'
  ],
  is_founder boolean NOT NULL DEFAULT false,
  granted_by uuid REFERENCES public.student_profiles(id) ON DELETE SET NULL,
  provisioned_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_roles_founder_invariant_chk CHECK (
    (is_founder = false AND role = 'admin')
    OR (
      is_founder = true
      AND role = 'super_admin'
      AND lower(email) = 'csbcs26a017@tezu.ac.in'
    )
  )
);

-- Single-row lock enforcing one-time founder Super Administrator provisioning
CREATE TABLE IF NOT EXISTS public.admin_provisioning_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  founder_email text NOT NULL DEFAULT 'csbcs26a017@tezu.ac.in',
  founder_name text NOT NULL DEFAULT 'Bhuban Bhandari',
  provisioned boolean NOT NULL DEFAULT false,
  founder_user_id uuid REFERENCES public.student_profiles(id) ON DELETE SET NULL,
  provisioned_at timestamptz,
  locked_at timestamptz
);

INSERT INTO public.admin_provisioning_state (id, founder_email, founder_name, provisioned)
VALUES (true, 'csbcs26a017@tezu.ac.in', 'Bhuban Bhandari', false)
ON CONFLICT (id) DO NOTHING;

-- Audit log for sensitive admin actions (never logs passwords or provisioning secrets)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES public.student_profiles(id) ON DELETE SET NULL,
  actor_email text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON public.admin_audit_logs (created_at DESC);

-- Persistent rate-limiting buckets for OTP, registration, login & provisioning
CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  bucket_key text PRIMARY KEY,
  attempts bigint[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- Authorization helper functions (SECURITY DEFINER to safely inspect admin_roles under RLS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_campusfind_admin(check_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_roles ar
    JOIN public.student_profiles sp ON sp.id = ar.user_id
    WHERE ar.user_id = check_user_id
      AND sp.email_verified = true
      AND ar.role IN ('super_admin', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_campusfind_super_admin(check_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_roles ar
    JOIN public.student_profiles sp ON sp.id = ar.user_id
    WHERE ar.user_id = check_user_id
      AND sp.email_verified = true
      AND ar.role = 'super_admin'
      AND ar.is_founder = true
      AND lower(ar.email) = 'csbcs26a017@tezu.ac.in'
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. Lost Item Reports (public-safe projection — no private contact details)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lost_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref_code text NOT NULL UNIQUE,
  reporter_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  reporter_display_name text NOT NULL,
  title text NOT NULL,
  category text NOT NULL,
  campus_zone text NOT NULL,
  sub_location text NOT NULL,
  date_lost date NOT NULL,
  date_label text NOT NULL,
  reported_date text NOT NULL,
  description text NOT NULL,
  image_storage_path text NOT NULL,
  image_url text NOT NULL,
  image_sha256 text,
  handover_pref text NOT NULL DEFAULT 'security_desk'
    CHECK (handover_pref IN ('security_desk', 'library_counter', 'direct_supervised')),
  status text NOT NULL DEFAULT 'Active'
    CHECK (status IN ('Active', 'Potential Match', 'Contacted', 'Returned')),
  top_match_id uuid,
  top_match_score integer CHECK (top_match_score IS NULL OR (top_match_score BETWEEN 0 AND 100)),
  visual_analysis jsonb,
  views integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lost_items_reporter_id ON public.lost_items (reporter_id);
CREATE INDEX IF NOT EXISTS idx_lost_items_status_category ON public.lost_items (status, category);
CREATE INDEX IF NOT EXISTS idx_lost_items_created_at ON public.lost_items (created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Found Item Reports (public-safe projection — no private contact details)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.found_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref_code text NOT NULL UNIQUE,
  reporter_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  reporter_display_name text NOT NULL,
  title text NOT NULL,
  category text NOT NULL,
  campus_zone text NOT NULL,
  sub_location text NOT NULL,
  date_found date NOT NULL,
  date_label text NOT NULL,
  reported_date text NOT NULL,
  description text NOT NULL,
  image_storage_path text NOT NULL,
  image_url text NOT NULL,
  image_sha256 text,
  handover_pref text NOT NULL DEFAULT 'security_desk'
    CHECK (handover_pref IN ('security_desk', 'library_counter', 'direct_supervised')),
  status text NOT NULL DEFAULT 'Active'
    CHECK (status IN ('Active', 'Potential Match', 'Contacted', 'Returned')),
  top_match_id uuid,
  top_match_score integer CHECK (top_match_score IS NULL OR (top_match_score BETWEEN 0 AND 100)),
  visual_analysis jsonb,
  views integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_found_items_reporter_id ON public.found_items (reporter_id);
CREATE INDEX IF NOT EXISTS idx_found_items_status_category ON public.found_items (status, category);
CREATE INDEX IF NOT EXISTS idx_found_items_created_at ON public.found_items (created_at DESC);

-- Confidential ownership verification clues separated behind strict owner/admin RLS
CREATE TABLE IF NOT EXISTS public.item_private_details (
  item_id uuid NOT NULL,
  item_type text NOT NULL CHECK (item_type IN ('lost', 'found')),
  reporter_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  confidential_proof text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, item_type)
);

-- ----------------------------------------------------------------------------
-- 5. AI Potential Matches (unique constraint prevents duplicate match records)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_potential_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_code text NOT NULL UNIQUE,
  session_id text NOT NULL,
  lost_item_id uuid NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id uuid NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
  finder_user_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  overall_score integer NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
  confidence_band text NOT NULL DEFAULT 'possible'
    CHECK (confidence_band IN ('strong', 'possible', 'low_priority')),
  score_summary text NOT NULL,
  explanation text NOT NULL,
  headline text NOT NULL,
  subtitle_location text NOT NULL,
  model_version text NOT NULL DEFAULT 'Gemini Vision AI',
  diagnostics jsonb NOT NULL DEFAULT '[]'::jsonb,
  visual_comparison jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'contacted', 'returned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_potential_matches_unique_pair UNIQUE (lost_item_id, found_item_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_matches_finder ON public.ai_potential_matches (finder_user_id);
CREATE INDEX IF NOT EXISTS idx_ai_matches_owner ON public.ai_potential_matches (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_ai_matches_status ON public.ai_potential_matches (status);

-- ----------------------------------------------------------------------------
-- 6. Contact Requests (authorized finder/owner handover messaging)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contact_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL UNIQUE REFERENCES public.ai_potential_matches(id) ON DELETE CASCADE,
  lost_item_id uuid NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id uuid NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
  finder_user_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  finder_name text NOT NULL,
  owner_user_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  owner_name text NOT NULL,
  meeting_location text NOT NULL,
  status text NOT NULL DEFAULT 'Sent' CHECK (status IN ('Sent', 'Acknowledged', 'Returned')),
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_requests_participants
  ON public.contact_requests (finder_user_id, owner_user_id);

-- ----------------------------------------------------------------------------
-- 7. Item Handover Records
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.item_handover_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL UNIQUE REFERENCES public.ai_potential_matches(id) ON DELETE CASCADE,
  lost_item_id uuid NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id uuid NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
  contact_request_id uuid REFERENCES public.contact_requests(id) ON DELETE SET NULL,
  finder_user_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  verified_by_user_id uuid REFERENCES public.student_profiles(id) ON DELETE SET NULL,
  handover_location text NOT NULL,
  verification_notes text,
  handed_over_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 8. Notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.ai_potential_matches(id) ON DELETE CASCADE,
  lost_item_id uuid REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id uuid REFERENCES public.found_items(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_unique_recipient_match UNIQUE (recipient_user_id, match_id)
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient
  ON public.notifications (recipient_user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- Automatic updated_at trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_student_profiles_updated_at ON public.student_profiles;
CREATE TRIGGER trg_student_profiles_updated_at
  BEFORE UPDATE ON public.student_profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_lost_items_updated_at ON public.lost_items;
CREATE TRIGGER trg_lost_items_updated_at
  BEFORE UPDATE ON public.lost_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_found_items_updated_at ON public.found_items;
CREATE TRIGGER trg_found_items_updated_at
  BEFORE UPDATE ON public.found_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_ai_matches_updated_at ON public.ai_potential_matches;
CREATE TRIGGER trg_ai_matches_updated_at
  BEFORE UPDATE ON public.ai_potential_matches
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_contact_requests_updated_at ON public.contact_requests;
CREATE TRIGGER trg_contact_requests_updated_at
  BEFORE UPDATE ON public.contact_requests
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES — STRICTLY ENABLED ON ALL TABLES
-- ============================================================================

ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_provisioning_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lost_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.found_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_private_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_potential_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_handover_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- student_profiles: students view & edit ONLY their own verified @tezu.ac.in profile; admins view all
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.student_profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.student_profiles
  FOR SELECT USING (
    auth.uid() = id OR public.is_campusfind_admin(auth.uid())
  );

DROP POLICY IF EXISTS "profiles_insert_own_tezu" ON public.student_profiles;
CREATE POLICY "profiles_insert_own_tezu" ON public.student_profiles
  FOR INSERT WITH CHECK (
    auth.uid() = id
    AND lower(email) ~ '^[^@\s]+@tezu\.ac\.in$'
  );

DROP POLICY IF EXISTS "profiles_update_own_tezu" ON public.student_profiles;
CREATE POLICY "profiles_update_own_tezu" ON public.student_profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND lower(email) ~ '^[^@\s]+@tezu\.ac\.in$'
  );

-- admin_roles: read-only for the admin user themselves or super_admin; NO client writes allowed (service_role only)
DROP POLICY IF EXISTS "admin_roles_select_self_or_super" ON public.admin_roles;
CREATE POLICY "admin_roles_select_self_or_super" ON public.admin_roles
  FOR SELECT USING (
    auth.uid() = user_id OR public.is_campusfind_super_admin(auth.uid())
  );

-- admin_provisioning_state & admin_audit_logs: read-only for verified admins; NO client writes
DROP POLICY IF EXISTS "admin_prov_state_select_admin" ON public.admin_provisioning_state;
CREATE POLICY "admin_prov_state_select_admin" ON public.admin_provisioning_state
  FOR SELECT USING (public.is_campusfind_admin(auth.uid()));

DROP POLICY IF EXISTS "admin_audit_logs_select_admin" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_select_admin" ON public.admin_audit_logs
  FOR SELECT USING (public.is_campusfind_admin(auth.uid()));

-- lost_items: public catalog visibility (no contact info stored in table); write strictly owner or admin
DROP POLICY IF EXISTS "lost_items_public_read" ON public.lost_items;
CREATE POLICY "lost_items_public_read" ON public.lost_items
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "lost_items_owner_insert" ON public.lost_items;
CREATE POLICY "lost_items_owner_insert" ON public.lost_items
  FOR INSERT WITH CHECK (
    auth.uid() = reporter_id
    AND EXISTS (
      SELECT 1 FROM public.student_profiles sp
      WHERE sp.id = auth.uid() AND sp.email_verified = true
    )
  );

DROP POLICY IF EXISTS "lost_items_owner_or_admin_update" ON public.lost_items;
CREATE POLICY "lost_items_owner_or_admin_update" ON public.lost_items
  FOR UPDATE USING (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  );

DROP POLICY IF EXISTS "lost_items_owner_or_admin_delete" ON public.lost_items;
CREATE POLICY "lost_items_owner_or_admin_delete" ON public.lost_items
  FOR DELETE USING (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  );

-- found_items: public catalog visibility (no contact info stored in table); write strictly owner or admin
DROP POLICY IF EXISTS "found_items_public_read" ON public.found_items;
CREATE POLICY "found_items_public_read" ON public.found_items
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "found_items_owner_insert" ON public.found_items;
CREATE POLICY "found_items_owner_insert" ON public.found_items
  FOR INSERT WITH CHECK (
    auth.uid() = reporter_id
    AND EXISTS (
      SELECT 1 FROM public.student_profiles sp
      WHERE sp.id = auth.uid() AND sp.email_verified = true
    )
  );

DROP POLICY IF EXISTS "found_items_owner_or_admin_update" ON public.found_items;
CREATE POLICY "found_items_owner_or_admin_update" ON public.found_items
  FOR UPDATE USING (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  );

DROP POLICY IF EXISTS "found_items_owner_or_admin_delete" ON public.found_items;
CREATE POLICY "found_items_owner_or_admin_delete" ON public.found_items
  FOR DELETE USING (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  );

-- item_private_details: strictly reporter or admin
DROP POLICY IF EXISTS "item_private_details_owner_or_admin" ON public.item_private_details;
CREATE POLICY "item_private_details_owner_or_admin" ON public.item_private_details
  FOR ALL USING (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = reporter_id OR public.is_campusfind_admin(auth.uid())
  );

-- ai_potential_matches: strictly involved finder, owner, or admin
DROP POLICY IF EXISTS "ai_matches_participants_or_admin_select" ON public.ai_potential_matches;
CREATE POLICY "ai_matches_participants_or_admin_select" ON public.ai_potential_matches
  FOR SELECT USING (
    auth.uid() = finder_user_id
    OR auth.uid() = owner_user_id
    OR public.is_campusfind_admin(auth.uid())
  );

DROP POLICY IF EXISTS "ai_matches_finder_or_admin_update" ON public.ai_potential_matches;
CREATE POLICY "ai_matches_finder_or_admin_update" ON public.ai_potential_matches
  FOR UPDATE USING (
    auth.uid() = finder_user_id OR public.is_campusfind_admin(auth.uid())
  );

-- contact_requests: strictly finder, owner, or admin
DROP POLICY IF EXISTS "contact_requests_participants_or_admin" ON public.contact_requests;
CREATE POLICY "contact_requests_participants_or_admin" ON public.contact_requests
  FOR ALL USING (
    auth.uid() = finder_user_id
    OR auth.uid() = owner_user_id
    OR public.is_campusfind_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = finder_user_id
    OR auth.uid() = owner_user_id
    OR public.is_campusfind_admin(auth.uid())
  );

-- item_handover_records: strictly finder, owner, or admin
DROP POLICY IF EXISTS "handovers_participants_or_admin" ON public.item_handover_records;
CREATE POLICY "handovers_participants_or_admin" ON public.item_handover_records
  FOR ALL USING (
    auth.uid() = finder_user_id
    OR auth.uid() = owner_user_id
    OR public.is_campusfind_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = finder_user_id
    OR auth.uid() = owner_user_id
    OR public.is_campusfind_admin(auth.uid())
  );

-- notifications: strictly recipient or admin
DROP POLICY IF EXISTS "notifications_recipient_or_admin" ON public.notifications;
CREATE POLICY "notifications_recipient_or_admin" ON public.notifications
  FOR ALL USING (
    auth.uid() = recipient_user_id OR public.is_campusfind_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = recipient_user_id OR public.is_campusfind_admin(auth.uid())
  );

-- ============================================================================
-- SUPABASE STORAGE BUCKET & POLICIES (campusfind-item-images)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campusfind-item-images',
  'campusfind-item-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "campusfind_images_public_read" ON storage.objects;
CREATE POLICY "campusfind_images_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'campusfind-item-images');

DROP POLICY IF EXISTS "campusfind_images_authenticated_insert" ON storage.objects;
CREATE POLICY "campusfind_images_authenticated_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'campusfind-item-images'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "campusfind_images_owner_or_admin_delete" ON storage.objects;
CREATE POLICY "campusfind_images_owner_or_admin_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'campusfind-item-images'
    AND (
      owner = auth.uid()
      OR public.is_campusfind_admin(auth.uid())
    )
  );

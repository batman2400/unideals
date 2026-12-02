-- ============================================================
-- Uni Deals — Shared Database Health & Structured Offer Parity
--
-- Safe, idempotent migration for the shared Supabase project
-- used by both `unideals` (website) and `unideals-app` (iOS/Android).
--
-- Apply BEFORE running supabase_reveal_deal_code_cutover.sql.
-- Preserves pre-cutover redemption_code visibility on
-- get_public_deal_by_id() for live store app builds while
-- adding structured offer terms, store/event location columns,
-- 12-month verification gating on online reveals/events,
-- partner pause/activate trigger reconciliation, and
-- rate limiting on log_online_code_event copy/click_through.
-- ============================================================

BEGIN;

-- ────────────────────────────────────────────────────────────
-- 1. Missing columns across deals, events, user_roles, inquiries
-- ────────────────────────────────────────────────────────────
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS location_name TEXT,
  ADD COLUMN IF NOT EXISTS location_address TEXT,
  ADD COLUMN IF NOT EXISTS min_spend NUMERIC,
  ADD COLUMN IF NOT EXISTS sale_extra_percent NUMERIC,
  ADD COLUMN IF NOT EXISTS freebie_kind TEXT,
  ADD COLUMN IF NOT EXISTS offpeak_days SMALLINT[],
  ADD COLUMN IF NOT EXISTS offpeak_start TIME,
  ADD COLUMN IF NOT EXISTS offpeak_end TIME;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS location_address TEXT,
  ADD COLUMN IF NOT EXISTS is_online BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS approval_notified_at TIMESTAMPTZ;

REVOKE UPDATE (approval_notified_at) ON public.events FROM anon, authenticated;

ALTER TABLE public.user_roles
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

ALTER TABLE public.inquiries
  ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS inquiries_email_created_idx
  ON public.inquiries (lower(email), created_at DESC);

-- ────────────────────────────────────────────────────────────
-- 2. 12-month current student verification helper
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.student_verification_is_current(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = p_user_id
      AND ur.is_verified = true
      AND (
        ur.role <> 'student'
        OR (
          ur.verified_at IS NOT NULL
          AND ur.verified_at > now() - interval '1 year'
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.student_verification_is_current(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_verification_is_current(uuid) TO authenticated, service_role;

-- ────────────────────────────────────────────────────────────
-- 3. Reconcile partner deal update triggers (approved <-> paused)
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_partner_deal_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.get_user_role() = 'partner' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (
        OLD.status::text IN ('approved', 'paused')
        AND NEW.status::text IN ('approved', 'paused')
        AND OLD.brand_id IS NOT NULL
        AND OLD.brand_id = public.get_partner_brand_id(auth.uid())
      ) THEN
        RAISE EXCEPTION 'Partners can only pause or activate their own approved deals.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF NEW.partner_id IS DISTINCT FROM OLD.partner_id THEN
      RAISE EXCEPTION 'Partners cannot reassign deal ownership.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.brand_id IS DISTINCT FROM OLD.brand_id THEN
      RAISE EXCEPTION 'Partners cannot change deal brand.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.enforce_deal_status_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF public.get_user_role() = 'admin' THEN
    RETURN NEW;
  END IF;

  IF public.get_user_role() = 'partner'
     AND OLD.status::text IN ('approved', 'paused')
     AND NEW.status::text IN ('approved', 'paused')
     AND NEW.brand_id IS NOT NULL
     AND NEW.brand_id = public.get_partner_brand_id(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status := OLD.status;
  END IF;

  RETURN NEW;
END
$$;

-- ────────────────────────────────────────────────────────────
-- 4. Public deal list (24 columns, approved + not ended)
-- ────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.get_public_deals();

CREATE FUNCTION public.get_public_deals()
RETURNS TABLE (
  id BIGINT,
  title TEXT,
  brand TEXT,
  discount TEXT,
  type TEXT,
  category TEXT,
  image_url TEXT,
  description TEXT,
  store_url TEXT,
  created_at TIMESTAMPTZ,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  show_start_date BOOLEAN,
  show_end_date BOOLEAN,
  is_coming_soon BOOLEAN,
  is_expired BOOLEAN,
  location_name TEXT,
  location_address TEXT,
  min_spend NUMERIC,
  sale_extra_percent NUMERIC,
  freebie_kind TEXT,
  offpeak_days SMALLINT[],
  offpeak_start TIME,
  offpeak_end TIME
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    d.id,
    d.title,
    d.brand,
    d.discount,
    d.type,
    d.category,
    d.image_url,
    d.description,
    d.store_url,
    d.created_at,
    CASE
      WHEN d.start_time IS NOT NULL AND d.start_time > now() THEN d.start_time
      WHEN d.show_start_date THEN d.start_time
      ELSE NULL
    END AS start_time,
    CASE WHEN d.show_end_date THEN d.end_time ELSE NULL END AS end_time,
    d.show_start_date,
    d.show_end_date,
    (d.start_time IS NOT NULL AND d.start_time > now()) AS is_coming_soon,
    (d.end_time IS NOT NULL AND d.end_time < now()) AS is_expired,
    d.location_name,
    d.location_address,
    d.min_spend::numeric,
    d.sale_extra_percent::numeric,
    d.freebie_kind,
    d.offpeak_days::smallint[],
    d.offpeak_start,
    d.offpeak_end
  FROM public.deals d
  WHERE d.status = 'approved'
    AND (d.end_time IS NULL OR d.end_time >= now())
  ORDER BY d.created_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_deals() TO anon, authenticated;

-- ────────────────────────────────────────────────────────────
-- 5. Public deal by id (25 columns, pre-cutover mobile safe)
-- ────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.get_public_deal_by_id(BIGINT);

CREATE FUNCTION public.get_public_deal_by_id(target_deal_id BIGINT)
RETURNS TABLE (
  id BIGINT,
  title TEXT,
  brand TEXT,
  discount TEXT,
  type TEXT,
  category TEXT,
  image_url TEXT,
  description TEXT,
  redemption_code TEXT,
  store_url TEXT,
  created_at TIMESTAMPTZ,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  show_start_date BOOLEAN,
  show_end_date BOOLEAN,
  is_coming_soon BOOLEAN,
  is_expired BOOLEAN,
  location_name TEXT,
  location_address TEXT,
  min_spend NUMERIC,
  sale_extra_percent NUMERIC,
  freebie_kind TEXT,
  offpeak_days SMALLINT[],
  offpeak_start TIME,
  offpeak_end TIME
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id UUID := auth.uid();
  caller_role TEXT := public.get_user_role();
  can_view_redemption_code BOOLEAN := FALSE;
  deal_is_coming_soon BOOLEAN := FALSE;
  deal_is_expired BOOLEAN := FALSE;
BEGIN
  SELECT
    (d.start_time IS NOT NULL AND d.start_time > now()),
    (d.end_time IS NOT NULL AND d.end_time < now())
  INTO deal_is_coming_soon, deal_is_expired
  FROM public.deals d
  WHERE d.id = target_deal_id
    AND d.status = 'approved'
  LIMIT 1;

  deal_is_coming_soon := COALESCE(deal_is_coming_soon, FALSE);
  deal_is_expired := COALESCE(deal_is_expired, FALSE);

  IF deal_is_expired AND COALESCE(caller_role, '') NOT IN ('admin', 'partner') THEN
    RETURN;
  END IF;

  IF caller_role = 'admin' THEN
    can_view_redemption_code := TRUE;

  ELSIF caller_role = 'partner' THEN
    SELECT (d.brand_id IS NOT NULL
            AND d.brand_id = public.get_partner_brand_id(caller_id))
    INTO can_view_redemption_code
    FROM public.deals d
    WHERE d.id = target_deal_id;

    can_view_redemption_code := COALESCE(can_view_redemption_code, FALSE);

  ELSIF caller_id IS NOT NULL THEN
    can_view_redemption_code := public.student_verification_is_current(caller_id);
  END IF;

  IF deal_is_coming_soon AND COALESCE(caller_role, '') NOT IN ('admin', 'partner') THEN
    can_view_redemption_code := FALSE;
  END IF;

  RETURN QUERY
  SELECT
    d.id,
    d.title,
    d.brand,
    d.discount,
    d.type,
    d.category,
    d.image_url,
    d.description,
    CASE
      WHEN can_view_redemption_code THEN d.redemption_code
      ELSE NULL
    END AS redemption_code,
    d.store_url,
    d.created_at,
    CASE
      WHEN d.start_time IS NOT NULL AND d.start_time > now() THEN d.start_time
      WHEN d.show_start_date THEN d.start_time
      ELSE NULL
    END AS start_time,
    CASE WHEN d.show_end_date THEN d.end_time ELSE NULL END AS end_time,
    d.show_start_date,
    d.show_end_date,
    (d.start_time IS NOT NULL AND d.start_time > now()) AS is_coming_soon,
    (d.end_time IS NOT NULL AND d.end_time < now()) AS is_expired,
    d.location_name,
    d.location_address,
    d.min_spend::numeric,
    d.sale_extra_percent::numeric,
    d.freebie_kind,
    d.offpeak_days::smallint[],
    d.offpeak_start,
    d.offpeak_end
  FROM public.deals d
  WHERE d.status = 'approved'
    AND d.id = target_deal_id
  LIMIT 1;
END
$$;

GRANT EXECUTE ON FUNCTION public.get_public_deal_by_id(BIGINT) TO anon, authenticated;

-- ────────────────────────────────────────────────────────────
-- 6. Event submission: 14-arg signature (12-arg callers still bind)
-- ────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.submit_pending_event(
  TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
);

CREATE OR REPLACE FUNCTION public.submit_pending_event(
  p_title TEXT,
  p_description TEXT DEFAULT NULL,
  p_start_time TIMESTAMPTZ DEFAULT NULL,
  p_end_time TIMESTAMPTZ DEFAULT NULL,
  p_publish_at TIMESTAMPTZ DEFAULT NULL,
  p_location_name TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_university_name TEXT DEFAULT NULL,
  p_club_name TEXT DEFAULT NULL,
  p_cover_image_url TEXT DEFAULT NULL,
  p_target_audience TEXT DEFAULT 'all_students',
  p_external_registration_url TEXT DEFAULT NULL,
  p_location_address TEXT DEFAULT NULL,
  p_is_online BOOLEAN DEFAULT FALSE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'Title is required';
  END IF;

  IF p_start_time IS NULL THEN
    RAISE EXCEPTION 'Start time is required';
  END IF;

  IF p_end_time IS NOT NULL AND p_end_time < p_start_time THEN
    RAISE EXCEPTION 'End time must be on or after the start time';
  END IF;

  INSERT INTO public.events (
    title,
    description,
    organizer_id,
    start_time,
    end_time,
    publish_at,
    location_name,
    location_address,
    is_online,
    category,
    university_name,
    club_name,
    cover_image_url,
    target_audience,
    external_registration_url,
    status
  ) VALUES (
    btrim(p_title),
    NULLIF(btrim(COALESCE(p_description, '')), ''),
    auth.uid(),
    p_start_time,
    p_end_time,
    COALESCE(p_publish_at, now()),
    NULLIF(btrim(COALESCE(p_location_name, '')), ''),
    NULLIF(btrim(COALESCE(p_location_address, '')), ''),
    COALESCE(p_is_online, FALSE),
    COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'social'),
    NULLIF(btrim(COALESCE(p_university_name, '')), ''),
    NULLIF(btrim(COALESCE(p_club_name, '')), ''),
    NULLIF(btrim(COALESCE(p_cover_image_url, '')), ''),
    COALESCE(NULLIF(btrim(COALESCE(p_target_audience, '')), ''), 'all_students'),
    NULLIF(btrim(COALESCE(p_external_registration_url, '')), ''),
    'pending'
  )
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_pending_event(
  TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_pending_event(
  TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN
) TO authenticated;

-- ────────────────────────────────────────────────────────────
-- 7. Harden reveal_online_deal_code & log_online_code_event
--    - Require current (12-month) student verification
--    - Rate-limit copy / click_through in log_online_code_event
--      (reveal stays unthrottled here for legacy mobile builds)
-- ────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS online_code_events_student_type_created_idx
  ON public.online_code_events (student_id, event_type, created_at DESC);

DROP FUNCTION IF EXISTS public.reveal_online_deal_code(BIGINT);

CREATE FUNCTION public.reveal_online_deal_code(target_deal_id BIGINT)
RETURNS TABLE (redemption_code TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id UUID := auth.uid();
  caller_role TEXT := public.get_user_role();
  deal_row RECORD;
  window_count INTEGER := 0;
  day_count INTEGER := 0;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF COALESCE(caller_role, '') NOT IN ('admin', 'partner') THEN
    IF NOT public.student_verification_is_current(caller_id) THEN
      RAISE EXCEPTION 'Student verification required to reveal promo codes.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT
    d.id,
    d.status,
    d.type,
    d.start_time,
    d.end_time,
    d.redemption_code
  INTO deal_row
  FROM public.deals d
  WHERE d.id = target_deal_id
  LIMIT 1;

  IF deal_row.id IS NULL OR deal_row.status <> 'approved' THEN
    RAISE EXCEPTION 'Deal not found or not active.'
      USING ERRCODE = 'P0002';
  END IF;

  IF deal_row.start_time IS NOT NULL AND deal_row.start_time > now() THEN
    RAISE EXCEPTION 'This deal is not live yet. It launches soon.'
      USING ERRCODE = '22023';
  END IF;

  IF deal_row.end_time IS NOT NULL AND deal_row.end_time < now() THEN
    RAISE EXCEPTION 'This deal has ended.'
      USING ERRCODE = '22023';
  END IF;

  IF deal_row.type <> 'Online' THEN
    RAISE EXCEPTION 'Promo codes are only available for online deals.'
      USING ERRCODE = '22023';
  END IF;

  IF deal_row.redemption_code IS NULL
     OR btrim(deal_row.redemption_code) = '' THEN
    RAISE EXCEPTION 'This offer does not currently have a valid redemption code.'
      USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(caller_role, '') NOT IN ('admin', 'partner') THEN
    SELECT COUNT(*)::INTEGER
    INTO window_count
    FROM public.online_code_events oce
    WHERE oce.student_id = caller_id
      AND oce.event_type = 'reveal'
      AND oce.created_at >= now() - INTERVAL '10 minutes';

    IF COALESCE(window_count, 0) >= 15 THEN
      RAISE EXCEPTION 'Too many reveals. Try again later.'
        USING ERRCODE = 'P0001';
    END IF;

    SELECT COUNT(*)::INTEGER
    INTO day_count
    FROM public.online_code_events oce
    WHERE oce.student_id = caller_id
      AND oce.event_type = 'reveal'
      AND oce.created_at >= now() - INTERVAL '1 day';

    IF COALESCE(day_count, 0) >= 50 THEN
      RAISE EXCEPTION 'Too many reveals. Try again later.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO public.online_code_events (deal_id, student_id, event_type)
  VALUES (target_deal_id, caller_id, 'reveal');

  RETURN QUERY SELECT btrim(deal_row.redemption_code);
END
$$;

GRANT EXECUTE ON FUNCTION public.reveal_online_deal_code(BIGINT) TO authenticated;
REVOKE ALL ON FUNCTION public.reveal_online_deal_code(BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reveal_online_deal_code(BIGINT) FROM anon;

CREATE OR REPLACE FUNCTION public.log_online_code_event(
  target_deal_id BIGINT,
  target_event_type TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id UUID := auth.uid();
  caller_role TEXT := public.get_user_role();
  normalized_type TEXT := lower(trim(COALESCE(target_event_type, '')));
  new_id BIGINT;
  deal_row RECORD;
  window_count INTEGER := 0;
  day_count INTEGER := 0;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF normalized_type NOT IN ('reveal', 'copy', 'click_through') THEN
    RAISE EXCEPTION 'Invalid event type. Must be reveal, copy, or click_through.'
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(caller_role, '') NOT IN ('admin', 'partner') THEN
    IF NOT public.student_verification_is_current(caller_id) THEN
      RAISE EXCEPTION 'Student verification required.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT d.id, d.status, d.start_time, d.end_time
  INTO deal_row
  FROM public.deals d
  WHERE d.id = target_deal_id
  LIMIT 1;

  IF deal_row.id IS NULL OR deal_row.status <> 'approved' THEN
    RAISE EXCEPTION 'Deal not found or not active.'
      USING ERRCODE = 'P0002';
  END IF;

  IF deal_row.start_time IS NOT NULL AND deal_row.start_time > now() THEN
    RAISE EXCEPTION 'This deal is not live yet. It launches soon.'
      USING ERRCODE = '22023';
  END IF;

  IF deal_row.end_time IS NOT NULL AND deal_row.end_time < now() THEN
    RAISE EXCEPTION 'This deal has ended.'
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(caller_role, '') NOT IN ('admin', 'partner')
     AND normalized_type IN ('copy', 'click_through') THEN
    SELECT COUNT(*)::INTEGER
    INTO window_count
    FROM public.online_code_events oce
    WHERE oce.student_id = caller_id
      AND oce.event_type IN ('copy', 'click_through')
      AND oce.created_at >= now() - INTERVAL '10 minutes';

    IF COALESCE(window_count, 0) >= 30 THEN
      RAISE EXCEPTION 'Too many requests. Try again later.'
        USING ERRCODE = 'P0001';
    END IF;

    SELECT COUNT(*)::INTEGER
    INTO day_count
    FROM public.online_code_events oce
    WHERE oce.student_id = caller_id
      AND oce.event_type IN ('copy', 'click_through')
      AND oce.created_at >= now() - INTERVAL '1 day';

    IF COALESCE(day_count, 0) >= 150 THEN
      RAISE EXCEPTION 'Too many requests. Try again later.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO public.online_code_events (deal_id, student_id, event_type)
  VALUES (target_deal_id, caller_id, normalized_type)
  RETURNING id INTO new_id;

  RETURN new_id;
END
$$;

GRANT EXECUTE ON FUNCTION public.log_online_code_event(BIGINT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.log_online_code_event(BIGINT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_online_code_event(BIGINT, TEXT) FROM anon;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Nurture V5.0 — Commercial Edition Migration (additive; runs after 202612100009)
-- DO NOT APPLY REMOTELY WITHOUT CTO APPROVAL.
--
-- Adds:
--   1. Per-device standards-based Web Push subscriptions (RPC-only writes, self-only reads).
--   2. Notification delivery lifecycle ledger: scheduled -> delivered -> acknowledged | expired | failed.
--   3. Device timezone for server-side quiet hours.
--   4. Service-role-only maintenance RPCs (push result bookkeeping, invalid subscription cleanup, expiry).
--   5. Account deletion idempotency/audit ledger + atomic service-role-only personal data purge
--      used by the `delete-account` Edge Function.
--
-- Rollback (only while no production data depends on it):
--   DROP FUNCTION IF EXISTS public.nurture_admin_checkpoint_account_purge(UUID, TEXT, UUID, TEXT);
--   DROP FUNCTION IF EXISTS public.nurture_admin_begin_account_deletion(UUID, TEXT, TEXT);
--   DROP FUNCTION IF EXISTS public.nurture_admin_claim_reminder(UUID, TIMESTAMPTZ, TIMESTAMPTZ);
--   DROP FUNCTION IF EXISTS public.nurture_admin_push_allowed(UUID, UUID);
--   DROP FUNCTION IF EXISTS public.nurture_admin_purge_account_data(UUID);
--   DROP FUNCTION IF EXISTS public.nurture_admin_record_push_result(UUID, INTEGER);
--   DROP FUNCTION IF EXISTS public.nurture_admin_expire_notifications();
--   DROP FUNCTION IF EXISTS public.nurture_acknowledge_notification(UUID);
--   DROP FUNCTION IF EXISTS public.nurture_schedule_reminder(TEXT, TEXT, TIMESTAMPTZ, TEXT, UUID, TIMESTAMPTZ);
--   DROP FUNCTION IF EXISTS public.nurture_register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT);
--   DROP FUNCTION IF EXISTS public.nurture_remove_push_subscription(TEXT);
--   DROP TABLE IF EXISTS public.account_deletion_requests, public.notification_deliveries, public.push_subscriptions;
--   ALTER TABLE public.notification_preferences DROP COLUMN IF EXISTS timezone;

-- 1. Per-device Web Push subscriptions (zero baby/medical data)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL CHECK (char_length(trim(device_id)) BETWEEN 1 AND 128),
  platform TEXT NOT NULL DEFAULT 'web-pwa' CHECK (platform IN ('web-pwa', 'android-pwa', 'ios-pwa', 'desktop-pwa')),
  endpoint TEXT NOT NULL UNIQUE CHECK (endpoint ~ '^https://(fcm\.googleapis\.com/fcm/send/[A-Za-z0-9_:-]+|updates\.push\.services\.mozilla\.com/wpush/v[12]/[A-Za-z0-9_=-]+|web\.push\.apple\.com/[A-Za-z0-9_-]+)$' AND char_length(endpoint) BETWEEN 16 AND 2048),
  p256dh TEXT NOT NULL CHECK (char_length(trim(p256dh)) BETWEEN 16 AND 512),
  auth_secret TEXT NOT NULL CHECK (char_length(trim(auth_secret)) BETWEEN 8 AND 256),
  invalid_count INTEGER NOT NULL DEFAULT 0 CHECK (invalid_count >= 0),
  last_delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_id)
);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions FROM PUBLIC, authenticated;
GRANT SELECT ON public.push_subscriptions TO authenticated;

DROP POLICY IF EXISTS push_subs_self_select ON public.push_subscriptions;
CREATE POLICY push_subs_self_select ON public.push_subscriptions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.nurture_is_beta_allowed() IS TRUE);

-- 2. Notification delivery lifecycle (NEVER stores baby names, quantities or clinical text)
CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL CHECK (char_length(trim(device_id)) BETWEEN 1 AND 128),
  dedupe_key TEXT NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 200),
  kind TEXT NOT NULL CHECK (kind IN ('family_update', 'feed_reminder', 'appointment_reminder', 'sleep_reminder')),
  family_id UUID REFERENCES public.families(id) ON DELETE CASCADE,
  claimed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'delivered', 'acknowledged', 'expired', 'failed')),
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '2 hours'),
  delivered_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_id, dedupe_key),
  CHECK (expires_at > scheduled_for)
);

CREATE INDEX IF NOT EXISTS notification_deliveries_due_idx
  ON public.notification_deliveries (status, scheduled_for);

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_deliveries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_deliveries FROM PUBLIC, authenticated;
GRANT SELECT ON public.notification_deliveries TO authenticated;

DROP POLICY IF EXISTS notif_deliveries_self_select ON public.notification_deliveries;
CREATE POLICY notif_deliveries_self_select ON public.notification_deliveries
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.nurture_is_beta_allowed() IS TRUE);

-- 3. Device timezone for server-side quiet hours (IANA name; NULL = UTC)
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS timezone TEXT CHECK (timezone IS NULL OR char_length(timezone) BETWEEN 1 AND 64);

-- 4a. Register / refresh this device's push subscription.
-- A browser push endpoint belongs to one browser profile: if another account previously
-- registered the same endpoint on this device, that stale row is removed so the previous
-- account can no longer receive pushes on a device it signed out of.
CREATE OR REPLACE FUNCTION public.nurture_register_push_subscription(
  p_device_id TEXT,
  p_platform TEXT,
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.push_subscriptions;
BEGIN
  IF v_uid IS NULL OR public.nurture_is_beta_allowed() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_endpoint IS NULL OR p_endpoint !~ '^https://(fcm\.googleapis\.com/fcm/send/[A-Za-z0-9_:-]+|updates\.push\.services\.mozilla\.com/wpush/v[12]/[A-Za-z0-9_=-]+|web\.push\.apple\.com/[A-Za-z0-9_-]+)$' THEN
    RAISE EXCEPTION 'Unsupported push endpoint' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('push:' || v_uid::text, 0));
  PERFORM public.nurture_assert_rate_limit('push_register', 20);
  IF (SELECT count(*) FROM public.push_subscriptions WHERE user_id = v_uid) >= 10
     AND NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = v_uid AND device_id = p_device_id) THEN
    RAISE EXCEPTION 'Device quota exceeded' USING ERRCODE = '54000';
  END IF;

  DELETE FROM public.push_subscriptions
  WHERE endpoint = p_endpoint
    AND NOT (user_id = v_uid AND device_id = p_device_id);

  INSERT INTO public.push_subscriptions (user_id, device_id, platform, endpoint, p256dh, auth_secret)
  VALUES (v_uid, p_device_id, COALESCE(p_platform, 'web-pwa'), p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (user_id, device_id) DO UPDATE
    SET platform = EXCLUDED.platform,
        endpoint = EXCLUDED.endpoint,
        p256dh = EXCLUDED.p256dh,
        auth_secret = EXCLUDED.auth_secret,
        invalid_count = 0,
        updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'device_id', v_row.device_id, 'platform', v_row.platform);
END;
$$;

-- 4b. Remove this device's subscription (secure: only the caller's own row)
CREATE OR REPLACE FUNCTION public.nurture_remove_push_subscription(p_device_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_count INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('push:' || v_uid::text, 0));
  DELETE FROM public.push_subscriptions WHERE user_id = v_uid AND device_id = p_device_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  DELETE FROM public.notification_deliveries
  WHERE user_id = v_uid AND device_id = p_device_id AND status IN ('scheduled');
  RETURN jsonb_build_object('ok', true, 'removed', v_count);
END;
$$;

-- 4c. Explicit user acknowledgement (distinct from server-side delivery)
CREATE OR REPLACE FUNCTION public.nurture_acknowledge_notification(p_delivery_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.notification_deliveries;
BEGIN
  IF v_uid IS NULL OR public.nurture_is_beta_allowed() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.notification_deliveries
  SET status = 'acknowledged',
      acknowledged_at = COALESCE(acknowledged_at, now())
  WHERE id = p_delivery_id
    AND user_id = v_uid
    AND status IN ('delivered', 'acknowledged')
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivered notification not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'status', v_row.status, 'acknowledged_at', v_row.acknowledged_at);
END;
$$;

-- 4d0. Schedule a reminder push for one of the caller's own devices.
-- Reminder times are computed on the device from the family's records (deterministic local rules);
-- the server only stores kind + time, never baby names, volumes or clinical text.
CREATE OR REPLACE FUNCTION public.nurture_schedule_reminder(
  p_device_id TEXT,
  p_kind TEXT,
  p_scheduled_for TIMESTAMPTZ,
  p_dedupe_key TEXT,
  p_family_id UUID,
  p_expires_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.notification_deliveries;
BEGIN
  IF v_uid IS NULL OR public.nurture_is_beta_allowed() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF public.nurture_is_family_member(p_family_id) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_expires_at IS NOT NULL AND (p_expires_at <= p_scheduled_for OR p_expires_at > p_scheduled_for + interval '24 hours') THEN
    RAISE EXCEPTION 'Reminder expiry out of range' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('push:' || v_uid::text, 0));
  IF p_kind IS NULL OR p_kind NOT IN ('feed_reminder', 'appointment_reminder', 'sleep_reminder') THEN
    RAISE EXCEPTION 'Unsupported reminder kind' USING ERRCODE = '22023';
  END IF;
  IF p_scheduled_for IS NULL OR p_scheduled_for < now() - interval '5 minutes' OR p_scheduled_for > now() + interval '30 days' THEN
    RAISE EXCEPTION 'Reminder time out of range' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = v_uid AND device_id = p_device_id) THEN
    RAISE EXCEPTION 'Device has no push subscription' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.nurture_assert_rate_limit('reminder_schedule', 120);

  IF (SELECT count(*) FROM public.notification_deliveries
      WHERE user_id = v_uid AND status = 'scheduled' AND expires_at > now()) >= 200 THEN
    RAISE EXCEPTION 'Pending reminder quota exceeded' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.notification_deliveries (user_id, device_id, family_id, dedupe_key, kind, scheduled_for, expires_at)
  VALUES (v_uid, p_device_id, p_family_id, p_dedupe_key, p_kind, p_scheduled_for,
          COALESCE(p_expires_at, p_scheduled_for + interval '1 hour'))
  ON CONFLICT (user_id, device_id, dedupe_key) DO UPDATE
    SET scheduled_for = EXCLUDED.scheduled_for, expires_at = EXCLUDED.expires_at
    WHERE public.notification_deliveries.status = 'scheduled'
      AND public.notification_deliveries.claimed_at IS NULL
      AND public.notification_deliveries.kind = EXCLUDED.kind
      AND public.notification_deliveries.family_id = EXCLUDED.family_id
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'status', COALESCE(v_row.status, 'unchanged'));
END;
$$;

-- Compare and set before attempting the provider request.
CREATE OR REPLACE FUNCTION public.nurture_admin_claim_reminder(
  p_id UUID, p_scheduled_for TIMESTAMPTZ, p_expires_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.notification_deliveries
  SET claimed_at = clock_timestamp()
  WHERE id = p_id AND status = 'scheduled' AND claimed_at IS NULL
    AND scheduled_for = p_scheduled_for AND scheduled_for <= clock_timestamp()
    AND expires_at = p_expires_at AND expires_at > clock_timestamp();
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.nurture_admin_claim_reminder(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_admin_claim_reminder(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

-- Check revocations at dispatch time using the exact subscription and family.
CREATE OR REPLACE FUNCTION public.nurture_admin_push_allowed(p_subscription_id UUID, p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.push_subscriptions s
    JOIN public.family_memberships m ON m.user_id = s.user_id AND m.family_id = p_family_id AND m.status = 'active'
    JOIN auth.users u ON u.id = s.user_id AND u.email_confirmed_at IS NOT NULL
    JOIN public.beta_allowlist a ON lower(a.email) = lower(u.email) AND a.enabled
    JOIN public.notification_preferences p ON p.user_id = s.user_id AND p.device_id = s.device_id AND p.enabled
    WHERE s.id = p_subscription_id
  );
$$;

REVOKE ALL ON FUNCTION public.nurture_admin_push_allowed(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_admin_push_allowed(UUID, UUID) TO service_role;

-- 4d. SERVICE ROLE ONLY: record a push service response and clean up invalid subscriptions.
-- 404/410 = subscription gone (delete immediately); other failures delete after 3 consecutive errors.
CREATE OR REPLACE FUNCTION public.nurture_admin_record_push_result(p_subscription_id UUID, p_http_status INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.push_subscriptions;
BEGIN
  IF p_http_status BETWEEN 200 AND 299 THEN
    UPDATE public.push_subscriptions
    SET invalid_count = 0, last_delivered_at = now(), updated_at = now()
    WHERE id = p_subscription_id RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'action', 'delivered');
  ELSIF p_http_status IN (404, 410) THEN
    DELETE FROM public.push_subscriptions WHERE id = p_subscription_id;
    RETURN jsonb_build_object('ok', true, 'action', 'removed_gone');
  END IF;

  UPDATE public.push_subscriptions
  SET invalid_count = invalid_count + 1, updated_at = now()
  WHERE id = p_subscription_id RETURNING * INTO v_row;
  IF FOUND AND v_row.invalid_count >= 3 THEN
    DELETE FROM public.push_subscriptions WHERE id = p_subscription_id;
    RETURN jsonb_build_object('ok', true, 'action', 'removed_after_failures');
  END IF;
  RETURN jsonb_build_object('ok', true, 'action', 'failure_counted');
END;
$$;

-- 4e. SERVICE ROLE ONLY: expire stale notifications and prune old ledger rows (30 days)
CREATE OR REPLACE FUNCTION public.nurture_admin_expire_notifications()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expired INTEGER;
  v_pruned INTEGER;
BEGIN
  UPDATE public.notification_deliveries
  SET status = 'expired'
  WHERE status = 'scheduled' AND expires_at <= now();
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  DELETE FROM public.notification_deliveries
  WHERE status IN ('acknowledged', 'expired', 'failed', 'delivered')
    AND created_at < now() - interval '30 days';
  GET DIAGNOSTICS v_pruned = ROW_COUNT;

  RETURN jsonb_build_object('ok', true, 'expired', v_expired, 'pruned', v_pruned);
END;
$$;

-- 5a. Account deletion idempotency & anonymised audit ledger (service role only; no raw user id or email)
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  idempotency_key TEXT PRIMARY KEY CHECK (char_length(trim(idempotency_key)) BETWEEN 8 AND 128),
  user_id_hash TEXT NOT NULL CHECK (char_length(user_id_hash) = 64),
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'blocked_sole_owner', 'failed')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  lease UUID,
  leased_until TIMESTAMPTZ,
  token_hash TEXT CHECK (char_length(token_hash) = 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS account_deletion_user_idx ON public.account_deletion_requests (user_id_hash);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_requests FROM PUBLIC, authenticated;

-- 5b. SERVICE ROLE ONLY: atomic purge of an account's cloud data before auth.users deletion.
-- Runs in a single transaction: either everything below happens or nothing does.
--   * Refuses (SQLSTATE NU409) while the user is the sole owner of a family with other active members.
--   * Deletes families where nobody else has active access (same scope as nurture_delete_family).
--   * Shared families: reassigns families.created_by / caregiver_invitations.invited_by
--     (ON DELETE RESTRICT FKs) to a remaining owner, revokes the user's pending invitations,
--     and removes the user's memberships. Other caregivers' records stay intact
--     (records.created_by / updated_by become NULL via existing ON DELETE SET NULL FKs).
--   * Deletes profile, privacy settings, notification preferences, push subscriptions,
--     notification ledger and the beta allowlist entry for the user's email.
-- Safe to re-run (idempotent) after a partial failure of a later step.
CREATE OR REPLACE FUNCTION public.nurture_admin_purge_account_data(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email TEXT;
  v_blocking JSONB;
  v_solo UUID[];
  v_shared_left INTEGER;
  v_reassigned_families INTEGER;
  v_reassigned_invites INTEGER;
  v_revoked_invites INTEGER;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User id required' USING ERRCODE = '22023';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;

  -- Serialize against concurrent membership changes in the affected families
  PERFORM 1 FROM public.family_memberships
  WHERE family_id IN (SELECT family_id FROM public.family_memberships WHERE user_id = p_user_id)
  FOR UPDATE;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('familyId', m.family_id)), '[]'::jsonb)
  INTO v_blocking
  FROM public.family_memberships m
  WHERE m.user_id = p_user_id AND m.status = 'active' AND m.role = 'owner'
    AND EXISTS (
      SELECT 1 FROM public.family_memberships o
      WHERE o.family_id = m.family_id AND o.user_id <> p_user_id AND o.status = 'active')
    AND NOT EXISTS (
      SELECT 1 FROM public.family_memberships o
      WHERE o.family_id = m.family_id AND o.user_id <> p_user_id AND o.status = 'active' AND o.role = 'owner');

  IF jsonb_array_length(v_blocking) > 0 THEN
    RAISE EXCEPTION 'SOLE_OWNER_WITH_MEMBERS'
      USING ERRCODE = 'NU409',
            DETAIL = v_blocking::text,
            HINT = 'Transfer ownership to another active member or delete the family first.';
  END IF;

  -- Families with no other active caregiver that the user owns or created
  SELECT COALESCE(array_agg(f.id), ARRAY[]::UUID[]) INTO v_solo
  FROM public.families f
  WHERE (f.created_by = p_user_id OR EXISTS (
          SELECT 1 FROM public.family_memberships m
          WHERE m.family_id = f.id AND m.user_id = p_user_id AND m.status = 'active' AND m.role = 'owner'))
    AND NOT EXISTS (
      SELECT 1 FROM public.family_memberships o
      WHERE o.family_id = f.id AND o.user_id <> p_user_id AND o.status = 'active');

  DELETE FROM public.families WHERE id = ANY (v_solo);

  -- Shared families created by the user: hand the RESTRICT FK to the best remaining caregiver
  -- (every remaining family created by the user has another active member, so the heir is never NULL)
  UPDATE public.families f
  SET created_by = (
        SELECT o.user_id FROM public.family_memberships o
        WHERE o.family_id = f.id AND o.user_id <> p_user_id AND o.status = 'active'
        ORDER BY (o.role = 'owner') DESC, (o.role = 'admin') DESC, o.joined_at ASC
        LIMIT 1),
      updated_at = now()
  WHERE f.created_by = p_user_id;
  GET DIAGNOSTICS v_reassigned_families = ROW_COUNT;

  UPDATE public.caregiver_invitations i
  SET revoked_at = now()
  WHERE i.invited_by = p_user_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
  GET DIAGNOSTICS v_revoked_invites = ROW_COUNT;

  UPDATE public.caregiver_invitations i
  SET invited_by = COALESCE((
        SELECT o.user_id FROM public.family_memberships o
        WHERE o.family_id = i.family_id AND o.user_id <> p_user_id AND o.status = 'active'
        ORDER BY (o.role = 'owner') DESC, (o.role = 'admin') DESC, o.joined_at ASC
        LIMIT 1), f.created_by)
  FROM public.families f
  WHERE f.id = i.family_id AND i.invited_by = p_user_id;
  GET DIAGNOSTICS v_reassigned_invites = ROW_COUNT;

  SELECT count(DISTINCT family_id) INTO v_shared_left
  FROM public.family_memberships WHERE user_id = p_user_id;
  DELETE FROM public.family_memberships WHERE user_id = p_user_id;

  DELETE FROM public.push_subscriptions WHERE user_id = p_user_id;
  DELETE FROM public.notification_deliveries WHERE user_id = p_user_id;
  DELETE FROM public.notification_preferences WHERE user_id = p_user_id;
  DELETE FROM public.user_privacy_settings WHERE user_id = p_user_id;
  DELETE FROM public.profiles WHERE id = p_user_id;
  IF v_email IS NOT NULL THEN
    DELETE FROM public.beta_allowlist WHERE lower(email) = lower(v_email);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'soloFamiliesDeleted', COALESCE(array_length(v_solo, 1), 0),
    'sharedFamiliesLeft', v_shared_left,
    'familiesCreatorReassigned', v_reassigned_families,
    'pendingInvitesRevoked', v_revoked_invites,
    'invitesReassigned', v_reassigned_invites,
    'sharedFamilyRecordsPreserved', true
  );
END;
$$;

-- Serialize attempts across all keys for an account and protect global key ownership.
CREATE OR REPLACE FUNCTION public.nurture_admin_begin_account_deletion(
  p_user_id UUID, p_user_hash TEXT, p_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_req public.account_deletion_requests;
  v_lease UUID := gen_random_uuid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('delete-user:' || p_user_id::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('delete-key:' || p_key, 0));
  SELECT * INTO v_req FROM public.account_deletion_requests WHERE idempotency_key = p_key;
  IF FOUND AND v_req.user_id_hash <> p_user_hash THEN
    RETURN jsonb_build_object('code', 'conflict');
  END IF;
  IF v_req.status = 'completed' THEN
    RETURN jsonb_build_object('code', 'completed', 'summary', v_req.summary);
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_deletion_requests
             WHERE user_id_hash = p_user_hash AND leased_until > clock_timestamp()) THEN
    RETURN jsonb_build_object('code', 'busy');
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_deletion_requests
             WHERE user_id_hash = p_user_hash AND idempotency_key <> p_key
               AND status <> 'completed' AND summary ? 'purge') THEN
    RETURN jsonb_build_object('code', 'conflict');
  END IF;
  IF (SELECT count(*) FROM public.rate_limit_events
      WHERE user_id = p_user_id AND action = 'account_delete'
        AND created_at > clock_timestamp() - interval '1 hour') >= 3 THEN
    RETURN jsonb_build_object('code', 'rate_limited');
  END IF;
  INSERT INTO public.rate_limit_events (user_id, action) VALUES (p_user_id, 'account_delete');
  INSERT INTO public.account_deletion_requests (idempotency_key, user_id_hash, status, lease, leased_until)
  VALUES (p_key, p_user_hash, 'in_progress', v_lease, clock_timestamp() + interval '10 minutes')
  ON CONFLICT (idempotency_key) DO UPDATE SET status = 'in_progress', lease = EXCLUDED.lease,
    leased_until = EXCLUDED.leased_until, updated_at = clock_timestamp();
  RETURN jsonb_build_object('code', 'claimed', 'lease', v_lease, 'summary', v_req.summary);
END;
$$;

-- Commit the purge and recovery checkpoint in the same transaction.
CREATE OR REPLACE FUNCTION public.nurture_admin_checkpoint_account_purge(
  p_user_id UUID, p_key TEXT, p_lease UUID, p_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_summary JSONB;
BEGIN
  SELECT summary -> 'purge' INTO v_summary FROM public.account_deletion_requests
  WHERE idempotency_key = p_key AND lease = p_lease AND leased_until > clock_timestamp()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Deletion lease lost' USING ERRCODE = '42501'; END IF;
  IF v_summary IS NULL THEN
    v_summary := public.nurture_admin_purge_account_data(p_user_id);
  END IF;
  UPDATE public.account_deletion_requests
  SET summary = jsonb_build_object('purge', v_summary), token_hash = p_token_hash,
      updated_at = clock_timestamp()
  WHERE idempotency_key = p_key;
  RETURN v_summary;
END;
$$;

REVOKE ALL ON FUNCTION public.nurture_admin_begin_account_deletion(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.nurture_admin_checkpoint_account_purge(UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_admin_begin_account_deletion(UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.nurture_admin_checkpoint_account_purge(UUID, TEXT, UUID, TEXT) TO service_role;

-- 6. Strict EXECUTE grants (Supabase grants EXECUTE on new functions to anon/authenticated by default)
REVOKE ALL ON FUNCTION public.nurture_register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nurture_remove_push_subscription(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nurture_acknowledge_notification(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nurture_schedule_reminder(TEXT, TEXT, TIMESTAMPTZ, TEXT, UUID, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nurture_admin_record_push_result(UUID, INTEGER) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.nurture_admin_expire_notifications() FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.nurture_admin_purge_account_data(UUID) FROM PUBLIC, authenticated;

GRANT EXECUTE ON FUNCTION public.nurture_register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_remove_push_subscription(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_acknowledge_notification(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_schedule_reminder(TEXT, TEXT, TIMESTAMPTZ, TEXT, UUID, TIMESTAMPTZ) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.push_subscriptions, public.notification_deliveries, public.account_deletion_requests FROM anon;
    REVOKE ALL ON FUNCTION public.nurture_register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) FROM anon;
    REVOKE ALL ON FUNCTION public.nurture_remove_push_subscription(TEXT) FROM anon;
    REVOKE ALL ON FUNCTION public.nurture_acknowledge_notification(UUID) FROM anon;
    REVOKE ALL ON FUNCTION public.nurture_schedule_reminder(TEXT, TEXT, TIMESTAMPTZ, TEXT, UUID, TIMESTAMPTZ) FROM anon;
    REVOKE ALL ON FUNCTION public.nurture_admin_record_push_result(UUID, INTEGER) FROM anon;
    REVOKE ALL ON FUNCTION public.nurture_admin_expire_notifications() FROM anon;
    REVOKE ALL ON FUNCTION public.nurture_admin_purge_account_data(UUID) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.push_subscriptions, public.notification_deliveries, public.account_deletion_requests TO service_role;
    GRANT EXECUTE ON FUNCTION public.nurture_admin_record_push_result(UUID, INTEGER) TO service_role;
    GRANT EXECUTE ON FUNCTION public.nurture_admin_expire_notifications() TO service_role;
    GRANT EXECUTE ON FUNCTION public.nurture_admin_purge_account_data(UUID) TO service_role;
  END IF;
END $$;

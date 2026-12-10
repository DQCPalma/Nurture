-- Nurture V4.8.2 — P0 Critical Authorization Hotfix (SQL Three-Valued Logic & Grant Hardening)
-- Additive migration; preserves all existing family accounts and records.
-- DO NOT APPLY REMOTELY WITHOUT CTO APPROVAL.

-- 1. Guarantee every boolean authorization helper returns strict BOOLEAN (FALSE, never NULL)
CREATE OR REPLACE FUNCTION public.nurture_is_beta_allowed()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_confirmed TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT lower(email), email_confirmed_at
    INTO v_email, v_confirmed
  FROM auth.users
  WHERE id = v_uid;

  IF v_email IS NULL OR v_confirmed IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN COALESCE((
    SELECT EXISTS (
      SELECT 1
      FROM public.beta_allowlist
      WHERE lower(email) = v_email
        AND enabled = TRUE
    )
  ), FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.nurture_is_family_member(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.nurture_member_role(p_family_id) IS NOT NULL, FALSE);
$$;

CREATE OR REPLACE FUNCTION public.nurture_can_write_family(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.nurture_member_role(p_family_id) IN ('owner', 'admin', 'caregiver'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.nurture_is_family_admin(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.nurture_member_role(p_family_id) IN ('owner', 'admin'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.nurture_is_family_owner(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.nurture_member_role(p_family_id) = 'owner', FALSE);
$$;

-- 2. Harden all SECURITY DEFINER & INVOKER RPC authorization guards with explicit IS DISTINCT FROM TRUE
CREATE OR REPLACE FUNCTION public.nurture_create_family(p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_family public.families;
  v_membership public.family_memberships;
BEGIN
  IF v_uid IS NULL OR public.nurture_is_beta_allowed() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR char_length(trim(p_name)) < 1 OR char_length(trim(p_name)) > 120 THEN
    RAISE EXCEPTION 'Family name must be between 1 and 120 characters' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.families (name, created_by)
  VALUES (trim(p_name), v_uid)
  RETURNING * INTO v_family;

  INSERT INTO public.family_memberships (family_id, user_id, role, status, invited_by)
  VALUES (v_family.id, v_uid, 'owner', 'active', v_uid)
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object('family', to_jsonb(v_family), 'membership', to_jsonb(v_membership));
END;
$$;

CREATE OR REPLACE FUNCTION public.nurture_create_invitation(
  p_family_id UUID,
  p_invited_email TEXT,
  p_role TEXT,
  p_token_hash TEXT,
  p_ttl_hours INTEGER DEFAULT 72
)
RETURNS public.caregiver_invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_inv public.caregiver_invitations;
  v_ttl INTEGER := GREATEST(1, LEAST(COALESCE(p_ttl_hours, 72), 168));
BEGIN
  IF v_uid IS NULL OR public.nurture_is_family_admin(p_family_id) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Only family owners or admins can create invitations' USING ERRCODE = '42501';
  END IF;
  IF p_role NOT IN ('admin', 'caregiver', 'viewer') THEN
    RAISE EXCEPTION 'Invalid invitation role' USING ERRCODE = '22023';
  END IF;
  IF p_role = 'admin' AND public.nurture_is_family_owner(p_family_id) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Only a family owner can invite an admin' USING ERRCODE = '42501';
  END IF;
  IF p_token_hash IS NULL OR char_length(p_token_hash) < 32 THEN
    RAISE EXCEPTION 'Valid SHA-256 token_hash is required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.caregiver_invitations (
    family_id, invited_email, role, token_hash, invited_by, expires_at
  ) VALUES (
    p_family_id, lower(trim(p_invited_email)), p_role, p_token_hash, v_uid, now() + make_interval(hours => v_ttl)
  ) RETURNING * INTO v_inv;

  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.nurture_revoke_membership(p_family_id UUID, p_target_user_id UUID)
RETURNS public.family_memberships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor_role TEXT;
  v_target public.family_memberships;
BEGIN
  IF v_uid IS NULL OR public.nurture_is_family_admin(p_family_id) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Only family owners or admins can revoke memberships' USING ERRCODE = '42501';
  END IF;
  v_actor_role := public.nurture_member_role(p_family_id);
  IF v_actor_role IS NULL OR v_actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only family owners or admins can revoke memberships' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target
  FROM public.family_memberships
  WHERE family_id = p_family_id AND user_id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_target.role = 'owner' AND v_actor_role <> 'owner' THEN
    RAISE EXCEPTION 'Admin cannot revoke an owner' USING ERRCODE = '42501';
  END IF;
  IF v_target.role = 'owner' AND (SELECT COUNT(*) FROM public.family_memberships WHERE family_id = p_family_id AND role = 'owner' AND status = 'active') <= 1 THEN
    RAISE EXCEPTION 'Cannot revoke the last active family owner' USING ERRCODE = '42501';
  END IF;

  UPDATE public.family_memberships
  SET status = 'revoked', updated_at = now()
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  RETURN v_target;
END;
$$;

CREATE OR REPLACE FUNCTION public.nurture_pull_sync_events(
  p_family_id UUID,
  p_since_seq BIGINT DEFAULT 0,
  p_limit INTEGER DEFAULT 200
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 200), 1000));
  v_events JSONB;
  v_count INTEGER;
  v_next_cursor BIGINT;
BEGIN
  IF auth.uid() IS NULL OR public.nurture_is_family_member(p_family_id) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  WITH page AS (
    SELECT seq, collection, record_id, record_revision, deleted_at, payload, created_at
    FROM public.sync_events
    WHERE family_id = p_family_id AND seq > COALESCE(p_since_seq, 0)
    ORDER BY seq ASC
    LIMIT v_limit + 1
  ),
  trimmed AS (
    SELECT * FROM page ORDER BY seq ASC LIMIT v_limit
  )
  SELECT
    (SELECT COUNT(*) FROM page),
    COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.seq ASC) FROM trimmed t), '[]'::jsonb),
    COALESCE((SELECT MAX(seq) FROM trimmed), COALESCE(p_since_seq, 0))
  INTO v_count, v_events, v_next_cursor;

  RETURN jsonb_build_object(
    'family_id', p_family_id,
    'since_seq', COALESCE(p_since_seq, 0),
    'next_cursor', v_next_cursor,
    'has_more', v_count > v_limit,
    'events', v_events
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.nurture_push_sync_op(
  p_family_id UUID,
  p_collection TEXT,
  p_record_id UUID,
  p_expected_revision BIGINT,
  p_idempotency_key TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb,
  p_deleted_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing_op public.sync_applied_ops;
  v_curr_rev BIGINT;
  v_curr_family UUID;
  v_curr_row JSONB;
  v_new_rev BIGINT;
  v_new_row JSONB;
  v_seq BIGINT;
  v_res JSONB;
  v_baby_id UUID;
BEGIN
  IF v_uid IS NULL OR public.nurture_can_write_family(p_family_id) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_collection NOT IN ('babies', 'care_records', 'growth_measurements', 'appointments', 'observations') THEN
    RAISE EXCEPTION 'Unsupported collection: %', p_collection USING ERRCODE = '22023';
  END IF;
  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) = 0 THEN
    RAISE EXCEPTION 'idempotency_key is required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nurture_sync:' || p_family_id::text));

  SELECT * INTO v_existing_op
  FROM public.sync_applied_ops
  WHERE family_id = p_family_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing_op.response_payload || jsonb_build_object('idempotent_replay', true);
  END IF;

  EXECUTE format('SELECT family_id, revision, to_jsonb(t) FROM public.%I t WHERE id = $1 FOR UPDATE', p_collection)
    INTO v_curr_family, v_curr_rev, v_curr_row
    USING p_record_id;

  IF v_curr_family IS NOT NULL AND v_curr_family <> p_family_id THEN
    RAISE EXCEPTION 'Record belongs to another family' USING ERRCODE = '42501';
  END IF;

  IF v_curr_rev IS NULL THEN
    IF COALESCE(p_expected_revision, 0) <> 0 THEN
      RETURN jsonb_build_object('ok', false, 'conflict', true, 'reason', 'record_not_found', 'server_revision', 0, 'server_record', NULL);
    END IF;
  ELSE
    IF p_expected_revision IS DISTINCT FROM v_curr_rev THEN
      RETURN jsonb_build_object('ok', false, 'conflict', true, 'reason', 'revision_mismatch', 'server_revision', v_curr_rev, 'server_record', v_curr_row);
    END IF;
  END IF;

  IF p_collection = 'babies' THEN
    IF v_curr_rev IS NULL THEN
      INSERT INTO public.babies (
        id, family_id, legacy_id, name, birth_at, birth_raw, birth_tz, birth_tz_ambiguous,
        sex, feeding_mode, milk_label, feed_interval_min, daily_limit_ml, clinical_plan,
        alarm_enabled, early_minutes, extra_payload, idempotency_key, deleted_at, created_by, updated_by
      ) VALUES (
        p_record_id, p_family_id, p_payload->>'legacy_id',
        COALESCE(NULLIF(trim(p_payload->>'name'), ''), 'Novo bebé'),
        NULLIF(p_payload->>'birth_at', '')::timestamptz,
        p_payload->>'birth_raw', p_payload->>'birth_tz',
        COALESCE((p_payload->>'birth_tz_ambiguous')::boolean, false),
        COALESCE(NULLIF(p_payload->>'sex', ''), 'X'),
        COALESCE(NULLIF(p_payload->>'feeding_mode', ''), 'mixed'),
        COALESCE(p_payload->>'milk_label', ''),
        COALESCE((p_payload->>'feed_interval_min')::integer, 180),
        NULLIF(p_payload->>'daily_limit_ml', '')::integer,
        COALESCE(p_payload->>'clinical_plan', ''),
        COALESCE((p_payload->>'alarm_enabled')::boolean, false),
        COALESCE((p_payload->>'early_minutes')::integer, 10),
        COALESCE(p_payload->'extra_payload', p_payload, '{}'::jsonb),
        p_idempotency_key, p_deleted_at, v_uid, v_uid
      ) RETURNING revision, to_jsonb(babies.*) INTO v_new_rev, v_new_row;
    ELSE
      UPDATE public.babies SET
        name = COALESCE(NULLIF(trim(p_payload->>'name'), ''), name),
        birth_at = CASE WHEN p_payload ? 'birth_at' THEN NULLIF(p_payload->>'birth_at', '')::timestamptz ELSE birth_at END,
        birth_raw = COALESCE(p_payload->>'birth_raw', birth_raw),
        birth_tz = COALESCE(p_payload->>'birth_tz', birth_tz),
        extra_payload = COALESCE(p_payload->'extra_payload', extra_payload),
        idempotency_key = p_idempotency_key,
        deleted_at = COALESCE(p_deleted_at, deleted_at),
        updated_by = v_uid
      WHERE id = p_record_id AND family_id = p_family_id
      RETURNING revision, to_jsonb(babies.*) INTO v_new_rev, v_new_row;
    END IF;
  ELSE
    v_baby_id := NULLIF(p_payload->>'baby_id', '')::uuid;
    IF v_curr_rev IS NULL AND v_baby_id IS NULL THEN
      RAISE EXCEPTION 'baby_id is required for %', p_collection USING ERRCODE = '22023';
    END IF;
    IF p_collection = 'care_records' THEN
      IF v_curr_rev IS NULL THEN
        INSERT INTO public.care_records (
          id, family_id, baby_id, legacy_id, record_type, recorded_at, recorded_at_raw,
          timezone, timezone_ambiguous, payload, idempotency_key, deleted_at, created_by, updated_by
        ) VALUES (
          p_record_id, p_family_id, v_baby_id, p_payload->>'legacy_id',
          COALESCE(NULLIF(p_payload->>'record_type', ''), 'feed'),
          NULLIF(p_payload->>'recorded_at', '')::timestamptz,
          COALESCE(p_payload->>'recorded_at_raw', now()::text),
          p_payload->>'timezone', COALESCE((p_payload->>'timezone_ambiguous')::boolean, false),
          COALESCE(p_payload->'payload', p_payload, '{}'::jsonb),
          p_idempotency_key, p_deleted_at, v_uid, v_uid
        ) RETURNING revision, to_jsonb(care_records.*) INTO v_new_rev, v_new_row;
      ELSE
        UPDATE public.care_records SET
          record_type = COALESCE(NULLIF(p_payload->>'record_type', ''), record_type),
          recorded_at = CASE WHEN p_payload ? 'recorded_at' THEN NULLIF(p_payload->>'recorded_at', '')::timestamptz ELSE recorded_at END,
          recorded_at_raw = COALESCE(p_payload->>'recorded_at_raw', recorded_at_raw),
          payload = COALESCE(p_payload->'payload', payload),
          idempotency_key = p_idempotency_key,
          deleted_at = COALESCE(p_deleted_at, deleted_at),
          updated_by = v_uid
        WHERE id = p_record_id AND family_id = p_family_id
        RETURNING revision, to_jsonb(care_records.*) INTO v_new_rev, v_new_row;
      END IF;
    ELSIF p_collection = 'growth_measurements' THEN
      IF v_curr_rev IS NULL THEN
        INSERT INTO public.growth_measurements (
          id, family_id, baby_id, legacy_id, measured_at, measured_at_raw, timezone, timezone_ambiguous,
          weight_g, length_cm, head_cm, note, payload, idempotency_key, deleted_at, created_by, updated_by
        ) VALUES (
          p_record_id, p_family_id, v_baby_id, p_payload->>'legacy_id',
          NULLIF(p_payload->>'measured_at', '')::timestamptz,
          COALESCE(p_payload->>'measured_at_raw', now()::text),
          p_payload->>'timezone', COALESCE((p_payload->>'timezone_ambiguous')::boolean, false),
          NULLIF(p_payload->>'weight_g', '')::numeric, NULLIF(p_payload->>'length_cm', '')::numeric,
          NULLIF(p_payload->>'head_cm', '')::numeric, COALESCE(p_payload->>'note', ''),
          COALESCE(p_payload->'payload', p_payload, '{}'::jsonb),
          p_idempotency_key, p_deleted_at, v_uid, v_uid
        ) RETURNING revision, to_jsonb(growth_measurements.*) INTO v_new_rev, v_new_row;
      ELSE
        UPDATE public.growth_measurements SET
          weight_g = CASE WHEN p_payload ? 'weight_g' THEN NULLIF(p_payload->>'weight_g', '')::numeric ELSE weight_g END,
          length_cm = CASE WHEN p_payload ? 'length_cm' THEN NULLIF(p_payload->>'length_cm', '')::numeric ELSE length_cm END,
          head_cm = CASE WHEN p_payload ? 'head_cm' THEN NULLIF(p_payload->>'head_cm', '')::numeric ELSE head_cm END,
          note = COALESCE(p_payload->>'note', note),
          payload = COALESCE(p_payload->'payload', payload),
          idempotency_key = p_idempotency_key,
          deleted_at = COALESCE(p_deleted_at, deleted_at),
          updated_by = v_uid
        WHERE id = p_record_id AND family_id = p_family_id
        RETURNING revision, to_jsonb(growth_measurements.*) INTO v_new_rev, v_new_row;
      END IF;
    ELSIF p_collection = 'appointments' THEN
      IF v_curr_rev IS NULL THEN
        INSERT INTO public.appointments (
          id, family_id, baby_id, legacy_id, scheduled_at, scheduled_at_raw, timezone, timezone_ambiguous,
          title, kind, note, early_minutes, payload, idempotency_key, deleted_at, created_by, updated_by
        ) VALUES (
          p_record_id, p_family_id, v_baby_id, p_payload->>'legacy_id',
          NULLIF(p_payload->>'scheduled_at', '')::timestamptz,
          COALESCE(p_payload->>'scheduled_at_raw', now()::text),
          p_payload->>'timezone', COALESCE((p_payload->>'timezone_ambiguous')::boolean, false),
          COALESCE(p_payload->>'title', ''), COALESCE(NULLIF(p_payload->>'kind', ''), 'consultation'),
          COALESCE(p_payload->>'note', ''), COALESCE((p_payload->>'early_minutes')::integer, 10),
          COALESCE(p_payload->'payload', p_payload, '{}'::jsonb),
          p_idempotency_key, p_deleted_at, v_uid, v_uid
        ) RETURNING revision, to_jsonb(appointments.*) INTO v_new_rev, v_new_row;
      ELSE
        UPDATE public.appointments SET
          title = COALESCE(p_payload->>'title', title),
          note = COALESCE(p_payload->>'note', note),
          payload = COALESCE(p_payload->'payload', payload),
          idempotency_key = p_idempotency_key,
          deleted_at = COALESCE(p_deleted_at, deleted_at),
          updated_by = v_uid
        WHERE id = p_record_id AND family_id = p_family_id
        RETURNING revision, to_jsonb(appointments.*) INTO v_new_rev, v_new_row;
      END IF;
    ELSIF p_collection = 'observations' THEN
      IF v_curr_rev IS NULL THEN
        INSERT INTO public.observations (
          id, family_id, baby_id, legacy_id, observed_at, observed_at_raw, timezone, timezone_ambiguous,
          note, payload, idempotency_key, deleted_at, created_by, updated_by
        ) VALUES (
          p_record_id, p_family_id, v_baby_id, p_payload->>'legacy_id',
          NULLIF(p_payload->>'observed_at', '')::timestamptz,
          COALESCE(p_payload->>'observed_at_raw', now()::text),
          p_payload->>'timezone', COALESCE((p_payload->>'timezone_ambiguous')::boolean, false),
          COALESCE(p_payload->>'note', ''),
          COALESCE(p_payload->'payload', p_payload, '{}'::jsonb),
          p_idempotency_key, p_deleted_at, v_uid, v_uid
        ) RETURNING revision, to_jsonb(observations.*) INTO v_new_rev, v_new_row;
      ELSE
        UPDATE public.observations SET
          note = COALESCE(p_payload->>'note', note),
          payload = COALESCE(p_payload->'payload', payload),
          idempotency_key = p_idempotency_key,
          deleted_at = COALESCE(p_deleted_at, deleted_at),
          updated_by = v_uid
        WHERE id = p_record_id AND family_id = p_family_id
        RETURNING revision, to_jsonb(observations.*) INTO v_new_rev, v_new_row;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.sync_events (family_id, collection, record_id, record_revision, deleted_at, payload, actor_id)
  VALUES (p_family_id, p_collection, p_record_id, v_new_rev, p_deleted_at, v_new_row, v_uid)
  RETURNING seq INTO v_seq;

  v_res := jsonb_build_object(
    'ok', true, 'conflict', false, 'idempotent_replay', false,
    'collection', p_collection, 'record_id', p_record_id,
    'revision', v_new_rev, 'seq', v_seq, 'deleted_at', p_deleted_at, 'record', v_new_row
  );

  INSERT INTO public.sync_applied_ops (
    family_id, idempotency_key, collection, record_id, result_revision, result_seq, response_payload, actor_id
  ) VALUES (
    p_family_id, p_idempotency_key, p_collection, p_record_id, v_new_rev, v_seq, v_res, v_uid
  );

  RETURN v_res;
END;
$$;

-- 3. Remove obsolete V4.4 RPCs that bypassed sync_events / sync_applied_ops / expected_revision
DROP FUNCTION IF EXISTS public.nurture_upsert_care_record(UUID, UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, BOOLEAN, JSONB, TEXT, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.nurture_pull_changes(UUID, BIGINT, INTEGER);

-- 4. Restrict EXECUTE grants on all public.nurture_* functions ONLY (never breaking pgcrypto extensions)
DO $$
DECLARE
  r RECORD;
  v_has_anon BOOLEAN;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO v_has_anon;
  FOR r IN
    SELECT oid::regprocedure AS sig
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname LIKE 'nurture_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', r.sig);
    IF v_has_anon THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', r.sig);
    END IF;
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.nurture_is_beta_allowed() TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_member_role(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_is_family_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_can_write_family(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_is_family_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_is_family_owner(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_create_family(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_create_invitation(UUID, TEXT, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_accept_invitation(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_revoke_membership(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_remove_my_cloud_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_delete_my_account_data() TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_push_sync_op(UUID, TEXT, UUID, BIGINT, TEXT, JSONB, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_pull_sync_events(UUID, BIGINT, INTEGER) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'nurture_transfer_family_ownership' AND pronamespace = 'public'::regnamespace) THEN
    GRANT EXECUTE ON FUNCTION public.nurture_transfer_family_ownership(UUID, UUID) TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'nurture_delete_family' AND pronamespace = 'public'::regnamespace) THEN
    GRANT EXECUTE ON FUNCTION public.nurture_delete_family(UUID, TEXT) TO authenticated;
  END IF;
END $$;

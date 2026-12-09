-- Nurture V4.4 Foundation — Incremental Sync RPCs (Revisions, Tombstones, Idempotency)

-- Pull all family changes (including tombstones where deleted_at IS NOT NULL) strictly above p_since_revision.
CREATE OR REPLACE FUNCTION public.nurture_pull_changes(
  p_family_id UUID,
  p_since_revision BIGINT DEFAULT 0,
  p_limit INTEGER DEFAULT 500
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 500), 2000));
  v_babies JSONB;
  v_care JSONB;
  v_growth JSONB;
  v_appts JSONB;
  v_obs JSONB;
  v_max_rev BIGINT := COALESCE(p_since_revision, 0);
BEGIN
  IF NOT public.nurture_is_family_member(p_family_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.revision ASC), '[]'::jsonb),
         GREATEST(v_max_rev, COALESCE(MAX(t.revision), v_max_rev))
    INTO v_babies, v_max_rev
  FROM (
    SELECT * FROM public.babies
    WHERE family_id = p_family_id AND revision > p_since_revision
    ORDER BY revision ASC LIMIT v_limit
  ) t;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.revision ASC), '[]'::jsonb),
         GREATEST(v_max_rev, COALESCE(MAX(t.revision), v_max_rev))
    INTO v_care, v_max_rev
  FROM (
    SELECT * FROM public.care_records
    WHERE family_id = p_family_id AND revision > p_since_revision
    ORDER BY revision ASC LIMIT v_limit
  ) t;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.revision ASC), '[]'::jsonb),
         GREATEST(v_max_rev, COALESCE(MAX(t.revision), v_max_rev))
    INTO v_growth, v_max_rev
  FROM (
    SELECT * FROM public.growth_measurements
    WHERE family_id = p_family_id AND revision > p_since_revision
    ORDER BY revision ASC LIMIT v_limit
  ) t;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.revision ASC), '[]'::jsonb),
         GREATEST(v_max_rev, COALESCE(MAX(t.revision), v_max_rev))
    INTO v_appts, v_max_rev
  FROM (
    SELECT * FROM public.appointments
    WHERE family_id = p_family_id AND revision > p_since_revision
    ORDER BY revision ASC LIMIT v_limit
  ) t;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.revision ASC), '[]'::jsonb),
         GREATEST(v_max_rev, COALESCE(MAX(t.revision), v_max_rev))
    INTO v_obs, v_max_rev
  FROM (
    SELECT * FROM public.observations
    WHERE family_id = p_family_id AND revision > p_since_revision
    ORDER BY revision ASC LIMIT v_limit
  ) t;

  RETURN jsonb_build_object(
    'family_id', p_family_id,
    'since_revision', p_since_revision,
    'latest_revision', v_max_rev,
    'babies', v_babies,
    'care_records', v_care,
    'growth_measurements', v_growth,
    'appointments', v_appts,
    'observations', v_obs
  );
END;
$$;

-- Idempotent upsert / tombstone for a care record using stable UUID + idempotency_key.
CREATE OR REPLACE FUNCTION public.nurture_upsert_care_record(
  p_id UUID,
  p_family_id UUID,
  p_baby_id UUID,
  p_legacy_id TEXT,
  p_record_type TEXT,
  p_recorded_at TIMESTAMPTZ,
  p_recorded_at_raw TEXT,
  p_timezone TEXT,
  p_timezone_ambiguous BOOLEAN,
  p_payload JSONB,
  p_idempotency_key TEXT,
  p_deleted_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.care_records
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.care_records;
BEGIN
  IF NOT public.nurture_can_write_family(p_family_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  -- Idempotency short-circuit: exact replay returns existing row without bumping revision.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_row
    FROM public.care_records
    WHERE family_id = p_family_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_row;
    END IF;
  END IF;

  INSERT INTO public.care_records (
    id, family_id, baby_id, legacy_id, record_type,
    recorded_at, recorded_at_raw, timezone, timezone_ambiguous,
    payload, idempotency_key, deleted_at, created_by, updated_by
  )
  VALUES (
    COALESCE(p_id, gen_random_uuid()), p_family_id, p_baby_id, p_legacy_id, p_record_type,
    p_recorded_at, p_recorded_at_raw, p_timezone, COALESCE(p_timezone_ambiguous, FALSE),
    COALESCE(p_payload, '{}'::jsonb), p_idempotency_key, p_deleted_at, auth.uid(), auth.uid()
  )
  ON CONFLICT (id) DO UPDATE SET
    baby_id = EXCLUDED.baby_id,
    record_type = EXCLUDED.record_type,
    recorded_at = EXCLUDED.recorded_at,
    recorded_at_raw = EXCLUDED.recorded_at_raw,
    timezone = EXCLUDED.timezone,
    timezone_ambiguous = EXCLUDED.timezone_ambiguous,
    payload = EXCLUDED.payload,
    idempotency_key = EXCLUDED.idempotency_key,
    deleted_at = EXCLUDED.deleted_at,
    updated_by = auth.uid()
  WHERE public.care_records.family_id = EXCLUDED.family_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Record belongs to another family' USING ERRCODE = '42501';
  END IF;

  RETURN v_row;
END;
$$;

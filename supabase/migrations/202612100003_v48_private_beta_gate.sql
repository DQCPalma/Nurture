-- Nurture V4.8 — Private Beta Gate (Authorized Tester Allowlist + Account Data Deletion)
-- Local-only mode remains 100% open without an account.
-- When beta_allowlist has rows, cloud family creation/joining is restricted to allowlisted emails.

CREATE TABLE IF NOT EXISTS public.beta_allowlist (
  email TEXT PRIMARY KEY CHECK (position('@' in email) > 1),
  notes TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.beta_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beta_allowlist FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.beta_allowlist FROM authenticated;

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
  v_has_gate BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.beta_allowlist WHERE enabled = TRUE) INTO v_has_gate;
  IF NOT v_has_gate THEN
    -- Allowlist empty: open for local/CI synthetic testing
    RETURN TRUE;
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;
  IF v_email IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.beta_allowlist
    WHERE lower(email) = v_email AND enabled = TRUE
  );
END;
$$;

-- Enforce private beta allowlist inside nurture_create_family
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
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.nurture_is_beta_allowed() THEN
    RAISE EXCEPTION 'Cloud access is currently restricted to authorized private beta testers' USING ERRCODE = '42501';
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

  RETURN jsonb_build_object(
    'family', to_jsonb(v_family),
    'membership', to_jsonb(v_membership)
  );
END;
$$;

-- Self-service account/profile cloud data deletion for private beta testers
CREATE OR REPLACE FUNCTION public.nurture_delete_my_account_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_revoked INTEGER := 0;
  v_sync_deleted INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.family_memberships
  SET status = 'revoked', updated_at = now()
  WHERE user_id = v_uid AND status = 'active';
  GET DIAGNOSTICS v_revoked = ROW_COUNT;

  DELETE FROM public.sync_metadata WHERE user_id = v_uid;
  GET DIAGNOSTICS v_sync_deleted = ROW_COUNT;

  DELETE FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'memberships_revoked', v_revoked,
    'sync_devices_removed', v_sync_deleted
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.nurture_is_beta_allowed() TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_delete_my_account_data() TO authenticated;

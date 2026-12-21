-- Nurture V4.8.1 — Fail-Closed Private Beta Security & Owner-Safe Access Removal

-- 1. Fail-closed beta authorization: requires BOTH verified email AND active beta_allowlist entry.
--    When beta_allowlist is empty, ALL cloud access is denied (fail closed).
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

  RETURN EXISTS (
    SELECT 1
    FROM public.beta_allowlist
    WHERE lower(email) = v_email
      AND enabled = TRUE
  );
END;
$$;

-- 2. Enforce fail-closed beta check inside core role/membership helper used by ALL RLS policies & sync RPCs
CREATE OR REPLACE FUNCTION public.nurture_member_role(p_family_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT m.role
  FROM public.family_memberships m
  WHERE m.family_id = p_family_id
    AND m.user_id = auth.uid()
    AND m.status = 'active'
    AND public.nurture_is_beta_allowed()
  LIMIT 1;
$$;

-- 3. Enforce fail-closed beta check inside nurture_accept_invitation as well
CREATE OR REPLACE FUNCTION public.nurture_accept_invitation(p_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user_email TEXT;
  v_email_confirmed TIMESTAMPTZ;
  v_inv public.caregiver_invitations;
  v_membership public.family_memberships;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.nurture_is_beta_allowed() THEN
    RAISE EXCEPTION 'Cloud access is restricted to verified, authorized private beta testers' USING ERRCODE = '42501';
  END IF;

  SELECT lower(email), email_confirmed_at
    INTO v_user_email, v_email_confirmed
  FROM auth.users
  WHERE id = v_uid;

  IF v_user_email IS NULL OR v_email_confirmed IS NULL THEN
    RAISE EXCEPTION 'Verified email address is required to accept an invitation' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM public.caregiver_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '42501';
  END IF;
  IF v_inv.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has been revoked' USING ERRCODE = '42501';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been used' USING ERRCODE = '42501';
  END IF;
  IF v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '42501';
  END IF;
  IF lower(v_inv.invited_email) <> v_user_email THEN
    RAISE EXCEPTION 'Invitation email does not match authenticated user' USING ERRCODE = '42501';
  END IF;

  UPDATE public.caregiver_invitations
  SET accepted_at = now(), accepted_by = v_uid
  WHERE id = v_inv.id;

  INSERT INTO public.family_memberships (family_id, user_id, role, status, invited_by)
  VALUES (v_inv.family_id, v_uid, v_inv.role, 'active', v_inv.invited_by)
  ON CONFLICT (family_id, user_id) DO UPDATE SET
    role = CASE WHEN public.family_memberships.role = 'owner' THEN 'owner' ELSE EXCLUDED.role END,
    status = 'active',
    updated_at = now()
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object(
    'family_id', v_inv.family_id,
    'membership', to_jsonb(v_membership)
  );
END;
$$;

-- 4. Owner-safe cloud access removal (clearly scoped to family access + profile/sync metadata;
--    blocks if caller is the sole active owner of any family so no family is orphaned).
CREATE OR REPLACE FUNCTION public.nurture_remove_my_cloud_access()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_sole_owner_family UUID;
  v_removed INTEGER := 0;
  v_sync_deleted INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Prevent leaving any family without an active owner
  SELECT m.family_id INTO v_sole_owner_family
  FROM public.family_memberships m
  WHERE m.user_id = v_uid
    AND m.role = 'owner'
    AND m.status = 'active'
    AND NOT EXISTS (
      SELECT 1
      FROM public.family_memberships other
      WHERE other.family_id = m.family_id
        AND other.user_id <> v_uid
        AND other.role = 'owner'
        AND other.status = 'active'
    )
  LIMIT 1;

  IF v_sole_owner_family IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot remove cloud access while you are the sole active owner of a family; transfer ownership first' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.family_memberships WHERE user_id = v_uid;
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  DELETE FROM public.sync_metadata WHERE user_id = v_uid;
  GET DIAGNOSTICS v_sync_deleted = ROW_COUNT;

  DELETE FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'scope', 'cloud_access_and_profile_removed',
    'memberships_removed', v_removed,
    'sync_devices_removed', v_sync_deleted
  );
END;
$$;

-- Preserve backwards-compatible RPC name delegating to owner-safe removal
CREATE OR REPLACE FUNCTION public.nurture_delete_my_account_data()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.nurture_remove_my_cloud_access();
$$;

GRANT EXECUTE ON FUNCTION public.nurture_remove_my_cloud_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_delete_my_account_data() TO authenticated;

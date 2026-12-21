-- Nurture V4.9.1 — Post-V4.9 Authorization & EXECUTE Grant Hardening (Additive)
-- Runs strictly AFTER 202612100007 (already applied to live nurture-beta) and 202612100008 (V4.9 schema/RPCs).
-- Never edits or replays applied migration 202612100007.
-- DO NOT APPLY REMOTELY WITHOUT CTO APPROVAL.

-- 1. Harden nurture_guard_membership_escalation() against SQL NULL three-valued logic on v_actor_role
CREATE OR REPLACE FUNCTION public.nurture_guard_membership_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF current_setting('nurture.internal_ownership_transfer', true) = 'on'
     AND TG_OP = 'UPDATE'
     AND OLD.user_id = auth.uid()
     AND OLD.role = 'owner'
     AND NEW.role = 'admin'
     AND NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF current_setting('nurture.internal_invite_accept', true) = 'on'
     AND NEW.user_id = auth.uid()
     AND NEW.role <> 'owner' THEN
    RETURN NEW;
  END IF;

  v_actor_role := public.nurture_member_role(NEW.family_id);

  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id = auth.uid() AND NEW.role = 'owner' THEN
      IF EXISTS (SELECT 1 FROM public.families WHERE id = NEW.family_id AND created_by = auth.uid())
         AND NOT EXISTS (SELECT 1 FROM public.family_memberships WHERE family_id = NEW.family_id AND status = 'active') THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Self-promotion to owner is forbidden' USING ERRCODE = '42501';
    END IF;
    IF v_actor_role IS NULL OR v_actor_role NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Only family owners or admins can add members' USING ERRCODE = '42501';
    END IF;
    IF NEW.role = 'owner' AND v_actor_role IS DISTINCT FROM 'owner' THEN
      RAISE EXCEPTION 'Only an owner can assign owner role' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.family_id <> OLD.family_id OR NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'Cannot reassign membership family or user' USING ERRCODE = '42501';
  END IF;
  IF OLD.user_id = auth.uid() AND (NEW.role <> OLD.role OR NEW.status <> OLD.status) THEN
    RAISE EXCEPTION 'Users cannot modify their own role or membership status' USING ERRCODE = '42501';
  END IF;
  IF v_actor_role IS NULL OR v_actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only family owners or admins can update memberships' USING ERRCODE = '42501';
  END IF;
  IF (OLD.role = 'owner' OR NEW.role = 'owner') AND v_actor_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Only an owner can modify owner memberships' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Re-enforce strict EXECUTE grants on ALL public.nurture_* functions created or replaced by V4.9 (0008)
DO $$
DECLARE
  r RECORD;
  v_has_anon BOOLEAN;
  v_has_auth BOOLEAN;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO v_has_anon;
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO v_has_auth;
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
    IF v_has_auth THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', r.sig);
    END IF;
  END LOOP;
END $$;

-- 3. Grant EXECUTE ONLY to authenticated on sanctioned client/RLS functions (internal helpers & triggers stay revoked)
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
GRANT EXECUTE ON FUNCTION public.nurture_transfer_family_ownership(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_delete_family(UUID, TEXT) TO authenticated;

-- Nurture V4.9 — Commercial Release Readiness Migration
-- DO NOT APPLY REMOTELY WITHOUT CTO APPROVAL.
-- Adds: family ownership transfer, confirmed family deletion, consent & privacy preferences,
-- per-device notification preferences (privacy-safe), and rate-limit abuse prevention.

-- 1. User privacy, consent versioning & retention preferences (self-only RLS)
CREATE TABLE IF NOT EXISTS public.user_privacy_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_version TEXT NOT NULL DEFAULT 'v4.9-draft-1',
  accepted_terms_at TIMESTAMPTZ,
  retention_days INTEGER CHECK (retention_days IS NULL OR retention_days BETWEEN 30 AND 3650),
  allow_ai_consent BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_privacy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_privacy_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS privacy_settings_self_all ON public.user_privacy_settings;
CREATE POLICY privacy_settings_self_all ON public.user_privacy_settings
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.nurture_is_beta_allowed())
  WITH CHECK (user_id = auth.uid() AND public.nurture_is_beta_allowed());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_privacy_settings TO authenticated;

-- 2. Per-device notification preferences & quiet hours (self-only RLS)
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL CHECK (char_length(trim(device_id)) BETWEEN 1 AND 128),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  caregiver_updates BOOLEAN NOT NULL DEFAULT TRUE,
  feed_reminders BOOLEAN NOT NULL DEFAULT FALSE,
  appointment_reminders BOOLEAN NOT NULL DEFAULT TRUE,
  sleep_reminders BOOLEAN NOT NULL DEFAULT FALSE,
  quiet_start_hour SMALLINT CHECK (quiet_start_hour IS NULL OR quiet_start_hour BETWEEN 0 AND 23),
  quiet_end_hour SMALLINT CHECK (quiet_end_hour IS NULL OR quiet_end_hour BETWEEN 0 AND 23),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_id)
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notif_prefs_self_all ON public.notification_preferences;
CREATE POLICY notif_prefs_self_all ON public.notification_preferences
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.nurture_is_beta_allowed())
  WITH CHECK (user_id = auth.uid() AND public.nurture_is_beta_allowed());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_preferences TO authenticated;

-- 3. Privacy-safe deduplicated family notification log (NEVER stores baby names or clinical data)
CREATE TABLE IF NOT EXISTS public.family_notification_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL UNIQUE,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('family_update', 'caregiver_joined', 'reminder')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.family_notification_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_notification_log FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.family_notification_log FROM authenticated;
GRANT SELECT ON public.family_notification_log TO authenticated;

DROP POLICY IF EXISTS family_notif_log_select_member ON public.family_notification_log;
CREATE POLICY family_notif_log_select_member ON public.family_notification_log
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(family_id));

-- 4. Lightweight rate-limit / abuse-prevention ledger (RPC-only)
CREATE TABLE IF NOT EXISTS public.rate_limit_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rate_limit_user_action_idx
  ON public.rate_limit_events (user_id, action, created_at DESC);

ALTER TABLE public.rate_limit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limit_events FROM authenticated;

CREATE OR REPLACE FUNCTION public.nurture_assert_rate_limit(p_action TEXT, p_max_per_hour INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_cnt INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT COUNT(*) INTO v_cnt
  FROM public.rate_limit_events
  WHERE user_id = v_uid
    AND action = p_action
    AND created_at > now() - interval '1 hour';

  IF v_cnt >= p_max_per_hour THEN
    RAISE EXCEPTION 'Rate limit exceeded for %; try again later', p_action USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.rate_limit_events (user_id, action) VALUES (v_uid, p_action);
END;
$$;

-- 5. Family ownership transfer (owner -> active member, atomic)
CREATE OR REPLACE FUNCTION public.nurture_transfer_family_ownership(
  p_family_id UUID,
  p_new_owner_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_target public.family_memberships;
BEGIN
  IF v_uid IS NULL OR NOT public.nurture_is_family_owner(p_family_id) THEN
    RAISE EXCEPTION 'Only an active family owner can transfer ownership' USING ERRCODE = '42501';
  END IF;
  IF p_new_owner_id IS NULL OR p_new_owner_id = v_uid THEN
    RAISE EXCEPTION 'Choose another active family member as the new owner' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_target
  FROM public.family_memberships
  WHERE family_id = p_family_id AND user_id = p_new_owner_id AND status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user is not an active member of this family' USING ERRCODE = 'P0002';
  END IF;

  -- Promote target to owner first (bypassing self-check since caller is owner)
  UPDATE public.family_memberships
  SET role = 'owner', updated_at = now()
  WHERE id = v_target.id;

  -- Demote caller to admin using direct service context via trigger-safe session flag
  PERFORM set_config('nurture.internal_ownership_transfer', 'on', true);
  UPDATE public.family_memberships
  SET role = 'admin', updated_at = now()
  WHERE family_id = p_family_id AND user_id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'family_id', p_family_id,
    'new_owner_id', p_new_owner_id,
    'previous_owner_role', 'admin'
  );
END;
$$;

-- Allow internal ownership transfer in guard trigger without weakening external anti-escalation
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

  -- Allow re-activating a revoked caregiver via verified single-use nurture_accept_invitation RPC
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
    IF v_actor_role NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Only family owners or admins can add members' USING ERRCODE = '42501';
    END IF;
    IF NEW.role = 'owner' AND v_actor_role <> 'owner' THEN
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
  IF v_actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only family owners or admins can update memberships' USING ERRCODE = '42501';
  END IF;
  IF (OLD.role = 'owner' OR NEW.role = 'owner') AND v_actor_role <> 'owner' THEN
    RAISE EXCEPTION 'Only an owner can modify owner memberships' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- 6. Explicit family deletion (owner-only, exact family name confirmation)
CREATE OR REPLACE FUNCTION public.nurture_delete_family(
  p_family_id UUID,
  p_confirm_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_family public.families;
BEGIN
  IF v_uid IS NULL OR NOT public.nurture_is_family_owner(p_family_id) THEN
    RAISE EXCEPTION 'Only an active family owner can delete a family' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_family FROM public.families WHERE id = p_family_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Family not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_confirm_name IS NULL OR trim(p_confirm_name) <> trim(v_family.name) THEN
    RAISE EXCEPTION 'Family name confirmation does not match' USING ERRCODE = '22023';
  END IF;

  -- Allow cascade deletes of child rows during authorized owner family deletion
  PERFORM set_config('nurture.deleting_family_id', p_family_id::text, true);
  DELETE FROM public.families WHERE id = p_family_id;

  RETURN jsonb_build_object('ok', true, 'deleted_family_id', p_family_id);
END;
$$;

-- Update hard-delete guard so owner-confirmed family deletion cascade succeeds while direct deletes stay blocked
CREATE OR REPLACE FUNCTION public.nurture_block_hard_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('nurture.deleting_family_id', true) = OLD.family_id::text THEN
    RETURN OLD;
  END IF;
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.families WHERE id = OLD.family_id) THEN
    RAISE EXCEPTION 'Hard delete is forbidden on synced records; use soft-delete tombstones (deleted_at)' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;

GRANT EXECUTE ON FUNCTION public.nurture_transfer_family_ownership(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_delete_family(UUID, TEXT) TO authenticated;

-- Allow re-inviting a previously revoked caregiver cleanly inside nurture_accept_invitation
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

  SELECT lower(email), email_confirmed_at INTO v_user_email, v_email_confirmed FROM auth.users WHERE id = v_uid;
  IF v_user_email IS NULL OR v_email_confirmed IS NULL THEN
    RAISE EXCEPTION 'Verified email address is required to accept an invitation' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv FROM public.caregiver_invitations WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '42501'; END IF;
  IF v_inv.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation has been revoked' USING ERRCODE = '42501'; END IF;
  IF v_inv.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation has already been used' USING ERRCODE = '42501'; END IF;
  IF v_inv.expires_at <= now() THEN RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '42501'; END IF;
  IF lower(v_inv.invited_email) <> v_user_email THEN RAISE EXCEPTION 'Invitation email does not match authenticated user' USING ERRCODE = '42501'; END IF;

  UPDATE public.caregiver_invitations SET accepted_at = now(), accepted_by = v_uid WHERE id = v_inv.id;

  PERFORM set_config('nurture.internal_invite_accept', 'on', true);
  INSERT INTO public.family_memberships (family_id, user_id, role, status, invited_by)
  VALUES (v_inv.family_id, v_uid, v_inv.role, 'active', v_inv.invited_by)
  ON CONFLICT (family_id, user_id) DO UPDATE SET
    role = CASE WHEN public.family_memberships.role = 'owner' THEN 'owner' ELSE EXCLUDED.role END,
    status = 'active',
    updated_at = now()
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object('family_id', v_inv.family_id, 'membership', to_jsonb(v_membership));
END;
$$;

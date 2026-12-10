-- Nurture V4.4 Foundation — Row Level Security (Strict Family Isolation & Anti-Escalation)

-- SECURITY DEFINER helpers avoid recursive RLS checks on family_memberships.
CREATE OR REPLACE FUNCTION public.nurture_member_role(p_family_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role
  FROM public.family_memberships
  WHERE family_id = p_family_id
    AND user_id = auth.uid()
    AND status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.nurture_is_family_member(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.nurture_member_role(p_family_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.nurture_can_write_family(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.nurture_member_role(p_family_id) IN ('owner', 'admin', 'caregiver');
$$;

CREATE OR REPLACE FUNCTION public.nurture_is_family_admin(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.nurture_member_role(p_family_id) IN ('owner', 'admin');
$$;

CREATE OR REPLACE FUNCTION public.nurture_is_family_owner(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.nurture_member_role(p_family_id) = 'owner';
$$;

-- Guard trigger to block privilege escalation on family_memberships even for admins.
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
    -- Service role / SQL migration context
    RETURN NEW;
  END IF;

  v_actor_role := public.nurture_member_role(NEW.family_id);

  IF TG_OP = 'INSERT' THEN
    -- Allow creator to bootstrap initial owner membership only when family has no active members yet.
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

  -- UPDATE
  IF NEW.family_id <> OLD.family_id OR NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'Cannot reassign membership family or user' USING ERRCODE = '42501';
  END IF;

  -- Never allow a user to escalate their own role or reactivate a revoked self-membership.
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

DROP TRIGGER IF EXISTS trg_guard_membership_escalation ON public.family_memberships;
CREATE TRIGGER trg_guard_membership_escalation
  BEFORE INSERT OR UPDATE ON public.family_memberships
  FOR EACH ROW EXECUTE FUNCTION public.nurture_guard_membership_escalation();

-- Enable & force RLS on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.families FORCE ROW LEVEL SECURITY;

ALTER TABLE public.family_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE public.caregiver_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caregiver_invitations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.babies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.babies FORCE ROW LEVEL SECURITY;

ALTER TABLE public.care_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_records FORCE ROW LEVEL SECURITY;

ALTER TABLE public.growth_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.growth_measurements FORCE ROW LEVEL SECURITY;

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.observations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.sync_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_metadata FORCE ROW LEVEL SECURITY;

-- Profiles: self only (plus read display_name of co-members)
DROP POLICY IF EXISTS profiles_select_self_or_cofamily ON public.profiles;
CREATE POLICY profiles_select_self_or_cofamily ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.family_memberships m1
      JOIN public.family_memberships m2 ON m1.family_id = m2.family_id
      WHERE m1.user_id = auth.uid() AND m1.status = 'active'
        AND m2.user_id = profiles.id AND m2.status = 'active'
    )
  );

DROP POLICY IF EXISTS profiles_insert_self ON public.profiles;
CREATE POLICY profiles_insert_self ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Families
DROP POLICY IF EXISTS families_select_member ON public.families;
CREATE POLICY families_select_member ON public.families
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(id) OR created_by = auth.uid());

DROP POLICY IF EXISTS families_insert_self ON public.families;
CREATE POLICY families_insert_self ON public.families
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS families_update_admin ON public.families;
CREATE POLICY families_update_admin ON public.families
  FOR UPDATE TO authenticated
  USING (public.nurture_is_family_admin(id))
  WITH CHECK (public.nurture_is_family_admin(id));

DROP POLICY IF EXISTS families_delete_owner ON public.families;
CREATE POLICY families_delete_owner ON public.families
  FOR DELETE TO authenticated
  USING (public.nurture_is_family_owner(id));

-- Family memberships
DROP POLICY IF EXISTS memberships_select_member ON public.family_memberships;
CREATE POLICY memberships_select_member ON public.family_memberships
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS memberships_insert_controlled ON public.family_memberships;
CREATE POLICY memberships_insert_controlled ON public.family_memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    public.nurture_is_family_admin(family_id)
    OR (
      user_id = auth.uid()
      AND role = 'owner'
      AND EXISTS (SELECT 1 FROM public.families f WHERE f.id = family_id AND f.created_by = auth.uid())
    )
  );

DROP POLICY IF EXISTS memberships_update_admin ON public.family_memberships;
CREATE POLICY memberships_update_admin ON public.family_memberships
  FOR UPDATE TO authenticated
  USING (public.nurture_is_family_admin(family_id))
  WITH CHECK (public.nurture_is_family_admin(family_id));

DROP POLICY IF EXISTS memberships_delete_owner_or_self ON public.family_memberships;
CREATE POLICY memberships_delete_owner_or_self ON public.family_memberships
  FOR DELETE TO authenticated
  USING (
    public.nurture_is_family_owner(family_id)
    OR (user_id = auth.uid() AND role <> 'owner')
  );

-- Caregiver invitations (admins/owners only)
DROP POLICY IF EXISTS invitations_select_admin ON public.caregiver_invitations;
CREATE POLICY invitations_select_admin ON public.caregiver_invitations
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_admin(family_id));

DROP POLICY IF EXISTS invitations_insert_admin ON public.caregiver_invitations;
CREATE POLICY invitations_insert_admin ON public.caregiver_invitations
  FOR INSERT TO authenticated
  WITH CHECK (public.nurture_is_family_admin(family_id) AND invited_by = auth.uid());

DROP POLICY IF EXISTS invitations_update_admin ON public.caregiver_invitations;
CREATE POLICY invitations_update_admin ON public.caregiver_invitations
  FOR UPDATE TO authenticated
  USING (public.nurture_is_family_admin(family_id))
  WITH CHECK (public.nurture_is_family_admin(family_id));

DROP POLICY IF EXISTS invitations_delete_admin ON public.caregiver_invitations;
CREATE POLICY invitations_delete_admin ON public.caregiver_invitations
  FOR DELETE TO authenticated
  USING (public.nurture_is_family_admin(family_id));

-- Macro-style policies for all family-scoped care tables
-- Babies
DROP POLICY IF EXISTS babies_select_member ON public.babies;
CREATE POLICY babies_select_member ON public.babies
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS babies_insert_writer ON public.babies;
CREATE POLICY babies_insert_writer ON public.babies
  FOR INSERT TO authenticated
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS babies_update_writer ON public.babies;
CREATE POLICY babies_update_writer ON public.babies
  FOR UPDATE TO authenticated
  USING (public.nurture_can_write_family(family_id))
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS babies_delete_admin ON public.babies;
CREATE POLICY babies_delete_admin ON public.babies
  FOR DELETE TO authenticated
  USING (public.nurture_is_family_admin(family_id));

-- Care records
DROP POLICY IF EXISTS care_records_select_member ON public.care_records;
CREATE POLICY care_records_select_member ON public.care_records
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS care_records_insert_writer ON public.care_records;
CREATE POLICY care_records_insert_writer ON public.care_records
  FOR INSERT TO authenticated
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS care_records_update_writer ON public.care_records;
CREATE POLICY care_records_update_writer ON public.care_records
  FOR UPDATE TO authenticated
  USING (public.nurture_can_write_family(family_id))
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS care_records_delete_admin ON public.care_records;
CREATE POLICY care_records_delete_admin ON public.care_records
  FOR DELETE TO authenticated
  USING (public.nurture_is_family_admin(family_id));

-- Growth measurements
DROP POLICY IF EXISTS growth_select_member ON public.growth_measurements;
CREATE POLICY growth_select_member ON public.growth_measurements
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS growth_insert_writer ON public.growth_measurements;
CREATE POLICY growth_insert_writer ON public.growth_measurements
  FOR INSERT TO authenticated
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS growth_update_writer ON public.growth_measurements;
CREATE POLICY growth_update_writer ON public.growth_measurements
  FOR UPDATE TO authenticated
  USING (public.nurture_can_write_family(family_id))
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS growth_delete_admin ON public.growth_measurements;
CREATE POLICY growth_delete_admin ON public.growth_measurements
  FOR DELETE TO authenticated
  USING (public.nurture_is_family_admin(family_id));

-- Appointments
DROP POLICY IF EXISTS appointments_select_member ON public.appointments;
CREATE POLICY appointments_select_member ON public.appointments
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS appointments_insert_writer ON public.appointments;
CREATE POLICY appointments_insert_writer ON public.appointments
  FOR INSERT TO authenticated
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS appointments_update_writer ON public.appointments;
CREATE POLICY appointments_update_writer ON public.appointments
  FOR UPDATE TO authenticated
  USING (public.nurture_can_write_family(family_id))
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS appointments_delete_admin ON public.appointments;
CREATE POLICY appointments_delete_admin ON public.appointments
  FOR DELETE TO authenticated
  USING (public.nurture_is_family_admin(family_id));

-- Observations
DROP POLICY IF EXISTS observations_select_member ON public.observations;
CREATE POLICY observations_select_member ON public.observations
  FOR SELECT TO authenticated
  USING (public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS observations_insert_writer ON public.observations;
CREATE POLICY observations_insert_writer ON public.observations
  FOR INSERT TO authenticated
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS observations_update_writer ON public.observations;
CREATE POLICY observations_update_writer ON public.observations
  FOR UPDATE TO authenticated
  USING (public.nurture_can_write_family(family_id))
  WITH CHECK (public.nurture_can_write_family(family_id));

DROP POLICY IF EXISTS observations_delete_admin ON public.observations;
CREATE POLICY observations_delete_admin ON public.observations
  FOR DELETE TO authenticated
  USING (public.nurture_is_family_admin(family_id));

-- Sync metadata: user can manage only their own device rows within their families
DROP POLICY IF EXISTS sync_metadata_select_own ON public.sync_metadata;
CREATE POLICY sync_metadata_select_own ON public.sync_metadata
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS sync_metadata_insert_own ON public.sync_metadata;
CREATE POLICY sync_metadata_insert_own ON public.sync_metadata
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS sync_metadata_update_own ON public.sync_metadata;
CREATE POLICY sync_metadata_update_own ON public.sync_metadata
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.nurture_is_family_member(family_id))
  WITH CHECK (user_id = auth.uid() AND public.nurture_is_family_member(family_id));

DROP POLICY IF EXISTS sync_metadata_delete_own ON public.sync_metadata;
CREATE POLICY sync_metadata_delete_own ON public.sync_metadata
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.nurture_is_family_member(family_id));

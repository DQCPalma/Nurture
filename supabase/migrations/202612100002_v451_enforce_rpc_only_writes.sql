-- Nurture V4.5.1 — Enforce RPC-only writes on synced & membership tables
-- Prevents authenticated clients from bypassing expected_revision, durable idempotency,
-- sync_events logging, advisory locking, or membership/invitation rules via direct table writes.

-- 1. Drop direct authenticated INSERT/UPDATE policies on synced care tables (SELECT remains for RLS reads)
DROP POLICY IF EXISTS babies_insert_writer ON public.babies;
DROP POLICY IF EXISTS babies_update_writer ON public.babies;

DROP POLICY IF EXISTS care_records_insert_writer ON public.care_records;
DROP POLICY IF EXISTS care_records_update_writer ON public.care_records;

DROP POLICY IF EXISTS growth_insert_writer ON public.growth_measurements;
DROP POLICY IF EXISTS growth_update_writer ON public.growth_measurements;

DROP POLICY IF EXISTS appointments_insert_writer ON public.appointments;
DROP POLICY IF EXISTS appointments_update_writer ON public.appointments;

DROP POLICY IF EXISTS observations_insert_writer ON public.observations;
DROP POLICY IF EXISTS observations_update_writer ON public.observations;

-- 2. Drop direct authenticated write policies on families, memberships, and invitations
--    so atomic RPCs (nurture_create_family, nurture_create_invitation, nurture_accept_invitation,
--    nurture_revoke_membership) are the single enforced write path.
DROP POLICY IF EXISTS families_insert_self ON public.families;
DROP POLICY IF EXISTS memberships_insert_controlled ON public.family_memberships;
DROP POLICY IF EXISTS memberships_update_admin ON public.family_memberships;
DROP POLICY IF EXISTS invitations_insert_admin ON public.caregiver_invitations;
DROP POLICY IF EXISTS invitations_update_admin ON public.caregiver_invitations;

-- 3. Revoke direct table DML privileges from authenticated role on guarded tables (defense in depth)
REVOKE INSERT, UPDATE, DELETE ON public.babies FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.care_records FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.growth_measurements FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.appointments FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.observations FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.sync_events FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.sync_applied_ops FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.families FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.family_memberships FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.caregiver_invitations FROM authenticated;

-- 4. Grant EXECUTE on sanctioned SECURITY DEFINER / INVOKER RPCs to authenticated
GRANT EXECUTE ON FUNCTION public.nurture_create_family(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_create_invitation(UUID, TEXT, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_accept_invitation(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_revoke_membership(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_push_sync_op(UUID, TEXT, UUID, BIGINT, TEXT, JSONB, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nurture_pull_sync_events(UUID, BIGINT, INTEGER) TO authenticated;

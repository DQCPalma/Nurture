-- Nurture V4.8.1 — Explicit SELECT grants for authenticated role on RLS-protected tables
-- Real Supabase hosted databases do not auto-grant SELECT to authenticated on newly created tables.
-- All tables retain ENABLE + FORCE ROW LEVEL SECURITY and RPC-only write enforcement.

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT ON
  public.profiles,
  public.families,
  public.family_memberships,
  public.caregiver_invitations,
  public.babies,
  public.care_records,
  public.growth_measurements,
  public.appointments,
  public.observations,
  public.sync_metadata,
  public.sync_events,
  public.sync_applied_ops
TO authenticated;

-- User-owned profile & device sync_metadata remain writable under self-only RLS policies
GRANT INSERT, UPDATE ON public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.sync_metadata TO authenticated;

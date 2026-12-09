-- Nurture V4.4 — Executable RLS & Incremental Sync Security Tests (PostgreSQL / Supabase)
-- Run against a local Supabase/PostgreSQL instance with migrations 0001..0003 applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_and_sync_test.sql
-- Uses synthetic UUIDs only and wraps everything in ROLLBACK.

BEGIN;

-- Synthetic test users in auth.users
INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'owner-a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'caregiver-a@example.test'),
  ('33333333-3333-4333-8333-333333333333', 'viewer-a@example.test'),
  ('44444444-4444-4444-8444-444444444444', 'owner-b@example.test')
ON CONFLICT (id) DO NOTHING;

-- Seed Family A & Family B as service role
INSERT INTO public.families (id, name, created_by) VALUES
  ('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Synthetic Family A', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'Synthetic Family B', '44444444-4444-4444-8444-444444444444');

INSERT INTO public.family_memberships (family_id, user_id, role) VALUES
  ('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'owner'),
  ('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '22222222-2222-4222-8222-222222222222', 'caregiver'),
  ('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'viewer'),
  ('bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1', '44444444-4444-4444-8444-444444444444', 'owner');

INSERT INTO public.babies (id, family_id, legacy_id, name) VALUES
  ('aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'baby_a', 'Synthetic Baby A'),
  ('bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'baby_b', 'Synthetic Baby B');

INSERT INTO public.care_records (id, family_id, baby_id, legacy_id, record_type, recorded_at, recorded_at_raw, payload) VALUES
  ('aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'rec_a1', 'feed', now(), '2026-12-09T08:00:00Z', '{"ml":120}'::jsonb),
  ('bbbbbbb3-bbbb-4bbb-8bbb-bbbbbbbbbbb3', 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'rec_b1', 'feed', now(), '2026-12-09T08:00:00Z', '{"ml":110}'::jsonb);

-- Switch to authenticated role for RLS enforcement
SET LOCAL ROLE authenticated;

-- TEST 1: Family A owner sees only Family A records (strict family isolation)
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
DO $$
DECLARE v_cnt INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_cnt FROM public.care_records;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'TEST 1 FAILED: expected 1 visible record for Family A, got %', v_cnt;
  END IF;
END $$;

-- TEST 2: Family B owner cannot pull Family A changes
SELECT set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
DO $$
BEGIN
  PERFORM public.nurture_pull_changes('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 0, 100);
  RAISE EXCEPTION 'TEST 2 FAILED: Family B owner pulled Family A changes';
EXCEPTION WHEN insufficient_privilege THEN
  NULL; -- Expected
END $$;

-- TEST 3: Caregiver cannot escalate own role to owner/admin
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
DO $$
DECLARE v_role TEXT;
BEGIN
  BEGIN
    UPDATE public.family_memberships
    SET role = 'owner'
    WHERE user_id = '22222222-2222-4222-8222-222222222222';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  SELECT role INTO v_role FROM public.family_memberships WHERE user_id = '22222222-2222-4222-8222-222222222222';
  IF v_role <> 'caregiver' THEN
    RAISE EXCEPTION 'TEST 3 FAILED: caregiver escalated role to %', v_role;
  END IF;
END $$;

-- TEST 4: Viewer cannot insert care records
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
DO $$
BEGIN
  INSERT INTO public.care_records (family_id, baby_id, record_type, recorded_at_raw)
  VALUES ('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'feed', '2026-12-09T09:00:00Z');
  RAISE EXCEPTION 'TEST 4 FAILED: viewer inserted care_record';
EXCEPTION WHEN insufficient_privilege THEN
  NULL; -- Expected
END $$;

-- TEST 5: Cross-family baby_id injection is rejected
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
DO $$
BEGIN
  INSERT INTO public.care_records (family_id, baby_id, record_type, recorded_at_raw)
  VALUES ('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'feed', '2026-12-09T09:30:00Z');
  RAISE EXCEPTION 'TEST 5 FAILED: cross-family baby_id was accepted';
EXCEPTION WHEN insufficient_privilege THEN
  NULL; -- Expected
END $$;

-- TEST 6: Idempotent upsert and tombstone deletion
DO $$
DECLARE
  v_r1 public.care_records;
  v_r2 public.care_records;
  v_tomb public.care_records;
BEGIN
  v_r1 := public.nurture_upsert_care_record(
    'aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
    'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    'rec_idemp_1', 'diaper', now(), '2026-12-09T10:00:00Z', 'UTC', false,
    '{"pee":"yes"}'::jsonb, 'op-idemp-1', NULL
  );
  v_r2 := public.nurture_upsert_care_record(
    'aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
    'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    'rec_idemp_1', 'diaper', now(), '2026-12-09T10:00:00Z', 'UTC', false,
    '{"pee":"yes"}'::jsonb, 'op-idemp-1', NULL
  );
  IF v_r1.revision <> v_r2.revision THEN
    RAISE EXCEPTION 'TEST 6 FAILED: idempotent replay bumped revision (% -> %)', v_r1.revision, v_r2.revision;
  END IF;

  v_tomb := public.nurture_upsert_care_record(
    'aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
    'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    'rec_idemp_1', 'diaper', now(), '2026-12-09T10:00:00Z', 'UTC', false,
    '{"pee":"yes"}'::jsonb, 'op-tomb-1', now()
  );
  IF v_tomb.deleted_at IS NULL OR v_tomb.revision <= v_r1.revision THEN
    RAISE EXCEPTION 'TEST 6 FAILED: tombstone did not set deleted_at or bump revision';
  END IF;
END $$;

ROLLBACK;

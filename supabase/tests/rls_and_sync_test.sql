-- Nurture V4.5 — Executable PostgreSQL RLS, Invitation, Pagination, Idempotency & Concurrency Tests
-- Run on PostgreSQL/Supabase with migrations 0001..0004 applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_and_sync_test.sql
-- Synthetic UUIDs only; wrapped in ROLLBACK.

BEGIN;

-- Synthetic users (user 5 has unverified email; user 6 is verified but NOT in beta_allowlist)
INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'owner-a@example.test', now()),
  ('22222222-2222-4222-8222-222222222222', 'caregiver-a@example.test', now()),
  ('33333333-3333-4333-8333-333333333333', 'viewer-a@example.test', now()),
  ('44444444-4444-4444-8444-444444444444', 'owner-b@example.test', now()),
  ('55555555-5555-4555-8555-555555555555', 'unverified@example.test', NULL),
  ('66666666-6666-4666-8666-666666666666', 'outsider@example.test', now())
ON CONFLICT (id) DO UPDATE SET email_confirmed_at = EXCLUDED.email_confirmed_at;

-- TEST 0: Fail-closed beta gate — empty beta_allowlist MUST block cloud access
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
DO $$
BEGIN
  PERFORM public.nurture_create_family('Should Fail Closed');
  RAISE EXCEPTION 'TEST 0 FAILED: empty beta_allowlist allowed family creation';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

-- Authorize synthetic beta testers (including unverified@example.test to prove email confirmation is STILL enforced)
RESET ROLE;
INSERT INTO public.beta_allowlist (email, notes) VALUES
  ('owner-a@example.test', 'Synthetic tester A'),
  ('caregiver-a@example.test', 'Synthetic caregiver A'),
  ('viewer-a@example.test', 'Synthetic viewer A'),
  ('owner-b@example.test', 'Synthetic tester B'),
  ('unverified@example.test', 'Allowlisted but unverified email')
ON CONFLICT (email) DO UPDATE SET enabled = TRUE;

-- Switch to authenticated role for all real RLS tests
SET LOCAL ROLE authenticated;

-- TEST 1: Atomic family creation with owner membership
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
DO $$
DECLARE
  v_fam_a JSONB;
  v_fam_a_id UUID;
  v_fam_b JSONB;
  v_fam_b_id UUID;
  v_inv public.caregiver_invitations;
  v_hash_cg TEXT := encode(digest('invite-token-caregiver-a', 'sha256'), 'hex');
  v_hash_vw TEXT := encode(digest('invite-token-viewer-a', 'sha256'), 'hex');
  v_hash_unv TEXT := encode(digest('invite-token-unverified', 'sha256'), 'hex');
  v_baby_a UUID := 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
  v_rec1 UUID := 'aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
  v_rec2 UUID := 'aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
  v_rec3 UUID := 'aaaaaaa5-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
  v_r1 JSONB;
  v_r2 JSONB;
  v_r3 JSONB;
  v_replay JSONB;
  v_conflict JSONB;
  v_page1 JSONB;
  v_page2 JSONB;
  v_page3 JSONB;
  v_cnt INTEGER;
  v_role TEXT;
BEGIN
  v_fam_a := public.nurture_create_family('Synthetic Family A');
  v_fam_a_id := (v_fam_a -> 'family' ->> 'id')::uuid;
  IF (v_fam_a -> 'membership' ->> 'role') <> 'owner' THEN
    RAISE EXCEPTION 'TEST 1 FAILED: creator did not receive owner role';
  END IF;

  -- Create Family B as Owner B
  PERFORM set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
  v_fam_b := public.nurture_create_family('Synthetic Family B');
  v_fam_b_id := (v_fam_b -> 'family' ->> 'id')::uuid;

  -- Switch back to Owner A and invite Caregiver A, Viewer A, and Unverified user
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  v_inv := public.nurture_create_invitation(v_fam_a_id, 'caregiver-a@example.test', 'caregiver', v_hash_cg, 24);
  PERFORM public.nurture_create_invitation(v_fam_a_id, 'viewer-a@example.test', 'viewer', v_hash_vw, 24);
  PERFORM public.nurture_create_invitation(v_fam_a_id, 'unverified@example.test', 'caregiver', v_hash_unv, 24);

  -- TEST 2: Unverified user cannot accept invitation
  PERFORM set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
  BEGIN
    PERFORM public.nurture_accept_invitation(v_hash_unv);
    RAISE EXCEPTION 'TEST 2 FAILED: unverified email accepted invitation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 3: Wrong user (Owner B) cannot accept Caregiver A's invitation
  PERFORM set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
  BEGIN
    PERFORM public.nurture_accept_invitation(v_hash_cg);
    RAISE EXCEPTION 'TEST 3 FAILED: mismatched email accepted invitation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 4: Caregiver A accepts invitation once; second use fails (single-use)
  PERFORM set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
  PERFORM public.nurture_accept_invitation(v_hash_cg);
  BEGIN
    PERFORM public.nurture_accept_invitation(v_hash_cg);
    RAISE EXCEPTION 'TEST 4 FAILED: invitation reused';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Viewer A accepts viewer invitation
  PERFORM set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
  PERFORM public.nurture_accept_invitation(v_hash_vw);

  -- TEST 5: Caregiver cannot escalate own role to owner/admin
  PERFORM set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
  BEGIN
    UPDATE public.family_memberships SET role = 'owner' WHERE user_id = '22222222-2222-4222-8222-222222222222';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT role INTO v_role FROM public.family_memberships WHERE family_id = v_fam_a_id AND user_id = '22222222-2222-4222-8222-222222222222';
  IF v_role <> 'caregiver' THEN
    RAISE EXCEPTION 'TEST 5 FAILED: caregiver escalated role to %', v_role;
  END IF;

  -- TEST 6: Push baby + 3 care records via unified sync RPC; test durable idempotency after subsequent edit & conflict detection
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  PERFORM public.nurture_push_sync_op(v_fam_a_id, 'babies', v_baby_a, 0, 'op-baby-1', '{"name":"Synthetic Baby A"}'::jsonb, NULL);

  v_r1 := public.nurture_push_sync_op(
    v_fam_a_id, 'care_records', v_rec1, 0, 'op-rec1-create',
    jsonb_build_object('baby_id', v_baby_a, 'record_type', 'feed', 'recorded_at_raw', '2026-12-10T08:00:00Z', 'payload', '{"ml":100}'::jsonb),
    NULL
  );
  -- Subsequent edit on v_rec1 with correct expected_revision
  v_r2 := public.nurture_push_sync_op(
    v_fam_a_id, 'care_records', v_rec1, (v_r1 ->> 'revision')::bigint, 'op-rec1-edit',
    jsonb_build_object('baby_id', v_baby_a, 'record_type', 'feed', 'recorded_at_raw', '2026-12-10T08:00:00Z', 'payload', '{"ml":130}'::jsonb),
    NULL
  );
  -- Durable idempotent retry of FIRST op ('op-rec1-create') AFTER subsequent edit MUST NOT overwrite ml=130
  v_replay := public.nurture_push_sync_op(
    v_fam_a_id, 'care_records', v_rec1, 0, 'op-rec1-create',
    jsonb_build_object('baby_id', v_baby_a, 'record_type', 'feed', 'recorded_at_raw', '2026-12-10T08:00:00Z', 'payload', '{"ml":100}'::jsonb),
    NULL
  );
  IF (v_replay ->> 'idempotent_replay')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'TEST 6 FAILED: expected idempotent_replay=true';
  END IF;
  IF (SELECT (payload ->> 'ml')::int FROM public.care_records WHERE id = v_rec1) <> 130 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: idempotent replay overwrote subsequent edit';
  END IF;

  -- Stale expected_revision must return conflict=true without overwriting
  v_conflict := public.nurture_push_sync_op(
    v_fam_a_id, 'care_records', v_rec1, (v_r1 ->> 'revision')::bigint, 'op-rec1-stale',
    jsonb_build_object('baby_id', v_baby_a, 'record_type', 'feed', 'recorded_at_raw', '2026-12-10T08:00:00Z', 'payload', '{"ml":999}'::jsonb),
    NULL
  );
  IF (v_conflict ->> 'conflict')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'TEST 6 FAILED: stale expected_revision did not return conflict';
  END IF;

  -- Add two more records across collections for pagination check
  PERFORM public.nurture_push_sync_op(
    v_fam_a_id, 'growth_measurements', v_rec2, 0, 'op-growth-1',
    jsonb_build_object('baby_id', v_baby_a, 'measured_at_raw', '2026-12-10T09:00:00Z', 'weight_g', 5200),
    NULL
  );
  v_r3 := public.nurture_push_sync_op(
    v_fam_a_id, 'observations', v_rec3, 0, 'op-obs-1',
    jsonb_build_object('baby_id', v_baby_a, 'observed_at_raw', '2026-12-10T10:00:00Z', 'note', 'Calm morning'),
    NULL
  );

  -- TEST 7: Consistent cross-collection pagination (page size 2 across 5 total events: baby + create + edit + growth + obs)
  v_page1 := public.nurture_pull_sync_events(v_fam_a_id, 0, 2);
  v_page2 := public.nurture_pull_sync_events(v_fam_a_id, (v_page1 ->> 'next_cursor')::bigint, 2);
  v_page3 := public.nurture_pull_sync_events(v_fam_a_id, (v_page2 ->> 'next_cursor')::bigint, 2);
  v_cnt := jsonb_array_length(v_page1 -> 'events') + jsonb_array_length(v_page2 -> 'events') + jsonb_array_length(v_page3 -> 'events');
  IF v_cnt <> 5 OR (v_page1 ->> 'has_more')::boolean IS NOT TRUE OR (v_page3 ->> 'has_more')::boolean IS TRUE THEN
    RAISE EXCEPTION 'TEST 7 FAILED: pagination missed or duplicated events (total=%)', v_cnt;
  END IF;

  -- TEST 8: Hard-delete bypass is forbidden (must use tombstone)
  BEGIN
    DELETE FROM public.care_records WHERE id = v_rec1;
    IF NOT EXISTS (SELECT 1 FROM public.care_records WHERE id = v_rec1) THEN
      RAISE EXCEPTION 'TEST 8 FAILED: hard delete bypassed tombstone rule';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 9: Family reassignment is forbidden
  BEGIN
    UPDATE public.care_records SET family_id = v_fam_b_id WHERE id = v_rec1;
    RAISE EXCEPTION 'TEST 9 FAILED: family_id reassignment succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 10: Cross-family isolation — Owner B cannot see or pull Family A
  PERFORM set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
  SELECT COUNT(*) INTO v_cnt FROM public.care_records WHERE family_id = v_fam_a_id;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 10 FAILED: Owner B saw Family A records';
  END IF;
  BEGIN
    PERFORM public.nurture_pull_sync_events(v_fam_a_id, 0, 100);
    RAISE EXCEPTION 'TEST 10 FAILED: Owner B pulled Family A sync events';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 11: Viewer cannot write
  PERFORM set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
  BEGIN
    PERFORM public.nurture_push_sync_op(
      v_fam_a_id, 'observations', 'aaaaaaa6-aaaa-4aaa-8aaa-aaaaaaaaaaa6', 0, 'op-viewer-fail',
      jsonb_build_object('baby_id', v_baby_a, 'observed_at_raw', '2026-12-10T11:00:00Z', 'note', 'Nope'),
      NULL
    );
    RAISE EXCEPTION 'TEST 11 FAILED: viewer pushed a sync op';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 12: Revoking membership immediately revokes access
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  PERFORM public.nurture_revoke_membership(v_fam_a_id, '22222222-2222-4222-8222-222222222222');
  PERFORM set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
  SELECT COUNT(*) INTO v_cnt FROM public.care_records WHERE family_id = v_fam_a_id;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 12 FAILED: revoked caregiver still saw records';
  END IF;

  -- TEST 13: Direct table writes cannot bypass revision, idempotency, membership, or sync_events safeguards
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  BEGIN
    INSERT INTO public.care_records (family_id, baby_id, record_type, recorded_at_raw)
    VALUES (v_fam_a_id, v_baby_a, 'feed', '2026-12-10T12:00:00Z');
    RAISE EXCEPTION 'TEST 13a FAILED: direct INSERT into care_records bypassed RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.care_records SET payload = '{"ml":9999}'::jsonb WHERE id = v_rec1;
    RAISE EXCEPTION 'TEST 13b FAILED: direct UPDATE on care_records bypassed revision/sync_events';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.sync_events (family_id, collection, record_id, record_revision, payload)
    VALUES (v_fam_a_id, 'care_records', v_rec1, 999, '{}'::jsonb);
    RAISE EXCEPTION 'TEST 13c FAILED: direct INSERT into sync_events succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    DELETE FROM public.sync_applied_ops WHERE family_id = v_fam_a_id;
    RAISE EXCEPTION 'TEST 13d FAILED: direct DELETE on sync_applied_ops succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.family_memberships (family_id, user_id, role)
    VALUES (v_fam_a_id, '44444444-4444-4444-8444-444444444444', 'owner');
    RAISE EXCEPTION 'TEST 13e FAILED: direct INSERT into family_memberships bypassed RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 14: Sole active owner CANNOT remove cloud access (prevents orphaned family), while non-owner succeeds
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  BEGIN
    PERFORM public.nurture_remove_my_cloud_access();
    RAISE EXCEPTION 'TEST 14a FAILED: sole active owner removed access and orphaned family';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
  PERFORM public.nurture_remove_my_cloud_access();
  SELECT COUNT(*) INTO v_cnt FROM public.family_memberships WHERE user_id = '33333333-3333-4333-8333-333333333333' AND status = 'active';
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 14b FAILED: non-owner cloud access removal did not remove memberships';
  END IF;

  -- TEST 15: Non-allowlisted verified user & allowlisted unverified user are BOTH blocked from cloud access
  PERFORM set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
  BEGIN
    PERFORM public.nurture_create_family('Blocked Outsider Family');
    RAISE EXCEPTION 'TEST 15a FAILED: non-allowlisted user created a cloud family';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
  BEGIN
    PERFORM public.nurture_create_family('Blocked Unverified Family');
    RAISE EXCEPTION 'TEST 15b FAILED: unverified allowlisted user created a cloud family';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- TEST 16: Ownership transfer allows previous owner to safely leave/remove access; family deletion requires exact name
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  -- Re-invite Caregiver A for transfer test
  PERFORM public.nurture_create_invitation(v_fam_a_id, 'caregiver-a@example.test', 'caregiver', encode(digest('invite-transfer-a', 'sha256'), 'hex'), 24);
  PERFORM set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
  PERFORM public.nurture_accept_invitation(encode(digest('invite-transfer-a', 'sha256'), 'hex'));

  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  PERFORM public.nurture_transfer_family_ownership(v_fam_a_id, '22222222-2222-4222-8222-222222222222');
  -- Previous owner is now admin, so removing cloud access succeeds without orphaning family
  PERFORM public.nurture_remove_my_cloud_access();

  -- New owner (Caregiver A) deletes family: wrong confirmation fails, exact name succeeds
  PERFORM set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
  BEGIN
    PERFORM public.nurture_delete_family(v_fam_a_id, 'Wrong Name');
    RAISE EXCEPTION 'TEST 16a FAILED: family deleted with wrong confirmation name';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM public.nurture_delete_family(v_fam_a_id, 'Synthetic Family A');

  -- TEST 17: Privacy & notification preferences enforce strict self-only RLS
  INSERT INTO public.user_privacy_settings (user_id, consent_version, accepted_terms_at, retention_days)
  VALUES ('22222222-2222-4222-8222-222222222222', 'v4.9-draft-1', now(), 365);
  INSERT INTO public.notification_preferences (user_id, device_id, enabled, quiet_start_hour, quiet_end_hour)
  VALUES ('22222222-2222-4222-8222-222222222222', 'dev-1', true, 22, 7);

  PERFORM set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
  SELECT COUNT(*) INTO v_cnt FROM public.user_privacy_settings WHERE user_id = '22222222-2222-4222-8222-222222222222';
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 17 FAILED: Owner B saw Caregiver A privacy settings';
  END IF;

  -- TEST 18 (P0): Non-null strict FALSE helpers, unauthorized RPC denial, obsolete RPC removal
  IF public.nurture_is_family_member(v_fam_a_id) IS NOT FALSE
     OR public.nurture_can_write_family(v_fam_a_id) IS NOT FALSE
     OR public.nurture_is_family_admin(v_fam_a_id) IS NOT FALSE
     OR public.nurture_is_family_owner(v_fam_a_id) IS NOT FALSE THEN
    RAISE EXCEPTION 'TEST 18a FAILED: boolean helper returned NULL or TRUE for non-member';
  END IF;
  BEGIN
    PERFORM public.nurture_push_sync_op(
      v_fam_a_id, 'observations', 'bbbbbbb9-bbbb-4bbb-8bbb-bbbbbbbbbbb9', 0, 'op-unauth-v49',
      jsonb_build_object('baby_id', v_baby_a, 'observed_at_raw', '2026-12-10T12:00:00Z', 'note', 'Nope'),
      NULL
    );
    RAISE EXCEPTION 'TEST 18b FAILED: unauthorized user pushed into another family';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname IN ('nurture_upsert_care_record', 'nurture_pull_changes') AND pronamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'TEST 18c FAILED: obsolete V4.4 bypass RPC still exists';
  END IF;
END $$;

-- TEST 19 (P0 / V4.9.1): Anonymous caller denied EXECUTE on all V4.8 & V4.9 RPCs
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM public.nurture_create_family('Anon Family');
    RAISE EXCEPTION 'TEST 19a FAILED: anon executed nurture_create_family';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.nurture_transfer_family_ownership('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222');
    RAISE EXCEPTION 'TEST 19b FAILED: anon executed nurture_transfer_family_ownership';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.nurture_delete_family('11111111-1111-4111-8111-111111111111', 'X');
    RAISE EXCEPTION 'TEST 19c FAILED: anon executed nurture_delete_family';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.nurture_accept_invitation('fakehash');
    RAISE EXCEPTION 'TEST 19d FAILED: anon executed nurture_accept_invitation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.nurture_assert_rate_limit('test', 5);
    RAISE EXCEPTION 'TEST 19e FAILED: anon executed nurture_assert_rate_limit';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- TEST 20 (V4.9.1): Authenticated role denied internal-only helper nurture_assert_rate_limit
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM public.nurture_assert_rate_limit('test', 5);
  RAISE EXCEPTION 'TEST 20 FAILED: authenticated executed internal nurture_assert_rate_limit';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

ROLLBACK;

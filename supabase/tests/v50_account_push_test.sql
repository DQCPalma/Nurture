-- Nurture V5.0 — PostgreSQL tests for migration 202612100010 (account purge + Web Push boundaries)
-- Run after all migrations (CI: .github/workflows/tests.yml). Synthetic UUIDs only; wrapped in ROLLBACK.

BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('a5000000-0000-4000-8000-000000000001', 'v50-owner@example.test', now()),      -- creator of shared family, transfers ownership
  ('a5000000-0000-4000-8000-000000000002', 'v50-caregiver@example.test', now()),  -- remaining caregiver (new owner)
  ('a5000000-0000-4000-8000-000000000003', 'v50-solo@example.test', now()),       -- sole owner with no other members
  ('a5000000-0000-4000-8000-000000000004', 'v50-blocked@example.test', now()),    -- sole owner WITH another member (blocked)
  ('a5000000-0000-4000-8000-000000000005', 'v50-member@example.test', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.beta_allowlist (email, notes) VALUES
  ('v50-owner@example.test', 'v50 synthetic'), ('v50-caregiver@example.test', 'v50 synthetic'),
  ('v50-solo@example.test', 'v50 synthetic'), ('v50-blocked@example.test', 'v50 synthetic'),
  ('v50-member@example.test', 'v50 synthetic')
ON CONFLICT (email) DO UPDATE SET enabled = TRUE;

-- Shared family S: created by user 1, ownership already transferred to user 2; user 1 is caregiver now
INSERT INTO public.families (id, name, created_by) VALUES
  ('f5000000-0000-4000-8000-00000000000a', 'V50 Shared', 'a5000000-0000-4000-8000-000000000001'),
  ('f5000000-0000-4000-8000-00000000000b', 'V50 Solo', 'a5000000-0000-4000-8000-000000000003'),
  ('f5000000-0000-4000-8000-00000000000c', 'V50 Blocked', 'a5000000-0000-4000-8000-000000000004');
INSERT INTO public.family_memberships (family_id, user_id, role, status) VALUES
  ('f5000000-0000-4000-8000-00000000000a', 'a5000000-0000-4000-8000-000000000001', 'caregiver', 'active'),
  ('f5000000-0000-4000-8000-00000000000a', 'a5000000-0000-4000-8000-000000000002', 'owner', 'active'),
  ('f5000000-0000-4000-8000-00000000000b', 'a5000000-0000-4000-8000-000000000003', 'owner', 'active'),
  ('f5000000-0000-4000-8000-00000000000c', 'a5000000-0000-4000-8000-000000000004', 'owner', 'active'),
  ('f5000000-0000-4000-8000-00000000000c', 'a5000000-0000-4000-8000-000000000005', 'caregiver', 'active');
INSERT INTO public.caregiver_invitations (family_id, invited_email, role, token_hash, invited_by, expires_at) VALUES
  ('f5000000-0000-4000-8000-00000000000a', 'pending@example.test', 'caregiver', 'v50-hash-pending', 'a5000000-0000-4000-8000-000000000001', now() + interval '1 day');
INSERT INTO public.babies (id, family_id, name, created_by) VALUES
  ('b5000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-00000000000a', 'Synthetic Baby S', 'a5000000-0000-4000-8000-000000000001'),
  ('b5000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-00000000000b', 'Synthetic Baby Solo', 'a5000000-0000-4000-8000-000000000003');
INSERT INTO public.care_records (id, family_id, baby_id, record_type, recorded_at, recorded_at_raw, payload, created_by) VALUES
  ('c5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-00000000000a', 'b5000000-0000-4000-8000-00000000000a', 'feed', '2026-12-09T08:00:00Z', '2026-12-09T08:00', '{"ml":90}', 'a5000000-0000-4000-8000-000000000001'),
  ('c5000000-0000-4000-8000-000000000002', 'f5000000-0000-4000-8000-00000000000a', 'b5000000-0000-4000-8000-00000000000a', 'feed', '2026-12-09T11:00:00Z', '2026-12-09T11:00', '{"ml":100}', 'a5000000-0000-4000-8000-000000000002'),
  ('c5000000-0000-4000-8000-000000000003', 'f5000000-0000-4000-8000-00000000000b', 'b5000000-0000-4000-8000-00000000000b', 'feed', '2026-12-09T09:00:00Z', '2026-12-09T09:00', '{"ml":80}', 'a5000000-0000-4000-8000-000000000003');

-- V50 TEST 1: anon and authenticated cannot execute service-role-only RPCs or read the deletion ledger
SET LOCAL ROLE anon;
DO $$ BEGIN
  PERFORM public.nurture_register_push_subscription('d', 'web-pwa', 'https://fcm.googleapis.com/fcm/send/x', repeat('k', 20), repeat('a', 10));
  RAISE EXCEPTION 'V50 TEST 1 FAILED: anon registered push';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
DO $$ BEGIN
  PERFORM public.nurture_admin_purge_account_data('a5000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'V50 TEST 1 FAILED: authenticated executed admin purge';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM public.nurture_admin_record_push_result(gen_random_uuid(), 410);
  RAISE EXCEPTION 'V50 TEST 1 FAILED: authenticated executed push bookkeeping';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM 1 FROM public.account_deletion_requests;
  RAISE EXCEPTION 'V50 TEST 1 FAILED: authenticated read deletion ledger';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  INSERT INTO public.push_subscriptions (user_id, device_id, endpoint, p256dh, auth_secret)
  VALUES ('a5000000-0000-4000-8000-000000000001', 'raw', 'https://fcm.googleapis.com/fcm/send/raw', repeat('k', 20), repeat('a', 10));
  RAISE EXCEPTION 'V50 TEST 1 FAILED: direct push_subscriptions insert allowed';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

-- V50 TEST 2: per-device registration, endpoint hand-over between accounts, self-only visibility, secure removal
SELECT public.nurture_register_push_subscription('dev-1', 'android-pwa', 'https://fcm.googleapis.com/fcm/send/ep-1', repeat('k', 20), repeat('a', 10));
SELECT public.nurture_register_push_subscription('dev-1', 'android-pwa', 'https://fcm.googleapis.com/fcm/send/ep-1b', repeat('k', 20), repeat('a', 10));
DO $$ BEGIN
  IF (SELECT count(*) FROM public.push_subscriptions) <> 1 THEN RAISE EXCEPTION 'V50 TEST 2 FAILED: re-register must upsert per device'; END IF;
  BEGIN
    PERFORM public.nurture_register_push_subscription('dev-x', 'web-pwa', 'http://insecure.example.test/ep', repeat('k', 20), repeat('a', 10));
    RAISE EXCEPTION 'V50 TEST 2 FAILED: non-https endpoint accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.push_subscriptions) <> 0 THEN RAISE EXCEPTION 'V50 TEST 2 FAILED: user 2 sees user 1 subscription'; END IF;
END $$;
-- Same browser endpoint signed in by another account: previous owner loses it
SELECT public.nurture_register_push_subscription('dev-shared', 'web-pwa', 'https://fcm.googleapis.com/fcm/send/ep-1b', repeat('k', 20), repeat('a', 10));
DO $$ DECLARE v JSONB; BEGIN
  v := public.nurture_schedule_reminder('dev-shared', 'feed_reminder', now() + interval '2 hours', 'feed:2026-12-10T12', 'f5000000-0000-4000-8000-00000000000a', NULL);
  IF v->>'status' <> 'scheduled' THEN RAISE EXCEPTION 'V50 TEST 2 FAILED: reminder not scheduled %', v; END IF;
  BEGIN
    PERFORM public.nurture_schedule_reminder('dev-shared', 'family_update', now() + interval '1 hour', 'x', 'f5000000-0000-4000-8000-00000000000a', NULL);
    RAISE EXCEPTION 'V50 TEST 2 FAILED: client scheduled family_update';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.nurture_schedule_reminder('dev-shared', 'feed_reminder', now() + interval '1 hour', 'unbounded',
      'f5000000-0000-4000-8000-00000000000a', 'infinity');
    RAISE EXCEPTION 'Unbounded reminder accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.nurture_schedule_reminder('not-my-device', 'feed_reminder', now() + interval '1 hour', 'y', 'f5000000-0000-4000-8000-00000000000a', NULL);
    RAISE EXCEPTION 'V50 TEST 2 FAILED: reminder for device without subscription';
  EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;
SELECT public.nurture_remove_push_subscription('dev-1'); -- user 2 cannot remove user 1's device rows (none left anyway)
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.push_subscriptions WHERE user_id = 'a5000000-0000-4000-8000-000000000001') <> 0 THEN
    RAISE EXCEPTION 'V50 TEST 2 FAILED: endpoint hand-over left stale subscription for previous account';
  END IF;
  IF (SELECT count(*) FROM public.push_subscriptions WHERE user_id = 'a5000000-0000-4000-8000-000000000002') <> 1 THEN
    RAISE EXCEPTION 'V50 TEST 2 FAILED: new account subscription missing';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{}', true);

-- Eligibility is family-specific and fails closed on membership or beta revocation.
DO $$
DECLARE
  v_user UUID := 'a5000000-0000-4000-8000-000000000002';
  v_family UUID := 'f5000000-0000-4000-8000-00000000000a';
  v_sub UUID;
BEGIN
  SELECT id INTO v_sub FROM public.push_subscriptions WHERE user_id = v_user;
  INSERT INTO public.notification_preferences (user_id, device_id, enabled) VALUES (v_user, 'dev-shared', true);
  IF NOT public.nurture_admin_push_allowed(v_sub, v_family) THEN RAISE EXCEPTION 'Eligible subscription rejected'; END IF;
  UPDATE public.family_memberships SET status = 'revoked' WHERE user_id = v_user AND family_id = v_family;
  IF public.nurture_admin_push_allowed(v_sub, v_family) THEN RAISE EXCEPTION 'Revoked family still eligible'; END IF;
  UPDATE public.family_memberships SET status = 'active' WHERE user_id = v_user AND family_id = v_family;
  UPDATE public.beta_allowlist SET enabled = false WHERE email = 'v50-caregiver@example.test';
  IF public.nurture_admin_push_allowed(v_sub, v_family) THEN RAISE EXCEPTION 'Revoked beta user still eligible'; END IF;
  UPDATE public.beta_allowlist SET enabled = true WHERE email = 'v50-caregiver@example.test';
END $$;

DO $$
DECLARE
  v_user UUID := 'a5000000-0000-4000-8000-000000000005';
  v_hash TEXT := repeat('a', 64);
  v_attempt JSONB;
BEGIN
  FOR i IN 1..3 LOOP
    v_attempt := public.nurture_admin_begin_account_deletion(v_user, v_hash, 'synthetic-delete');
    IF v_attempt->>'code' <> 'claimed' THEN RAISE EXCEPTION 'Deletion was not claimed'; END IF;
    IF public.nurture_admin_begin_account_deletion(v_user, v_hash, 'different-key')->>'code' <> 'busy' THEN
      RAISE EXCEPTION 'Second deletion got an active lease';
    END IF;
    UPDATE public.account_deletion_requests SET lease = NULL, leased_until = NULL WHERE idempotency_key = 'synthetic-delete';
  END LOOP;
  IF public.nurture_admin_begin_account_deletion(v_user, v_hash, 'synthetic-delete')->>'code' <> 'rate_limited' THEN
    RAISE EXCEPTION 'Deletion rate limit bypassed';
  END IF;
END $$;

DO $$
DECLARE
  v_id UUID;
  v_due TIMESTAMPTZ := now() - interval '1 minute';
  v_expiry TIMESTAMPTZ := now() + interval '1 hour';
BEGIN
  INSERT INTO public.notification_deliveries (user_id, device_id, dedupe_key, kind, scheduled_for, expires_at)
  VALUES ('a5000000-0000-4000-8000-000000000002', 'dev-shared', 'claim-once', 'feed_reminder', v_due, v_expiry)
  RETURNING id INTO v_id;
  IF public.nurture_admin_claim_reminder(v_id, v_due, v_expiry + interval '1 second') THEN
    RAISE EXCEPTION 'Stale dispatcher snapshot claimed a changed reminder';
  END IF;
  IF NOT public.nurture_admin_claim_reminder(v_id, v_due, v_expiry) THEN
    RAISE EXCEPTION 'Due reminder could not be claimed';
  END IF;
  IF public.nurture_admin_claim_reminder(v_id, v_due, v_expiry) THEN
    RAISE EXCEPTION 'A second dispatcher claimed the reminder';
  END IF;
END $$;

-- V50 TEST 3: invalid subscription cleanup (410 removes; 3 consecutive 5xx removes) and expiry/ack lifecycle
DO $$
DECLARE v_sub UUID; v_del UUID; v_res JSONB;
BEGIN
  SELECT id INTO v_sub FROM public.push_subscriptions WHERE user_id = 'a5000000-0000-4000-8000-000000000002';
  PERFORM public.nurture_admin_record_push_result(v_sub, 201);
  PERFORM public.nurture_admin_record_push_result(v_sub, 500);
  PERFORM public.nurture_admin_record_push_result(v_sub, 503);
  v_res := public.nurture_admin_record_push_result(v_sub, 502);
  IF v_res->>'action' <> 'removed_after_failures' OR EXISTS (SELECT 1 FROM public.push_subscriptions WHERE id = v_sub) THEN
    RAISE EXCEPTION 'V50 TEST 3 FAILED: subscription not removed after repeated failures: %', v_res;
  END IF;

  INSERT INTO public.notification_deliveries (user_id, device_id, dedupe_key, kind, status, scheduled_for, expires_at)
  VALUES ('a5000000-0000-4000-8000-000000000002', 'dev-shared', 'stale', 'feed_reminder', 'scheduled', now() - interval '3 hours', now() - interval '1 hour');
  INSERT INTO public.notification_deliveries (user_id, device_id, dedupe_key, kind, status, delivered_at)
  VALUES ('a5000000-0000-4000-8000-000000000002', 'dev-shared', 'fresh', 'family_update', 'delivered', now())
  RETURNING id INTO v_del;
  BEGIN
    INSERT INTO public.notification_deliveries (user_id, device_id, dedupe_key, kind)
    VALUES ('a5000000-0000-4000-8000-000000000002', 'dev-shared', 'fresh', 'family_update');
    RAISE EXCEPTION 'V50 TEST 3 FAILED: duplicate dedupe_key accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  v_res := public.nurture_admin_expire_notifications();
  IF (v_res->>'expired')::int <> 1 THEN RAISE EXCEPTION 'V50 TEST 3 FAILED: expiry count %', v_res; END IF;
  PERFORM set_config('v50.delivery_id', v_del::text, true);
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
DO $$ BEGIN
  PERFORM public.nurture_acknowledge_notification(current_setting('v50.delivery_id')::uuid);
  RAISE EXCEPTION 'V50 TEST 3 FAILED: user acknowledged another user''s notification';
EXCEPTION WHEN no_data_found THEN NULL; END $$;
SELECT set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
DO $$ DECLARE v JSONB; BEGIN
  v := public.nurture_acknowledge_notification(current_setting('v50.delivery_id')::uuid);
  IF v->>'status' <> 'acknowledged' THEN RAISE EXCEPTION 'V50 TEST 3 FAILED: ack status %', v; END IF;
END $$;
RESET ROLE;

-- V50 TEST 4: sole owner of a family with other active members is blocked; nothing changes (atomic)
DO $$ BEGIN
  PERFORM public.nurture_admin_purge_account_data('a5000000-0000-4000-8000-000000000004');
  RAISE EXCEPTION 'V50 TEST 4 FAILED: sole owner with members was not blocked';
EXCEPTION WHEN SQLSTATE 'NU409' THEN NULL; END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.families WHERE id = 'f5000000-0000-4000-8000-00000000000c')
     OR (SELECT count(*) FROM public.family_memberships WHERE family_id = 'f5000000-0000-4000-8000-00000000000c') <> 2 THEN
    RAISE EXCEPTION 'V50 TEST 4 FAILED: blocked purge changed data';
  END IF;
END $$;

-- V50 TEST 5: shared-family member who CREATED the family: records preserved, RESTRICT FKs reassigned,
-- pending invites revoked, auth.users row then deletable without FK errors
DO $$ DECLARE v JSONB; BEGIN
  v := public.nurture_admin_purge_account_data('a5000000-0000-4000-8000-000000000001');
  IF (v->>'sharedFamiliesLeft')::int <> 1 OR (v->>'familiesCreatorReassigned')::int <> 1 OR (v->>'pendingInvitesRevoked')::int <> 1 THEN
    RAISE EXCEPTION 'V50 TEST 5 FAILED: unexpected summary %', v;
  END IF;
  -- idempotent re-run
  v := public.nurture_admin_purge_account_data('a5000000-0000-4000-8000-000000000001');
  IF (v->>'sharedFamiliesLeft')::int <> 0 THEN RAISE EXCEPTION 'V50 TEST 5 FAILED: rerun not idempotent %', v; END IF;
END $$;
DELETE FROM auth.users WHERE id = 'a5000000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF (SELECT created_by FROM public.families WHERE id = 'f5000000-0000-4000-8000-00000000000a') <> 'a5000000-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'V50 TEST 5 FAILED: shared family creator not reassigned to remaining owner';
  END IF;
  IF (SELECT count(*) FROM public.care_records WHERE family_id = 'f5000000-0000-4000-8000-00000000000a' AND deleted_at IS NULL) <> 2 THEN
    RAISE EXCEPTION 'V50 TEST 5 FAILED: shared family records not preserved';
  END IF;
  IF (SELECT (payload->>'ml')::int FROM public.care_records WHERE id = 'c5000000-0000-4000-8000-000000000001') <> 90 THEN
    RAISE EXCEPTION 'V50 TEST 5 FAILED: preserved record content changed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.caregiver_invitations WHERE token_hash = 'v50-hash-pending' AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'V50 TEST 5 FAILED: pending invite from deleted user still valid';
  END IF;
  IF EXISTS (SELECT 1 FROM public.beta_allowlist WHERE email = 'v50-owner@example.test') THEN
    RAISE EXCEPTION 'V50 TEST 5 FAILED: allowlist email not removed';
  END IF;
END $$;

-- V50 TEST 6: sole owner without other members: own family and its records are deleted, user deletable
DO $$ DECLARE v JSONB; BEGIN
  v := public.nurture_admin_purge_account_data('a5000000-0000-4000-8000-000000000003');
  IF (v->>'soloFamiliesDeleted')::int <> 1 THEN RAISE EXCEPTION 'V50 TEST 6 FAILED: %', v; END IF;
END $$;
DELETE FROM auth.users WHERE id = 'a5000000-0000-4000-8000-000000000003';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.families WHERE id = 'f5000000-0000-4000-8000-00000000000b')
     OR EXISTS (SELECT 1 FROM public.care_records WHERE id = 'c5000000-0000-4000-8000-000000000003') THEN
    RAISE EXCEPTION 'V50 TEST 6 FAILED: solo family data not removed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.families WHERE id = 'f5000000-0000-4000-8000-00000000000c') THEN
    RAISE EXCEPTION 'V50 TEST 6 FAILED: unrelated family affected';
  END IF;
END $$;

ROLLBACK;

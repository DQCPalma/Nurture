-- Nurture V4.4 Foundation — Commercial Cloud Schema (Supabase / PostgreSQL)
-- Coexists with the private V4.3 SQLite backend during gradual migration.
-- Reversible: see DROP statements in comments at bottom if rolling back an empty dev DB.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. User profiles (1:1 with Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'pt-PT',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Families
CREATE TABLE IF NOT EXISTS public.families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Family memberships & roles
CREATE TABLE IF NOT EXISTS public.family_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'caregiver', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (family_id, user_id)
);

-- 4. Caregiver invitations (stores SHA-256 token_hash, never plaintext tokens)
CREATE TABLE IF NOT EXISTS public.caregiver_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  invited_email TEXT NOT NULL CHECK (position('@' in invited_email) > 1),
  role TEXT NOT NULL CHECK (role IN ('admin', 'caregiver', 'viewer')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Monotonic family revision sequence for incremental sync
CREATE SEQUENCE IF NOT EXISTS public.family_sync_revision_seq AS BIGINT START WITH 1 INCREMENT BY 1;

-- 5. Baby profiles
CREATE TABLE IF NOT EXISTS public.babies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  legacy_id TEXT,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  birth_at TIMESTAMPTZ,
  birth_raw TEXT,
  birth_tz TEXT,
  birth_tz_ambiguous BOOLEAN NOT NULL DEFAULT FALSE,
  sex TEXT NOT NULL DEFAULT 'X' CHECK (sex IN ('M', 'F', 'X')),
  gestation_weeks NUMERIC(4,1),
  feeding_mode TEXT NOT NULL DEFAULT 'mixed',
  milk_label TEXT NOT NULL DEFAULT '',
  feed_interval_min INTEGER NOT NULL DEFAULT 180 CHECK (feed_interval_min BETWEEN 15 AND 1440),
  daily_limit_ml INTEGER CHECK (daily_limit_ml IS NULL OR daily_limit_ml > 0),
  clinical_plan TEXT NOT NULL DEFAULT '',
  alarm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  early_minutes INTEGER NOT NULL DEFAULT 10 CHECK (early_minutes BETWEEN 0 AND 120),
  extra_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT nextval('public.family_sync_revision_seq'),
  idempotency_key TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS babies_family_legacy_uidx
  ON public.babies (family_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS babies_family_idemp_uidx
  ON public.babies (family_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS babies_family_rev_idx
  ON public.babies (family_id, revision);

-- 6. Care records (feed, diaper, sleep, health, food, memory, and extensible types)
CREATE TABLE IF NOT EXISTS public.care_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  baby_id UUID NOT NULL REFERENCES public.babies(id) ON DELETE CASCADE,
  legacy_id TEXT,
  record_type TEXT NOT NULL CHECK (char_length(trim(record_type)) BETWEEN 1 AND 40),
  recorded_at TIMESTAMPTZ,
  recorded_at_raw TEXT NOT NULL,
  timezone TEXT,
  timezone_ambiguous BOOLEAN NOT NULL DEFAULT FALSE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT nextval('public.family_sync_revision_seq'),
  idempotency_key TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS care_records_family_legacy_uidx
  ON public.care_records (family_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS care_records_family_idemp_uidx
  ON public.care_records (family_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS care_records_family_rev_idx
  ON public.care_records (family_id, revision);
CREATE INDEX IF NOT EXISTS care_records_baby_time_idx
  ON public.care_records (family_id, baby_id, recorded_at DESC);

-- 7. Growth measurements
CREATE TABLE IF NOT EXISTS public.growth_measurements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  baby_id UUID NOT NULL REFERENCES public.babies(id) ON DELETE CASCADE,
  legacy_id TEXT,
  measured_at TIMESTAMPTZ,
  measured_at_raw TEXT NOT NULL,
  timezone TEXT,
  timezone_ambiguous BOOLEAN NOT NULL DEFAULT FALSE,
  weight_g NUMERIC(7,2) CHECK (weight_g IS NULL OR weight_g > 0),
  length_cm NUMERIC(5,2) CHECK (length_cm IS NULL OR length_cm > 0),
  head_cm NUMERIC(5,2) CHECK (head_cm IS NULL OR head_cm > 0),
  note TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT nextval('public.family_sync_revision_seq'),
  idempotency_key TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS growth_family_legacy_uidx
  ON public.growth_measurements (family_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS growth_family_idemp_uidx
  ON public.growth_measurements (family_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS growth_family_rev_idx
  ON public.growth_measurements (family_id, revision);

-- 8. Appointments
CREATE TABLE IF NOT EXISTS public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  baby_id UUID NOT NULL REFERENCES public.babies(id) ON DELETE CASCADE,
  legacy_id TEXT,
  scheduled_at TIMESTAMPTZ,
  scheduled_at_raw TEXT NOT NULL,
  timezone TEXT,
  timezone_ambiguous BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'consultation',
  note TEXT NOT NULL DEFAULT '',
  early_minutes INTEGER NOT NULL DEFAULT 10 CHECK (early_minutes BETWEEN 0 AND 10080),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT nextval('public.family_sync_revision_seq'),
  idempotency_key TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS appointments_family_legacy_uidx
  ON public.appointments (family_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS appointments_family_idemp_uidx
  ON public.appointments (family_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS appointments_family_rev_idx
  ON public.appointments (family_id, revision);

-- 9. Observations
CREATE TABLE IF NOT EXISTS public.observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  baby_id UUID NOT NULL REFERENCES public.babies(id) ON DELETE CASCADE,
  legacy_id TEXT,
  observed_at TIMESTAMPTZ,
  observed_at_raw TEXT NOT NULL,
  timezone TEXT,
  timezone_ambiguous BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT nextval('public.family_sync_revision_seq'),
  idempotency_key TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS observations_family_legacy_uidx
  ON public.observations (family_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS observations_family_idemp_uidx
  ON public.observations (family_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS observations_family_rev_idx
  ON public.observations (family_id, revision);

-- 10. Synchronization metadata (per family, user, device)
CREATE TABLE IF NOT EXISTS public.sync_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL CHECK (char_length(trim(device_id)) BETWEEN 1 AND 128),
  last_pulled_revision BIGINT NOT NULL DEFAULT 0,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  client_version TEXT NOT NULL DEFAULT '',
  sleep_timers JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (family_id, user_id, device_id)
);

-- 11. Triggers: updated_at + monotonic revision bump + cross-family baby integrity
CREATE OR REPLACE FUNCTION public.nurture_touch_revision()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.revision := nextval('public.family_sync_revision_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.nurture_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.nurture_assert_baby_same_family()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_baby_family UUID;
BEGIN
  SELECT family_id INTO v_baby_family FROM public.babies WHERE id = NEW.baby_id;
  IF v_baby_family IS NULL OR v_baby_family <> NEW.family_id THEN
    RAISE EXCEPTION 'Cross-family baby reference is forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated ON public.profiles;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_updated_at();

DROP TRIGGER IF EXISTS trg_families_updated ON public.families;
CREATE TRIGGER trg_families_updated BEFORE UPDATE ON public.families
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_updated_at();

DROP TRIGGER IF EXISTS trg_memberships_updated ON public.family_memberships;
CREATE TRIGGER trg_memberships_updated BEFORE UPDATE ON public.family_memberships
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_updated_at();

DROP TRIGGER IF EXISTS trg_sync_metadata_updated ON public.sync_metadata;
CREATE TRIGGER trg_sync_metadata_updated BEFORE UPDATE ON public.sync_metadata
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_updated_at();

DROP TRIGGER IF EXISTS trg_babies_rev ON public.babies;
CREATE TRIGGER trg_babies_rev BEFORE UPDATE ON public.babies
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_revision();

DROP TRIGGER IF EXISTS trg_care_records_rev ON public.care_records;
CREATE TRIGGER trg_care_records_rev BEFORE UPDATE ON public.care_records
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_revision();
DROP TRIGGER IF EXISTS trg_care_records_family ON public.care_records;
CREATE TRIGGER trg_care_records_family BEFORE INSERT OR UPDATE ON public.care_records
  FOR EACH ROW EXECUTE FUNCTION public.nurture_assert_baby_same_family();

DROP TRIGGER IF EXISTS trg_growth_rev ON public.growth_measurements;
CREATE TRIGGER trg_growth_rev BEFORE UPDATE ON public.growth_measurements
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_revision();
DROP TRIGGER IF EXISTS trg_growth_family ON public.growth_measurements;
CREATE TRIGGER trg_growth_family BEFORE INSERT OR UPDATE ON public.growth_measurements
  FOR EACH ROW EXECUTE FUNCTION public.nurture_assert_baby_same_family();

DROP TRIGGER IF EXISTS trg_appointments_rev ON public.appointments;
CREATE TRIGGER trg_appointments_rev BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_revision();
DROP TRIGGER IF EXISTS trg_appointments_family ON public.appointments;
CREATE TRIGGER trg_appointments_family BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.nurture_assert_baby_same_family();

DROP TRIGGER IF EXISTS trg_observations_rev ON public.observations;
CREATE TRIGGER trg_observations_rev BEFORE UPDATE ON public.observations
  FOR EACH ROW EXECUTE FUNCTION public.nurture_touch_revision();
DROP TRIGGER IF EXISTS trg_observations_family ON public.observations;
CREATE TRIGGER trg_observations_family BEFORE INSERT OR UPDATE ON public.observations
  FOR EACH ROW EXECUTE FUNCTION public.nurture_assert_baby_same_family();

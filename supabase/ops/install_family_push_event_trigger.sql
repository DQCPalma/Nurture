-- Run only after CTO approval, migration 0010, and Edge Function deployment.
-- Requires Vault secrets nurture_push_dispatch_url and nurture_push_dispatch_secret.
-- Requires Supabase Vault and pg_net. The trigger queues only a three-field event.
-- Rollback: DROP TRIGGER IF EXISTS nurture_emit_family_push_event ON public.care_records;
--           DROP FUNCTION IF EXISTS public.nurture_emit_family_push_event();

BEGIN;

CREATE OR REPLACE FUNCTION public.nurture_emit_family_push_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_url TEXT;
  v_secret TEXT;
BEGIN
  IF v_actor IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.revision = OLD.revision OR NEW.updated_by IS DISTINCT FROM v_actor THEN RETURN NEW; END IF;
  ELSIF NEW.created_by IS DISTINCT FROM v_actor THEN
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'nurture_push_dispatch_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'nurture_push_dispatch_secret';
  IF v_url IS NULL OR v_url !~ '^https://[a-z0-9]{20}[.]supabase[.]co/functions/v1/send-push$'
     OR coalesce(length(v_secret), 0) < 32 THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-nurture-dispatch-secret', v_secret),
    body := jsonb_build_object('mode', 'family_update', 'familyId', NEW.family_id, 'actorUserId', v_actor),
    timeout_milliseconds := 5000
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Optional notification delivery must never roll back a care record write.
  RAISE WARNING 'Nurture family push event could not be queued (SQLSTATE %)', SQLSTATE;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.nurture_emit_family_push_event() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS nurture_emit_family_push_event ON public.care_records;
CREATE TRIGGER nurture_emit_family_push_event
AFTER INSERT OR UPDATE ON public.care_records
FOR EACH ROW EXECUTE FUNCTION public.nurture_emit_family_push_event();

COMMIT;

-- The fixture contains records from two caregivers linked to the same baby's family.
DO $$ BEGIN
  IF (SELECT count(*) FROM public.care_records r
      JOIN public.babies b ON b.id = r.baby_id AND b.family_id = r.family_id
      JOIN public.families f ON f.id = r.family_id
      WHERE f.id = 'f5000000-0000-4000-8000-00000000000a' AND r.deleted_at IS NULL) <> 2 THEN
    RAISE EXCEPTION 'Restoration drill fixture lost records or relationships';
  END IF;
END $$;

SELECT 'families', count(*), md5(string_agg(to_jsonb(f)::text, '' ORDER BY f.id)) FROM public.families f
UNION ALL SELECT 'memberships', count(*), md5(string_agg(to_jsonb(m)::text, '' ORDER BY m.family_id, m.user_id)) FROM public.family_memberships m
UNION ALL SELECT 'babies', count(*), md5(string_agg(to_jsonb(b)::text, '' ORDER BY b.id)) FROM public.babies b
UNION ALL SELECT 'care_records', count(*), md5(string_agg(to_jsonb(r)::text, '' ORDER BY r.id)) FROM public.care_records r
UNION ALL SELECT 'auth_fixture', count(*), md5(string_agg(to_jsonb(u)::text, '' ORDER BY u.id)) FROM auth.users u
ORDER BY 1;

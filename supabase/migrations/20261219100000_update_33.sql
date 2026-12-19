-- Update 33: Admin's "Active today" count. It read a last_seen column that profiles doesn't have
-- (it lives in user_status, which people can only read for themselves and their friends), so it
-- always showed 0. This counts everyone seen since a time, for staff only. Safe to run again.
CREATE OR REPLACE FUNCTION public.admin_active_since(_since timestamptz)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT count(*) FROM user_status WHERE is_online OR last_seen >= _since)::int;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_active_since(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_active_since(timestamptz) TO authenticated;

SELECT public.admin_active_since(now() - interval '1 day') IS NOT NULL AS ready WHERE public.is_staff(auth.uid());

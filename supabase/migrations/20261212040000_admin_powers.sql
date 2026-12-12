-- Admin powers: ban a person, remove anything, turn the verified badge on or off.
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- It also includes the takedown rules from 20261211180000_admin_takedown.sql, so running this
-- file alone is enough.

-- 1. Banned people ---------------------------------------------------------------------------

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS banned_at timestamptz;

CREATE OR REPLACE FUNCTION public.is_banned(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = _user AND banned_at IS NOT NULL);
$$;

-- Ban or unban someone. Banning also stops them signing in (auth.users.banned_until) and ends
-- their open sessions; their posts stay unless an admin removes them.
CREATE OR REPLACE FUNCTION public.admin_set_ban(_user uuid, _banned boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can do this';
  END IF;
  IF _user = auth.uid() THEN
    RAISE EXCEPTION 'You can''t ban yourself';
  END IF;
  UPDATE public.profiles SET banned_at = CASE WHEN _banned THEN now() ELSE NULL END WHERE id = _user;
  UPDATE auth.users SET banned_until = CASE WHEN _banned THEN 'infinity'::timestamptz ELSE NULL END WHERE id = _user;
  IF _banned THEN
    DELETE FROM auth.sessions WHERE user_id = _user;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_ban(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_ban(uuid, boolean) TO authenticated;

-- A banned person can't add anything new, even with a session that hasn't run out yet.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reels', 'reel_comments', 'stories', 'messages', 'group_posts',
                           'marketplace_listings', 'events', 'groups']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Banned people can''t post" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Banned people can''t post" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT public.is_banned(auth.uid()))',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- 2. Admins can remove anything --------------------------------------------------------------

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reels', 'reel_comments', 'stories', 'group_posts',
                           'marketplace_listings', 'events', 'groups', 'watch_videos']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Admins can remove anything" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Admins can remove anything" ON public.%I FOR DELETE TO authenticated USING (public.has_role(auth.uid(), ''admin''))',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- 3. The verified badge ----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_set_verified(_user uuid, _verified boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can do this';
  END IF;
  UPDATE public.profiles SET is_verified = _verified WHERE id = _user;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_verified(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_verified(uuid, boolean) TO authenticated;

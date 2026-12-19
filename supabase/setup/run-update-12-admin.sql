-- Moderation tools (update 12): moderators, timed suspensions, warnings, a person lookup, an
-- admin log, announcements, banned words with a review queue, and spam limits.
-- Run once in the Supabase SQL editor. Safe to run more than once. Nobody's private messages are
-- read by any of this.

-- 0. Who is staff --------------------------------------------------------------------------------
-- Admins can do everything here. Moderators can handle reports, remove posts and comments, warn
-- people, limit spam and review held posts; they can't ban, suspend, give badges, make
-- announcements, change the banned words or pick other moderators.

CREATE OR REPLACE FUNCTION public.is_staff(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user AND role IN ('admin', 'moderator'));
$$;
REVOKE ALL ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated;

-- 1. The admin log ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.admin_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_user uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_type text,
  target_id uuid,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_actions_time_idx ON public.admin_actions (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_actions_target_idx ON public.admin_actions (target_user, created_at DESC);
ALTER TABLE public.admin_actions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff can read the admin log" ON public.admin_actions;
CREATE POLICY "Staff can read the admin log" ON public.admin_actions
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
-- Nobody writes to it directly: only the functions below, so the log can't be edited.

CREATE OR REPLACE FUNCTION public.log_admin(_action text, _target_user uuid, _type text, _id uuid, _detail text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO admin_actions (actor_id, action, target_user, target_type, target_id, detail)
  VALUES (auth.uid(), _action, _target_user, _type, _id, left(_detail, 500));
$$;
REVOKE ALL ON FUNCTION public.log_admin(text, uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;

-- Every removal by staff of someone else's post, comment and so on goes in the log.
CREATE OR REPLACE FUNCTION private.log_staff_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb := to_jsonb(OLD);
  owner uuid := coalesce(r->>'user_id', r->>'created_by')::uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND owner IS DISTINCT FROM auth.uid() AND public.is_staff(auth.uid()) THEN
    PERFORM public.log_admin('removed', owner, TG_TABLE_NAME, (r->>'id')::uuid,
      left(coalesce(r->>'content', r->>'caption', r->>'title', r->>'name', ''), 200));
  END IF;
  RETURN OLD;
END;
$$;

-- Moderators can remove posts and comments too (admins already can).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reels', 'reel_comments', 'stories', 'group_posts',
                           'marketplace_listings', 'events', 'groups', 'watch_videos', 'watch_comments']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Moderators can remove anything" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Moderators can remove anything" ON public.%I FOR DELETE TO authenticated USING (public.has_role(auth.uid(), ''moderator''))',
        t
      );
      EXECUTE format('DROP TRIGGER IF EXISTS log_staff_removal ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER log_staff_removal AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.log_staff_removal()',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- Moderators see and handle reports.
DROP POLICY IF EXISTS "Moderators can view all reports" ON public.reports;
CREATE POLICY "Moderators can view all reports" ON public.reports
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'moderator'));
DROP POLICY IF EXISTS "Moderators can update reports" ON public.reports;
CREATE POLICY "Moderators can update reports" ON public.reports
  FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'moderator'));

-- Pick or drop a moderator (admins only).
CREATE OR REPLACE FUNCTION public.admin_set_moderator(_user uuid, _on boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _on THEN
    INSERT INTO user_roles (user_id, role) SELECT _user, 'moderator'
      WHERE NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user AND role = 'moderator');
  ELSE
    DELETE FROM user_roles WHERE user_id = _user AND role = 'moderator';
  END IF;
  PERFORM public.log_admin(CASE WHEN _on THEN 'made moderator' ELSE 'removed moderator' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_moderator(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_moderator(uuid, boolean) TO authenticated;

-- Everyone on the team, for the Admin screen.
CREATE OR REPLACE FUNCTION public.admin_team()
RETURNS TABLE (id uuid, full_name text, avatar_url text, role text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.full_name, p.avatar_url, r.role::text
  FROM user_roles r JOIN profiles p ON p.id = r.user_id
  WHERE r.role IN ('admin', 'moderator') AND public.is_staff(auth.uid())
  ORDER BY r.role, p.full_name;
$$;
REVOKE ALL ON FUNCTION public.admin_team() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_team() TO authenticated;

-- 2. Bans and timed suspensions -----------------------------------------------------------------

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS banned_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS suspended_until timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS suspend_reason text;

-- Banned, or suspended right now: either way they can't post (the policies from the admin powers
-- file already call this).
CREATE OR REPLACE FUNCTION public.is_banned(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = _user AND (banned_at IS NOT NULL OR (suspended_until IS NOT NULL AND suspended_until > now()))
  );
$$;

CREATE OR REPLACE FUNCTION public.admin_set_ban(_user uuid, _banned boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _user = auth.uid() THEN RAISE EXCEPTION 'You can''t ban yourself'; END IF;
  UPDATE public.profiles
    SET banned_at = CASE WHEN _banned THEN now() ELSE NULL END,
        suspended_until = CASE WHEN _banned THEN suspended_until ELSE NULL END,
        suspend_reason = CASE WHEN _banned THEN suspend_reason ELSE NULL END
    WHERE id = _user;
  UPDATE auth.users SET banned_until = CASE WHEN _banned THEN 'infinity'::timestamptz ELSE NULL END WHERE id = _user;
  IF _banned THEN DELETE FROM auth.sessions WHERE user_id = _user; END IF;
  PERFORM public.log_admin(CASE WHEN _banned THEN 'banned' ELSE 'unbanned' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_ban(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_ban(uuid, boolean) TO authenticated;

-- Suspend for a number of days (0 lifts it). They're signed out, can't sign in until it ends, and
-- see the reason and the end date when they try.
CREATE OR REPLACE FUNCTION public.admin_suspend(_user uuid, _days integer, _reason text)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  until timestamptz := CASE WHEN coalesce(_days, 0) > 0 THEN now() + make_interval(days => least(_days, 365)) END;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _user = auth.uid() THEN RAISE EXCEPTION 'You can''t suspend yourself'; END IF;
  UPDATE public.profiles SET suspended_until = until, suspend_reason = CASE WHEN until IS NULL THEN NULL ELSE left(_reason, 300) END
    WHERE id = _user;
  -- A ban stays a ban; otherwise sign-in waits until the suspension ends.
  UPDATE auth.users SET banned_until = until
    WHERE id = _user AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user AND banned_at IS NOT NULL);
  IF until IS NOT NULL THEN DELETE FROM auth.sessions WHERE user_id = _user; END IF;
  PERFORM public.log_admin(CASE WHEN until IS NULL THEN 'lifted suspension' ELSE 'suspended ' || _days || ' days' END,
    _user, 'profile', _user, _reason);
  RETURN until;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_suspend(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_suspend(uuid, integer, text) TO authenticated;

-- Why sign-in is refused, for the sign-in screen. Only says whether an address is banned or
-- suspended and until when; the reason is shown only to the person, once signed in.
CREATE OR REPLACE FUNCTION public.account_block_for_email(_email text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN p.banned_at IS NOT NULL THEN jsonb_build_object('kind', 'banned')
    WHEN p.suspended_until > now() THEN jsonb_build_object('kind', 'suspended', 'until', p.suspended_until)
  END
  FROM auth.users u JOIN public.profiles p ON p.id = u.id
  WHERE lower(u.email) = lower(trim(_email))
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.account_block_for_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.account_block_for_email(text) TO anon, authenticated;

-- 3. Warnings -----------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_warnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_warnings_user_idx ON public.user_warnings (user_id, created_at DESC);
ALTER TABLE public.user_warnings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "You see your own warnings" ON public.user_warnings;
CREATE POLICY "You see your own warnings" ON public.user_warnings
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_staff(auth.uid()));

-- The new alert kinds: a warning and an announcement.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder', 'story_mention', 'group_mention',
  'warning', 'announcement'
]));

CREATE OR REPLACE FUNCTION public.admin_warn(_user uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  why text := left(trim(_reason), 300);
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  IF coalesce(why, '') = '' THEN RAISE EXCEPTION 'Say why you''re warning them'; END IF;
  INSERT INTO user_warnings (user_id, by_id, reason) VALUES (_user, auth.uid(), why);
  INSERT INTO notifications (user_id, type, content)
    VALUES (_user, 'warning', 'Ember''s moderators sent you a warning: ' || why);
  PERFORM public.log_admin('warned', _user, 'profile', _user, why);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_warn(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_warn(uuid, text) TO authenticated;

-- 4. Spam limits --------------------------------------------------------------------------------
-- A limited person can still post, and friends still see it, but it stays out of everyone
-- else's For You (posts, reels and Watch).

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS limited_at timestamptz;

CREATE OR REPLACE FUNCTION public.is_limited(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = _user AND limited_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION public.is_limited(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_limited(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_limited(_user uuid, _on boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  UPDATE profiles SET limited_at = CASE WHEN _on THEN now() ELSE NULL END WHERE id = _user;
  PERFORM public.log_admin(CASE WHEN _on THEN 'limited reach' ELSE 'lifted reach limit' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_limited(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_limited(uuid, boolean) TO authenticated;

-- The verified badge, now logged.
CREATE OR REPLACE FUNCTION public.admin_set_verified(_user uuid, _verified boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  UPDATE public.profiles SET is_verified = _verified WHERE id = _user;
  PERFORM public.log_admin(CASE WHEN _verified THEN 'gave badge' ELSE 'removed badge' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_verified(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_verified(uuid, boolean) TO authenticated;

-- 5. Announcements ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL
);
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Everyone sees announcements" ON public.announcements;
CREATE POLICY "Everyone sees announcements" ON public.announcements
  FOR SELECT TO authenticated USING (true);

-- Post an announcement for some days; with _notify, everyone also gets it as a notification.
CREATE OR REPLACE FUNCTION public.admin_announce(_title text, _body text, _days integer, _notify boolean)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  t text := left(trim(_title), 80);
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF coalesce(t, '') = '' THEN RAISE EXCEPTION 'Give the announcement a title'; END IF;
  INSERT INTO announcements (title, body, created_by, ends_at)
    VALUES (t, left(coalesce(trim(_body), ''), 600), auth.uid(), now() + make_interval(days => greatest(1, least(coalesce(_days, 3), 30))))
    RETURNING id INTO new_id;
  IF _notify THEN
    INSERT INTO notifications (user_id, type, content, related_id)
      SELECT p.id, 'announcement', t, new_id FROM profiles p
      WHERE p.banned_at IS NULL AND p.id <> auth.uid();
  END IF;
  PERFORM public.log_admin('announced', NULL, 'announcement', new_id, t);
  RETURN new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_announce(text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_announce(text, text, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_end_announcement(_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  UPDATE announcements SET ends_at = now() WHERE id = _id AND ends_at > now();
  PERFORM public.log_admin('ended announcement', NULL, 'announcement', _id, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_end_announcement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_end_announcement(uuid) TO authenticated;

-- 6. Banned words and the review queue ----------------------------------------------------------
-- A post, comment, reel caption or group post with a banned word isn't shared: it waits in the
-- review queue, and staff either let it through as it was or delete it.

CREATE TABLE IF NOT EXISTS public.banned_words (
  word text PRIMARY KEY CHECK (word = lower(word) AND length(word) BETWEEN 2 AND 60),
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.banned_words ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff see banned words" ON public.banned_words;
CREATE POLICY "Staff see banned words" ON public.banned_words
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.admin_set_banned_word(_word text, _on boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w text := lower(trim(_word));
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _on THEN
    INSERT INTO banned_words (word, added_by) VALUES (w, auth.uid()) ON CONFLICT (word) DO NOTHING;
  ELSE
    DELETE FROM banned_words WHERE word = w;
  END IF;
  PERFORM public.log_admin(CASE WHEN _on THEN 'added banned word' ELSE 'removed banned word' END, NULL, 'word', NULL, w);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_banned_word(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_banned_word(text, boolean) TO authenticated;

CREATE TABLE IF NOT EXISTS public.held_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  text_preview text,
  matched text,
  row_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS held_content_time_idx ON public.held_content (created_at DESC);
ALTER TABLE public.held_content ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff see held posts" ON public.held_content;
CREATE POLICY "Staff see held posts" ON public.held_content
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Whole words only, any case: "ass" doesn't catch "class".
CREATE OR REPLACE FUNCTION public.banned_word_in(_text text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.word FROM banned_words b
  WHERE coalesce(_text, '') <> '' AND lower(_text) ~ ('(^|[^[:alnum:]_])' || regexp_replace(b.word, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '($|[^[:alnum:]_])')
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.banned_word_in(text) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION private.hold_banned_words()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb := to_jsonb(NEW);
  words text := coalesce(r->>'content', r->>'caption', '');
  hit text;
BEGIN
  -- Staff letting something through, and staff's own posts, aren't held.
  IF current_setting('ember.release', true) = 'on' OR public.is_staff(auth.uid()) THEN RETURN NEW; END IF;
  hit := public.banned_word_in(words);
  IF hit IS NULL THEN RETURN NEW; END IF;
  INSERT INTO held_content (table_name, user_id, text_preview, matched, row_data)
    VALUES (TG_TABLE_NAME, (r->>'user_id')::uuid, left(words, 300), hit, r);
  -- Not saved: the app tells the person it's waiting for a moderator.
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reel_comments', 'reels', 'group_posts']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS hold_banned_words ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER hold_banned_words BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION private.hold_banned_words()',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- Let a held post through exactly as it was written, or delete it.
CREATE OR REPLACE FUNCTION public.admin_release_held(_id uuid, _approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h held_content%ROWTYPE;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  SELECT * INTO h FROM held_content WHERE id = _id;
  IF NOT FOUND THEN RETURN; END IF;
  IF _approve AND h.table_name IN ('posts', 'comments', 'reel_comments', 'reels', 'group_posts') THEN
    PERFORM set_config('ember.release', 'on', true);
    EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_record(NULL::public.%I, $1) ON CONFLICT DO NOTHING',
      h.table_name, h.table_name) USING h.row_data;
    PERFORM set_config('ember.release', 'off', true);
  END IF;
  DELETE FROM held_content WHERE id = _id;
  PERFORM public.log_admin(CASE WHEN _approve THEN 'let through' ELSE 'deleted held' END, h.user_id, h.table_name, _id, h.text_preview);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_release_held(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_release_held(uuid, boolean) TO authenticated;

-- 7. Person lookup ------------------------------------------------------------------------------
-- What staff need to decide about someone: their account, their public activity, reports about
-- them and what's been done before. Never their messages.

CREATE OR REPLACE FUNCTION public.admin_person(_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  SELECT jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'avatar_url', p.avatar_url,
    'created_at', p.created_at,
    'is_verified', p.is_verified,
    'banned_at', p.banned_at,
    'suspended_until', CASE WHEN p.suspended_until > now() THEN p.suspended_until END,
    'suspend_reason', CASE WHEN p.suspended_until > now() THEN p.suspend_reason END,
    'limited_at', p.limited_at,
    'roles', coalesce((SELECT jsonb_agg(r.role) FROM user_roles r WHERE r.user_id = p.id AND r.role <> 'user'), '[]'::jsonb),
    'posts', (SELECT count(*) FROM posts WHERE user_id = p.id),
    'reels', (SELECT count(*) FROM reels WHERE user_id = p.id),
    'comments', (SELECT count(*) FROM comments WHERE user_id = p.id),
    'friends', (SELECT count(*) FROM friendships f WHERE (f.user_id = p.id OR f.friend_id = p.id) AND f.status = 'accepted'),
    'reports_against', (
      SELECT count(*) FROM reports rp
      WHERE rp.reported_id = p.id
         OR rp.reported_id IN (SELECT id FROM posts WHERE user_id = p.id)
         OR rp.reported_id IN (SELECT id FROM reels WHERE user_id = p.id)
         OR rp.reported_id IN (SELECT id FROM comments WHERE user_id = p.id)
    ),
    'reports_made', (SELECT count(*) FROM reports WHERE reporter_id = p.id),
    'warnings', coalesce((
      SELECT jsonb_agg(jsonb_build_object('reason', w.reason, 'at', w.created_at) ORDER BY w.created_at DESC)
      FROM user_warnings w WHERE w.user_id = p.id
    ), '[]'::jsonb),
    'history', coalesce((
      SELECT jsonb_agg(jsonb_build_object('action', a.action, 'detail', a.detail, 'at', a.created_at, 'by', ap.full_name) ORDER BY a.created_at DESC)
      FROM (SELECT * FROM admin_actions WHERE target_user = p.id ORDER BY created_at DESC LIMIT 30) a
      LEFT JOIN profiles ap ON ap.id = a.actor_id
    ), '[]'::jsonb)
  ) INTO result
  FROM profiles p WHERE p.id = _user;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_person(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_person(uuid) TO authenticated;

-- The admin log for the Admin screen, newest first, with names.
CREATE OR REPLACE FUNCTION public.admin_log(_limit integer DEFAULT 50)
RETURNS TABLE (id uuid, action text, detail text, target_type text, created_at timestamptz,
               actor_name text, target_id uuid, target_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.action, a.detail, a.target_type, a.created_at, ap.full_name, a.target_user, tp.full_name
  FROM admin_actions a
  LEFT JOIN profiles ap ON ap.id = a.actor_id
  LEFT JOIN profiles tp ON tp.id = a.target_user
  WHERE public.is_staff(auth.uid())
  ORDER BY a.created_at DESC
  LIMIT least(coalesce(_limit, 50), 200);
$$;
REVOKE ALL ON FUNCTION public.admin_log(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_log(integer) TO authenticated;

-- 8. For You leaves out people limited for spam ------------------------------------------------
-- The same feeds as before, with one more line each.

CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint,
  background text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  blocked_ids AS (
    SELECT CASE WHEN b.blocker_id = _user_id THEN b.blocked_id ELSE b.blocker_id END AS bid
    FROM blocks b
    WHERE b.blocker_id = _user_id OR b.blocked_id = _user_id
  ),
  -- How close you are to each person, as Facebook ranks it: what you've liked, commented on and
  -- messaged in the last 60 days. Their posts rise in For you.
  closeness AS (
    SELECT author, COUNT(*) AS n FROM (
      SELECT p.user_id AS author FROM reactions r JOIN posts p ON p.id = r.post_id
        WHERE r.user_id = _user_id AND r.created_at > now() - interval '60 days'
      UNION ALL
      SELECT p.user_id FROM comments c JOIN posts p ON p.id = c.post_id
        WHERE c.user_id = _user_id AND c.created_at > now() - interval '60 days'
      UNION ALL
      SELECT m.receiver_id FROM messages m
        WHERE m.sender_id = _user_id AND m.created_at > now() - interval '60 days'
    ) x
    WHERE author <> _user_id
    GROUP BY author
  ),
  post_stats AS (
    SELECT
      p.id, p.content, p.image_url, p.video_url, p.created_at, p.user_id, p.background,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      CASE
        WHEN _feed_filter = 'digest'
          THEN (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3)::numeric
        WHEN _feed_filter = 'foryou'
          THEN round((
            (1 + COALESCE(r.cnt, 0) + COALESCE(c.cnt, 0) * 2
               + CASE WHEN p.user_id = _user_id OR p.user_id IN (SELECT fid FROM friend_ids) THEN 4 ELSE 0 END
               + 3 * ln(1 + COALESCE((SELECT cl.n FROM closeness cl WHERE cl.author = p.user_id), 0)))
            / power(GREATEST(EXTRACT(EPOCH FROM (now() - p.created_at)) / 3600, 0) + 2, 1.3)
          )::numeric, 12)
        ELSE EXTRACT(EPOCH FROM p.created_at)::numeric
      END AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id) r ON r.post_id = p.id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
    WHERE (p.expires_at IS NULL OR p.expires_at > now())
      AND p.user_id NOT IN (SELECT bid FROM blocked_ids)
      AND (p.audience = 'public' OR p.user_id = auth.uid() OR public.is_friend_of(p.user_id))
      AND (
        _feed_filter IN ('all', 'digest', 'foryou')
        OR p.user_id = _user_id
        OR p.user_id IN (SELECT fid FROM friend_ids)
      )
      AND (_feed_filter <> 'digest' OR p.created_at > now() - interval '7 days')
      -- Limited for spam: kept out of For you, except for friends and themselves.
      AND (_feed_filter <> 'foryou' OR p.user_id = _user_id OR p.user_id IN (SELECT fid FROM friend_ids) OR NOT public.is_limited(p.user_id))
  )
  SELECT
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count, ps.background
  FROM post_stats ps
  WHERE _cursor_score IS NULL
     OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  ORDER BY ps.engagement_score DESC, ps.created_at DESC, ps.id DESC
  LIMIT _page_size;
$$;

CREATE OR REPLACE FUNCTION public.for_you_reels(_limit integer DEFAULT 10, _exclude uuid[] DEFAULT '{}')
RETURNS TABLE (id uuid, score double precision, explore boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH interest AS (SELECT * FROM private.my_interests(auth.uid())),
  nope AS (SELECT n.kind, n.value FROM not_interested n WHERE n.user_id = auth.uid()),
  seen AS (
    SELECT DISTINCT m.item_id FROM media_views m
    WHERE m.user_id = auth.uid() AND m.kind = 'reel' AND m.created_at > now() - interval '21 days'
  ),
  pool AS (
    SELECT r.id, r.user_id, r.created_at, coalesce(r.likes_count, 0) AS likes, coalesce(r.views_count, 0) AS views,
           private.hashtags(r.caption) AS tags
    FROM reels r
    WHERE r.user_id <> auth.uid()
      AND NOT (r.id = ANY (coalesce(_exclude, '{}')))
      AND NOT public.is_blocked_with(r.user_id)
      AND NOT public.is_limited(r.user_id)
    ORDER BY r.created_at DESC
    LIMIT 400
  ),
  stats AS (
    SELECT m.item_id, count(*) AS n, avg(m.completed::int) AS done, avg(m.skipped::int) AS skip
    FROM media_views m
    WHERE m.kind = 'reel' AND m.item_id IN (SELECT pool.id FROM pool) AND m.created_at > now() - interval '30 days'
    GROUP BY m.item_id
  ),
  scored AS (
    SELECT p.id,
      coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'tag' AND i.key = ANY (p.tags)), 0)
      + 1.5 * coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'creator' AND i.key = p.user_id::text), 0)
      + 4 * coalesce(s.done, 0.3) - 3 * coalesce(s.skip, 0)
      + 6 * ln(1 + p.likes) / ln(10 + greatest(p.views, coalesce(s.n, 0)))
      + 4 * exp(-extract(epoch FROM now() - p.created_at) / (3600 * 72))
      + CASE WHEN public.is_friend_of(p.user_id) THEN 3 ELSE 0 END
      - CASE WHEN p.id IN (SELECT seen.item_id FROM seen) THEN 100 ELSE 0 END AS score,
      coalesce(s.n, 0) AS n,
      p.id IN (SELECT seen.item_id FROM seen) AS was_seen
    FROM pool p LEFT JOIN stats s ON s.item_id = p.id
    WHERE NOT EXISTS (
      SELECT 1 FROM nope
      WHERE (nope.kind = 'creator' AND nope.value = p.user_id::text) OR (nope.kind = 'tag' AND nope.value = ANY (p.tags))
    )
  ),
  top AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.score DESC) AS rn
    FROM scored sc ORDER BY sc.score DESC LIMIT greatest(1, ceil(_limit * 0.8)::int)
  ),
  pick AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.was_seen, sc.n, random()) AS rn
    FROM scored sc WHERE sc.id NOT IN (SELECT top.id FROM top)
    ORDER BY sc.was_seen, sc.n, random()
    LIMIT greatest(0, least(_limit, 50) - (SELECT count(*) FROM top))
  )
  SELECT u.id, u.score, u.explore FROM (
    SELECT top.id, top.score, false AS explore, top.rn::numeric AS pos FROM top
    UNION ALL
    SELECT pick.id, pick.score, true, pick.rn * 5 - 0.5 FROM pick
  ) u
  ORDER BY u.pos;
$$;
REVOKE ALL ON FUNCTION public.for_you_reels(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.for_you_reels(integer, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.for_you_watch(_limit integer DEFAULT 10, _exclude uuid[] DEFAULT '{}')
RETURNS TABLE (id uuid, score double precision, explore boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH interest AS (SELECT * FROM private.my_interests(auth.uid())),
  nope AS (SELECT n.kind, n.value FROM not_interested n WHERE n.user_id = auth.uid()),
  seen AS (
    SELECT DISTINCT m.item_id FROM media_views m
    WHERE m.user_id = auth.uid() AND m.kind = 'watch' AND m.completed AND m.created_at > now() - interval '30 days'
  ),
  pool AS (
    SELECT v.id, v.user_id, v.created_at, coalesce(v.likes_count, 0) AS likes, coalesce(v.views_count, 0) AS views,
           private.hashtags(v.title || ' ' || coalesce(v.description, '')) AS tags
    FROM watch_videos v
    WHERE NOT (v.id = ANY (coalesce(_exclude, '{}')))
      AND NOT public.is_blocked_with(v.user_id)
      AND NOT public.is_limited(v.user_id)
    ORDER BY v.created_at DESC
    LIMIT 400
  ),
  stats AS (
    SELECT m.item_id, count(*) AS n, avg(m.completed::int) AS done, avg(m.skipped::int) AS skip
    FROM media_views m
    WHERE m.kind = 'watch' AND m.item_id IN (SELECT pool.id FROM pool) AND m.created_at > now() - interval '30 days'
    GROUP BY m.item_id
  ),
  scored AS (
    SELECT p.id,
      coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'tag' AND i.key = ANY (p.tags)), 0)
      + 1.5 * coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'creator' AND i.key = p.user_id::text), 0)
      + 4 * coalesce(s.done, 0.3) - 3 * coalesce(s.skip, 0)
      + 6 * ln(1 + p.likes) / ln(10 + greatest(p.views, coalesce(s.n, 0)))
      + 4 * exp(-extract(epoch FROM now() - p.created_at) / (3600 * 24 * 7))
      + CASE WHEN public.is_friend_of(p.user_id) THEN 3 ELSE 0 END
      -- Your own videos stay in the list, lower down.
      - CASE WHEN p.user_id = auth.uid() THEN 5 ELSE 0 END
      - CASE WHEN p.id IN (SELECT seen.item_id FROM seen) THEN 50 ELSE 0 END AS score,
      coalesce(s.n, 0) AS n,
      p.id IN (SELECT seen.item_id FROM seen) AS was_seen
    FROM pool p LEFT JOIN stats s ON s.item_id = p.id
    WHERE NOT EXISTS (
      SELECT 1 FROM nope
      WHERE (nope.kind = 'creator' AND nope.value = p.user_id::text) OR (nope.kind = 'tag' AND nope.value = ANY (p.tags))
    )
  ),
  top AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.score DESC) AS rn
    FROM scored sc ORDER BY sc.score DESC LIMIT greatest(1, ceil(_limit * 0.8)::int)
  ),
  pick AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.was_seen, sc.n, random()) AS rn
    FROM scored sc WHERE sc.id NOT IN (SELECT top.id FROM top)
    ORDER BY sc.was_seen, sc.n, random()
    LIMIT greatest(0, least(_limit, 50) - (SELECT count(*) FROM top))
  )
  SELECT u.id, u.score, u.explore FROM (
    SELECT top.id, top.score, false AS explore, top.rn::numeric AS pos FROM top
    UNION ALL
    SELECT pick.id, pick.score, true, pick.rn * 5 - 0.5 FROM pick
  ) u
  ORDER BY u.pos;
$$;
REVOKE ALL ON FUNCTION public.for_you_watch(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.for_you_watch(integer, uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

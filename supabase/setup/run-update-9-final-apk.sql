-- Run once in Supabase (SQL Editor). Same as migration 20261212120000_birthdays_wrapped.sql.
-- The new Ember app (update 9): who can see your birthday, and Ember Wrapped.
-- Safe to run more than once; changes no existing data.

-- Who sees your birthday: everyone, friends (the default) or only you.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS birthday_visibility text NOT NULL DEFAULT 'friends';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_birthday_visibility_check') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_birthday_visibility_check
      CHECK (birthday_visibility IN ('everyone', 'friends', 'only_me'));
  END IF;
END $$;

-- Ember Wrapped: your own numbers for a month or a year, worked out on the server so the
-- phone downloads a few numbers, not every message. Only ever about the person asking.
CREATE OR REPLACE FUNCTION public.my_wrapped(p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  out jsonb;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Sign in first';
  END IF;
  IF p_to <= p_from OR p_to - p_from > interval '400 days' THEN
    RAISE EXCEPTION 'Pick a month or a year';
  END IF;

  SELECT jsonb_build_object(
    'posts', (SELECT count(*) FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to),
    'photos', (SELECT count(*) FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to
                 AND (image_url IS NOT NULL OR coalesce(array_length(image_urls, 1), 0) > 0)),
    'reels', (SELECT count(*) FROM reels WHERE user_id = me AND created_at >= p_from AND created_at < p_to),
    'stories', (SELECT count(*) FROM stories WHERE user_id = me AND created_at >= p_from AND created_at < p_to),
    'reactions', (SELECT count(*) FROM reactions r JOIN posts p ON p.id = r.post_id
                   WHERE p.user_id = me AND r.user_id <> me AND r.created_at >= p_from AND r.created_at < p_to)
                 + (SELECT count(*) FROM reel_likes l JOIN reels x ON x.id = l.reel_id
                   WHERE x.user_id = me AND l.user_id <> me AND l.created_at >= p_from AND l.created_at < p_to),
    'comments', (SELECT count(*) FROM comments c JOIN posts p ON p.id = c.post_id
                  WHERE p.user_id = me AND c.user_id <> me AND c.created_at >= p_from AND c.created_at < p_to),
    'story_views', (SELECT count(*) FROM story_views v JOIN stories s ON s.id = v.story_id
                     WHERE s.user_id = me AND v.viewer_id <> me AND v.viewed_at >= p_from AND v.viewed_at < p_to),
    'messages', (SELECT count(*) FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to),
    'people', (SELECT count(DISTINCT receiver_id) FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to),
    'new_friends', (SELECT count(*) FROM friendships WHERE status = 'accepted' AND (user_id = me OR friend_id = me)
                     AND coalesce(updated_at, created_at) >= p_from AND coalesce(updated_at, created_at) < p_to),
    'top_friend', (
      SELECT jsonb_build_object('id', pr.id, 'name', pr.full_name, 'avatar', pr.avatar_url, 'messages', t.n)
      FROM (
        SELECT CASE WHEN sender_id = me THEN receiver_id ELSE sender_id END AS other, count(*) AS n
        FROM messages
        WHERE (sender_id = me OR receiver_id = me) AND sender_id <> receiver_id
          AND created_at >= p_from AND created_at < p_to AND deleted_at IS NULL
        GROUP BY 1 ORDER BY 2 DESC LIMIT 1
      ) t JOIN profiles pr ON pr.id = t.other
    ),
    'top_post', (
      SELECT jsonb_build_object('id', p.id, 'content', left(coalesce(p.content, ''), 160),
                                'image', coalesce(p.image_url, p.image_urls[1]), 'reactions', count(r.id))
      FROM posts p LEFT JOIN reactions r ON r.post_id = p.id AND r.user_id <> me
      WHERE p.user_id = me AND p.created_at >= p_from AND p.created_at < p_to
      GROUP BY p.id ORDER BY count(r.id) DESC, p.created_at DESC LIMIT 1
    ),
    'active_days', (SELECT count(DISTINCT d) FROM (
        SELECT created_at::date AS d FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to
        UNION SELECT created_at::date FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to
        UNION SELECT created_at::date FROM stories WHERE user_id = me AND created_at >= p_from AND created_at < p_to
        UNION SELECT created_at::date FROM reels WHERE user_id = me AND created_at >= p_from AND created_at < p_to
      ) days),
    'busiest_weekday', (SELECT w FROM (
        SELECT extract(isodow FROM created_at)::int AS w FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to
        UNION ALL SELECT extract(isodow FROM created_at)::int FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to
      ) x GROUP BY w ORDER BY count(*) DESC LIMIT 1)
  ) INTO out;
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION public.my_wrapped(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_wrapped(timestamptz, timestamptz) TO authenticated;

-- Separate notification settings on Android: each alert now says what kind it is (message,
-- like, comment…), so the new app can put it in its own channel, each with its own sound and
-- switch in Android's settings. Otherwise unchanged.
CREATE OR REPLACE FUNCTION private.queue_push(_user UUID, _kind TEXT, _title TEXT, _body TEXT, _url TEXT, _tag TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  cfg private.push_config;
  prefs public.notification_preferences;
BEGIN
  SELECT * INTO cfg FROM private.push_config WHERE id = 1;
  IF cfg IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = _user) THEN RETURN; END IF;

  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = _user;
  IF FOUND THEN
    IF NOT prefs.push_enabled
      OR (_kind = 'message' AND NOT prefs.messages)
      OR (_kind = 'like' AND NOT prefs.likes)
      OR (_kind = 'comment' AND NOT prefs.comments)
      OR (_kind = 'friend_request' AND NOT prefs.friend_requests)
      OR (_kind = 'friend_accepted' AND NOT prefs.friend_accepted)
      OR (_kind = 'share' AND NOT prefs.shares) THEN
      RETURN;
    END IF;
  END IF;

  PERFORM net.http_post(
    url := cfg.function_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || cfg.secret),
    body := jsonb_build_object(
      'user_id', _user,
      'kind', coalesce(_kind, ''),
      'title', left(coalesce(_title, 'Ember'), 120),
      'body', left(coalesce(_body, ''), 240),
      'url', coalesce(_url, '/'),
      'tag', _tag
    )
  );
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.queue_push(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Screenshot blocking you switch on for a chat: one setting per pair, for both phones in it.
CREATE TABLE IF NOT EXISTS public.chat_privacy (
  user_a uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  no_screenshots boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
ALTER TABLE public.chat_privacy ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Both people in a chat see and set its privacy" ON public.chat_privacy;
CREATE POLICY "Both people in a chat see and set its privacy" ON public.chat_privacy
  FOR ALL TO authenticated
  USING (auth.uid() IN (user_a, user_b))
  WITH CHECK (auth.uid() IN (user_a, user_b) AND updated_by = auth.uid());
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_privacy;
EXCEPTION WHEN OTHERS THEN NULL;
END;
$$;

-- Live location: where you are, for a time you choose, seen only by the person you share with.
CREATE TABLE IF NOT EXISTS public.live_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shared_with uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  accuracy double precision,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  stopped boolean NOT NULL DEFAULT false,
  CHECK (expires_at <= started_at + interval '8 hours 5 minutes')
);
CREATE INDEX IF NOT EXISTS live_locations_pair_idx ON public.live_locations (user_id, shared_with, started_at DESC);
ALTER TABLE public.live_locations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Live location: the sharer and the person it's shared with" ON public.live_locations;
CREATE POLICY "Live location: the sharer and the person it's shared with" ON public.live_locations
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR auth.uid() = shared_with);
DROP POLICY IF EXISTS "Live location: only the sharer starts it" ON public.live_locations;
CREATE POLICY "Live location: only the sharer starts it" ON public.live_locations
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND NOT public.is_blocked_with(shared_with));
DROP POLICY IF EXISTS "Live location: only the sharer moves or stops it" ON public.live_locations;
CREATE POLICY "Live location: only the sharer moves or stops it" ON public.live_locations
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Live location: only the sharer deletes it" ON public.live_locations;
CREATE POLICY "Live location: only the sharer deletes it" ON public.live_locations
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_locations;
EXCEPTION WHEN OTHERS THEN NULL;
END;
$$;

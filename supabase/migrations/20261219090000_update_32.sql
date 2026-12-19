-- Update 32: Ember Pro perks. Pro shows on your profile (a ring and a badge), so who has Pro is
-- readable by everyone signed in (only who and until when; payments stay private). Boosting a
-- post or reel costs 20% less with Pro. Safe to run more than once.

DROP POLICY IF EXISTS "You read your own Pro" ON public.pro_members;
DROP POLICY IF EXISTS "Signed in people see who has Pro" ON public.pro_members;
CREATE POLICY "Signed in people see who has Pro" ON public.pro_members
  FOR SELECT TO authenticated USING (true);

-- Runs after guard_ad (triggers on the same table run in name order), once it has set the price.
CREATE OR REPLACE FUNCTION private.pro_boost_discount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.acting_as_user() OR NEW.admin_free OR NEW.price <= 0 OR NEW.status <> 'pending_payment' THEN RETURN NEW; END IF;
  IF NEW.boost_post_id IS NULL AND NEW.boost_reel_id IS NULL THEN RETURN NEW; END IF;
  IF NOT public.is_pro(NEW.owner_id) THEN RETURN NEW; END IF;
  -- Only a price the guard just worked out (a new boost, or new dates) is discounted, never twice.
  IF TG_OP = 'INSERT' OR NEW.price IS DISTINCT FROM OLD.price THEN
    NEW.price := greatest(100, (NEW.price * 80) / 100);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS zz_pro_boost_discount ON public.ads;
CREATE TRIGGER zz_pro_boost_discount BEFORE INSERT OR UPDATE ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.pro_boost_discount();



-- 2. Admins have Ember Pro (no payment), until 2100.
INSERT INTO public.pro_members (user_id, until, updated_at)
SELECT p.id, '2100-01-01'::timestamptz, now() FROM public.profiles p WHERE public.has_role(p.id, 'admin')
ON CONFLICT (user_id) DO UPDATE SET until = greatest(public.pro_members.until, EXCLUDED.until), updated_at = now();

-- 3. Verified creators. The old rule (a tick the moment you reach 100 friends) is replaced:
-- you ask once you meet the conditions below, and the tick is given by itself after a waiting
-- time if you still meet them. Only unusual requests (new reports while waiting, or a sudden jump
-- in friends) are held for an admin to look at.
DROP TRIGGER IF EXISTS on_friendship_check_verification ON public.friendships;

CREATE TABLE IF NOT EXISTS public.verification_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  min_account_days integer NOT NULL DEFAULT 90 CHECK (min_account_days BETWEEN 0 AND 3650),
  min_friends integer NOT NULL DEFAULT 1000 CHECK (min_friends BETWEEN 0 AND 100000),
  min_posts integer NOT NULL DEFAULT 20 CHECK (min_posts BETWEEN 0 AND 10000),
  max_reports integer NOT NULL DEFAULT 0 CHECK (max_reports BETWEEN 0 AND 1000),
  wait_days integer NOT NULL DEFAULT 7 CHECK (wait_days BETWEEN 0 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Views counted on their reels (posts don't count views yet).
ALTER TABLE public.verification_settings ADD COLUMN IF NOT EXISTS min_views integer NOT NULL DEFAULT 10000 CHECK (min_views BETWEEN 0 AND 1000000000);
INSERT INTO public.verification_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
-- If an earlier copy of this file set the first, easier defaults, move them to the chosen ones.
UPDATE public.verification_settings
   SET min_account_days = 90, min_friends = 1000, min_posts = 20, max_reports = 0, min_views = 10000
 WHERE id = 1 AND min_account_days = 30 AND min_friends = 50 AND min_posts = 5 AND max_reports = 2;
ALTER TABLE public.verification_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed in people read verification settings" ON public.verification_settings;
CREATE POLICY "Signed in people read verification settings" ON public.verification_settings
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins change verification settings" ON public.verification_settings;
CREATE POLICY "Admins change verification settings" ON public.verification_settings
  FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'held', 'approved', 'rejected')),
  checks jsonb NOT NULL DEFAULT '{}'::jsonb,
  reject_reason text CHECK (reject_reason IS NULL OR char_length(reject_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  decide_after timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
-- If an earlier copy of this file was run: allow 'held', one open request at a time, a 7 day wait.
ALTER TABLE public.verification_requests DROP CONSTRAINT IF EXISTS verification_requests_status_check;
ALTER TABLE public.verification_requests ADD CONSTRAINT verification_requests_status_check
  CHECK (status IN ('pending', 'held', 'approved', 'rejected'));
DROP INDEX IF EXISTS public.verification_one_pending;
ALTER TABLE public.verification_settings ALTER COLUMN wait_days SET DEFAULT 7;
UPDATE public.verification_settings SET wait_days = 7 WHERE id = 1 AND wait_days = 3;
CREATE UNIQUE INDEX IF NOT EXISTS verification_one_open ON public.verification_requests (user_id) WHERE status IN ('pending', 'held');
CREATE INDEX IF NOT EXISTS verification_requests_status_idx ON public.verification_requests (status, created_at);
ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "You and staff read verification requests" ON public.verification_requests;
CREATE POLICY "You and staff read verification requests" ON public.verification_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_staff(auth.uid()));

-- Where someone stands against each condition (for the "Get verified" screen and the admin queue).
CREATE OR REPLACE FUNCTION public.verification_checks(_user uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH s AS (SELECT * FROM verification_settings WHERE id = 1),
  p AS (SELECT * FROM profiles WHERE id = _user),
  n AS (
    SELECT
      (SELECT floor(extract(epoch FROM now() - p.created_at) / 86400)::int FROM p) AS days,
      (SELECT count(*) FROM friendships f WHERE (f.user_id = _user OR f.friend_id = _user) AND f.status = 'accepted')::int AS friends,
      ((SELECT count(*) FROM posts WHERE user_id = _user AND created_at > now() - interval '90 days')
        + (SELECT count(*) FROM reels WHERE user_id = _user AND created_at > now() - interval '90 days'))::int AS posts,
      (SELECT coalesce(sum(views_count), 0) FROM reels WHERE user_id = _user)::bigint AS views,
      (SELECT count(*) FROM reports r WHERE r.reported_type = 'user' AND r.reported_id = _user AND r.created_at > now() - interval '90 days')::int AS reports,
      (SELECT coalesce(p.avatar_url, '') <> '' AND char_length(coalesce(p.bio, '')) >= 10 FROM p) AS profile_done,
      (SELECT p.banned_at IS NULL AND p.limited_at IS NULL AND (p.suspended_until IS NULL OR p.suspended_until < now()) FROM p) AS good_standing
  )
  SELECT jsonb_build_object(
    'account_days', n.days, 'need_account_days', s.min_account_days,
    'friends', n.friends, 'need_friends', s.min_friends,
    'posts', n.posts, 'need_posts', s.min_posts,
    'reports', n.reports, 'max_reports', s.max_reports,
    'views', n.views, 'need_views', s.min_views,
    'profile_done', coalesce(n.profile_done, false),
    'good_standing', coalesce(n.good_standing, false),
    'wait_days', s.wait_days,
    'all_met', n.days >= s.min_account_days AND n.friends >= s.min_friends AND n.posts >= s.min_posts
               AND n.reports <= s.max_reports AND n.views >= s.min_views AND coalesce(n.profile_done, false) AND coalesce(n.good_standing, false)
  )
  FROM n CROSS JOIN s;
$$;
REVOKE ALL ON FUNCTION public.verification_checks(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verification_checks(uuid) TO authenticated;

-- Ask for the tick: only when every condition is met, one request at a time.
CREATE OR REPLACE FUNCTION public.request_verification(_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  c jsonb;
  new_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Please sign in' USING ERRCODE = '42501'; END IF;
  IF (SELECT is_verified FROM profiles WHERE profiles.id = me) THEN RAISE EXCEPTION 'You''re already verified' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM verification_requests r WHERE r.user_id = me AND r.status IN ('pending', 'held')) THEN
    RAISE EXCEPTION 'Your request is already being reviewed' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM verification_requests r WHERE r.user_id = me AND r.status = 'rejected' AND r.decided_at > now() - interval '30 days') THEN
    RAISE EXCEPTION 'You can ask again 30 days after the last answer' USING ERRCODE = '22023';
  END IF;
  c := public.verification_checks(me);
  IF NOT coalesce((c ->> 'all_met')::boolean, false) THEN
    RAISE EXCEPTION 'You don''t meet all the conditions yet' USING ERRCODE = '22023';
  END IF;
  INSERT INTO verification_requests (user_id, note, checks, decide_after)
  VALUES (me, nullif(left(trim(coalesce(_note, '')), 300), ''), c, now() + make_interval(days => (c ->> 'wait_days')::int))
  RETURNING verification_requests.id INTO new_id;
  RETURN new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.request_verification(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_verification(text) TO authenticated;

-- An admin approves or turns down a request.
CREATE OR REPLACE FUNCTION public.decide_verification(_request uuid, _approve boolean, _reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  who uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  UPDATE verification_requests
     SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         reject_reason = CASE WHEN _approve THEN NULL ELSE nullif(left(trim(coalesce(_reason, '')), 300), '') END,
         decided_at = now(), decided_by = auth.uid()
   WHERE id = _request AND status IN ('pending', 'held')
   RETURNING user_id INTO who;
  IF who IS NULL THEN RAISE EXCEPTION 'This request was already decided' USING ERRCODE = '22023'; END IF;
  IF _approve THEN UPDATE profiles SET is_verified = true WHERE id = who; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.decide_verification(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_verification(uuid, boolean, text) TO authenticated;

-- Every hour, for requests past their waiting time:
--   still meets every condition, no new reports, no sudden jump in friends: the tick is given;
--   no longer meets the conditions: turned down (they can ask again in 30 days);
--   new reports, or friends up by more than half and by 30 or more since asking: held for an admin.
CREATE OR REPLACE FUNCTION public.approve_due_verifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  c jsonb;
  done integer := 0;
  friends_then integer;
  friends_now integer;
BEGIN
  FOR r IN SELECT id, user_id, checks FROM verification_requests WHERE status = 'pending' AND decide_after <= now() LOOP
    c := public.verification_checks(r.user_id);
    friends_then := coalesce((r.checks ->> 'friends')::int, 0);
    friends_now := coalesce((c ->> 'friends')::int, 0);
    IF NOT coalesce((c ->> 'all_met')::boolean, false) THEN
      UPDATE verification_requests SET status = 'rejected', decided_at = now(),
             reject_reason = 'You no longer met every condition when your waiting time ended.'
       WHERE id = r.id AND status = 'pending';
    ELSIF coalesce((c ->> 'reports')::int, 0) > coalesce((r.checks ->> 'reports')::int, 0)
       OR (friends_now - friends_then >= 30 AND friends_now > friends_then * 1.5) THEN
      UPDATE verification_requests SET status = 'held' WHERE id = r.id AND status = 'pending';
    ELSE
      UPDATE verification_requests SET status = 'approved', decided_at = now() WHERE id = r.id AND status = 'pending';
      UPDATE profiles SET is_verified = true WHERE id = r.user_id;
      done := done + 1;
    END IF;
  END LOOP;
  RETURN done;
END;
$$;
REVOKE ALL ON FUNCTION public.approve_due_verifications() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule('ember-approve-verifications') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ember-approve-verifications');
  PERFORM cron.schedule('ember-approve-verifications', '7 * * * *', 'SELECT public.approve_due_verifications()');
END $$;

-- To check: Pro (admins included), and verification set up.
SELECT (SELECT count(*) FROM public.pro_members WHERE until > now()) AS pro_now,
       (SELECT count(*) FROM pg_trigger WHERE tgname = 'zz_pro_boost_discount') AS discount_trigger,
       (SELECT min_friends FROM public.verification_settings WHERE id = 1) AS verify_min_friends,
       (SELECT count(*) FROM cron.job WHERE jobname = 'ember-approve-verifications') AS verify_job;

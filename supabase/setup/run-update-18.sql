-- Update 18, part 1: admins get notified (in Ember and on their phone) when something needs them.
--  - An ad is waiting for review (a bank transfer to check, or a paid ad that was changed):
--    every admin, opens that ad in Admin.
--  - An ad paid through Flutterwave started running by itself: every admin is told, so it can be
--    paused if it breaks the rules.
--  - Someone reports a post, comment or person: every admin and moderator, opens Admin's reports
--    (at most one alert per person every 10 minutes, so a wave of reports doesn't flood them).
-- Part 2 (at the end): people can boost their reels, not only their posts, at the same price.
-- Run once in the Supabase SQL editor. Safe to run more than once.

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Two new kinds of notification (everything already allowed stays allowed).
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder', 'story_mention', 'group_mention',
  'warning', 'announcement', 'admin_ad', 'admin_report'
]));

-- 2. Where tapping the phone alert takes you (as before, plus the two new kinds).
CREATE OR REPLACE FUNCTION private.push_on_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  link TEXT;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share', 'mention') AND NEW.related_id IS NOT NULL THEN '/post/' || NEW.related_id
    WHEN NEW.type = 'story_mention' THEN '/'
    WHEN NEW.type = 'group_mention' AND NEW.related_id IS NOT NULL THEN '/messages?group=' || NEW.related_id
    WHEN NEW.type IN ('friend_request', 'friend_accepted') THEN '/friends'
    WHEN NEW.type IN ('group_added', 'group_invite') THEN '/groups'
    WHEN NEW.type = 'event_reminder' THEN '/events'
    WHEN NEW.type = 'usage_alert' THEN '/admin'
    WHEN NEW.type = 'admin_ad' THEN '/admin?tab=ads' || coalesce('&ad=' || NEW.related_id, '')
    WHEN NEW.type = 'admin_report' THEN '/admin?tab=open'
    ELSE '/notifications'
  END;
  PERFORM private.queue_push(NEW.user_id, NEW.type, 'Ember', NEW.content, link, 'n-' || NEW.type || '-' || coalesce(NEW.related_id::text, NEW.id::text));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- 3. An ad waiting for review: tell every admin.
CREATE OR REPLACE FUNCTION private.notify_admins_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'in_review' AND OLD.status IS DISTINCT FROM 'in_review' THEN
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    SELECT DISTINCT r.user_id, 'admin_ad',
           left('An ad is waiting for your review: ' || NEW.headline, 200), NEW.id, NEW.owner_id
    FROM user_roles r
    WHERE r.role = 'admin' AND r.user_id <> NEW.owner_id;
  ELSIF NEW.status = 'active' AND OLD.status IN ('pending_payment', 'in_review')
        AND NEW.payment_method = 'card' AND NOT NEW.admin_free THEN
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    SELECT DISTINCT r.user_id, 'admin_ad',
           left('A paid ad started running: ' || NEW.headline || '. Pause it if it breaks the rules.', 200), NEW.id, NEW.owner_id
    FROM user_roles r
    WHERE r.role = 'admin' AND r.user_id <> NEW.owner_id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- An alert must never stop the ad itself from being saved.
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notify_admins_ad ON public.ads;
CREATE TRIGGER notify_admins_ad AFTER UPDATE OF status ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.notify_admins_ad();

-- 4. A new report: tell admins and moderators (not the person who reported it).
CREATE OR REPLACE FUNCTION private.notify_staff_report()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO notifications (user_id, type, content, related_id)
  SELECT DISTINCT r.user_id, 'admin_report',
         left('New report: ' || coalesce(NEW.reported_type, 'something') || ' reported for ' || coalesce(NEW.reason, 'a reason'), 200),
         NEW.id
  FROM user_roles r
  WHERE r.role IN ('admin', 'moderator')
    AND r.user_id IS DISTINCT FROM NEW.reporter_id
    AND NOT EXISTS (
      SELECT 1 FROM notifications n
      WHERE n.user_id = r.user_id AND n.type = 'admin_report' AND n.created_at > now() - interval '10 minutes'
    );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notify_staff_report ON public.reports;
CREATE TRIGGER notify_staff_report AFTER INSERT ON public.reports
  FOR EACH ROW EXECUTE FUNCTION private.notify_staff_report();

-- 5. Ads already paid through Flutterwave and waiting: they run now, as card-paid ads do from today.
UPDATE public.ads
SET status = 'active', reviewed_at = now(), updated_at = now()
WHERE status = 'in_review' AND payment_method = 'card' AND paid_at IS NOT NULL AND NOT admin_free;

-- 6. Any ad still waiting for review gets its alert now, so you can tap straight to it.
INSERT INTO public.notifications (user_id, type, content, related_id, actor_id)
SELECT DISTINCT r.user_id, 'admin_ad', left('An ad is waiting for your review: ' || a.headline, 200), a.id, a.owner_id
FROM public.ads a
JOIN public.user_roles r ON r.role = 'admin' AND r.user_id <> a.owner_id
WHERE a.status = 'in_review'
  AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.type = 'admin_ad' AND n.related_id = a.id AND n.user_id = r.user_id);


-- ===============================================================================================
-- Update 18, part 2: boost a reel.
-- A boosted reel works like a boosted post: same price (the boost price per day), same review
-- rules, and with no link its button opens the reel. Admins' boosts stay free.

-- 7. Which reel an ad boosts (an ad boosts a post or a reel, never both).
ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS boost_reel_id uuid REFERENCES public.reels(id) ON DELETE SET NULL;
ALTER TABLE public.ads DROP CONSTRAINT IF EXISTS ads_boost_one_thing;
ALTER TABLE public.ads ADD CONSTRAINT ads_boost_one_thing CHECK (boost_post_id IS NULL OR boost_reel_id IS NULL);
CREATE INDEX IF NOT EXISTS ads_boost_reel_id_idx ON public.ads (boost_reel_id) WHERE boost_reel_id IS NOT NULL;

-- 8. The ad guard (as in Update 17), now also checking the reel is yours and pricing it as a boost.
CREATE OR REPLACE FUNCTION private.guard_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin boolean := public.has_role(auth.uid(), 'admin');
  word text;
  content_changed boolean;
BEGIN
  IF NOT private.ads_actor_is_user() THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF public.is_banned(auth.uid()) OR public.is_limited(auth.uid()) THEN
    RAISE EXCEPTION 'This account can''t run ads right now' USING ERRCODE = '42501';
  END IF;
  word := public.banned_word_in(coalesce(NEW.headline, '') || ' ' || coalesce(NEW.body, ''));
  IF word IS NOT NULL THEN
    RAISE EXCEPTION 'Your ad uses a word Ember doesn''t allow: %', word USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.owner_id := auth.uid();
    NEW.views := 0;
    NEW.clicks := 0;
    NEW.reject_reason := NULL;
    NEW.payment_ref := NULL;
    IF NEW.boost_post_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM posts p
      WHERE p.id = NEW.boost_post_id AND p.user_id = auth.uid()
        AND coalesce(p.audience, 'public') = 'public'
        AND (p.expires_at IS NULL OR p.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'You can only boost your own public posts' USING ERRCODE = '42501';
    END IF;
    IF NEW.boost_reel_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM reels r WHERE r.id = NEW.boost_reel_id AND r.user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'You can only boost your own reels' USING ERRCODE = '42501';
    END IF;
    IF admin THEN
      -- Yours as admin: free, no limit, live at once.
      NEW.admin_free := true;
      NEW.price := 0;
      NEW.status := 'active';
      NEW.paid_at := now();
      NEW.payment_method := 'admin';
      NEW.reviewed_at := now();
    ELSE
      IF NEW.ends_at IS NULL THEN
        RAISE EXCEPTION 'Pick when your ad ends' USING ERRCODE = '22023';
      END IF;
      IF NEW.starts_at < now() - interval '1 hour' THEN NEW.starts_at := now(); END IF;
      IF NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.admin_free := false;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL OR NEW.boost_reel_id IS NOT NULL);
      NEW.status := 'pending_payment';
      NEW.paid_at := NULL;
      NEW.payment_method := NULL;
      NEW.reviewed_at := NULL;
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Changes you make to your own ad. What only Ember and the admins set stays as it was.
  NEW.owner_id := OLD.owner_id;
  NEW.views := OLD.views;
  NEW.clicks := OLD.clicks;
  NEW.paid_at := OLD.paid_at;
  NEW.payment_method := OLD.payment_method;
  NEW.payment_ref := OLD.payment_ref;
  NEW.admin_free := OLD.admin_free;
  NEW.reviewed_at := OLD.reviewed_at;
  NEW.reject_reason := OLD.reject_reason;
  NEW.created_at := OLD.created_at;
  NEW.boost_post_id := OLD.boost_post_id;
  NEW.boost_reel_id := OLD.boost_reel_id;

  IF NOT OLD.admin_free THEN
    IF OLD.paid_at IS NOT NULL THEN
      -- Paid for: the dates and price are fixed.
      NEW.starts_at := OLD.starts_at;
      NEW.ends_at := OLD.ends_at;
      NEW.price := OLD.price;
    ELSE
      IF NEW.ends_at IS NULL OR NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL OR NEW.boost_reel_id IS NOT NULL);
    END IF;
  END IF;

  content_changed := NEW.headline IS DISTINCT FROM OLD.headline
    OR NEW.body IS DISTINCT FROM OLD.body
    OR NEW.cta IS DISTINCT FROM OLD.cta
    OR NEW.link_url IS DISTINCT FROM OLD.link_url
    OR NEW.media IS DISTINCT FROM OLD.media
    OR NEW.audience IS DISTINCT FROM OLD.audience
    OR NEW.placements IS DISTINCT FROM OLD.placements;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- You can pause and restart an approved ad; nothing else.
    IF NOT ((OLD.status = 'active' AND NEW.status = 'paused')
         OR (OLD.status = 'paused' AND NEW.status = 'active' AND OLD.reviewed_at IS NOT NULL)) THEN
      NEW.status := OLD.status;
    END IF;
  END IF;

  IF content_changed AND NOT OLD.admin_free THEN
    -- A changed ad is checked again before it shows.
    NEW.status := CASE WHEN OLD.paid_at IS NULL THEN 'pending_payment' ELSE 'in_review' END;
    NEW.reviewed_at := NULL;
    NEW.reject_reason := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 9. Ads shown to people now say which reel they boost, so the button can open it.
DROP FUNCTION IF EXISTS public.ads_for_me(text, integer);
CREATE OR REPLACE FUNCTION public.ads_for_me(_placement text, _limit integer DEFAULT 3)
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, owner_verified boolean,
  headline text, body text, cta text, link_url text, media jsonb, boost_post_id uuid,
  boost_reel_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT p.id, lower(coalesce(p.location, '')) AS loc, p.birthday,
           lower(coalesce(p.bio, '') || ' ' || coalesce(p.work, '') || ' ' || coalesce(p.education, '')) AS about
    FROM profiles p WHERE p.id = auth.uid()
  ),
  my_words AS (
    SELECT lower(string_agg(left(po.content, 500), ' ')) AS words
    FROM (SELECT content FROM posts WHERE user_id = auth.uid() ORDER BY created_at DESC LIMIT 30) po
  )
  SELECT a.id, a.owner_id, o.full_name, o.avatar_url, coalesce(o.is_verified, false),
         a.headline, a.body, a.cta, a.link_url, a.media, a.boost_post_id, a.boost_reel_id
  FROM ads a
  JOIN profiles o ON o.id = a.owner_id
  CROSS JOIN me
  CROSS JOIN my_words w
  WHERE a.status = 'active'
    AND _placement = ANY (a.placements)
    AND a.starts_at <= now()
    AND (a.ends_at IS NULL OR a.ends_at > now())
    AND a.owner_id <> me.id
    AND NOT public.is_banned(a.owner_id)
    AND NOT public.is_limited(a.owner_id)
    AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.blocker_id = me.id AND b.blocked_id = a.owner_id) OR (b.blocker_id = a.owner_id AND b.blocked_id = me.id)
    )
    AND NOT EXISTS (SELECT 1 FROM ad_hidden h WHERE h.user_id = me.id AND h.ad_id = a.id)
    -- Where: anywhere, or one of the places named.
    AND (
      jsonb_array_length(coalesce(a.audience -> 'locations', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'locations') l
        WHERE me.loc <> '' AND me.loc LIKE '%' || lower(trim(l)) || '%'
      )
    )
    -- Age: only checked when we know your birthday.
    AND (
      me.birthday IS NULL
      OR (
        (a.audience ->> 'age_min' IS NULL OR date_part('year', age(me.birthday)) >= (a.audience ->> 'age_min')::int)
        AND (a.audience ->> 'age_max' IS NULL OR date_part('year', age(me.birthday)) <= (a.audience ->> 'age_max')::int)
      )
    )
    -- Interests: matched with what you write about (your posts and profile).
    AND (
      jsonb_array_length(coalesce(a.audience -> 'interests', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'interests') i
        WHERE length(trim(i)) > 1
          AND (me.about LIKE '%' || lower(trim(i)) || '%' OR coalesce(w.words, '') LIKE '%' || lower(trim(i)) || '%')
      )
    )
  ORDER BY random()
  LIMIT LEAST(GREATEST(_limit, 1), 5);
$$;
REVOKE ALL ON FUNCTION public.ads_for_me(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_for_me(text, integer) TO authenticated;

-- What's there now, to check: the new column, and the waiting ads.
SELECT count(*) FILTER (WHERE boost_reel_id IS NOT NULL) AS reel_boosts,
       count(*) FILTER (WHERE status = 'in_review') AS waiting_for_review,
       count(*) FILTER (WHERE status = 'active') AS running
FROM public.ads;

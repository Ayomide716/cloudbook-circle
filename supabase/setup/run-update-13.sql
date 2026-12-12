-- Update 13: disappearing messages, scheduled messages, and ads (with bank transfer or card).
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- Close friends for stories needs nothing new here: its table is already in place.

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Disappearing messages ----------------------------------------------------------------------
-- A chat's timer is shared: whoever set it last, either of you, decides it for both. New messages
-- then carry an end time, disappear for both people when it passes, and are deleted soon after.

CREATE OR REPLACE FUNCTION public.chat_timer_between(_a uuid, _b uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT disappearing_minutes FROM chat_preferences
  WHERE (user_id = _a AND other_user_id = _b) OR (user_id = _b AND other_user_id = _a)
  ORDER BY updated_at DESC NULLS LAST
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.chat_timer_between(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- The timer in your chat with someone (null when off).
CREATE OR REPLACE FUNCTION public.chat_timer(_other uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE public.chat_timer_between(auth.uid(), _other) END;
$$;
REVOKE ALL ON FUNCTION public.chat_timer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_timer(uuid) TO authenticated;

-- Turns the timer on (24 hours, 7 days or 90 days) or off (null) for both of you.
CREATE OR REPLACE FUNCTION public.set_chat_timer(_other uuid, _minutes integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR _other IS NULL OR _other = auth.uid() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF _minutes IS NOT NULL AND _minutes NOT IN (1440, 10080, 129600) THEN
    RAISE EXCEPTION 'Pick 24 hours, 7 days or 90 days' USING ERRCODE = '22023';
  END IF;
  INSERT INTO chat_preferences (user_id, other_user_id, disappearing_minutes, updated_at)
  VALUES (auth.uid(), _other, _minutes, now())
  ON CONFLICT (user_id, other_user_id)
  DO UPDATE SET disappearing_minutes = EXCLUDED.disappearing_minutes, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_timer(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_timer(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION private.message_timer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m integer;
BEGIN
  IF NEW.expires_at IS NULL AND NOT coalesce(NEW.view_once, false) THEN
    m := public.chat_timer_between(NEW.sender_id, NEW.receiver_id);
    IF m IS NOT NULL AND m > 0 THEN
      NEW.expires_at := now() + make_interval(mins => m);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS message_timer ON public.messages;
CREATE TRIGGER message_timer BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION private.message_timer();

DROP POLICY IF EXISTS "Disappeared messages are gone" ON public.messages;
CREATE POLICY "Disappeared messages are gone" ON public.messages AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING (expires_at IS NULL OR expires_at > now());

CREATE INDEX IF NOT EXISTS messages_expires_at_idx ON public.messages (expires_at) WHERE expires_at IS NOT NULL;

-- 2. Scheduled messages -------------------------------------------------------------------------
-- Written now, sent at the time you pick. Only you see them until then; they go out as ordinary
-- messages (with their notification), unless one of you has blocked the other by then.

CREATE TABLE IF NOT EXISTS public.scheduled_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  send_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scheduled_messages_send_at_idx ON public.scheduled_messages (send_at);
CREATE INDEX IF NOT EXISTS scheduled_messages_pair_idx ON public.scheduled_messages (sender_id, receiver_id);
ALTER TABLE public.scheduled_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Your scheduled messages" ON public.scheduled_messages;
CREATE POLICY "Your scheduled messages" ON public.scheduled_messages
  FOR SELECT TO authenticated USING (sender_id = auth.uid());
DROP POLICY IF EXISTS "Schedule a message" ON public.scheduled_messages;
CREATE POLICY "Schedule a message" ON public.scheduled_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND receiver_id <> auth.uid()
    AND send_at > now()
    AND send_at < now() + interval '366 days'
    AND NOT public.is_blocked_with(receiver_id)
  );
DROP POLICY IF EXISTS "Change a scheduled message" ON public.scheduled_messages;
CREATE POLICY "Change a scheduled message" ON public.scheduled_messages
  FOR UPDATE TO authenticated
  USING (sender_id = auth.uid())
  WITH CHECK (sender_id = auth.uid() AND send_at > now() - interval '1 minute' AND send_at < now() + interval '366 days');
DROP POLICY IF EXISTS "Cancel a scheduled message" ON public.scheduled_messages;
CREATE POLICY "Cancel a scheduled message" ON public.scheduled_messages
  FOR DELETE TO authenticated USING (sender_id = auth.uid());

-- Sends what's due (everyone's, or one person's).
CREATE OR REPLACE FUNCTION private.release_scheduled(_only uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN
    DELETE FROM scheduled_messages
    WHERE send_at <= now() AND (_only IS NULL OR sender_id = _only)
    RETURNING sender_id, receiver_id, content
  LOOP
    IF NOT EXISTS (
         SELECT 1 FROM blocks
         WHERE (blocker_id = r.sender_id AND blocked_id = r.receiver_id)
            OR (blocker_id = r.receiver_id AND blocked_id = r.sender_id)
       )
       AND NOT public.is_banned(r.sender_id) THEN
      INSERT INTO messages (sender_id, receiver_id, content) VALUES (r.sender_id, r.receiver_id, r.content);
      n := n + 1;
    END IF;
  END LOOP;
  -- Ads past their end date stop showing as running.
  UPDATE ads SET status = 'ended', updated_at = now()
  WHERE _only IS NULL AND status = 'active' AND ends_at IS NOT NULL AND ends_at < now();
  RETURN n;
END;
$$;

-- The app asks for your own due messages when it opens, in case the minute timer isn't there.
CREATE OR REPLACE FUNCTION public.send_my_due_messages()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN 0 ELSE private.release_scheduled(auth.uid()) END;
$$;
REVOKE ALL ON FUNCTION public.send_my_due_messages() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_my_due_messages() TO authenticated;

-- 3. Ads ------------------------------------------------------------------------------------------
-- Anyone can make an ad. It runs once it's paid (bank transfer, marked by an admin, or card
-- through Flutterwave) and an admin has approved it. Admins' own ads are free, with no limit,
-- and go live at once (still written in the admin log). Ads show with a Sponsored label in the
-- feed and Reels, only to people they're meant for, never across a block, never from someone
-- banned or limited, and never with words Ember doesn't allow.

-- Your payment details for transfers and the daily price, filled in by you in Admin.
CREATE TABLE IF NOT EXISTS public.ad_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  bank_name text,
  account_name text,
  account_number text,
  price_per_day integer NOT NULL DEFAULT 2000 CHECK (price_per_day BETWEEN 100 AND 10000000),
  transfer_note text,
  card_payments boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.ad_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.ad_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone signed in reads ad settings" ON public.ad_settings;
CREATE POLICY "Anyone signed in reads ad settings" ON public.ad_settings
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins change ad settings" ON public.ad_settings;
CREATE POLICY "Admins change ad settings" ON public.ad_settings
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  headline text NOT NULL CHECK (char_length(headline) BETWEEN 2 AND 80),
  body text CHECK (body IS NULL OR char_length(body) <= 500),
  cta text NOT NULL DEFAULT 'learn_more'
    CHECK (cta IN ('learn_more', 'shop_now', 'sign_up', 'book_now', 'contact_us', 'download', 'order_now', 'get_offer')),
  link_url text CHECK (link_url IS NULL OR (link_url ~* '^https://[^ ]+$' AND char_length(link_url) <= 500)),
  media jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media) = 'array' AND jsonb_array_length(media) <= 5),
  placements text[] NOT NULL DEFAULT ARRAY['feed', 'reels'] CHECK (placements <@ ARRAY['feed', 'reels'] AND cardinality(placements) > 0),
  audience jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(audience) = 'object'),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  price integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment', 'in_review', 'active', 'paused', 'rejected', 'ended')),
  paid_at timestamptz,
  payment_method text CHECK (payment_method IN ('transfer', 'card', 'admin')),
  payment_ref text,
  reviewed_at timestamptz,
  reject_reason text,
  admin_free boolean NOT NULL DEFAULT false,
  views integer NOT NULL DEFAULT 0,
  clicks integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ads_owner_idx ON public.ads (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ads_running_idx ON public.ads (status, starts_at, ends_at);
ALTER TABLE public.ads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Your ads" ON public.ads;
CREATE POLICY "Your ads" ON public.ads
  FOR SELECT TO authenticated USING (owner_id = auth.uid() OR public.is_staff(auth.uid()));
DROP POLICY IF EXISTS "Make an ad" ON public.ads;
CREATE POLICY "Make an ad" ON public.ads
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS "Change your ad" ON public.ads;
CREATE POLICY "Change your ad" ON public.ads
  FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS "Delete your unpaid ad" ON public.ads;
CREATE POLICY "Delete your unpaid ad" ON public.ads
  FOR DELETE TO authenticated USING (owner_id = auth.uid() AND (paid_at IS NULL OR admin_free));

-- The price is worked out here, never taken from the app: the daily price times the days.
CREATE OR REPLACE FUNCTION private.ad_price(_starts timestamptz, _ends timestamptz)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (SELECT price_per_day FROM ad_settings WHERE id = 1)
       * GREATEST(1, ceil(extract(epoch FROM (_ends - _starts)) / 86400.0))::integer;
$$;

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
  IF NOT public.acting_as_user() THEN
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
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at);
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
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at);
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
DROP TRIGGER IF EXISTS guard_ad ON public.ads;
CREATE TRIGGER guard_ad BEFORE INSERT OR UPDATE ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.guard_ad();

-- An admin's own ad is written in the admin log.
CREATE OR REPLACE FUNCTION private.log_admin_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.admin_free AND public.acting_as_user() THEN
    PERFORM public.log_admin('ad_created_free', NEW.owner_id, 'ad', NEW.id, NEW.headline);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS log_admin_ad ON public.ads;
CREATE TRIGGER log_admin_ad AFTER INSERT ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.log_admin_ad();

-- People who hid an ad, and what people did with ads.
CREATE TABLE IF NOT EXISTS public.ad_hidden (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ad_id uuid NOT NULL REFERENCES public.ads(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ad_id)
);
ALTER TABLE public.ad_hidden ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Your hidden ads" ON public.ad_hidden;
CREATE POLICY "Your hidden ads" ON public.ad_hidden
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.ad_events (
  id bigserial PRIMARY KEY,
  ad_id uuid NOT NULL REFERENCES public.ads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('view', 'click', 'hide', 'report')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_events_ad_idx ON public.ad_events (ad_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS ad_events_user_idx ON public.ad_events (user_id, ad_id, kind, created_at DESC);
ALTER TABLE public.ad_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read ad events" ON public.ad_events;
CREATE POLICY "Staff read ad events" ON public.ad_events
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Counts a view (once per person per ad every 6 hours), a click, a hide or a report.
CREATE OR REPLACE FUNCTION public.log_ad_event(_ad uuid, _kind text, _reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  IF me IS NULL OR _kind NOT IN ('view', 'click', 'hide', 'report') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM ads WHERE id = _ad) THEN RETURN; END IF;
  IF _kind = 'view' THEN
    IF EXISTS (SELECT 1 FROM ad_events WHERE user_id = me AND ad_id = _ad AND kind = 'view' AND created_at > now() - interval '6 hours') THEN
      RETURN;
    END IF;
    UPDATE ads SET views = views + 1 WHERE id = _ad;
  ELSIF _kind = 'click' THEN
    IF EXISTS (SELECT 1 FROM ad_events WHERE user_id = me AND ad_id = _ad AND kind = 'click' AND created_at > now() - interval '1 minute') THEN
      RETURN;
    END IF;
    UPDATE ads SET clicks = clicks + 1 WHERE id = _ad;
  ELSE
    INSERT INTO ad_hidden (user_id, ad_id) VALUES (me, _ad) ON CONFLICT DO NOTHING;
    IF EXISTS (SELECT 1 FROM ad_events WHERE user_id = me AND ad_id = _ad AND kind = _kind) THEN RETURN; END IF;
  END IF;
  INSERT INTO ad_events (ad_id, user_id, kind, reason) VALUES (_ad, me, _kind, left(_reason, 300));
END;
$$;
REVOKE ALL ON FUNCTION public.log_ad_event(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_ad_event(uuid, text, text) TO authenticated;

-- The ads to show you now, for the feed or Reels.
CREATE OR REPLACE FUNCTION public.ads_for_me(_placement text, _limit integer DEFAULT 3)
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, owner_verified boolean,
  headline text, body text, cta text, link_url text, media jsonb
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
         a.headline, a.body, a.cta, a.link_url, a.media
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

-- Admin: mark paid, approve, reject (with a reason), pause or restart any ad. Each is logged.
CREATE OR REPLACE FUNCTION public.admin_ad_action(_ad uuid, _action text, _reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a ads%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can do that' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM ads WHERE id = _ad FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That ad is gone'; END IF;

  IF _action = 'mark_paid' THEN
    UPDATE ads SET paid_at = coalesce(paid_at, now()), payment_method = coalesce(payment_method, 'transfer'),
      status = CASE WHEN status = 'pending_payment' THEN 'in_review' ELSE status END
    WHERE id = _ad;
  ELSIF _action = 'approve' THEN
    IF a.paid_at IS NULL AND NOT a.admin_free THEN
      RAISE EXCEPTION 'Mark it paid first' USING ERRCODE = '22023';
    END IF;
    UPDATE ads SET status = 'active', reviewed_at = now(), reject_reason = NULL WHERE id = _ad;
  ELSIF _action = 'reject' THEN
    UPDATE ads SET status = 'rejected', reviewed_at = NULL, reject_reason = left(coalesce(nullif(trim(_reason), ''), 'It doesn''t follow Ember''s ad rules'), 300)
    WHERE id = _ad;
    INSERT INTO notifications (user_id, type, content, related_id)
    VALUES (a.owner_id, 'warning', 'Your ad "' || left(a.headline, 60) || '" wasn''t approved: ' || left(coalesce(nullif(trim(_reason), ''), 'it doesn''t follow Ember''s ad rules'), 200), a.id);
  ELSIF _action = 'pause' THEN
    UPDATE ads SET status = 'paused' WHERE id = _ad AND status = 'active';
  ELSIF _action = 'resume' THEN
    UPDATE ads SET status = 'active' WHERE id = _ad AND status = 'paused' AND reviewed_at IS NOT NULL;
  ELSE
    RAISE EXCEPTION 'Unknown action';
  END IF;
  PERFORM public.log_admin('ad_' || _action, a.owner_id, 'ad', _ad, coalesce(_reason, a.headline));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_ad_action(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ad_action(uuid, text, text) TO authenticated;

-- Admin: the ads waiting (unpaid or to review) and every other, with reports.
CREATE OR REPLACE FUNCTION public.admin_ads(_filter text DEFAULT 'waiting')
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, headline text, body text, cta text,
  link_url text, media jsonb, audience jsonb, placements text[], starts_at timestamptz,
  ends_at timestamptz, price integer, status text, paid_at timestamptz, payment_method text,
  reject_reason text, admin_free boolean, views integer, clicks integer, reports bigint, created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.owner_id, o.full_name, o.avatar_url, a.headline, a.body, a.cta, a.link_url, a.media,
         a.audience, a.placements, a.starts_at, a.ends_at, a.price, a.status, a.paid_at, a.payment_method,
         a.reject_reason, a.admin_free, a.views, a.clicks,
         (SELECT count(*) FROM ad_events e WHERE e.ad_id = a.id AND e.kind = 'report'),
         a.created_at
  FROM ads a JOIN profiles o ON o.id = a.owner_id
  WHERE public.is_staff(auth.uid())
    AND (_filter = 'all' OR (_filter = 'waiting' AND a.status IN ('pending_payment', 'in_review'))
         OR (_filter = 'running' AND a.status IN ('active', 'paused')))
  ORDER BY (a.status = 'in_review') DESC, a.created_at DESC
  LIMIT 200;
$$;
REVOKE ALL ON FUNCTION public.admin_ads(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ads(text) TO authenticated;

-- 4. The minute timer -------------------------------------------------------------------------
-- Sends scheduled messages, clears disappeared messages and ends finished ads. Uses pg_cron
-- where the project has it; without it, scheduled messages go when their sender next opens Ember.
CREATE OR REPLACE FUNCTION private.clear_disappeared()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at < now() - interval '5 minutes';
$$;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('ember-scheduled-messages', 'ember-clear-disappeared');
  PERFORM cron.schedule('ember-scheduled-messages', '* * * * *', 'SELECT private.release_scheduled(NULL)');
  PERFORM cron.schedule('ember-clear-disappeared', '*/15 * * * *', 'SELECT private.clear_disappeared()');
EXCEPTION WHEN others THEN
  RAISE NOTICE 'pg_cron is not available here, so scheduled messages go when their sender next opens Ember: %', SQLERRM;
END $$;

NOTIFY pgrst, 'reload schema';

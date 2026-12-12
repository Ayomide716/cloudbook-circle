-- Update 14: ad prices (day packs and Boost a post) and an estimated reach before you pay.
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- Admins' own ads stay free, with no limit.

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Prices you set in Admin ----------------------------------------------------------------------
-- price_per_day stays as the 1 day price. New: the 3 day and 7 day packs, and the daily price
-- for boosting a post.
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS pack_3_days integer NOT NULL DEFAULT 5000;
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS pack_7_days integer NOT NULL DEFAULT 10000;
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS boost_per_day integer NOT NULL DEFAULT 500;
ALTER TABLE public.ad_settings DROP CONSTRAINT IF EXISTS ad_settings_packs_check;
ALTER TABLE public.ad_settings ADD CONSTRAINT ad_settings_packs_check CHECK (
  pack_3_days BETWEEN 100 AND 10000000 AND pack_7_days BETWEEN 100 AND 10000000 AND boost_per_day BETWEEN 100 AND 10000000
);

-- 2. A boosted post: the ad remembers which of your posts it came from ---------------------------
ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS boost_post_id uuid REFERENCES public.posts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ads_boost_post_idx ON public.ads (boost_post_id) WHERE boost_post_id IS NOT NULL;

-- 3. The price, worked out on the server ---------------------------------------------------------
-- Boost: the boost price times the days. Other ads: 1 day, 3 days and 7 days are the pack prices;
-- in between and beyond, each day costs what a day costs in the biggest pack you've reached.
CREATE OR REPLACE FUNCTION private.ad_price(_starts timestamptz, _ends timestamptz, _boost boolean)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s ad_settings%ROWTYPE;
  d integer := GREATEST(1, ceil(extract(epoch FROM (_ends - _starts)) / 86400.0))::integer;
BEGIN
  SELECT * INTO s FROM ad_settings WHERE id = 1;
  IF _boost THEN
    RETURN s.boost_per_day * d;
  ELSIF d >= 7 THEN
    RETURN ceil(s.pack_7_days::numeric * d / 7)::integer;
  ELSIF d >= 3 THEN
    RETURN ceil(s.pack_3_days::numeric * d / 3)::integer;
  ELSE
    RETURN s.price_per_day * d;
  END IF;
END;
$$;

-- The old two-argument form, kept for anything that still calls it.
CREATE OR REPLACE FUNCTION private.ad_price(_starts timestamptz, _ends timestamptz)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT private.ad_price(_starts, _ends, false);
$$;

-- 4. The ad guard, now checking boosts -------------------------------------------------------------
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
    IF NEW.boost_post_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM posts p
      WHERE p.id = NEW.boost_post_id AND p.user_id = auth.uid()
        AND coalesce(p.audience, 'public') = 'public'
        AND (p.expires_at IS NULL OR p.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'You can only boost your own public posts' USING ERRCODE = '42501';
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
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL);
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
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL);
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

-- 5. Ads people see now say which post they boost, so the button can open it -------------------
DROP FUNCTION IF EXISTS public.ads_for_me(text, integer);
CREATE OR REPLACE FUNCTION public.ads_for_me(_placement text, _limit integer DEFAULT 3)
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, owner_verified boolean,
  headline text, body text, cta text, link_url text, media jsonb, boost_post_id uuid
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
         a.headline, a.body, a.cta, a.link_url, a.media, a.boost_post_id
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

-- 6. Estimated reach, shown before you pay --------------------------------------------------------
-- How many people who used Ember in the last week match who you picked, and from that a range
-- of how many may see the ad over the days you chose. Only counts come back, rounded, and small
-- numbers are shown as "fewer than 20", so it can't be used to find out about one person.
CREATE OR REPLACE FUNCTION public.ad_reach_estimate(_audience jsonb, _days integer)
RETURNS TABLE (matched integer, low integer, high integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
  d integer := LEAST(GREATEST(coalesce(_days, 7), 1), 90);
  lo numeric;
  hi numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  _audience := coalesce(_audience, '{}'::jsonb);
  SELECT count(*) INTO n
  FROM profiles p
  JOIN user_status us ON us.user_id = p.id AND us.last_seen > now() - interval '7 days'
  WHERE p.id <> auth.uid()
    AND NOT public.is_banned(p.id)
    AND (
      jsonb_array_length(coalesce(_audience -> 'locations', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(_audience -> 'locations') l
        WHERE coalesce(p.location, '') <> '' AND lower(p.location) LIKE '%' || lower(trim(l)) || '%'
      )
    )
    AND (
      p.birthday IS NULL
      OR (
        (_audience ->> 'age_min' IS NULL OR date_part('year', age(p.birthday)) >= (_audience ->> 'age_min')::int)
        AND (_audience ->> 'age_max' IS NULL OR date_part('year', age(p.birthday)) <= (_audience ->> 'age_max')::int)
      )
    )
    AND (
      jsonb_array_length(coalesce(_audience -> 'interests', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(_audience -> 'interests') i
        WHERE length(trim(i)) > 1
          AND (
            lower(coalesce(p.bio, '') || ' ' || coalesce(p.work, '') || ' ' || coalesce(p.education, '')) LIKE '%' || lower(trim(i)) || '%'
            OR EXISTS (
              SELECT 1 FROM posts po
              WHERE po.user_id = p.id AND po.created_at > now() - interval '60 days'
                AND lower(po.content) LIKE '%' || lower(trim(i)) || '%'
            )
          )
      )
    );
  -- Not everyone opens Ember every day: more days reach more of them.
  lo := n * LEAST(0.85, 0.2 + 0.05 * d);
  hi := n * LEAST(1.0, 0.45 + 0.08 * d);
  IF n < 20 THEN
    RETURN QUERY SELECT 0, 0, 0;
  ELSE
    RETURN QUERY SELECT (round(n / 10.0) * 10)::integer,
                        GREATEST(10, (round(lo / 10.0) * 10)::integer),
                        GREATEST(20, (round(hi / 10.0) * 10)::integer);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.ad_reach_estimate(jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_reach_estimate(jsonb, integer) TO authenticated;

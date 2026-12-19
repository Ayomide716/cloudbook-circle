-- Update 31: Ember Pro (no ads, paid by card through Flutterwave), ads at set hours, and ads
-- paced so one ad doesn't crowd out the rest or show to the same person over and over.
-- Safe to run more than once.

-- 1. Ads: the hours of the day (Lagos time, 0 to 23) an ad shows. Empty means all day.
ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS show_hours smallint[];
ALTER TABLE public.ads DROP CONSTRAINT IF EXISTS ads_show_hours_check;
ALTER TABLE public.ads ADD CONSTRAINT ads_show_hours_check
  CHECK (show_hours IS NULL OR (show_hours <@ ARRAY[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23]::smallint[]));

-- 2. Settings: how many times a day one person may see the same ad, and Ember Pro's prices
-- (empty means Pro isn't on sale yet; set them in Admin, Ads, Settings).
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS ad_daily_cap integer NOT NULL DEFAULT 3;
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS pro_month_price integer;
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS pro_year_price integer;
ALTER TABLE public.ad_settings DROP CONSTRAINT IF EXISTS ad_settings_pro_check;
ALTER TABLE public.ad_settings ADD CONSTRAINT ad_settings_pro_check CHECK (
  ad_daily_cap BETWEEN 1 AND 50
  AND (pro_month_price IS NULL OR pro_month_price BETWEEN 100 AND 10000000)
  AND (pro_year_price IS NULL OR pro_year_price BETWEEN 100 AND 10000000)
);

-- 3. Who has Pro, and until when. Only the server writes here (after Flutterwave confirms a
-- payment); you can read your own row.
CREATE TABLE IF NOT EXISTS public.pro_members (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  until timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pro_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "You read your own Pro" ON public.pro_members;
CREATE POLICY "You read your own Pro" ON public.pro_members
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_staff(auth.uid()));

-- Each Pro payment started. Only the server writes here; you can read your own.
CREATE TABLE IF NOT EXISTS public.pro_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('month', 'year')),
  amount integer NOT NULL CHECK (amount >= 100),
  tx_ref text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pro_payments_user_idx ON public.pro_payments (user_id, created_at DESC);
ALTER TABLE public.pro_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "You read your own Pro payments" ON public.pro_payments;
CREATE POLICY "You read your own Pro payments" ON public.pro_payments
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.is_pro(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM pro_members m WHERE m.user_id = _user AND m.until > now());
$$;
REVOKE ALL ON FUNCTION public.is_pro(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_pro(uuid) TO authenticated, service_role;

-- Called only by the server (pro-checkout and flutterwave-webhook), after Flutterwave itself has
-- confirmed a successful naira payment of _amount for this Pro payment. Adds a month or a year
-- on top of any Pro time left. Paying twice for one payment adds nothing the second time.
CREATE OR REPLACE FUNCTION public.grant_pro(_payment uuid, _amount numeric, _ref text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pay pro_payments%ROWTYPE;
BEGIN
  SELECT * INTO pay FROM pro_payments WHERE id = _payment FOR UPDATE;
  IF NOT FOUND OR pay.paid_at IS NOT NULL OR _amount < pay.amount THEN RETURN false; END IF;
  UPDATE pro_payments SET paid_at = now(), tx_ref = _ref WHERE id = _payment;
  INSERT INTO pro_members (user_id, until, updated_at)
  VALUES (pay.user_id, now() + CASE pay.plan WHEN 'year' THEN interval '1 year' ELSE interval '1 month' END, now())
  ON CONFLICT (user_id) DO UPDATE
    SET until = greatest(pro_members.until, now()) + CASE pay.plan WHEN 'year' THEN interval '1 year' ELSE interval '1 month' END,
        updated_at = now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.grant_pro(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_pro(uuid, numeric, text) TO service_role;

-- 4. Ads shown to you: none with Pro; only in an ad's hours; at most ad_daily_cap times a day
-- for one ad; and paced, so ads that have had fewer views in the last day than their own daily
-- average come first (one ad can't take all the views, and each ad's views spread over its run).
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
    FROM profiles p WHERE p.id = auth.uid() AND NOT public.is_pro(auth.uid())
  ),
  my_words AS (
    SELECT lower(string_agg(left(po.content, 500), ' ')) AS words
    FROM (SELECT content FROM posts WHERE user_id = auth.uid() ORDER BY created_at DESC LIMIT 30) po
  ),
  cap AS (SELECT coalesce((SELECT ad_daily_cap FROM ad_settings WHERE id = 1), 3) AS n),
  hour_now AS (SELECT extract(hour FROM now() AT TIME ZONE 'Africa/Lagos')::smallint AS h),
  picked AS (
    SELECT a.*, o.full_name, o.avatar_url, coalesce(o.is_verified, false) AS verified,
           (SELECT count(*) FROM ad_events e WHERE e.ad_id = a.id AND e.kind = 'view' AND e.created_at > now() - interval '24 hours') AS day_views
    FROM ads a
    JOIN profiles o ON o.id = a.owner_id
    CROSS JOIN me
    CROSS JOIN my_words w
    CROSS JOIN cap
    CROSS JOIN hour_now
    WHERE a.status = 'active'
      AND _placement = ANY (a.placements)
      AND a.starts_at <= now()
      AND (a.ends_at IS NULL OR a.ends_at > now())
      AND (a.show_hours IS NULL OR cardinality(a.show_hours) = 0 OR hour_now.h = ANY (a.show_hours))
      AND a.owner_id <> me.id
      AND NOT public.is_banned(a.owner_id)
      AND NOT public.is_limited(a.owner_id)
      AND NOT EXISTS (
        SELECT 1 FROM blocks b
        WHERE (b.blocker_id = me.id AND b.blocked_id = a.owner_id) OR (b.blocker_id = a.owner_id AND b.blocked_id = me.id)
      )
      AND NOT EXISTS (SELECT 1 FROM ad_hidden h WHERE h.user_id = me.id AND h.ad_id = a.id)
      -- The same ad, to the same person, at most cap.n times in a day.
      AND (
        SELECT count(*) FROM ad_events e
        WHERE e.user_id = me.id AND e.ad_id = a.id AND e.kind = 'view' AND e.created_at > now() - interval '24 hours'
      ) < cap.n
      AND (
        jsonb_array_length(coalesce(a.audience -> 'locations', '[]'::jsonb)) = 0
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'locations') l
          WHERE me.loc <> '' AND me.loc LIKE '%' || lower(trim(l)) || '%'
        )
      )
      AND (
        me.birthday IS NULL
        OR (
          (a.audience ->> 'age_min' IS NULL OR date_part('year', age(me.birthday)) >= (a.audience ->> 'age_min')::int)
          AND (a.audience ->> 'age_max' IS NULL OR date_part('year', age(me.birthday)) <= (a.audience ->> 'age_max')::int)
        )
      )
      AND (
        jsonb_array_length(coalesce(a.audience -> 'interests', '[]'::jsonb)) = 0
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'interests') i
          WHERE length(trim(i)) > 1
            AND (me.about LIKE '%' || lower(trim(i)) || '%' OR coalesce(w.words, '') LIKE '%' || lower(trim(i)) || '%')
        )
      )
  )
  SELECT p.id, p.owner_id, p.full_name, p.avatar_url, p.verified,
         p.headline, p.body, p.cta, p.link_url, p.media, p.boost_post_id, p.boost_reel_id
  FROM picked p
  -- Pacing: last day's views against the ad's own daily average so far (an ad that's behind
  -- comes up more), with some chance so the order still changes.
  ORDER BY random() * (1 + p.day_views)::float
           / (1 + p.views::float / greatest(1, extract(epoch FROM now() - greatest(p.starts_at, p.created_at)) / 86400))
  LIMIT LEAST(GREATEST(_limit, 1), 5);
$$;
REVOKE ALL ON FUNCTION public.ads_for_me(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_for_me(text, integer) TO authenticated;

-- To check: the new columns are there, and who has Pro.
SELECT (SELECT ad_daily_cap FROM public.ad_settings WHERE id = 1) AS daily_cap,
       (SELECT count(*) FROM public.pro_members) AS pro_members,
       (SELECT count(*) FROM public.ads WHERE show_hours IS NOT NULL) AS ads_with_hours;

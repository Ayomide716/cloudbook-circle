-- Update 17 fix: the ad rules now really run for people's own changes.
-- Run once in the Supabase SQL editor. Safe to run more than once.
--
-- What was wrong: the ad guard runs with the database owner's rights (it has to, to read the
-- price settings), and inside it the database always looked like the owner, never like the
-- person. So it thought every change came from Ember's own server and let it through: ads were
-- saved with whatever price, status and other fields the app sent (₦0, not free, unpaid).
-- Only the two ad triggers had this problem; the guards on profiles, messages and friendships
-- run with the person's own rights and were working.
--
-- The fix: a tiny trigger that runs first, with the rights of whoever made the change, notes
-- who that was, and the ad guard reads that note. A person's change from the app is checked;
-- Ember's own functions (admin approve, payments, scheduled jobs) are not, as before.

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.note_ads_actor()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Runs with the rights of whoever changed the ad: "authenticated" for a person in the app,
  -- the owner inside Ember's own functions, "service_role" for Ember's server code.
  PERFORM set_config('ember.ads_actor', current_user::text, true);
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION private.note_ads_actor() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.ads_actor_is_user()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(current_setting('ember.ads_actor', true), '') IN ('authenticated', 'anon');
$$;

-- Named to run before the other ad triggers (they run in name order).
DROP TRIGGER IF EXISTS "00_ads_actor_before" ON public.ads;
CREATE TRIGGER "00_ads_actor_before" BEFORE INSERT OR UPDATE OR DELETE ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.note_ads_actor();
DROP TRIGGER IF EXISTS "00_ads_actor_after" ON public.ads;
CREATE TRIGGER "00_ads_actor_after" AFTER INSERT OR UPDATE OR DELETE ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.note_ads_actor();

-- The ad guard, now asking who really made the change.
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


-- An admin's own ad is written in the admin log.
CREATE OR REPLACE FUNCTION private.log_admin_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.admin_free AND private.ads_actor_is_user() THEN
    PERFORM public.log_admin('ad_created_free', NEW.owner_id, 'ad', NEW.id, NEW.headline);
  END IF;
  RETURN NEW;
END;
$$;

-- Ads saved while the guard was off, put right (run here as the owner, so the guard lets it be).
-- An admin's unpaid ad: free and live, as admins' ads always are.
UPDATE public.ads a
SET admin_free = true, price = 0, status = 'active', paid_at = now(), payment_method = 'admin',
    reviewed_at = now(), updated_at = now()
WHERE a.paid_at IS NULL AND NOT a.admin_free AND public.has_role(a.owner_id, 'admin');
-- Everyone else's unpaid ad: the price the server works out, waiting for payment, no fake stats.
UPDATE public.ads a
SET price = private.ad_price(a.starts_at, coalesce(a.ends_at, a.starts_at + interval '1 day'), a.boost_post_id IS NOT NULL),
    ends_at = coalesce(a.ends_at, a.starts_at + interval '1 day'),
    status = 'pending_payment', admin_free = false, payment_method = NULL, payment_ref = NULL,
    reviewed_at = NULL, views = 0, clicks = 0, updated_at = now()
WHERE a.paid_at IS NULL AND NOT public.has_role(a.owner_id, 'admin');

-- What's there now, to check: every unpaid ad should have a price and be waiting for payment,
-- and admins' ads should be free.
SELECT id, status, price, admin_free, paid_at IS NOT NULL AS paid FROM public.ads ORDER BY created_at;

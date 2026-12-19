-- Ember update 7: sharing posts and stories to your story. Paste into the Supabase SQL editor and run. Safe to run twice.

-- Sharing someone's post or story to your own story, and a setting to say no to it.
-- Safe to run more than once.

-- "Let others share my posts and stories to their story", on unless you turn it off.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS allow_reshare boolean NOT NULL DEFAULT true;

-- A story that shares a post carries overlay.post_id; one that shares someone's story carries
-- overlay.from.story_id. Either is refused when its owner has turned sharing off (and a friends-only
-- post or close friends story is never shared on), and a shared story always names its real owner.
CREATE OR REPLACE FUNCTION private.check_story_reshare()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  owner uuid;
  allowed boolean;
  src text;
  close boolean := false;
BEGIN
  IF NEW.overlay IS NULL OR jsonb_typeof(NEW.overlay) <> 'object' THEN
    RETURN NEW;
  END IF;

  IF NEW.overlay ? 'post_id' THEN
    SELECT p.user_id, p.audience = 'friends' INTO owner, close FROM public.posts p WHERE p.id::text = NEW.overlay->>'post_id';
    IF owner IS NULL THEN
      RAISE EXCEPTION 'That post isn''t available' USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.overlay ? 'from' THEN
    src := NEW.overlay->'from'->>'story_id';
    SELECT s.user_id, s.audience = 'close_friends' INTO owner, close FROM public.stories s WHERE s.id::text = src;
    IF owner IS NULL THEN
      RAISE EXCEPTION 'That story isn''t available' USING ERRCODE = 'P0001';
    END IF;
    NEW.overlay := jsonb_set(NEW.overlay, '{from,user_id}', to_jsonb(owner::text));
  ELSE
    RETURN NEW;
  END IF;

  IF owner <> NEW.user_id AND close THEN
    RAISE EXCEPTION 'Only public posts and stories can be shared to your story' USING ERRCODE = 'P0001';
  END IF;
  IF owner <> NEW.user_id THEN
    SELECT pr.allow_reshare INTO allowed FROM public.profiles pr WHERE pr.id = owner;
    IF allowed IS FALSE THEN
      RAISE EXCEPTION 'They don''t allow sharing to stories' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_story_reshare ON public.stories;
CREATE TRIGGER check_story_reshare BEFORE INSERT ON public.stories
  FOR EACH ROW EXECUTE FUNCTION private.check_story_reshare();

NOTIFY pgrst, 'reload schema';

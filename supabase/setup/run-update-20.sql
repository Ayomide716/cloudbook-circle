-- Update 20: notifications for everything, each one its own pop-up.
--  - Every alert gets its own id, so a second comment or like pops up again instead of quietly
--    changing the one already there (Android doesn't pop up an alert that only changes).
--  - Alerts say who did it in the title ("Tunde") instead of "Ember".
--  - A comment alert shows what they wrote: "Tunde commented: Nice one".
--  - New: replies to your comment, likes and comments on your reels, reactions to your story.
-- Run once in the Supabase SQL editor. Safe to run more than once.

-- 1. The new kinds of notification (everything already allowed stays allowed).
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder', 'story_mention', 'group_mention',
  'warning', 'announcement', 'admin_ad', 'admin_report', 'reply', 'reel_like', 'reel_comment',
  'story_reaction'
]));

-- 2. The phone alert for a notification: who did it as the title, its own id, the right screen.
CREATE OR REPLACE FUNCTION private.push_on_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  link TEXT;
  who TEXT;
  kind TEXT;
  body TEXT;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share', 'mention', 'reply', 'tag') AND NEW.related_id IS NOT NULL THEN '/post/' || NEW.related_id
    WHEN NEW.type IN ('reel_like', 'reel_comment') AND NEW.related_id IS NOT NULL THEN '/reels?reel=' || NEW.related_id
    WHEN NEW.type IN ('story_mention', 'story_reaction') THEN '/notifications'
    WHEN NEW.type = 'group_mention' AND NEW.related_id IS NOT NULL THEN '/messages?group=' || NEW.related_id
    WHEN NEW.type IN ('friend_request', 'friend_accepted') THEN '/friends'
    WHEN NEW.type IN ('group_added', 'group_invite') THEN '/groups'
    WHEN NEW.type = 'event_reminder' THEN '/events'
    WHEN NEW.type = 'usage_alert' THEN '/admin'
    WHEN NEW.type = 'admin_ad' THEN '/admin?tab=ads' || coalesce('&ad=' || NEW.related_id, '')
    WHEN NEW.type = 'admin_report' THEN '/admin?tab=open'
    ELSE '/notifications'
  END;
  IF NEW.actor_id IS NOT NULL THEN
    SELECT full_name INTO who FROM public.profiles WHERE id = NEW.actor_id;
  END IF;
  -- The phone's settings group alerts by kind: replies and reels go with comments and likes.
  kind := CASE NEW.type
    WHEN 'reply' THEN 'comment'
    WHEN 'reel_comment' THEN 'comment'
    WHEN 'reel_like' THEN 'like'
    WHEN 'story_reaction' THEN 'like'
    ELSE NEW.type
  END;
  -- With their name as the title, the text says the rest: "Tunde" / "commented: Nice one".
  body := NEW.content;
  IF coalesce(who, '') <> '' AND left(body, length(who) + 1) = who || ' ' THEN
    body := substr(body, length(who) + 2);
  END IF;
  PERFORM private.queue_push(NEW.user_id, kind, coalesce(nullif(who, ''), 'Ember'), body, link, 'n-' || NEW.id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- 3. Comments: what they wrote, and a reply tells the person whose comment it answers.
CREATE OR REPLACE FUNCTION private.notify_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  owner UUID;
  parent_author UUID;
  actor_name TEXT;
  said TEXT;
  wants BOOLEAN;
BEGIN
  SELECT user_id INTO owner FROM posts WHERE id = NEW.post_id;
  SELECT coalesce(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
  said := left(regexp_replace(coalesce(NEW.content, ''), '\s+', ' ', 'g'), 80);
  IF said ~ '^\[sticker' THEN said := 'a sticker'; END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT user_id INTO parent_author FROM comments WHERE id = NEW.parent_id;
  END IF;
  -- The post's owner (unless they wrote it).
  IF owner IS NOT NULL AND owner <> NEW.user_id THEN
    SELECT coalesce(np.comments, true) INTO wants FROM notification_preferences np WHERE np.user_id = owner;
    IF coalesce(wants, true) THEN
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (owner, 'comment',
        actor_name || CASE WHEN said <> '' THEN ' commented: ' || said ELSE ' commented on your post' END,
        NEW.post_id, NEW.user_id);
    END IF;
  END IF;
  -- The person they replied to (unless that's them, or the post's owner, who already heard).
  IF parent_author IS NOT NULL AND parent_author <> NEW.user_id AND parent_author IS DISTINCT FROM owner THEN
    SELECT coalesce(np.comments, true) INTO wants FROM notification_preferences np WHERE np.user_id = parent_author;
    IF coalesce(wants, true) THEN
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (parent_author, 'reply',
        actor_name || CASE WHEN said <> '' THEN ' replied: ' || said ELSE ' replied to your comment' END,
        NEW.post_id, NEW.user_id);
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- A notification problem never stops the comment.
END;
$$;
DROP TRIGGER IF EXISTS on_comment_created ON public.comments;
CREATE TRIGGER on_comment_created AFTER INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION private.notify_comment();

-- 4. Reels: likes and comments (with replies) on your reel.
CREATE OR REPLACE FUNCTION private.notify_reel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  owner UUID;
  parent_author UUID;
  actor_name TEXT;
  said TEXT;
  wants BOOLEAN;
BEGIN
  SELECT user_id INTO owner FROM reels WHERE id = NEW.reel_id;
  SELECT coalesce(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
  IF TG_TABLE_NAME = 'reel_likes' THEN
    IF owner IS NULL OR owner = NEW.user_id THEN RETURN NEW; END IF;
    SELECT coalesce(np.likes, true) INTO wants FROM notification_preferences np WHERE np.user_id = owner;
    IF coalesce(wants, true) THEN
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (owner, 'reel_like', actor_name || ' liked your reel', NEW.reel_id, NEW.user_id);
    END IF;
    RETURN NEW;
  END IF;
  said := left(regexp_replace(coalesce(NEW.content, ''), '\s+', ' ', 'g'), 80);
  IF owner IS NOT NULL AND owner <> NEW.user_id THEN
    SELECT coalesce(np.comments, true) INTO wants FROM notification_preferences np WHERE np.user_id = owner;
    IF coalesce(wants, true) THEN
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (owner, 'reel_comment',
        actor_name || CASE WHEN said <> '' THEN ' commented on your reel: ' || said ELSE ' commented on your reel' END,
        NEW.reel_id, NEW.user_id);
    END IF;
  END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT user_id INTO parent_author FROM reel_comments WHERE id = NEW.parent_id;
    IF parent_author IS NOT NULL AND parent_author <> NEW.user_id AND parent_author IS DISTINCT FROM owner THEN
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (parent_author, 'reel_comment',
        actor_name || CASE WHEN said <> '' THEN ' replied: ' || said ELSE ' replied to your comment' END,
        NEW.reel_id, NEW.user_id);
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notify_reel_like ON public.reel_likes;
CREATE TRIGGER notify_reel_like AFTER INSERT ON public.reel_likes
  FOR EACH ROW EXECUTE FUNCTION private.notify_reel();
DROP TRIGGER IF EXISTS notify_reel_comment ON public.reel_comments;
CREATE TRIGGER notify_reel_comment AFTER INSERT ON public.reel_comments
  FOR EACH ROW EXECUTE FUNCTION private.notify_reel();

-- 5. A reaction to your story.
CREATE OR REPLACE FUNCTION private.notify_story_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  owner UUID;
  actor_name TEXT;
BEGIN
  SELECT user_id INTO owner FROM stories WHERE id = NEW.story_id;
  IF owner IS NULL OR owner = NEW.user_id THEN RETURN NEW; END IF;
  SELECT coalesce(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
  INSERT INTO notifications (user_id, type, content, related_id, actor_id)
  VALUES (owner, 'story_reaction', actor_name || ' reacted to your story', NEW.story_id, NEW.user_id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notify_story_reaction ON public.story_reactions;
CREATE TRIGGER notify_story_reaction AFTER INSERT ON public.story_reactions
  FOR EACH ROW EXECUTE FUNCTION private.notify_story_reaction();

-- 6. Search: the people you've blocked and the people who blocked you, so Search leaves them out.
-- Only your own blocks are readable to you; this gives the other direction too, as ids only.
CREATE OR REPLACE FUNCTION public.my_block_list()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT blocked_id FROM blocks WHERE blocker_id = auth.uid()
  UNION
  SELECT blocker_id FROM blocks WHERE blocked_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_block_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_block_list() TO authenticated;

-- 7. The bell: opening Notifications clears the red number, while each alert stays highlighted
-- until you tap it. The number counts unread alerts that arrived after you last opened the list.
CREATE TABLE IF NOT EXISTS public.notification_seen (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_seen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Your own bell" ON public.notification_seen;
CREATE POLICY "Your own bell" ON public.notification_seen
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.mark_notifications_seen()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  INSERT INTO notification_seen (user_id, seen_at) VALUES (auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE SET seen_at = now();
$$;

CREATE OR REPLACE FUNCTION public.unseen_notification_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT count(*)::integer FROM notifications n
  WHERE n.user_id = auth.uid() AND NOT coalesce(n.read, false)
    AND n.created_at > coalesce((SELECT s.seen_at FROM notification_seen s WHERE s.user_id = auth.uid()), '-infinity'::timestamptz);
$$;
REVOKE ALL ON FUNCTION public.mark_notifications_seen() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unseen_notification_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notifications_seen() TO authenticated;
GRANT EXECUTE ON FUNCTION public.unseen_notification_count() TO authenticated;

-- 8. Stories: hold a friend's story bubble to mute their stories. Muted ones move to the end of
-- the row without a ring, and they can be unmuted the same way. Only you see your mutes.
CREATE TABLE IF NOT EXISTS public.story_mutes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  muted_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, muted_id)
);
ALTER TABLE public.story_mutes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Your own story mutes" ON public.story_mutes;
CREATE POLICY "Your own story mutes" ON public.story_mutes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9. Posts.
-- a) "Edited" on a post whose words, photos or place changed after it went up.
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS edited_at timestamptz;
CREATE OR REPLACE FUNCTION private.mark_post_edited()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  -- Only real changes, and not the photo previews saved a moment after posting.
  IF (NEW.content IS DISTINCT FROM OLD.content
      OR NEW.image_urls IS DISTINCT FROM OLD.image_urls
      OR NEW.location IS DISTINCT FROM OLD.location
      OR NEW.background IS DISTINCT FROM OLD.background)
     AND OLD.created_at < now() - interval '1 minute' THEN
    NEW.edited_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mark_post_edited ON public.posts;
CREATE TRIGGER mark_post_edited BEFORE UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION private.mark_post_edited();

-- b) How many times a post was shared (to chats, to a story, or to other apps).
CREATE TABLE IF NOT EXISTS public.post_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  via text NOT NULL DEFAULT 'chat' CHECK (via IN ('chat', 'story', 'apps')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS post_shares_post_idx ON public.post_shares (post_id);
ALTER TABLE public.post_shares ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Share counts are public" ON public.post_shares;
CREATE POLICY "Share counts are public" ON public.post_shares FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "You record your own shares" ON public.post_shares;
CREATE POLICY "You record your own shares" ON public.post_shares FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- c) Snooze someone for 30 days: their posts stay out of your feed until then. Only you see it.
CREATE TABLE IF NOT EXISTS public.post_snoozes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  snoozed_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  until timestamptz NOT NULL,
  PRIMARY KEY (user_id, snoozed_id)
);
ALTER TABLE public.post_snoozes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Your own snoozes" ON public.post_snoozes;
CREATE POLICY "Your own snoozes" ON public.post_snoozes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- d) Take back your poll vote (changing it already works).
DROP POLICY IF EXISTS "Users can take back their vote" ON public.poll_votes;
CREATE POLICY "Users can take back their vote" ON public.poll_votes FOR DELETE USING (auth.uid() = user_id);

-- What's there now, to check: the new triggers.
SELECT tgname AS name FROM pg_trigger
WHERE tgname IN ('on_comment_created', 'notify_reel_like', 'notify_reel_comment', 'notify_story_reaction', 'mark_post_edited')
UNION ALL
SELECT proname FROM pg_proc WHERE proname IN ('my_block_list', 'mark_notifications_seen', 'unseen_notification_count')
UNION ALL
SELECT relname FROM pg_class WHERE relname IN ('notification_seen', 'story_mutes', 'post_shares', 'post_snoozes') AND relkind = 'r'
ORDER BY 1;

-- Update 22: comments and sharing.
--  - Reel comments: hidden across a block, and nobody can comment on a reel across a block
--    (post comments already work this way).
--  - Editing a reel comment saves (it didn't before), and edited comments say "Edited".
--  - Likes and faces on reel comments, with an alert to the comment's author.
--  - Mentioning someone in a reel comment alerts them.
--  - Comment like alerts follow the person's "Likes" alert setting.
--  - Reel shares are counted.
--  - Tapping a comment, reply or comment-like alert opens the comments, at that person's comment.
--  - Links sent to WhatsApp and other apps show the post's picture and words.
-- Run once in the Supabase SQL editor (the Cloudbook project). Safe to run more than once.

-- 1. Reel comments across a block: hidden both ways, and none can be added.
DROP POLICY IF EXISTS "Hide reel comments across a block" ON public.reel_comments;
CREATE POLICY "Hide reel comments across a block" ON public.reel_comments
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.is_blocked_with(user_id));
DROP POLICY IF EXISTS "No reel comments across a block" ON public.reel_comments;
CREATE POLICY "No reel comments across a block" ON public.reel_comments
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_blocked_with((SELECT r.user_id FROM public.reels r WHERE r.id = reel_comments.reel_id)));

-- 2. Editing your own reel comment (there was no rule for it, so edits never saved).
DROP POLICY IF EXISTS "Users can update their own reel comments" ON public.reel_comments;
CREATE POLICY "Users can update their own reel comments" ON public.reel_comments
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 3. "Edited" on comments whose words changed after they went up.
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE public.reel_comments ADD COLUMN IF NOT EXISTS edited_at timestamptz;
CREATE OR REPLACE FUNCTION private.mark_comment_edited()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.content IS DISTINCT FROM OLD.content THEN
    NEW.edited_at := now();
  ELSE
    NEW.edited_at := OLD.edited_at;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mark_comment_edited ON public.comments;
CREATE TRIGGER mark_comment_edited BEFORE UPDATE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION private.mark_comment_edited();
DROP TRIGGER IF EXISTS mark_comment_edited ON public.reel_comments;
CREATE TRIGGER mark_comment_edited BEFORE UPDATE ON public.reel_comments
  FOR EACH ROW EXECUTE FUNCTION private.mark_comment_edited();

-- 4. Likes and faces on reel comments.
CREATE TABLE IF NOT EXISTS public.reel_comment_likes (
  comment_id uuid NOT NULL REFERENCES public.reel_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction_type text NOT NULL DEFAULT 'like',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
ALTER TABLE public.reel_comment_likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Reel comment likes are public" ON public.reel_comment_likes;
CREATE POLICY "Reel comment likes are public" ON public.reel_comment_likes FOR SELECT USING (true);
DROP POLICY IF EXISTS "People like reel comments as themselves" ON public.reel_comment_likes;
CREATE POLICY "People like reel comments as themselves" ON public.reel_comment_likes
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "People change their own reel comment reactions" ON public.reel_comment_likes;
CREATE POLICY "People change their own reel comment reactions" ON public.reel_comment_likes
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "People remove their own reel comment likes" ON public.reel_comment_likes;
CREATE POLICY "People remove their own reel comment likes" ON public.reel_comment_likes
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- 5. Like alerts on comments (posts and reels), only for people who want like alerts.
CREATE OR REPLACE FUNCTION public.notify_comment_like()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  author uuid;
  target uuid;
  liker_name text;
  wants boolean;
  reel boolean := TG_TABLE_NAME = 'reel_comment_likes';
BEGIN
  IF reel THEN
    SELECT c.user_id, c.reel_id INTO author, target FROM reel_comments c WHERE c.id = NEW.comment_id;
  ELSE
    SELECT c.user_id, c.post_id INTO author, target FROM comments c WHERE c.id = NEW.comment_id;
  END IF;
  IF author IS NULL OR author = NEW.user_id THEN RETURN NEW; END IF;
  SELECT coalesce(np.likes, true) INTO wants FROM notification_preferences np WHERE np.user_id = author;
  IF NOT coalesce(wants, true) THEN RETURN NEW; END IF;
  SELECT full_name INTO liker_name FROM profiles WHERE id = NEW.user_id;
  INSERT INTO notifications (user_id, type, content, related_id, actor_id)
  VALUES (
    author,
    CASE WHEN reel THEN 'reel_like' ELSE 'like' END,
    COALESCE(liker_name, 'Someone') ||
      CASE WHEN COALESCE(NEW.reaction_type, 'like') = 'like' THEN ' liked your comment' ELSE ' reacted to your comment' END,
    target,
    NEW.user_id
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- A notification problem never stops the reaction.
END;
$$;
DROP TRIGGER IF EXISTS on_reel_comment_like_created ON public.reel_comment_likes;
CREATE TRIGGER on_reel_comment_like_created AFTER INSERT ON public.reel_comment_likes
  FOR EACH ROW EXECUTE FUNCTION public.notify_comment_like();

-- 6. Mentions in reel comments alert the people mentioned (not the reel's owner or the person
--    replied to, who already get an alert for the comment).
CREATE OR REPLACE FUNCTION private.notify_reel_comment_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  mentioned uuid;
  author_name text;
  owner uuid;
  parent_author uuid;
BEGIN
  IF NEW.content IS NULL OR position('@[' in NEW.content) = 0 THEN RETURN NEW; END IF;
  SELECT COALESCE(full_name, 'Someone') INTO author_name FROM profiles WHERE id = NEW.user_id;
  SELECT user_id INTO owner FROM reels WHERE id = NEW.reel_id;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT user_id INTO parent_author FROM reel_comments WHERE id = NEW.parent_id;
  END IF;
  FOR mentioned IN
    SELECT DISTINCT (m[1])::uuid
    FROM regexp_matches(NEW.content, '@\[[^\]\n]{1,80}\]\(([0-9a-fA-F-]{36})\)', 'g') AS m
    LIMIT 10
  LOOP
    CONTINUE WHEN mentioned = NEW.user_id;
    CONTINUE WHEN mentioned IS NOT DISTINCT FROM owner OR mentioned IS NOT DISTINCT FROM parent_author;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM profiles WHERE id = mentioned);
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM blocks
      WHERE (blocker_id = mentioned AND blocked_id = NEW.user_id) OR (blocker_id = NEW.user_id AND blocked_id = mentioned)
    );
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    VALUES (mentioned, 'reel_comment', author_name || ' mentioned you in a comment', NEW.reel_id, NEW.user_id);
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notify_mentions_on_reel_comment ON public.reel_comments;
CREATE TRIGGER notify_mentions_on_reel_comment AFTER INSERT ON public.reel_comments
  FOR EACH ROW EXECUTE FUNCTION private.notify_reel_comment_mentions();

-- 7. How many times a reel was shared (to chats or to other apps).
CREATE TABLE IF NOT EXISTS public.reel_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reel_id uuid NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  via text NOT NULL DEFAULT 'chat' CHECK (via IN ('chat', 'story', 'apps')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reel_shares_reel_idx ON public.reel_shares (reel_id);
ALTER TABLE public.reel_shares ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Reel share counts are public" ON public.reel_shares;
CREATE POLICY "Reel share counts are public" ON public.reel_shares FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "You record your own reel shares" ON public.reel_shares;
CREATE POLICY "You record your own reel shares" ON public.reel_shares FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- 8. Alerts about comments open the comments, at the person's comment.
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
  -- A comment, a reply, a mention in a comment or a like on a comment.
  about_comment BOOLEAN := NEW.type IN ('comment', 'reply', 'reel_comment')
    OR (NEW.type IN ('like', 'reel_like') AND NEW.content LIKE '%your comment')
    OR (NEW.type = 'mention' AND NEW.content LIKE '%in a comment');
  at_comment TEXT := CASE WHEN about_comment THEN coalesce(NEW.actor_id::text, '1') END;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share', 'mention', 'reply', 'tag') AND NEW.related_id IS NOT NULL
      THEN '/post/' || NEW.related_id || coalesce('?comments=' || at_comment, '')
    WHEN NEW.type IN ('reel_like', 'reel_comment') AND NEW.related_id IS NOT NULL
      THEN '/reels?reel=' || NEW.related_id || coalesce('&comments=' || at_comment, '')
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

-- 9. Link previews: when a link to a public post, a reel or a Watch video is sent in WhatsApp or
--    another app, that app is shown the author, the first words and the picture, not just
--    "Ember". Only public posts (never friends-only or expired ones), reels and Watch videos.
CREATE OR REPLACE FUNCTION public.share_preview(_kind text, _id uuid)
RETURNS TABLE (title text, description text, image text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT * FROM (
    SELECT coalesce(pr.full_name, 'Someone') || ' on Ember' AS title,
           left(regexp_replace(regexp_replace(coalesce(p.content, ''), '@\[([^\]]+)\]\([0-9a-fA-F-]{36}\)', '@\1', 'g'), '\s+', ' ', 'g'), 200) AS description,
           coalesce(p.image_urls[1], p.image_url) AS image
    FROM posts p LEFT JOIN profiles pr ON pr.id = p.user_id
    WHERE _kind = 'post' AND p.id = _id AND coalesce(p.audience, 'public') = 'public'
      AND (p.expires_at IS NULL OR p.expires_at > now())
    UNION ALL
    SELECT coalesce(pr.full_name, 'Someone') || '''s reel on Ember', left(coalesce(r.caption, ''), 200), r.thumbnail_url
    FROM reels r LEFT JOIN profiles pr ON pr.id = r.user_id
    WHERE _kind = 'reel' AND r.id = _id
    UNION ALL
    SELECT coalesce(w.title, 'A video on Ember'), left(coalesce(w.description, ''), 200), w.thumbnail_url
    FROM watch_videos w
    WHERE _kind = 'watch' AND w.id = _id
  ) found
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.share_preview(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.share_preview(text, uuid) TO anon, authenticated;

-- What's there now, to check: should list mark_comment_edited (twice),
-- notify_mentions_on_reel_comment, on_reel_comment_like_created, reel_comment_likes, reel_shares
-- and share_preview.
SELECT tgname AS name FROM pg_trigger
WHERE tgname IN ('mark_comment_edited', 'notify_mentions_on_reel_comment', 'on_reel_comment_like_created')
UNION ALL
SELECT relname FROM pg_class WHERE relname IN ('reel_comment_likes', 'reel_shares') AND relkind = 'r'
UNION ALL
SELECT proname FROM pg_proc WHERE proname = 'share_preview'
ORDER BY 1;

NOTIFY pgrst, 'reload schema';

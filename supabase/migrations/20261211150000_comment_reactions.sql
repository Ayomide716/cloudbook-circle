-- Reactions on comments, as on posts: a comment like can now be any of the six faces
-- (like, love, haha, wow, sad, angry). Existing likes stay likes. Safe to run more than once.
ALTER TABLE public.comment_likes
  ADD COLUMN IF NOT EXISTS reaction_type TEXT NOT NULL DEFAULT 'like';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'comment_likes_reaction_type_check') THEN
    ALTER TABLE public.comment_likes
      ADD CONSTRAINT comment_likes_reaction_type_check
      CHECK (reaction_type IN ('like', 'love', 'haha', 'wow', 'sad', 'angry'));
  END IF;
END $$;

-- Changing your reaction (Like to Love) updates your own row.
DROP POLICY IF EXISTS "People change their own comment reactions" ON public.comment_likes;
CREATE POLICY "People change their own comment reactions"
  ON public.comment_likes FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- The author's notification says "liked" for a like and "reacted to" for the others.
CREATE OR REPLACE FUNCTION public.notify_comment_like()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  author uuid;
  post uuid;
  liker_name text;
BEGIN
  SELECT c.user_id, c.post_id INTO author, post FROM comments c WHERE c.id = NEW.comment_id;
  IF author IS NULL OR author = NEW.user_id THEN RETURN NEW; END IF;
  SELECT full_name INTO liker_name FROM profiles WHERE id = NEW.user_id;
  INSERT INTO notifications (user_id, type, content, related_id, actor_id)
  VALUES (
    author,
    'like',
    COALESCE(liker_name, 'Someone') ||
      CASE WHEN COALESCE(NEW.reaction_type, 'like') = 'like' THEN ' liked your comment' ELSE ' reacted to your comment' END,
    post,
    NEW.user_id
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- A notification problem never stops the reaction.
END;
$$;

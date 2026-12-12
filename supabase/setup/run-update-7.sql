-- Ember update 7: everything to run in Supabase's SQL editor. Safe to run more than once.

-- Update 7: mute one chat, and group posting rules. Safe to run more than once.

-- ─── Chats: mute one person's messages for 8 hours, a week, or always ───────────────────────
CREATE TABLE IF NOT EXISTS public.chat_mutes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  other_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, other_id)
);
ALTER TABLE public.chat_mutes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "You manage your own chat mutes" ON public.chat_mutes;
CREATE POLICY "You manage your own chat mutes" ON public.chat_mutes
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- A message's push, skipped while the person it's for has muted that chat.
CREATE OR REPLACE FUNCTION private.push_on_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sender_name TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.chat_mutes
    WHERE user_id = NEW.receiver_id AND other_id = NEW.sender_id AND (until IS NULL OR until > now())
  ) THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(full_name, 'Someone') INTO sender_name FROM public.profiles WHERE id = NEW.sender_id;
  PERFORM private.queue_push(
    NEW.receiver_id, 'message', sender_name,
    private.message_preview(NEW.content, NEW.image_url),
    '/messages?user=' || NEW.sender_id, 'dm-' || NEW.sender_id
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- ─── Groups: only members post; admins choose who can post and whether posts wait ──────────
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS who_can_post text NOT NULL DEFAULT 'members';
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS approve_posts boolean NOT NULL DEFAULT false;
DO $$
BEGIN
  ALTER TABLE public.groups ADD CONSTRAINT groups_who_can_post_check CHECK (who_can_post IN ('members', 'admins'));
EXCEPTION WHEN duplicate_object THEN NULL;
END;
$$;

ALTER TABLE public.group_posts ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'live';
DO $$
BEGIN
  ALTER TABLE public.group_posts ADD CONSTRAINT group_posts_status_check CHECK (status IN ('live', 'pending'));
EXCEPTION WHEN duplicate_object THEN NULL;
END;
$$;

-- A new post waits for an admin when the group asks for that (admins' and moderators' own posts don't).
CREATE OR REPLACE FUNCTION private.group_post_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.status := CASE
    WHEN EXISTS (SELECT 1 FROM public.groups g WHERE g.id = NEW.group_id AND g.approve_posts)
      AND NOT public.is_group_moderator(NEW.user_id, NEW.group_id) THEN 'pending'
    ELSE 'live'
  END;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS group_post_status ON public.group_posts;
CREATE TRIGGER group_post_status BEFORE INSERT ON public.group_posts
  FOR EACH ROW EXECUTE FUNCTION private.group_post_status();

-- Posting: a member, not muted, and an admin or moderator when the group says admins only.
DROP POLICY IF EXISTS "Group members can create posts" ON public.group_posts;
CREATE POLICY "Group members can create posts"
ON public.group_posts
FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND public.is_group_member(auth.uid(), group_id)
  AND NOT EXISTS (
    SELECT 1 FROM public.group_members m
    WHERE m.group_id = group_posts.group_id AND m.user_id = auth.uid() AND m.muted_until > now()
  )
  AND (
    public.is_group_moderator(auth.uid(), group_id)
    OR EXISTS (SELECT 1 FROM public.groups g WHERE g.id = group_posts.group_id AND g.who_can_post = 'members')
  )
);
-- The same rule as a must-pass check, so no older, looser policy can let a non-member post.
DROP POLICY IF EXISTS "Only members post in a group" ON public.group_posts;
CREATE POLICY "Only members post in a group"
ON public.group_posts
AS RESTRICTIVE
FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND public.is_group_member(auth.uid(), group_id)
  AND (
    public.is_group_moderator(auth.uid(), group_id)
    OR EXISTS (SELECT 1 FROM public.groups g WHERE g.id = group_posts.group_id AND g.who_can_post = 'members')
  )
);

-- Reading: members, and anyone in a public group (as on Facebook). A waiting post shows only
-- to its author and the group's admins and moderators.
DROP POLICY IF EXISTS "Group posts are viewable by group members" ON public.group_posts;
DROP POLICY IF EXISTS "Group posts: members, or anyone in a public group" ON public.group_posts;
CREATE POLICY "Group posts: members, or anyone in a public group"
ON public.group_posts
FOR SELECT
TO authenticated
USING (
  public.is_group_member(auth.uid(), group_id)
  OR EXISTS (SELECT 1 FROM public.groups g WHERE g.id = group_posts.group_id AND NOT g.is_private)
);
DROP POLICY IF EXISTS "Waiting group posts stay with the author and admins" ON public.group_posts;
CREATE POLICY "Waiting group posts stay with the author and admins"
ON public.group_posts
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (status = 'live' OR user_id = auth.uid() OR public.is_group_moderator(auth.uid(), group_id));

CREATE OR REPLACE FUNCTION public.set_group_posting(_group uuid, _who text, _approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_group_admin(auth.uid(), _group) THEN
    RAISE EXCEPTION 'Only group admins can change who can post' USING ERRCODE = '42501';
  END IF;
  IF _who NOT IN ('members', 'admins') THEN
    RAISE EXCEPTION 'Choose members or admins' USING ERRCODE = '22023';
  END IF;
  UPDATE groups SET who_can_post = _who, approve_posts = _approve WHERE id = _group;
  -- Turning approval off lets everything that was waiting through.
  IF NOT _approve THEN
    UPDATE group_posts SET status = 'live' WHERE group_id = _group AND status = 'pending';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_posting(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_group_posting(uuid, text, boolean) TO authenticated;

-- Approve a waiting post (it goes live) or decline it (it's removed).
CREATE OR REPLACE FUNCTION public.review_group_post(_post uuid, _approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  gid uuid;
BEGIN
  SELECT group_id INTO gid FROM group_posts WHERE id = _post;
  IF gid IS NULL THEN RAISE EXCEPTION 'That post no longer exists' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.is_group_moderator(auth.uid(), gid) THEN
    RAISE EXCEPTION 'Only admins and moderators can review posts' USING ERRCODE = '42501';
  END IF;
  IF _approve THEN
    UPDATE group_posts SET status = 'live', created_at = now() WHERE id = _post;
  ELSE
    DELETE FROM group_posts WHERE id = _post;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.review_group_post(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_group_post(uuid, boolean) TO authenticated;

-- Make the API see the new table and columns straight away.
NOTIFY pgrst, 'reload schema';

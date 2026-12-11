-- Groups, part 3: moderators, a group that always keeps an admin, and dots for new posts.
--
-- Moderators help run a group without owning it: they approve requests to join, mute
-- members, pin and delete posts, and remove ordinary members. Only admins change roles and
-- settings. A group's last admin can't leave while others are still in it; if the last admin
-- goes some other way (their account is deleted, say), the longest-standing moderator, or
-- else member, becomes admin. Each member's posts_seen_at drives the "new posts" dot on the
-- Groups page.

ALTER TABLE public.group_members ADD COLUMN IF NOT EXISTS posts_seen_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.is_group_moderator(_user_id uuid, _group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = _group_id AND user_id = _user_id AND role IN ('admin', 'moderator')
  )
$$;
REVOKE ALL ON FUNCTION public.is_group_moderator(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_moderator(uuid, uuid) TO authenticated;

-- Roles: admin, moderator or member. Only admins change them; only the creator takes away
-- another admin's role, and the creator always stays admin.
CREATE OR REPLACE FUNCTION public.set_group_member_role(_group uuid, _user uuid, _role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  creator uuid;
  target_role text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF _role NOT IN ('admin', 'moderator', 'member') THEN RAISE EXCEPTION 'Unknown role' USING ERRCODE = '22023'; END IF;
  SELECT created_by INTO creator FROM groups WHERE id = _group;
  IF NOT public.is_group_admin(me, _group) THEN
    RAISE EXCEPTION 'Only admins can change roles' USING ERRCODE = '42501';
  END IF;
  SELECT role INTO target_role FROM group_members WHERE group_id = _group AND user_id = _user;
  IF target_role IS NULL THEN RAISE EXCEPTION 'They''re not in this group' USING ERRCODE = 'P0002'; END IF;
  IF _user = creator AND _role <> 'admin' THEN
    RAISE EXCEPTION 'The group''s creator stays an admin' USING ERRCODE = '42501';
  END IF;
  IF target_role = 'admin' AND _role <> 'admin' AND me IS DISTINCT FROM creator THEN
    RAISE EXCEPTION 'Only the group''s creator can remove an admin' USING ERRCODE = '42501';
  END IF;
  UPDATE group_members SET role = _role WHERE group_id = _group AND user_id = _user;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_member_role(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_group_member_role(uuid, uuid, text) TO authenticated;

-- Removing people: admins remove anyone but the creator (only the creator removes admins);
-- moderators remove ordinary members.
CREATE OR REPLACE FUNCTION public.remove_group_member(_group uuid, _user uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  creator uuid;
  target_role text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT created_by INTO creator FROM groups WHERE id = _group;
  IF NOT public.is_group_moderator(me, _group) THEN
    RAISE EXCEPTION 'Only admins and moderators can remove people' USING ERRCODE = '42501';
  END IF;
  IF _user = creator THEN RAISE EXCEPTION 'The group''s creator can''t be removed' USING ERRCODE = '42501'; END IF;
  SELECT role INTO target_role FROM group_members WHERE group_id = _group AND user_id = _user;
  IF target_role = 'admin' AND me IS DISTINCT FROM creator THEN
    RAISE EXCEPTION 'Only the group''s creator can remove an admin' USING ERRCODE = '42501';
  END IF;
  IF target_role = 'moderator' AND NOT public.is_group_admin(me, _group) THEN
    RAISE EXCEPTION 'Only admins can remove a moderator' USING ERRCODE = '42501';
  END IF;
  DELETE FROM group_members WHERE group_id = _group AND user_id = _user;
END;
$$;
REVOKE ALL ON FUNCTION public.remove_group_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_group_member(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_group_request(_request uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  req record;
  group_name text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO req FROM group_join_requests WHERE id = _request;
  IF NOT FOUND THEN RAISE EXCEPTION 'That request no longer exists' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.is_group_moderator(auth.uid(), req.group_id) THEN
    RAISE EXCEPTION 'Only admins and moderators can approve requests' USING ERRCODE = '42501';
  END IF;
  INSERT INTO group_members (group_id, user_id, role) VALUES (req.group_id, req.user_id, 'member')
  ON CONFLICT (group_id, user_id) DO NOTHING;
  DELETE FROM group_join_requests WHERE id = _request;
  SELECT name INTO group_name FROM groups WHERE id = req.group_id;
  INSERT INTO notifications (user_id, type, content, related_id, actor_id)
  VALUES (req.user_id, 'group_added', 'You can now see ' || COALESCE(group_name, 'the group') || ': your request to join was approved', req.group_id, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.approve_group_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_group_request(uuid) TO authenticated;

DROP POLICY IF EXISTS "See your own requests, or a group's as its admin" ON public.group_join_requests;
CREATE POLICY "See your own requests, or a group's as its admin" ON public.group_join_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_group_moderator(auth.uid(), group_id));

DROP POLICY IF EXISTS "Cancel your request, or decline one as admin" ON public.group_join_requests;
CREATE POLICY "Cancel your request, or decline one as admin" ON public.group_join_requests
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_group_moderator(auth.uid(), group_id));

CREATE OR REPLACE FUNCTION public.set_group_post_pinned(_post uuid, _pinned boolean)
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
    RAISE EXCEPTION 'Only admins and moderators can pin posts' USING ERRCODE = '42501';
  END IF;
  UPDATE group_posts SET pinned_at = CASE WHEN _pinned THEN now() ELSE NULL END WHERE id = _post;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_post_pinned(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_group_post_pinned(uuid, boolean) TO authenticated;

-- Moderators mute ordinary members; admins and moderators can't be muted.
CREATE OR REPLACE FUNCTION public.mute_group_member(_group uuid, _user uuid, _until timestamptz)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  creator uuid;
BEGIN
  IF NOT public.is_group_moderator(auth.uid(), _group) THEN
    RAISE EXCEPTION 'Only admins and moderators can mute people' USING ERRCODE = '42501';
  END IF;
  SELECT created_by INTO creator FROM groups WHERE id = _group;
  IF _user = creator OR public.is_group_moderator(_user, _group) THEN
    RAISE EXCEPTION 'Admins and moderators can''t be muted' USING ERRCODE = '42501';
  END IF;
  UPDATE group_members SET muted_until = _until WHERE group_id = _group AND user_id = _user;
END;
$$;
REVOKE ALL ON FUNCTION public.mute_group_member(uuid, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mute_group_member(uuid, uuid, timestamptz) TO authenticated;

DROP POLICY IF EXISTS "Authors and admins delete group posts" ON public.group_posts;
CREATE POLICY "Authors and admins delete group posts"
ON public.group_posts
FOR DELETE
TO authenticated
USING (auth.uid() = user_id OR public.is_group_moderator(auth.uid(), group_id));

-- A group always keeps an admin. Leaving as the last admin, with others still in the group,
-- is refused; any other way the last admin goes (removed with their account, say), the
-- longest-standing moderator, or else member, takes over.
CREATE OR REPLACE FUNCTION public.group_keep_an_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  heir uuid;
BEGIN
  IF OLD.role <> 'admin' THEN RETURN OLD; END IF;
  -- The whole group is being deleted: nothing to keep.
  IF NOT EXISTS (SELECT 1 FROM groups WHERE id = OLD.group_id) THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM group_members WHERE group_id = OLD.group_id AND role = 'admin' AND id <> OLD.id) THEN
    RETURN OLD;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = OLD.group_id AND id <> OLD.id) THEN
    RETURN OLD; -- the last person out
  END IF;
  IF TG_WHEN = 'BEFORE' THEN
    IF auth.uid() = OLD.user_id THEN
      RAISE EXCEPTION 'Make someone else an admin before you leave' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  -- AFTER: the last admin went some other way. Hand the group on.
  SELECT user_id INTO heir FROM group_members
  WHERE group_id = OLD.group_id
  ORDER BY (role = 'moderator') DESC, joined_at
  LIMIT 1;
  IF heir IS NOT NULL THEN
    UPDATE group_members SET role = 'admin' WHERE group_id = OLD.group_id AND user_id = heir;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS group_members_keep_admin_before ON public.group_members;
CREATE TRIGGER group_members_keep_admin_before
  BEFORE DELETE ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION public.group_keep_an_admin();
DROP TRIGGER IF EXISTS group_members_keep_admin_after ON public.group_members;
CREATE TRIGGER group_members_keep_admin_after
  AFTER DELETE ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION public.group_keep_an_admin();

-- New posts since you last opened each of your groups (posts by others only).
CREATE OR REPLACE FUNCTION public.my_group_new_posts()
RETURNS TABLE (group_id uuid, new_posts integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT gm.group_id, COUNT(gp.id)::integer
  FROM group_members gm
  JOIN group_posts gp ON gp.group_id = gm.group_id AND gp.created_at > gm.posts_seen_at AND gp.user_id <> gm.user_id
  WHERE gm.user_id = auth.uid()
  GROUP BY gm.group_id;
$$;
REVOKE ALL ON FUNCTION public.my_group_new_posts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_group_new_posts() TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_group_posts_seen(_group uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE group_members SET posts_seen_at = now() WHERE group_id = _group AND user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.mark_group_posts_seen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_group_posts_seen(uuid) TO authenticated;

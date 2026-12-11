-- The last person in a group can't leave it empty and unmanaged any more: leaving is
-- refused, and they can delete the group instead (even if someone else created it).

CREATE OR REPLACE FUNCTION public.group_keep_an_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  heir uuid;
BEGIN
  -- The whole group is being deleted: nothing to keep.
  IF NOT EXISTS (SELECT 1 FROM groups WHERE id = OLD.group_id) THEN RETURN OLD; END IF;
  IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = OLD.group_id AND id <> OLD.id) THEN
    -- The last person out would leave an empty group nobody can manage.
    IF TG_WHEN = 'BEFORE' AND auth.uid() = OLD.user_id THEN
      RAISE EXCEPTION 'You''re the last one here. Delete the group instead.' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.role <> 'admin' THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM group_members WHERE group_id = OLD.group_id AND role = 'admin' AND id <> OLD.id) THEN
    RETURN OLD;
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

-- Deletes a group when you're its only member, whoever created it.
CREATE OR REPLACE FUNCTION public.delete_group_as_last_member(_group uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = _group AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'You''re not in this group' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM group_members WHERE group_id = _group AND user_id <> auth.uid()) THEN
    RAISE EXCEPTION 'Other people are still in this group' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM groups WHERE id = _group;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_group_as_last_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_group_as_last_member(uuid) TO authenticated;

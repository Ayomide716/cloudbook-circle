-- Friends list privacy (update 12): each person chooses who can open their full friends list
-- from their profile: Everyone, Friends (the default) or Only me. Your friend count and the
-- friends you share with someone still show to everyone, as before.
-- Run once in the Supabase SQL editor. Safe to run more than once.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS friends_visibility text NOT NULL DEFAULT 'friends';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_friends_visibility_check') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_friends_visibility_check
      CHECK (friends_visibility IN ('everyone', 'friends', 'only_me'));
  END IF;
END $$;

-- Someone's friends, if their setting lets you see them. Returns whether you may, their setting,
-- and (only then) the people, in name order. People you've blocked, or who blocked you, are left
-- out, and nobody sees the list of someone across a block.
CREATE OR REPLACE FUNCTION public.friends_list(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  vis text;
  allowed boolean;
  people jsonb;
BEGIN
  IF me IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'visibility', NULL, 'people', '[]'::jsonb);
  END IF;
  SELECT p.friends_visibility INTO vis FROM profiles p WHERE p.id = _user_id;
  IF vis IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'visibility', NULL, 'people', '[]'::jsonb);
  END IF;

  allowed := me = _user_id
    OR (
      NOT public.is_blocked_with(_user_id)
      AND (
        vis = 'everyone'
        OR (vis = 'friends' AND EXISTS (
          SELECT 1 FROM friendships f
          WHERE f.status = 'accepted'
            AND ((f.user_id = me AND f.friend_id = _user_id) OR (f.user_id = _user_id AND f.friend_id = me))
        ))
      )
    );

  IF NOT allowed THEN
    RETURN jsonb_build_object('allowed', false, 'visibility', vis, 'people', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url)
                            ORDER BY p.full_name NULLS LAST), '[]'::jsonb)
    INTO people
  FROM friendships f
  JOIN profiles p ON p.id = CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END
  WHERE f.status = 'accepted'
    AND (f.user_id = _user_id OR f.friend_id = _user_id)
    AND (p.id = me OR NOT public.is_blocked_with(p.id));

  RETURN jsonb_build_object('allowed', true, 'visibility', vis, 'people', people);
END;
$$;

REVOKE ALL ON FUNCTION public.friends_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.friends_list(uuid) TO authenticated;

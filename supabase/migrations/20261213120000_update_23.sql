-- Update 23: the chat list.
--  - Every conversation shows in Chats, however long ago it was (the app used to look only at
--    your last 1,000 messages), with the right unread count.
--  - "Delete chat" (hold a chat in the list) clears a conversation from your side only.
-- Run once in the Supabase SQL editor (the Cloudbook project). Safe to run more than once.

-- 1. Your conversations: the other person, the newest message you haven't deleted, and how many
--    of theirs you haven't read. Runs as you, so it only sees your own messages.
CREATE OR REPLACE FUNCTION public.my_conversations()
RETURNS TABLE (other_id uuid, last_id uuid, unread integer)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  WITH mine AS (
    SELECT m.id, m.created_at, m.read,
           CASE WHEN m.sender_id = auth.uid() THEN m.receiver_id ELSE m.sender_id END AS other,
           (m.receiver_id = auth.uid() AND m.sender_id <> auth.uid()) AS incoming
    FROM messages m
    WHERE (m.sender_id = auth.uid() OR m.receiver_id = auth.uid())
      AND NOT EXISTS (SELECT 1 FROM hidden_messages h WHERE h.user_id = auth.uid() AND h.message_id = m.id)
  ),
  latest AS (
    SELECT DISTINCT ON (other) other, id FROM mine ORDER BY other, created_at DESC
  ),
  counts AS (
    SELECT other, count(*)::integer AS n FROM mine WHERE incoming AND NOT read GROUP BY other
  )
  SELECT l.other, l.id, coalesce(c.n, 0) FROM latest l LEFT JOIN counts c ON c.other = l.other;
$$;
REVOKE ALL ON FUNCTION public.my_conversations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_conversations() TO authenticated;

-- 2. Delete a chat for yourself: every message in it is hidden from you (as "Delete for me" does
--    for one message), and theirs to you count as read. The other person keeps the chat.
CREATE OR REPLACE FUNCTION public.hide_chat(_other uuid)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL THEN RETURN 0; END IF;
  UPDATE messages SET read = true WHERE sender_id = _other AND receiver_id = auth.uid() AND NOT read;
  INSERT INTO hidden_messages (user_id, message_id)
  SELECT auth.uid(), m.id FROM messages m
  WHERE (m.sender_id = auth.uid() AND m.receiver_id = _other) OR (m.sender_id = _other AND m.receiver_id = auth.uid())
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.hide_chat(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hide_chat(uuid) TO authenticated;

-- What's there now, to check: should list hide_chat and my_conversations.
SELECT proname AS name FROM pg_proc WHERE proname IN ('my_conversations', 'hide_chat') ORDER BY 1;

NOTIFY pgrst, 'reload schema';

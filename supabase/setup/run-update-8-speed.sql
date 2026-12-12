-- Run once in Supabase (SQL Editor). Same as migration 20261212100000_speed_indexes.sql.
-- Update 8: indexes for the questions the apps ask most, so they're answered from an index
-- instead of reading whole tables. Each is safe to run more than once and changes no data.

-- Opening a chat: the newest messages between two people.
CREATE INDEX IF NOT EXISTS messages_pair_time_idx ON public.messages (sender_id, receiver_id, created_at DESC);
-- Unread counts on the chat list.
CREATE INDEX IF NOT EXISTS messages_unread_idx ON public.messages (receiver_id, sender_id) WHERE read = false;

-- Comments under a post or a reel.
CREATE INDEX IF NOT EXISTS comments_post_time_idx ON public.comments (post_id, created_at);
CREATE INDEX IF NOT EXISTS reel_comments_reel_time_idx ON public.reel_comments (reel_id, created_at);

-- Someone's posts, reels and stories (profiles, the stories row, your own reels).
CREATE INDEX IF NOT EXISTS posts_user_time_idx ON public.posts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reels_user_time_idx ON public.reels (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reels_time_idx ON public.reels (created_at DESC);
CREATE INDEX IF NOT EXISTS stories_user_time_idx ON public.stories (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stories_expires_idx ON public.stories (expires_at);
CREATE INDEX IF NOT EXISTS watch_videos_time_idx ON public.watch_videos (created_at DESC);

-- Friends: friendships are looked up from both sides.
CREATE INDEX IF NOT EXISTS friendships_friend_idx ON public.friendships (friend_id, status);

-- Your notifications, newest first.
CREATE INDEX IF NOT EXISTS notifications_user_time_idx ON public.notifications (user_id, created_at DESC);

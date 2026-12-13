-- CloudBook: the whole database in one file, for a brand-new Supabase project.
--
-- How to use:
--   1. Create a new project at supabase.com.
--   2. Open SQL Editor → New query, paste this whole file, and press Run.
--      It creates every table, rule, function, storage bucket and trigger the app needs.
--   3. Run it once, on an empty project. (It is the 52 files in supabase/migrations, in order.)
--
-- Generated from supabase/migrations by scripts/build-setup-sql.sh; don't edit by hand.


-- ════════════════════════════════════════════════════════════════════════════
-- 20251003163647_6a28d79a-b92d-4e4f-aa6b-d065c2649d90.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create profiles table
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  avatar_url TEXT,
  bio TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS on profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Profiles are viewable by everyone"
  ON public.profiles FOR SELECT
  USING (true);

CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id);

CREATE POLICY "Users can insert their own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

-- Create posts table
CREATE TABLE public.posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  image_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS on posts
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;

-- Posts policies
CREATE POLICY "Posts are viewable by everyone"
  ON public.posts FOR SELECT
  USING (true);

CREATE POLICY "Users can create their own posts"
  ON public.posts FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own posts"
  ON public.posts FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own posts"
  ON public.posts FOR DELETE
  USING (auth.uid() = user_id);

-- Create comments table
CREATE TABLE public.comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS on comments
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

-- Comments policies
CREATE POLICY "Comments are viewable by everyone"
  ON public.comments FOR SELECT
  USING (true);

CREATE POLICY "Users can create their own comments"
  ON public.comments FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own comments"
  ON public.comments FOR DELETE
  USING (auth.uid() = user_id);

-- Create likes table
CREATE TABLE public.likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(post_id, user_id)
);

-- Enable RLS on likes
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;

-- Likes policies
CREATE POLICY "Likes are viewable by everyone"
  ON public.likes FOR SELECT
  USING (true);

CREATE POLICY "Users can create their own likes"
  ON public.likes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own likes"
  ON public.likes FOR DELETE
  USING (auth.uid() = user_id);

-- Create function to handle new user profile creation
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (
    new.id,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'avatar_url'
  );
  RETURN new;
END;
$$;

-- Create trigger for new user signup
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Enable realtime for posts, comments, and likes
ALTER PUBLICATION supabase_realtime ADD TABLE public.posts;
ALTER PUBLICATION supabase_realtime ADD TABLE public.comments;
ALTER PUBLICATION supabase_realtime ADD TABLE public.likes;

-- ════════════════════════════════════════════════════════════════════════════
-- 20251003164237_f66fe32f-362d-47af-a0c1-a29b66f06b0e.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create storage buckets for images
INSERT INTO storage.buckets (id, name, public) 
VALUES 
  ('avatars', 'avatars', true),
  ('post-images', 'post-images', true)
ON CONFLICT (id) DO NOTHING;

-- Storage policies for avatars
CREATE POLICY "Avatar images are publicly accessible"
ON storage.objects FOR SELECT
USING (bucket_id = 'avatars');

CREATE POLICY "Users can upload their own avatar"
ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'avatars' 
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Users can update their own avatar"
ON storage.objects FOR UPDATE
USING (
  bucket_id = 'avatars' 
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Users can delete their own avatar"
ON storage.objects FOR DELETE
USING (
  bucket_id = 'avatars' 
  AND auth.uid()::text = (storage.foldername(name))[1]
);

-- Storage policies for post images
CREATE POLICY "Post images are publicly accessible"
ON storage.objects FOR SELECT
USING (bucket_id = 'post-images');

CREATE POLICY "Users can upload post images"
ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'post-images' 
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Users can delete their own post images"
ON storage.objects FOR DELETE
USING (
  bucket_id = 'post-images' 
  AND auth.uid()::text = (storage.foldername(name))[1]
);

-- Create friendships table
CREATE TABLE public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  friend_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(user_id, friend_id)
);

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own friendships"
ON public.friendships FOR SELECT
USING (auth.uid() = user_id OR auth.uid() = friend_id);

CREATE POLICY "Users can create friend requests"
ON public.friendships FOR INSERT
WITH CHECK (auth.uid() = user_id AND status = 'pending');

CREATE POLICY "Users can update friendships they're part of"
ON public.friendships FOR UPDATE
USING (auth.uid() = user_id OR auth.uid() = friend_id);

CREATE POLICY "Users can delete their own friendships"
ON public.friendships FOR DELETE
USING (auth.uid() = user_id OR auth.uid() = friend_id);

-- Create messages table
CREATE TABLE public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  read BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own messages"
ON public.messages FOR SELECT
USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

CREATE POLICY "Users can send messages"
ON public.messages FOR INSERT
WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Users can update messages they received"
ON public.messages FOR UPDATE
USING (auth.uid() = receiver_id);

-- Create notifications table
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('like', 'comment', 'friend_request', 'friend_accepted', 'message')),
  content TEXT NOT NULL,
  related_id UUID,
  read BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own notifications"
ON public.notifications FOR SELECT
USING (auth.uid() = user_id);

CREATE POLICY "Users can update their own notifications"
ON public.notifications FOR UPDATE
USING (auth.uid() = user_id);

CREATE POLICY "System can create notifications"
ON public.notifications FOR INSERT
WITH CHECK (true);

-- Create reactions table for emoji reactions
CREATE TABLE public.reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('like', 'love', 'haha', 'wow', 'sad', 'angry')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(post_id, user_id)
);

ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Reactions are viewable by everyone"
ON public.reactions FOR SELECT
USING (true);

CREATE POLICY "Users can create their own reactions"
ON public.reactions FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own reactions"
ON public.reactions FOR UPDATE
USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own reactions"
ON public.reactions FOR DELETE
USING (auth.uid() = user_id);

-- Enable realtime for new tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.friendships;
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.reactions;

-- Create function to create notifications
CREATE OR REPLACE FUNCTION public.create_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  notification_user_id UUID;
  notification_content TEXT;
  notification_type TEXT;
BEGIN
  -- Handle likes
  IF TG_TABLE_NAME = 'likes' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    IF notification_user_id != NEW.user_id THEN
      notification_content := 'liked your post';
      notification_type := 'like';
      INSERT INTO notifications (user_id, type, content, related_id)
      VALUES (notification_user_id, notification_type, notification_content, NEW.post_id);
    END IF;
  END IF;

  -- Handle comments
  IF TG_TABLE_NAME = 'comments' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    IF notification_user_id != NEW.user_id THEN
      notification_content := 'commented on your post';
      notification_type := 'comment';
      INSERT INTO notifications (user_id, type, content, related_id)
      VALUES (notification_user_id, notification_type, notification_content, NEW.post_id);
    END IF;
  END IF;

  -- Handle friend requests
  IF TG_TABLE_NAME = 'friendships' AND TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    notification_content := 'sent you a friend request';
    notification_type := 'friend_request';
    INSERT INTO notifications (user_id, type, content, related_id)
    VALUES (NEW.friend_id, notification_type, notification_content, NEW.id);
  END IF;

  -- Handle friend acceptance
  IF TG_TABLE_NAME = 'friendships' AND TG_OP = 'UPDATE' AND NEW.status = 'accepted' AND OLD.status = 'pending' THEN
    notification_content := 'accepted your friend request';
    notification_type := 'friend_accepted';
    INSERT INTO notifications (user_id, type, content, related_id)
    VALUES (NEW.user_id, notification_type, notification_content, NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

-- Create triggers for notifications
CREATE TRIGGER on_like_created
  AFTER INSERT ON public.likes
  FOR EACH ROW EXECUTE FUNCTION public.create_notification();

CREATE TRIGGER on_comment_created
  AFTER INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.create_notification();

CREATE TRIGGER on_friendship_created
  AFTER INSERT ON public.friendships
  FOR EACH ROW EXECUTE FUNCTION public.create_notification();

CREATE TRIGGER on_friendship_updated
  AFTER UPDATE ON public.friendships
  FOR EACH ROW EXECUTE FUNCTION public.create_notification();

-- ════════════════════════════════════════════════════════════════════════════
-- 20251006203144_cad0b3f7-edb7-4a8b-9aa2-9d617cb8d74c.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Fix the create_notification function to handle different table structures
CREATE OR REPLACE FUNCTION public.create_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  notification_user_id UUID;
  notification_content TEXT;
  notification_type TEXT;
BEGIN
  -- Handle likes
  IF TG_TABLE_NAME = 'likes' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    IF notification_user_id != NEW.user_id THEN
      notification_content := 'liked your post';
      notification_type := 'like';
      INSERT INTO notifications (user_id, type, content, related_id)
      VALUES (notification_user_id, notification_type, notification_content, NEW.post_id);
    END IF;
  END IF;

  -- Handle comments
  IF TG_TABLE_NAME = 'comments' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    IF notification_user_id != NEW.user_id THEN
      notification_content := 'commented on your post';
      notification_type := 'comment';
      INSERT INTO notifications (user_id, type, content, related_id)
      VALUES (notification_user_id, notification_type, notification_content, NEW.post_id);
    END IF;
  END IF;

  -- Handle friend requests - only for friendships table
  IF TG_TABLE_NAME = 'friendships' THEN
    IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
      notification_content := 'sent you a friend request';
      notification_type := 'friend_request';
      INSERT INTO notifications (user_id, type, content, related_id)
      VALUES (NEW.friend_id, notification_type, notification_content, NEW.id);
    END IF;

    -- Handle friend acceptance - only for friendships table
    IF TG_OP = 'UPDATE' AND NEW.status = 'accepted' AND OLD.status = 'pending' THEN
      notification_content := 'accepted your friend request';
      notification_type := 'friend_accepted';
      INSERT INTO notifications (user_id, type, content, related_id)
      VALUES (NEW.user_id, notification_type, notification_content, NEW.id);
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- Recreate triggers to ensure they're properly attached
DROP TRIGGER IF EXISTS create_notification_on_like ON public.likes;
DROP TRIGGER IF EXISTS create_notification_on_comment ON public.comments;
DROP TRIGGER IF EXISTS create_notification_on_friendship ON public.friendships;

CREATE TRIGGER create_notification_on_like
AFTER INSERT ON public.likes
FOR EACH ROW EXECUTE FUNCTION public.create_notification();

CREATE TRIGGER create_notification_on_comment
AFTER INSERT ON public.comments
FOR EACH ROW EXECUTE FUNCTION public.create_notification();

CREATE TRIGGER create_notification_on_friendship
AFTER INSERT OR UPDATE ON public.friendships
FOR EACH ROW EXECUTE FUNCTION public.create_notification();

-- ════════════════════════════════════════════════════════════════════════════
-- 20251007093309_429fcda8-a972-4b16-ae1b-93ad41b6c087.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create groups table
CREATE TABLE public.groups (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create group_members table
CREATE TABLE public.group_members (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(group_id, user_id)
);

-- Create group_posts table
CREATE TABLE public.group_posts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  image_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_posts ENABLE ROW LEVEL SECURITY;

-- RLS Policies for groups
CREATE POLICY "Groups are viewable by members"
ON public.groups
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_members.group_id = groups.id
    AND group_members.user_id = auth.uid()
  )
);

CREATE POLICY "Users can create groups"
ON public.groups
FOR INSERT
WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Group creators can update their groups"
ON public.groups
FOR UPDATE
USING (auth.uid() = created_by);

CREATE POLICY "Group creators can delete their groups"
ON public.groups
FOR DELETE
USING (auth.uid() = created_by);

-- RLS Policies for group_members
CREATE POLICY "Group members are viewable by group members"
ON public.group_members
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = group_members.group_id
    AND gm.user_id = auth.uid()
  )
);

CREATE POLICY "Users can join groups"
ON public.group_members
FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can leave groups"
ON public.group_members
FOR DELETE
USING (auth.uid() = user_id);

-- RLS Policies for group_posts
CREATE POLICY "Group posts are viewable by group members"
ON public.group_posts
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_members.group_id = group_posts.group_id
    AND group_members.user_id = auth.uid()
  )
);

CREATE POLICY "Group members can create posts"
ON public.group_posts
FOR INSERT
WITH CHECK (
  auth.uid() = user_id AND
  EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_members.group_id = group_posts.group_id
    AND group_members.user_id = auth.uid()
  )
);

CREATE POLICY "Users can delete their own group posts"
ON public.group_posts
FOR DELETE
USING (auth.uid() = user_id);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.groups;
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_members;
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_posts;

-- ════════════════════════════════════════════════════════════════════════════
-- 20251007093816_fe47fa64-f443-4ca3-a963-28f0dcbe928c.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Drop the problematic policies
DROP POLICY IF EXISTS "Groups are viewable by members" ON public.groups;
DROP POLICY IF EXISTS "Group members are viewable by group members" ON public.group_members;
DROP POLICY IF EXISTS "Group posts are viewable by group members" ON public.group_posts;
DROP POLICY IF EXISTS "Group members can create posts" ON public.group_posts;

-- Create security definer function to check group membership
CREATE OR REPLACE FUNCTION public.is_group_member(_user_id uuid, _group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members
    WHERE group_id = _group_id
    AND user_id = _user_id
  )
$$;

-- Recreate policies using the security definer function
CREATE POLICY "Groups are viewable by members"
ON public.groups
FOR SELECT
USING (public.is_group_member(auth.uid(), id));

CREATE POLICY "Group members are viewable by group members"
ON public.group_members
FOR SELECT
USING (public.is_group_member(auth.uid(), group_id));

CREATE POLICY "Group posts are viewable by group members"
ON public.group_posts
FOR SELECT
USING (public.is_group_member(auth.uid(), group_id));

CREATE POLICY "Group members can create posts"
ON public.group_posts
FOR INSERT
WITH CHECK (
  auth.uid() = user_id AND
  public.is_group_member(auth.uid(), group_id)
);

-- ════════════════════════════════════════════════════════════════════════════
-- 20251007111157_5e6ffd28-082a-4f5d-bb58-71fca1b774cc.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Fix groups SELECT policy to allow creators to see their groups
DROP POLICY IF EXISTS "Groups are viewable by members" ON public.groups;

CREATE POLICY "Groups are viewable by creators and members"
ON public.groups
FOR SELECT
USING (
  auth.uid() = created_by OR 
  public.is_group_member(auth.uid(), id)
);

-- ════════════════════════════════════════════════════════════════════════════
-- 20251102232952_b762a9f1-f5cf-4544-9d10-c1c73f301dde.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create stories table
CREATE TABLE public.stories (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  media_url TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'image',
  caption TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (now() + interval '24 hours')
);

-- Create story_views table to track who viewed stories
CREATE TABLE public.story_views (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  story_id UUID NOT NULL,
  viewer_id UUID NOT NULL,
  viewed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(story_id, viewer_id)
);

-- Enable Row Level Security
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;

-- Stories policies
CREATE POLICY "Stories are viewable by everyone"
  ON public.stories
  FOR SELECT
  USING (true);

CREATE POLICY "Users can create their own stories"
  ON public.stories
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own stories"
  ON public.stories
  FOR DELETE
  USING (auth.uid() = user_id);

-- Story views policies
CREATE POLICY "Story views are viewable by everyone"
  ON public.story_views
  FOR SELECT
  USING (true);

CREATE POLICY "Users can create their own story views"
  ON public.story_views
  FOR INSERT
  WITH CHECK (auth.uid() = viewer_id);

-- Enable realtime for stories
ALTER PUBLICATION supabase_realtime ADD TABLE public.stories;

-- ════════════════════════════════════════════════════════════════════════════
-- 20251130191351_58b9d5bf-c431-463f-8544-b8251d66def1.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Add foreign key relationship for stories table
ALTER TABLE public.stories
ADD CONSTRAINT stories_user_id_fkey
FOREIGN KEY (user_id)
REFERENCES public.profiles(id)
ON DELETE CASCADE;

-- ════════════════════════════════════════════════════════════════════════════
-- 20251130191422_51f19d46-3514-4351-bb0e-21ab780ae288.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Add missing profile fields
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS cover_url TEXT,
ADD COLUMN IF NOT EXISTS location TEXT,
ADD COLUMN IF NOT EXISTS website TEXT,
ADD COLUMN IF NOT EXISTS work TEXT,
ADD COLUMN IF NOT EXISTS education TEXT;

-- ════════════════════════════════════════════════════════════════════════════
-- 20251130192141_a9597cf2-d507-4f40-9db5-51ea90ef4cfc.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create reels table for short video content
CREATE TABLE public.reels (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  video_url TEXT NOT NULL,
  thumbnail_url TEXT,
  caption TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  views_count INTEGER DEFAULT 0,
  likes_count INTEGER DEFAULT 0,
  shares_count INTEGER DEFAULT 0
);

-- Enable RLS
ALTER TABLE public.reels ENABLE ROW LEVEL SECURITY;

-- Reels policies
CREATE POLICY "Reels are viewable by everyone"
ON public.reels FOR SELECT
USING (true);

CREATE POLICY "Users can create their own reels"
ON public.reels FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own reels"
ON public.reels FOR DELETE
USING (auth.uid() = user_id);

-- Create reel_likes table
CREATE TABLE public.reel_likes (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  reel_id UUID NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  UNIQUE(reel_id, user_id)
);

ALTER TABLE public.reel_likes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Reel likes are viewable by everyone"
ON public.reel_likes FOR SELECT
USING (true);

CREATE POLICY "Users can create their own reel likes"
ON public.reel_likes FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own reel likes"
ON public.reel_likes FOR DELETE
USING (auth.uid() = user_id);

-- Create reel_comments table
CREATE TABLE public.reel_comments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  reel_id UUID NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

ALTER TABLE public.reel_comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Reel comments are viewable by everyone"
ON public.reel_comments FOR SELECT
USING (true);

CREATE POLICY "Users can create their own reel comments"
ON public.reel_comments FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own reel comments"
ON public.reel_comments FOR DELETE
USING (auth.uid() = user_id);

-- Create blocks table for blocking users
CREATE TABLE public.blocks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  UNIQUE(blocker_id, blocked_id)
);

ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own blocks"
ON public.blocks FOR SELECT
USING (auth.uid() = blocker_id);

CREATE POLICY "Users can create blocks"
ON public.blocks FOR INSERT
WITH CHECK (auth.uid() = blocker_id);

CREATE POLICY "Users can delete their own blocks"
ON public.blocks FOR DELETE
USING (auth.uid() = blocker_id);

-- Add video support to posts
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS video_url TEXT;

-- Create photo albums table
CREATE TABLE public.albums (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Albums are viewable by everyone"
ON public.albums FOR SELECT
USING (true);

CREATE POLICY "Users can create their own albums"
ON public.albums FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own albums"
ON public.albums FOR UPDATE
USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own albums"
ON public.albums FOR DELETE
USING (auth.uid() = user_id);

-- Create album_photos table
CREATE TABLE public.album_photos (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  album_id UUID NOT NULL REFERENCES public.albums(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  caption TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

ALTER TABLE public.album_photos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Album photos are viewable by everyone"
ON public.album_photos FOR SELECT
USING (true);

CREATE POLICY "Album owners can manage photos"
ON public.album_photos FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.albums
    WHERE albums.id = album_photos.album_id
    AND albums.user_id = auth.uid()
  )
);

-- Enable realtime for reels
ALTER PUBLICATION supabase_realtime ADD TABLE public.reels;
ALTER PUBLICATION supabase_realtime ADD TABLE public.reel_likes;
ALTER PUBLICATION supabase_realtime ADD TABLE public.reel_comments;

-- ════════════════════════════════════════════════════════════════════════════
-- 20251221083124_18ac3995-6e9c-4949-94d7-eb035fee9c5a.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Fix security issues

-- 1. Update profiles policy to require authentication
DROP POLICY IF EXISTS "Profiles are viewable by everyone" ON public.profiles;
CREATE POLICY "Profiles are viewable by authenticated users"
ON public.profiles
FOR SELECT
TO authenticated
USING (true);

-- 2. Fix notifications INSERT policy - only allow system triggers
DROP POLICY IF EXISTS "System can create notifications" ON public.notifications;
-- Notifications will only be created by the trigger function (SECURITY DEFINER)

-- ════════════════════════════════════════════════════════════════════════════
-- 20251222085717_c03f5124-42be-4628-b353-89bc22cce251.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create a storage bucket for videos
INSERT INTO storage.buckets (id, name, public)
VALUES ('post-videos', 'post-videos', true)
ON CONFLICT (id) DO NOTHING;

-- Allow authenticated users to upload videos
CREATE POLICY "Users can upload videos"
ON storage.objects
FOR INSERT
WITH CHECK (bucket_id = 'post-videos' AND auth.uid()::text = (storage.foldername(name))[1]);

-- Allow public read access to videos
CREATE POLICY "Videos are publicly accessible"
ON storage.objects
FOR SELECT
USING (bucket_id = 'post-videos');

-- Allow users to delete their own videos
CREATE POLICY "Users can delete their own videos"
ON storage.objects
FOR DELETE
USING (bucket_id = 'post-videos' AND auth.uid()::text = (storage.foldername(name))[1]);

-- ════════════════════════════════════════════════════════════════════════════
-- 20260102112905_a0fc5bc4-b477-4266-949e-3defcf7f2a16.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create message_reactions table for chat reactions
CREATE TABLE public.message_reactions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('heart', 'laugh', 'wow', 'sad', 'angry', 'like')),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(message_id, user_id)
);

-- Enable Row Level Security
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

-- Users can view reactions on messages they're part of
CREATE POLICY "Users can view message reactions"
ON public.message_reactions
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = message_id
    AND (m.sender_id = auth.uid() OR m.receiver_id = auth.uid())
  )
);

-- Users can add reactions to messages they're part of
CREATE POLICY "Users can add reactions"
ON public.message_reactions
FOR INSERT
WITH CHECK (
  auth.uid() = user_id
  AND EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = message_id
    AND (m.sender_id = auth.uid() OR m.receiver_id = auth.uid())
  )
);

-- Users can remove their own reactions
CREATE POLICY "Users can remove their own reactions"
ON public.message_reactions
FOR DELETE
USING (auth.uid() = user_id);

-- Create user_status table for online presence
CREATE TABLE public.user_status (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE UNIQUE,
  is_online BOOLEAN NOT NULL DEFAULT false,
  last_seen TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.user_status ENABLE ROW LEVEL SECURITY;

-- Everyone can view user status
CREATE POLICY "Anyone can view user status"
ON public.user_status
FOR SELECT
USING (true);

-- Users can update their own status
CREATE POLICY "Users can update their own status"
ON public.user_status
FOR UPDATE
USING (auth.uid() = user_id);

-- Users can insert their own status
CREATE POLICY "Users can insert their own status"
ON public.user_status
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Add image_url column to messages for media sharing
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS image_url TEXT;

-- Enable realtime for message_reactions and user_status
ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.user_status;

-- ════════════════════════════════════════════════════════════════════════════
-- 20260106194938_80430125-b01c-489b-b6e2-64a4a0aaffa6.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create voice-messages bucket for audio files
INSERT INTO storage.buckets (id, name, public) 
VALUES ('voice-messages', 'voice-messages', true)
ON CONFLICT (id) DO NOTHING;

-- Create storage policy to allow authenticated users to upload voice messages
CREATE POLICY "Authenticated users can upload voice messages"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'voice-messages');

-- Create storage policy to allow public access to voice messages
CREATE POLICY "Public can view voice messages"
ON storage.objects FOR SELECT
TO public
USING (bucket_id = 'voice-messages');

-- Create storage policy to allow users to delete their own voice messages
CREATE POLICY "Users can delete own voice messages"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'voice-messages');

-- ════════════════════════════════════════════════════════════════════════════
-- 20260202023852_0aa99d51-1f06-4798-84b9-ccdfd023f2e5.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Create group_messages table for group chat
CREATE TABLE public.group_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  image_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.group_messages ENABLE ROW LEVEL SECURITY;

-- Create policies
CREATE POLICY "Group members can view group messages"
ON public.group_messages
FOR SELECT
USING (is_group_member(auth.uid(), group_id));

CREATE POLICY "Group members can send messages"
ON public.group_messages
FOR INSERT
WITH CHECK (auth.uid() = user_id AND is_group_member(auth.uid(), group_id));

CREATE POLICY "Users can delete their own messages"
ON public.group_messages
FOR DELETE
USING (auth.uid() = user_id);

-- Add index for better query performance
CREATE INDEX idx_group_messages_group_id ON public.group_messages(group_id);
CREATE INDEX idx_group_messages_created_at ON public.group_messages(created_at DESC);

-- Enable realtime for group messages
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages;

-- ════════════════════════════════════════════════════════════════════════════
-- 20260203011910_5111beea-1c6c-4ef0-8438-2fa3f7729c4c.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Drop restrictive policy on groups for SELECT
DROP POLICY IF EXISTS "Groups are viewable by creators and members" ON public.groups;

-- Create new policy allowing all authenticated users to see all groups (for discovery)
CREATE POLICY "All authenticated users can view groups" 
ON public.groups 
FOR SELECT 
USING (auth.uid() IS NOT NULL);

-- Create storage bucket for chat images
INSERT INTO storage.buckets (id, name, public) 
VALUES ('chat-images', 'chat-images', true)
ON CONFLICT (id) DO NOTHING;

-- Create RLS policies for chat-images bucket
CREATE POLICY "Authenticated users can upload chat images" 
ON storage.objects 
FOR INSERT 
WITH CHECK (bucket_id = 'chat-images' AND auth.uid() IS NOT NULL);

CREATE POLICY "Anyone can view chat images" 
ON storage.objects 
FOR SELECT 
USING (bucket_id = 'chat-images');

-- ════════════════════════════════════════════════════════════════════════════
-- 20260205005322_bab587c0-279f-493c-b9f8-4d43ffcf5ca3.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Saved Posts table
CREATE TABLE public.saved_posts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(user_id, post_id)
);

ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own saved posts" ON public.saved_posts
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can save posts" ON public.saved_posts
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can unsave posts" ON public.saved_posts
  FOR DELETE USING (auth.uid() = user_id);

-- Polls table
CREATE TABLE public.polls (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  post_id UUID REFERENCES public.posts(id) ON DELETE CASCADE,
  group_post_id UUID REFERENCES public.group_posts(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]',
  expires_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Everyone can view polls" ON public.polls
  FOR SELECT USING (true);

CREATE POLICY "Users can create polls" ON public.polls
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own polls" ON public.polls
  FOR DELETE USING (auth.uid() = user_id);

-- Poll Votes table
CREATE TABLE public.poll_votes (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  poll_id UUID NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  option_index INTEGER NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(poll_id, user_id)
);

ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Everyone can view poll votes" ON public.poll_votes
  FOR SELECT USING (true);

CREATE POLICY "Users can vote" ON public.poll_votes
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can change their vote" ON public.poll_votes
  FOR UPDATE USING (auth.uid() = user_id);

-- Events table
CREATE TABLE public.events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  cover_image TEXT,
  location TEXT,
  start_date TIMESTAMP WITH TIME ZONE NOT NULL,
  end_date TIMESTAMP WITH TIME ZONE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Everyone can view events" ON public.events
  FOR SELECT USING (true);

CREATE POLICY "Users can create events" ON public.events
  FOR INSERT WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Creators can update events" ON public.events
  FOR UPDATE USING (auth.uid() = created_by);

CREATE POLICY "Creators can delete events" ON public.events
  FOR DELETE USING (auth.uid() = created_by);

-- Event RSVPs table
CREATE TABLE public.event_rsvps (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('going', 'interested', 'not_going')),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(event_id, user_id)
);

ALTER TABLE public.event_rsvps ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Everyone can view RSVPs" ON public.event_rsvps
  FOR SELECT USING (true);

CREATE POLICY "Users can RSVP" ON public.event_rsvps
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update RSVP" ON public.event_rsvps
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can remove RSVP" ON public.event_rsvps
  FOR DELETE USING (auth.uid() = user_id);

-- Shared Posts table
CREATE TABLE public.shared_posts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  original_post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT,
  group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.shared_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Everyone can view shared posts" ON public.shared_posts
  FOR SELECT USING (true);

CREATE POLICY "Users can share posts" ON public.shared_posts
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their shares" ON public.shared_posts
  FOR DELETE USING (auth.uid() = user_id);

-- Enable realtime for new tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.events;
ALTER PUBLICATION supabase_realtime ADD TABLE public.event_rsvps;
ALTER PUBLICATION supabase_realtime ADD TABLE public.poll_votes;

-- ════════════════════════════════════════════════════════════════════════════
-- 20260216130251_c302da8e-fc73-47f8-aca6-ef0f509c6642.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Add parent_id column to comments for threaded replies
ALTER TABLE public.comments ADD COLUMN parent_id uuid REFERENCES public.comments(id) ON DELETE CASCADE;

-- Create index for faster lookups
CREATE INDEX idx_comments_parent_id ON public.comments(parent_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260303083314_397ce6d9-c6a7-4dc4-9ef1-a62691435d7f.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Add actor_id column to notifications table
ALTER TABLE public.notifications ADD COLUMN actor_id uuid REFERENCES public.profiles(id);

-- Update the create_notification function to include actor_id and actor name in content
CREATE OR REPLACE FUNCTION public.create_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  notification_user_id UUID;
  notification_content TEXT;
  notification_type TEXT;
  actor_name TEXT;
  actor_uuid UUID;
BEGIN
  -- Handle likes
  IF TG_TABLE_NAME = 'likes' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    actor_uuid := NEW.user_id;
    IF notification_user_id != NEW.user_id THEN
      SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
      notification_content := actor_name || ' liked your post';
      notification_type := 'like';
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (notification_user_id, notification_type, notification_content, NEW.post_id, actor_uuid);
    END IF;
  END IF;

  -- Handle comments
  IF TG_TABLE_NAME = 'comments' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    actor_uuid := NEW.user_id;
    IF notification_user_id != NEW.user_id THEN
      SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
      notification_content := actor_name || ' commented on your post';
      notification_type := 'comment';
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (notification_user_id, notification_type, notification_content, NEW.post_id, actor_uuid);
    END IF;
  END IF;

  -- Handle friend requests
  IF TG_TABLE_NAME = 'friendships' THEN
    IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
      actor_uuid := NEW.user_id;
      SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
      notification_content := actor_name || ' sent you a friend request';
      notification_type := 'friend_request';
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (NEW.friend_id, notification_type, notification_content, NEW.id, actor_uuid);
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.status = 'accepted' AND OLD.status = 'pending' THEN
      actor_uuid := NEW.friend_id;
      SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.friend_id;
      notification_content := actor_name || ' accepted your friend request';
      notification_type := 'friend_accepted';
      INSERT INTO notifications (user_id, type, content, related_id, actor_id)
      VALUES (NEW.user_id, notification_type, notification_content, NEW.id, actor_uuid);
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- ════════════════════════════════════════════════════════════════════════════
-- 20260305112338_3cb2b206-a6d7-4e3c-95ee-c3311afe6d67.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Allow authenticated users to upload group logos to the avatars bucket
CREATE POLICY "Authenticated users can upload group logos"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'avatars' AND
  (storage.foldername(name))[1] = 'group-logos'
);

-- Allow authenticated users to update group logos
CREATE POLICY "Authenticated users can update group logos"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'avatars' AND
  (storage.foldername(name))[1] = 'group-logos'
);

-- ════════════════════════════════════════════════════════════════════════════
-- 20260307165628_3f24dd65-071d-4566-85fe-69d10f6bd0e0.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Create notification preferences table
CREATE TABLE public.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  likes boolean NOT NULL DEFAULT true,
  comments boolean NOT NULL DEFAULT true,
  friend_requests boolean NOT NULL DEFAULT true,
  friend_accepted boolean NOT NULL DEFAULT true,
  messages boolean NOT NULL DEFAULT true,
  shares boolean NOT NULL DEFAULT true,
  push_enabled boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "Users can view their own preferences"
ON public.notification_preferences FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own preferences"
ON public.notification_preferences FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own preferences"
ON public.notification_preferences FOR UPDATE
TO authenticated
USING (auth.uid() = user_id);

-- Update the create_notification function to check preferences
CREATE OR REPLACE FUNCTION public.create_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  notification_user_id UUID;
  notification_content TEXT;
  notification_type TEXT;
  actor_name TEXT;
  actor_uuid UUID;
  pref_enabled BOOLEAN;
BEGIN
  -- Handle likes
  IF TG_TABLE_NAME = 'likes' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    actor_uuid := NEW.user_id;
    IF notification_user_id != NEW.user_id THEN
      -- Check preference
      SELECT COALESCE(np.likes, true) INTO pref_enabled
      FROM notification_preferences np WHERE np.user_id = notification_user_id;
      IF COALESCE(pref_enabled, true) THEN
        SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
        notification_content := actor_name || ' liked your post';
        notification_type := 'like';
        INSERT INTO notifications (user_id, type, content, related_id, actor_id)
        VALUES (notification_user_id, notification_type, notification_content, NEW.post_id, actor_uuid);
      END IF;
    END IF;
  END IF;

  -- Handle comments
  IF TG_TABLE_NAME = 'comments' AND TG_OP = 'INSERT' THEN
    SELECT user_id INTO notification_user_id FROM posts WHERE id = NEW.post_id;
    actor_uuid := NEW.user_id;
    IF notification_user_id != NEW.user_id THEN
      SELECT COALESCE(np.comments, true) INTO pref_enabled
      FROM notification_preferences np WHERE np.user_id = notification_user_id;
      IF COALESCE(pref_enabled, true) THEN
        SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
        notification_content := actor_name || ' commented on your post';
        notification_type := 'comment';
        INSERT INTO notifications (user_id, type, content, related_id, actor_id)
        VALUES (notification_user_id, notification_type, notification_content, NEW.post_id, actor_uuid);
      END IF;
    END IF;
  END IF;

  -- Handle friend requests
  IF TG_TABLE_NAME = 'friendships' THEN
    IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
      actor_uuid := NEW.user_id;
      SELECT COALESCE(np.friend_requests, true) INTO pref_enabled
      FROM notification_preferences np WHERE np.user_id = NEW.friend_id;
      IF COALESCE(pref_enabled, true) THEN
        SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
        notification_content := actor_name || ' sent you a friend request';
        notification_type := 'friend_request';
        INSERT INTO notifications (user_id, type, content, related_id, actor_id)
        VALUES (NEW.friend_id, notification_type, notification_content, NEW.id, actor_uuid);
      END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.status = 'accepted' AND OLD.status = 'pending' THEN
      actor_uuid := NEW.friend_id;
      SELECT COALESCE(np.friend_accepted, true) INTO pref_enabled
      FROM notification_preferences np WHERE np.user_id = NEW.user_id;
      IF COALESCE(pref_enabled, true) THEN
        SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.friend_id;
        notification_content := actor_name || ' accepted your friend request';
        notification_type := 'friend_accepted';
        INSERT INTO notifications (user_id, type, content, related_id, actor_id)
        VALUES (NEW.user_id, notification_type, notification_content, NEW.id, actor_uuid);
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308075649_3586e0bf-7540-46fb-9cf4-e1b2a70659dc.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Create marketplace_listings table
CREATE TABLE public.marketplace_listings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  price NUMERIC(10,2) NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  condition TEXT NOT NULL DEFAULT 'good',
  location TEXT,
  image_urls TEXT[] DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.marketplace_listings ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "Anyone can view active listings"
  ON public.marketplace_listings FOR SELECT
  USING (status = 'active' OR auth.uid() = user_id);

CREATE POLICY "Users can create listings"
  ON public.marketplace_listings FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own listings"
  ON public.marketplace_listings FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own listings"
  ON public.marketplace_listings FOR DELETE
  USING (auth.uid() = user_id);

-- Create storage bucket for marketplace images
INSERT INTO storage.buckets (id, name, public) VALUES ('marketplace', 'marketplace', true);

-- Storage policies
CREATE POLICY "Authenticated users can upload marketplace images"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'marketplace');

CREATE POLICY "Anyone can view marketplace images"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'marketplace');

CREATE POLICY "Users can delete their own marketplace images"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'marketplace' AND (storage.foldername(name))[1] = auth.uid()::text);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308081508_a46d1cb2-215a-4035-9a85-c00e5c8b35f2.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Create a function that returns posts ranked by engagement score
-- Score = (reaction_count * 2) + (comment_count * 3) + recency_bonus
-- Recency bonus decays over time (posts from last hour get highest boost)
CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE 
      WHEN f.user_id = _user_id THEN f.friend_id 
      ELSE f.user_id 
    END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  post_stats AS (
    SELECT 
      p.id,
      p.content,
      p.image_url,
      p.video_url,
      p.created_at,
      p.user_id,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      -- Engagement score: reactions*2 + comments*3 + recency bonus (max 10, decays over 24h)
      (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3 + 
       GREATEST(0, 10.0 - EXTRACT(EPOCH FROM (now() - p.created_at)) / 8640.0)
      )::numeric AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (
      SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id
    ) r ON r.post_id = p.id
    LEFT JOIN (
      SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id
    ) c ON c.post_id = p.id
    WHERE (
      _feed_filter = 'all' 
      OR p.user_id = _user_id 
      OR p.user_id IN (SELECT fid FROM friend_ids)
    )
  )
  SELECT 
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url,
    ps.engagement_score, ps.reaction_count, ps.comment_count
  FROM post_stats ps
  WHERE (
    _cursor_score IS NULL 
    OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  )
  ORDER BY ps.engagement_score DESC, ps.id DESC
  LIMIT _page_size;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308082138_53ddeff6-027b-469d-b9ca-43503a85278a.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Watch videos table for long-form video content
CREATE TABLE public.watch_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  video_url text NOT NULL,
  thumbnail_url text,
  category text NOT NULL DEFAULT 'general',
  duration integer, -- seconds
  views_count integer NOT NULL DEFAULT 0,
  likes_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.watch_videos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view watch videos" ON public.watch_videos FOR SELECT USING (true);
CREATE POLICY "Users can upload watch videos" ON public.watch_videos FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own watch videos" ON public.watch_videos FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own watch videos" ON public.watch_videos FOR DELETE USING (auth.uid() = user_id);

-- Watch saves / watchlist
CREATE TABLE public.watch_saves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.watch_videos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, video_id)
);

ALTER TABLE public.watch_saves ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own saves" ON public.watch_saves FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can save videos" ON public.watch_saves FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can unsave videos" ON public.watch_saves FOR DELETE USING (auth.uid() = user_id);

-- Watch likes
CREATE TABLE public.watch_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.watch_videos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, video_id)
);

ALTER TABLE public.watch_likes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view watch likes" ON public.watch_likes FOR SELECT USING (true);
CREATE POLICY "Users can like videos" ON public.watch_likes FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can unlike videos" ON public.watch_likes FOR DELETE USING (auth.uid() = user_id);

-- Storage bucket for watch videos
INSERT INTO storage.buckets (id, name, public) VALUES ('watch-videos', 'watch-videos', true);

CREATE POLICY "Authenticated users can upload watch videos" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'watch-videos');
CREATE POLICY "Anyone can view watch videos" ON storage.objects FOR SELECT USING (bucket_id = 'watch-videos');
CREATE POLICY "Users can delete their own watch videos" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'watch-videos' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Enable realtime for watch_videos
ALTER PUBLICATION supabase_realtime ADD TABLE public.watch_videos;


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308082533_1aacd450-7aef-45f1-afc0-6607352b66ea.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Pages table
CREATE TABLE public.pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'business',
  description text,
  about text,
  avatar_url text,
  cover_url text,
  website text,
  email text,
  phone text,
  location text,
  followers_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view pages" ON public.pages FOR SELECT USING (true);
CREATE POLICY "Users can create pages" ON public.pages FOR INSERT WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "Owners can update pages" ON public.pages FOR UPDATE USING (auth.uid() = owner_id);
CREATE POLICY "Owners can delete pages" ON public.pages FOR DELETE USING (auth.uid() = owner_id);

-- Page followers
CREATE TABLE public.page_followers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (page_id, user_id)
);

ALTER TABLE public.page_followers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view page followers" ON public.page_followers FOR SELECT USING (true);
CREATE POLICY "Users can follow pages" ON public.page_followers FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can unfollow pages" ON public.page_followers FOR DELETE USING (auth.uid() = user_id);

-- Page posts
CREATE TABLE public.page_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  image_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.page_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view page posts" ON public.page_posts FOR SELECT USING (true);
CREATE POLICY "Page owners can create posts" ON public.page_posts FOR INSERT WITH CHECK (
  auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.pages WHERE id = page_posts.page_id AND owner_id = auth.uid())
);
CREATE POLICY "Page owners can delete posts" ON public.page_posts FOR DELETE USING (
  auth.uid() = user_id
);

-- Page post likes
CREATE TABLE public.page_post_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.page_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, user_id)
);

ALTER TABLE public.page_post_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view page post likes" ON public.page_post_likes FOR SELECT USING (true);
CREATE POLICY "Users can like page posts" ON public.page_post_likes FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can unlike page posts" ON public.page_post_likes FOR DELETE USING (auth.uid() = user_id);

-- Page post comments
CREATE TABLE public.page_post_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.page_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.page_post_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view page post comments" ON public.page_post_comments FOR SELECT USING (true);
CREATE POLICY "Users can comment on page posts" ON public.page_post_comments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their comments" ON public.page_post_comments FOR DELETE USING (auth.uid() = user_id);

-- Watch comments
CREATE TABLE public.watch_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.watch_videos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.watch_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view watch comments" ON public.watch_comments FOR SELECT USING (true);
CREATE POLICY "Users can comment on videos" ON public.watch_comments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their comments" ON public.watch_comments FOR DELETE USING (auth.uid() = user_id);

-- Storage bucket for page images
INSERT INTO storage.buckets (id, name, public) VALUES ('page-images', 'page-images', true);
CREATE POLICY "Authenticated users can upload page images" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'page-images');
CREATE POLICY "Anyone can view page images" ON storage.objects FOR SELECT USING (bucket_id = 'page-images');
CREATE POLICY "Users can delete their page images" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'page-images' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Trigger to update followers_count
CREATE OR REPLACE FUNCTION public.update_page_followers_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE pages SET followers_count = followers_count + 1 WHERE id = NEW.page_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE pages SET followers_count = GREATEST(0, followers_count - 1) WHERE id = OLD.page_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER on_page_follow_change
  AFTER INSERT OR DELETE ON public.page_followers
  FOR EACH ROW EXECUTE FUNCTION public.update_page_followers_count();


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308083309_00ab9b3d-2eae-4f30-a576-3a13e01d42dd.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Add verified column to profiles
ALTER TABLE public.profiles ADD COLUMN is_verified boolean NOT NULL DEFAULT false;

-- Function to check and auto-verify users with 100+ friends
CREATE OR REPLACE FUNCTION public.check_verification_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _user_id uuid;
  _friend_count integer;
BEGIN
  -- Only process accepted friendships
  IF NEW.status != 'accepted' THEN
    RETURN NEW;
  END IF;

  -- Check both users in the friendship
  FOR _user_id IN SELECT unnest(ARRAY[NEW.user_id, NEW.friend_id])
  LOOP
    -- Count accepted friendships
    SELECT COUNT(*) INTO _friend_count
    FROM friendships
    WHERE (user_id = _user_id OR friend_id = _user_id)
      AND status = 'accepted';

    -- Auto-verify if 100+ friends and not already verified
    IF _friend_count >= 100 THEN
      UPDATE profiles SET is_verified = true WHERE id = _user_id AND is_verified = false;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

-- Trigger on friendship status changes
CREATE TRIGGER on_friendship_check_verification
  AFTER INSERT OR UPDATE OF status ON public.friendships
  FOR EACH ROW EXECUTE FUNCTION public.check_verification_eligibility();


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308083428_44836b99-26cd-42e9-b0a2-f92674daa5c0.sql
-- ════════════════════════════════════════════════════════════════════════════


DROP FUNCTION public.get_ranked_posts(uuid, text, numeric, uuid, integer);

CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE 
      WHEN f.user_id = _user_id THEN f.friend_id 
      ELSE f.user_id 
    END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  post_stats AS (
    SELECT 
      p.id,
      p.content,
      p.image_url,
      p.video_url,
      p.created_at,
      p.user_id,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3 + 
       GREATEST(0, 10.0 - EXTRACT(EPOCH FROM (now() - p.created_at)) / 8640.0)
      )::numeric AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (
      SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id
    ) r ON r.post_id = p.id
    LEFT JOIN (
      SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id
    ) c ON c.post_id = p.id
    WHERE (
      _feed_filter = 'all' 
      OR p.user_id = _user_id 
      OR p.user_id IN (SELECT fid FROM friend_ids)
    )
  )
  SELECT 
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count
  FROM post_stats ps
  WHERE (
    _cursor_score IS NULL 
    OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  )
  ORDER BY ps.engagement_score DESC, ps.id DESC
  LIMIT _page_size;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308083646_a3990cfd-2f67-4e74-b0d0-dcc890556148.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Create a trigger to notify users when they get verified
CREATE OR REPLACE FUNCTION public.notify_user_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only fire when is_verified changes from false to true
  IF NEW.is_verified = true AND OLD.is_verified = false THEN
    INSERT INTO notifications (user_id, type, content, actor_id)
    VALUES (NEW.id, 'verification', '🎉 Congratulations! Your account has been verified. You now have a verified badge on your profile.', NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_profile_verified
  AFTER UPDATE OF is_verified ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.notify_user_verified();


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308083758_6572019d-9ef3-4dc9-88f3-3a455176573b.sql
-- ════════════════════════════════════════════════════════════════════════════


ALTER TABLE public.notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY['like','comment','friend_request','friend_accepted','message','verification']));


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308084301_605698ef-7eac-49c4-8eb7-c51de79d2519.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Add reply_to, edited, deleted_at, expires_at to messages for replies, edit, unsend, disappearing
ALTER TABLE public.messages 
  ADD COLUMN reply_to uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  ADD COLUMN edited boolean NOT NULL DEFAULT false,
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN expires_at timestamptz;

-- Add chat_theme to a conversation preferences table
CREATE TABLE public.chat_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  other_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme text NOT NULL DEFAULT 'default',
  disappearing_minutes integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, other_user_id)
);

ALTER TABLE public.chat_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own chat prefs" ON public.chat_preferences
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own chat prefs" ON public.chat_preferences
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own chat prefs" ON public.chat_preferences
  FOR UPDATE USING (auth.uid() = user_id);

-- Allow users to update (edit/delete) their own messages
CREATE POLICY "Users can update their own messages" ON public.messages
  FOR UPDATE USING (auth.uid() = sender_id);

-- Allow users to delete their own messages  
CREATE POLICY "Users can delete their own messages" ON public.messages
  FOR DELETE USING (auth.uid() = sender_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308131639_6278f400-9483-47b7-be59-b095f8c069b9.sql
-- ════════════════════════════════════════════════════════════════════════════


CREATE TABLE public.login_streaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_streak integer NOT NULL DEFAULT 1,
  longest_streak integer NOT NULL DEFAULT 1,
  last_login_date date NOT NULL DEFAULT CURRENT_DATE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

ALTER TABLE public.login_streaks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own streak" ON public.login_streaks
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own streak" ON public.login_streaks
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own streak" ON public.login_streaks
  FOR UPDATE USING (auth.uid() = user_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308132207_7c5e7143-4250-4d17-93a4-3100391527e6.sql
-- ════════════════════════════════════════════════════════════════════════════


CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_type text NOT NULL,
  reported_id uuid NOT NULL,
  reason text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can create reports" ON public.reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_id);

CREATE POLICY "Users can view their own reports" ON public.reports
  FOR SELECT USING (auth.uid() = reporter_id);

CREATE TABLE public.user_achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  achievement_type text NOT NULL,
  achieved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, achievement_type)
);

ALTER TABLE public.user_achievements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view achievements" ON public.user_achievements
  FOR SELECT USING (true);

CREATE POLICY "System inserts achievements" ON public.user_achievements
  FOR INSERT WITH CHECK (auth.uid() = user_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308212528_26496046-f14a-45cb-bed6-d9630cdf3440.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Ad credits system
CREATE TABLE public.ad_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 0,
  total_purchased integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ad_credits ADD CONSTRAINT unique_user_credits UNIQUE (user_id);
ALTER TABLE public.ad_credits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own credits" ON public.ad_credits FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own credits" ON public.ad_credits FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own credits" ON public.ad_credits FOR UPDATE USING (auth.uid() = user_id);

-- Credit transactions log
CREATE TABLE public.credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount integer NOT NULL,
  type text NOT NULL, -- 'purchase', 'spend', 'refund'
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own transactions" ON public.credit_transactions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own transactions" ON public.credit_transactions FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Ad campaigns
CREATE TABLE public.ad_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  content text NOT NULL,
  image_url text,
  link_url text,
  cta_text text NOT NULL DEFAULT 'Learn More',
  status text NOT NULL DEFAULT 'draft', -- draft, active, paused, completed, exhausted
  budget_credits integer NOT NULL DEFAULT 0,
  spent_credits integer NOT NULL DEFAULT 0,
  target_gender text, -- all, male, female
  target_min_age integer,
  target_max_age integer,
  target_location text,
  impressions integer NOT NULL DEFAULT 0,
  clicks integer NOT NULL DEFAULT 0,
  start_date timestamptz,
  end_date timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own campaigns" ON public.ad_campaigns FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create campaigns" ON public.ad_campaigns FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own campaigns" ON public.ad_campaigns FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own campaigns" ON public.ad_campaigns FOR DELETE USING (auth.uid() = user_id);
-- Active ads viewable by everyone (for serving)
CREATE POLICY "Active ads viewable by all" ON public.ad_campaigns FOR SELECT USING (status = 'active');

-- Ad impressions tracking
CREATE TABLE public.ad_impressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ad_impressions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can insert impressions" ON public.ad_impressions FOR INSERT WITH CHECK (true);
CREATE POLICY "Campaign owners can view impressions" ON public.ad_impressions FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.ad_campaigns WHERE id = ad_impressions.campaign_id AND user_id = auth.uid())
);

-- Ad clicks tracking
CREATE TABLE public.ad_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ad_clicks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can insert clicks" ON public.ad_clicks FOR INSERT WITH CHECK (true);
CREATE POLICY "Campaign owners can view clicks" ON public.ad_clicks FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.ad_campaigns WHERE id = ad_clicks.campaign_id AND user_id = auth.uid())
);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308212542_cc539a27-05d0-40e0-8b83-226a3713ed17.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Fix overly permissive INSERT policies
DROP POLICY "Anyone can insert impressions" ON public.ad_impressions;
CREATE POLICY "Authenticated users can insert impressions" ON public.ad_impressions FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY "Anyone can insert clicks" ON public.ad_clicks;
CREATE POLICY "Authenticated users can insert clicks" ON public.ad_clicks FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308213343_4eec8a28-bd54-4b73-9fbc-884be5a0384e.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Add multi-image support to posts
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS image_urls text[] DEFAULT '{}';

-- Story reactions table
CREATE TABLE public.story_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (story_id, user_id)
);

ALTER TABLE public.story_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view story reactions" ON public.story_reactions FOR SELECT USING (true);
CREATE POLICY "Users can add story reactions" ON public.story_reactions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can remove story reactions" ON public.story_reactions FOR DELETE USING (auth.uid() = user_id);
CREATE POLICY "Users can update story reactions" ON public.story_reactions FOR UPDATE USING (auth.uid() = user_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308214338_610b0156-fbfe-4b31-a45f-a51740c43b8d.sql
-- ════════════════════════════════════════════════════════════════════════════


CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role app_role NOT NULL,
  UNIQUE (user_id, role)
);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  )
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308214352_b471e26c-c1d6-49c1-908b-2ce181a84297.sql
-- ════════════════════════════════════════════════════════════════════════════


-- RLS policies for user_roles
CREATE POLICY "Users can view own roles" ON public.user_roles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Admins can view all roles" ON public.user_roles FOR SELECT USING (has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can manage roles" ON public.user_roles FOR ALL USING (has_role(auth.uid(), 'admin'));

-- Assign admin to the user (only where that account exists, so a fresh database,
-- such as CI or a new environment, can still be built from these migrations)
INSERT INTO public.user_roles (user_id, role)
SELECT 'dffaf060-5010-475a-841e-27fe224c435c', 'admin'
WHERE EXISTS (SELECT 1 FROM auth.users WHERE id = 'dffaf060-5010-475a-841e-27fe224c435c');

-- Admin access to reports
CREATE POLICY "Admins can view all reports" ON public.reports FOR SELECT USING (has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can update reports" ON public.reports FOR UPDATE USING (has_role(auth.uid(), 'admin'));

-- Admin can delete any post
CREATE POLICY "Admins can delete any post" ON public.posts FOR DELETE USING (has_role(auth.uid(), 'admin'));


-- ════════════════════════════════════════════════════════════════════════════
-- 20260308214736_775a7547-1cab-45cf-98c3-bef2d80eb8db.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Allow users to update their own comments
CREATE POLICY "Users can update their own comments"
  ON public.comments FOR UPDATE
  USING (auth.uid() = user_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260309105927_d3bdf8b8-d347-443b-b9ce-0dbaa0640f22.sql
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.increment_watch_views(_video_id uuid, _user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Don't count views on own videos
  IF EXISTS (SELECT 1 FROM watch_videos WHERE id = _video_id AND user_id = _user_id) THEN
    RETURN;
  END IF;
  
  UPDATE watch_videos 
  SET views_count = views_count + 1 
  WHERE id = _video_id;
END;
$$;

-- ════════════════════════════════════════════════════════════════════════════
-- 20260314153733_92e356ed-84cc-40d9-9192-f282d807aaca.sql
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS expires_at timestamptz DEFAULT NULL;

CREATE OR REPLACE FUNCTION public.cleanup_expired_posts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM posts WHERE expires_at IS NOT NULL AND expires_at < now();
END;
$$;

-- ════════════════════════════════════════════════════════════════════════════
-- 20260404102109_2c735b8d-16c1-4fdc-9c21-4955cd4e843f.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Anonymous Q&A table
CREATE TABLE public.anonymous_questions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT,
  answered_at TIMESTAMP WITH TIME ZONE,
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.anonymous_questions ENABLE ROW LEVEL SECURITY;

-- Anyone can view public answered questions
CREATE POLICY "Anyone can view public answered questions"
ON public.anonymous_questions FOR SELECT
USING (is_public = true AND answer IS NOT NULL);

-- Profile owners can view all their questions
CREATE POLICY "Profile owners can view all questions"
ON public.anonymous_questions FOR SELECT
USING (auth.uid() = profile_id);

-- Anyone authenticated can ask questions
CREATE POLICY "Authenticated users can ask questions"
ON public.anonymous_questions FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL);

-- Profile owners can update (answer) their questions
CREATE POLICY "Profile owners can answer questions"
ON public.anonymous_questions FOR UPDATE
USING (auth.uid() = profile_id);

-- Profile owners can delete questions
CREATE POLICY "Profile owners can delete questions"
ON public.anonymous_questions FOR DELETE
USING (auth.uid() = profile_id);

-- Tips table for creator monetization
CREATE TABLE public.post_tips (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  tipper_id UUID NOT NULL,
  receiver_id UUID NOT NULL,
  amount INTEGER NOT NULL DEFAULT 1,
  message TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.post_tips ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view tips" ON public.post_tips FOR SELECT USING (true);
CREATE POLICY "Authenticated users can tip" ON public.post_tips FOR INSERT TO authenticated WITH CHECK (auth.uid() = tipper_id);
CREATE POLICY "Users can view received tips" ON public.post_tips FOR SELECT USING (auth.uid() = receiver_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20260405153616_eb4027e8-cc08-4863-8b2a-25f83a213a4c.sql
-- ════════════════════════════════════════════════════════════════════════════


-- Voice Rooms
CREATE TABLE public.voice_rooms (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL DEFAULT 'Voice Room',
  created_by UUID NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.voice_room_participants (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id UUID REFERENCES public.voice_rooms(id) ON DELETE CASCADE NOT NULL,
  user_id UUID NOT NULL,
  is_muted BOOLEAN NOT NULL DEFAULT false,
  is_speaker BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, user_id)
);

-- Creator Subscriptions
CREATE TYPE public.subscription_tier AS ENUM ('supporter', 'superfan', 'vip');

CREATE TABLE public.creator_tiers (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  creator_id UUID NOT NULL,
  tier subscription_tier NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  price_credits INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(creator_id, tier)
);

CREATE TABLE public.creator_subscriptions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  subscriber_id UUID NOT NULL,
  creator_id UUID NOT NULL,
  tier_id UUID REFERENCES public.creator_tiers(id) ON DELETE CASCADE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  UNIQUE(subscriber_id, creator_id)
);

-- RLS
ALTER TABLE public.voice_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_room_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_subscriptions ENABLE ROW LEVEL SECURITY;

-- Voice rooms: anyone authenticated can view/join active rooms
CREATE POLICY "Anyone can view active voice rooms" ON public.voice_rooms FOR SELECT TO authenticated USING (is_active = true);
CREATE POLICY "Group members can create voice rooms" ON public.voice_rooms FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "Creator can update voice room" ON public.voice_rooms FOR UPDATE TO authenticated USING (auth.uid() = created_by);

CREATE POLICY "Anyone can view participants" ON public.voice_room_participants FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can join rooms" ON public.voice_room_participants FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can leave rooms" ON public.voice_room_participants FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can update own status" ON public.voice_room_participants FOR UPDATE TO authenticated USING (auth.uid() = user_id);

-- Creator tiers: public read, creator manages own
CREATE POLICY "Anyone can view creator tiers" ON public.creator_tiers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Creators manage own tiers" ON public.creator_tiers FOR INSERT TO authenticated WITH CHECK (auth.uid() = creator_id);
CREATE POLICY "Creators update own tiers" ON public.creator_tiers FOR UPDATE TO authenticated USING (auth.uid() = creator_id);

-- Subscriptions
CREATE POLICY "Users can view own subscriptions" ON public.creator_subscriptions FOR SELECT TO authenticated USING (auth.uid() = subscriber_id OR auth.uid() = creator_id);
CREATE POLICY "Users can subscribe" ON public.creator_subscriptions FOR INSERT TO authenticated WITH CHECK (auth.uid() = subscriber_id);
CREATE POLICY "Users can cancel own subscription" ON public.creator_subscriptions FOR UPDATE TO authenticated USING (auth.uid() = subscriber_id);

-- Enable realtime for voice rooms
ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_room_participants;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261004150000_voice_room_creator_can_end.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Ending a voice room sets is_active = false. The only SELECT policy shows active rooms,
-- and Postgres requires an updated row to stay visible, so the update was always refused.
-- Let creators see their own rooms (active or not) so they can end them.
CREATE POLICY "Creators can view their own voice rooms"
  ON public.voice_rooms
  FOR SELECT
  USING (auth.uid() = created_by);


-- ════════════════════════════════════════════════════════════════════════════
-- 20261005090000_fix_notification_triggers.sql
-- ════════════════════════════════════════════════════════════════════════════

-- 1. The notification trigger was attached twice to comments, likes and friendships,
--    so every comment and friend request created two identical notifications.
DROP TRIGGER IF EXISTS create_notification_on_comment ON public.comments;
DROP TRIGGER IF EXISTS create_notification_on_like ON public.likes;
DROP TRIGGER IF EXISTS create_notification_on_friendship ON public.friendships;

-- 2. Posts are liked through the reactions table, which had no notification trigger,
--    so reacting to someone's post never told them. Respects their "Likes" preference.
CREATE OR REPLACE FUNCTION public.notify_on_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  owner_id UUID;
  wants_it BOOLEAN;
  actor_name TEXT;
BEGIN
  SELECT user_id INTO owner_id FROM posts WHERE id = NEW.post_id;
  IF owner_id IS NULL OR owner_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  SELECT np.likes INTO wants_it FROM notification_preferences np WHERE np.user_id = owner_id;
  IF NOT COALESCE(wants_it, true) THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(full_name, 'Someone') INTO actor_name FROM profiles WHERE id = NEW.user_id;
  INSERT INTO notifications (user_id, type, content, related_id, actor_id)
  VALUES (
    owner_id,
    'like',
    actor_name || CASE WHEN NEW.reaction_type = 'like' THEN ' liked your post' ELSE ' reacted to your post' END,
    NEW.post_id,
    NEW.user_id
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_reaction_created ON public.reactions;
CREATE TRIGGER on_reaction_created
  AFTER INSERT ON public.reactions
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_reaction();


-- ════════════════════════════════════════════════════════════════════════════
-- 20261005120000_friend_and_member_counts.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Friendships and group memberships are only visible to the people in them, so a
-- profile showed "0 friends" to everyone else, mutual friends never appeared, and
-- groups showed "0 members" to non-members. These functions return just the counts
-- (and which of *your* friends you share), never anyone's full friend list.

CREATE OR REPLACE FUNCTION public.profile_friend_stats(_user_id uuid)
RETURNS TABLE (friend_count bigint, mutual_ids uuid[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH theirs AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS id
    FROM friendships f
    WHERE f.status = 'accepted' AND (f.user_id = _user_id OR f.friend_id = _user_id)
  ),
  mine AS (
    SELECT CASE WHEN f.user_id = auth.uid() THEN f.friend_id ELSE f.user_id END AS id
    FROM friendships f
    WHERE f.status = 'accepted' AND (f.user_id = auth.uid() OR f.friend_id = auth.uid())
  )
  SELECT
    (SELECT count(*) FROM theirs),
    CASE WHEN auth.uid() = _user_id THEN ARRAY[]::uuid[]
         ELSE ARRAY(SELECT id FROM theirs INTERSECT SELECT id FROM mine) END;
$$;

CREATE OR REPLACE FUNCTION public.group_member_counts(_group_ids uuid[])
RETURNS TABLE (group_id uuid, member_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT gm.group_id, count(*)
  FROM group_members gm
  WHERE gm.group_id = ANY(_group_ids)
  GROUP BY gm.group_id;
$$;

-- "People you may know": friends of your friends you aren't connected to yet,
-- ranked by how many friends you share. Returns ids and counts only.
CREATE OR REPLACE FUNCTION public.friend_suggestions(_limit integer DEFAULT 10)
RETURNS TABLE (user_id uuid, mutual_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH mine AS (
    SELECT CASE WHEN f.user_id = auth.uid() THEN f.friend_id ELSE f.user_id END AS id
    FROM friendships f
    WHERE f.status = 'accepted' AND (f.user_id = auth.uid() OR f.friend_id = auth.uid())
  ),
  connected AS (
    SELECT CASE WHEN f.user_id = auth.uid() THEN f.friend_id ELSE f.user_id END AS id
    FROM friendships f
    WHERE f.user_id = auth.uid() OR f.friend_id = auth.uid()
  ),
  friends_of_friends AS (
    SELECT CASE WHEN f.user_id = m.id THEN f.friend_id ELSE f.user_id END AS id, m.id AS via
    FROM friendships f
    JOIN mine m ON f.user_id = m.id OR f.friend_id = m.id
    WHERE f.status = 'accepted'
  )
  SELECT fof.id, count(DISTINCT fof.via)
  FROM friends_of_friends fof
  WHERE fof.id <> auth.uid() AND fof.id NOT IN (SELECT id FROM connected)
  GROUP BY fof.id
  ORDER BY count(DISTINCT fof.via) DESC
  LIMIT LEAST(GREATEST(_limit, 1), 50);
$$;

REVOKE ALL ON FUNCTION public.friend_suggestions(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.friend_suggestions(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.profile_friend_stats(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.group_member_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_friend_stats(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.group_member_counts(uuid[]) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261005130000_group_member_role_check.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Anyone could add themselves to any group as an "admin". Joining now only
-- makes you a member; the group's creator is the one who may add themselves as admin.
DROP POLICY IF EXISTS "Users can join groups" ON public.group_members;
CREATE POLICY "Users can join groups"
ON public.group_members
FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND (
    role = 'member'
    OR (
      role = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.groups g
        WHERE g.id = group_id AND g.created_by = auth.uid()
      )
    )
  )
);


-- ════════════════════════════════════════════════════════════════════════════
-- 20261006090000_post_cover_image.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Posts with several photos used to leave image_url empty. Use the first photo
-- as the cover, so profile photo grids, saved posts and previews can show them.
UPDATE public.posts
SET image_url = image_urls[1]
WHERE image_url IS NULL
  AND image_urls IS NOT NULL
  AND array_length(image_urls, 1) > 0;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261006120000_feed_newest_first.sql
-- ════════════════════════════════════════════════════════════════════════════

-- The feed used to sort by an engagement score that included "time since posted",
-- which changes every second. New posts landed below older liked ones, and because
-- scores moved between page loads, the same post could come back on the next page.
--
-- Now:
--   'all' and 'friends': newest first. The sort key is the post time (as a number),
--     which never changes, so paging is stable.
--   'digest': the most-engaged posts of the last 7 days (one page, no paging).
-- Expired posts ("auto-delete after 24h") are left out everywhere.
CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  post_stats AS (
    SELECT
      p.id, p.content, p.image_url, p.video_url, p.created_at, p.user_id,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      CASE
        WHEN _feed_filter = 'digest'
          THEN (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3)::numeric
        ELSE EXTRACT(EPOCH FROM p.created_at)::numeric
      END AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id) r ON r.post_id = p.id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
    WHERE (p.expires_at IS NULL OR p.expires_at > now())
      AND (
        _feed_filter IN ('all', 'digest')
        OR p.user_id = _user_id
        OR p.user_id IN (SELECT fid FROM friend_ids)
      )
      AND (_feed_filter <> 'digest' OR p.created_at > now() - interval '7 days')
  )
  SELECT
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count
  FROM post_stats ps
  WHERE _cursor_score IS NULL
     OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  ORDER BY ps.engagement_score DESC, ps.created_at DESC, ps.id DESC
  LIMIT _page_size;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261007090000_user_delete_set_null.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Deleting a user failed for anyone who had ever triggered a notification
-- (liked, commented, sent a friend request) or seen an ad: these links had no
-- ON DELETE rule. Keep the rows but forget who it was, so the account can go.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_actor_id_fkey;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_actor_id_fkey
  FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.ad_impressions DROP CONSTRAINT IF EXISTS ad_impressions_user_id_fkey;
ALTER TABLE public.ad_impressions
  ADD CONSTRAINT ad_impressions_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.ad_clicks DROP CONSTRAINT IF EXISTS ad_clicks_user_id_fkey;
ALTER TABLE public.ad_clicks
  ADD CONSTRAINT ad_clicks_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261008090000_delete_my_account.sql
-- ════════════════════════════════════════════════════════════════════════════

-- "Delete my account", as the Terms and Privacy Policy promise.
-- Signed-in users can delete only themselves. Deleting the auth user removes
-- their profile, posts, comments, messages, friendships and the rest through
-- ON DELETE CASCADE. A few tables store the user's id without a foreign key,
-- so they are cleared here first.
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  _me uuid := auth.uid();
BEGIN
  IF _me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.story_views WHERE viewer_id = _me;
  DELETE FROM public.post_tips WHERE tipper_id = _me OR receiver_id = _me;
  DELETE FROM public.voice_room_participants WHERE user_id = _me;
  DELETE FROM public.voice_rooms WHERE created_by = _me;
  DELETE FROM public.creator_subscriptions WHERE subscriber_id = _me OR creator_id = _me;
  DELETE FROM public.creator_tiers WHERE creator_id = _me;

  DELETE FROM auth.users WHERE id = _me;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261009090000_profile_details_post_location.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Details Facebook-style profiles and posts show:
-- "From <hometown>", birthday and relationship on the profile; "<place> · 2h" on posts.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS hometown text,
  ADD COLUMN IF NOT EXISTS birthday date,
  ADD COLUMN IF NOT EXISTS relationship_status text;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_relationship_status_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_relationship_status_check
  CHECK (relationship_status IS NULL OR relationship_status IN
    ('single', 'in_a_relationship', 'engaged', 'married', 'its_complicated'));

ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS location text;
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_location_length;
ALTER TABLE public.posts ADD CONSTRAINT posts_location_length CHECK (location IS NULL OR char_length(location) <= 80);


-- ════════════════════════════════════════════════════════════════════════════
-- 20261010090000_block_users.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Blocking, as the App Store and Google Play require for apps where people post.
--
-- When either person has blocked the other:
--   * neither sees the other's posts or comments (feed, profiles, post pages)
--   * neither can message, friend-request, comment on or react to the other's posts
--   * neither is suggested to the other as a friend
-- Blocking also ends any friendship or pending request between them.
--
-- The checks are "restrictive" policies, so they apply on top of the existing rules
-- without rewriting them.

CREATE INDEX IF NOT EXISTS blocks_blocked_blocker_idx ON public.blocks (blocked_id, blocker_id);

-- Whether you and _other have blocked each other (either way). Only ever answers
-- for the signed-in person, so it can't be used to look up other people's blocks.
CREATE OR REPLACE FUNCTION public.is_blocked_with(_other uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND _other IS NOT NULL AND EXISTS (
    SELECT 1 FROM blocks
    WHERE (blocker_id = auth.uid() AND blocked_id = _other)
       OR (blocker_id = _other AND blocked_id = auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.block_user(_target uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF _target IS NULL OR _target = me THEN RAISE EXCEPTION 'You can''t block yourself' USING ERRCODE = '22023'; END IF;

  INSERT INTO blocks (blocker_id, blocked_id) VALUES (me, _target) ON CONFLICT (blocker_id, blocked_id) DO NOTHING;
  DELETE FROM friendships
  WHERE (user_id = me AND friend_id = _target) OR (user_id = _target AND friend_id = me);
END;
$$;

REVOKE ALL ON FUNCTION public.is_blocked_with(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.block_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_blocked_with(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.block_user(uuid) TO authenticated;

-- Seeing posts and comments
DROP POLICY IF EXISTS "Hide posts across a block" ON public.posts;
CREATE POLICY "Hide posts across a block" ON public.posts
  AS RESTRICTIVE FOR SELECT
  USING (NOT public.is_blocked_with(user_id));

DROP POLICY IF EXISTS "Hide comments across a block" ON public.comments;
CREATE POLICY "Hide comments across a block" ON public.comments
  AS RESTRICTIVE FOR SELECT
  USING (NOT public.is_blocked_with(user_id));

-- Reaching each other
DROP POLICY IF EXISTS "No messages across a block" ON public.messages;
CREATE POLICY "No messages across a block" ON public.messages
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT public.is_blocked_with(receiver_id));

DROP POLICY IF EXISTS "No friend requests across a block" ON public.friendships;
CREATE POLICY "No friend requests across a block" ON public.friendships
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT public.is_blocked_with(CASE WHEN user_id = auth.uid() THEN friend_id ELSE user_id END));

DROP POLICY IF EXISTS "No comments across a block" ON public.comments;
CREATE POLICY "No comments across a block" ON public.comments
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT public.is_blocked_with((SELECT p.user_id FROM public.posts p WHERE p.id = post_id)));

DROP POLICY IF EXISTS "No reactions across a block" ON public.reactions;
CREATE POLICY "No reactions across a block" ON public.reactions
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT public.is_blocked_with((SELECT p.user_id FROM public.posts p WHERE p.id = post_id)));

-- The feed runs with owner rights (it skips the policies above), so it checks blocks itself.
-- Same function as 20261006120000_feed_newest_first.sql, plus the block check.
CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  blocked_ids AS (
    SELECT CASE WHEN b.blocker_id = _user_id THEN b.blocked_id ELSE b.blocker_id END AS bid
    FROM blocks b
    WHERE b.blocker_id = _user_id OR b.blocked_id = _user_id
  ),
  post_stats AS (
    SELECT
      p.id, p.content, p.image_url, p.video_url, p.created_at, p.user_id,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      CASE
        WHEN _feed_filter = 'digest'
          THEN (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3)::numeric
        ELSE EXTRACT(EPOCH FROM p.created_at)::numeric
      END AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id) r ON r.post_id = p.id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
    WHERE (p.expires_at IS NULL OR p.expires_at > now())
      AND p.user_id NOT IN (SELECT bid FROM blocked_ids)
      AND (
        _feed_filter IN ('all', 'digest')
        OR p.user_id = _user_id
        OR p.user_id IN (SELECT fid FROM friend_ids)
      )
      AND (_feed_filter <> 'digest' OR p.created_at > now() - interval '7 days')
  )
  SELECT
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count
  FROM post_stats ps
  WHERE _cursor_score IS NULL
     OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  ORDER BY ps.engagement_score DESC, ps.created_at DESC, ps.id DESC
  LIMIT _page_size;
$$;

-- Friend suggestions leave out anyone across a block.
CREATE OR REPLACE FUNCTION public.friend_suggestions(_limit integer DEFAULT 10)
RETURNS TABLE (user_id uuid, mutual_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH mine AS (
    SELECT CASE WHEN f.user_id = auth.uid() THEN f.friend_id ELSE f.user_id END AS id
    FROM friendships f
    WHERE f.status = 'accepted' AND (f.user_id = auth.uid() OR f.friend_id = auth.uid())
  ),
  connected AS (
    SELECT CASE WHEN f.user_id = auth.uid() THEN f.friend_id ELSE f.user_id END AS id
    FROM friendships f
    WHERE f.user_id = auth.uid() OR f.friend_id = auth.uid()
  ),
  friends_of_friends AS (
    SELECT CASE WHEN f.user_id = m.id THEN f.friend_id ELSE f.user_id END AS id, m.id AS via
    FROM friendships f
    JOIN mine m ON f.user_id = m.id OR f.friend_id = m.id
    WHERE f.status = 'accepted'
  )
  SELECT fof.id, count(DISTINCT fof.via)
  FROM friends_of_friends fof
  WHERE fof.id <> auth.uid()
    AND fof.id NOT IN (SELECT id FROM connected)
    AND NOT public.is_blocked_with(fof.id)
  GROUP BY fof.id
  ORDER BY count(DISTINCT fof.via) DESC
  LIMIT LEAST(GREATEST(_limit, 1), 50);
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261011090000_reel_replies_group_members.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Replies on Reels comments, and adding / removing people in groups.

-- Reels: a reply points at the comment it answers (threads are one level deep, as on
-- Instagram; replies to replies point at the same top comment).
ALTER TABLE public.reel_comments
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.reel_comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS reel_comments_parent_id_idx ON public.reel_comments (parent_id);

-- "Alice added you to Lagos Developers"
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type = ANY (ARRAY['like','comment','friend_request','friend_accepted','message','verification','group_added']));

-- Members add their friends; admins remove people and choose admins. The group's creator
-- can't be removed or demoted, and only the creator can remove or demote other admins.
-- These run with owner rights (members can't write other people's rows directly), so each
-- checks who is asking.

CREATE OR REPLACE FUNCTION public.add_group_member(_group uuid, _user uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  my_name text;
  group_name text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF _user IS NULL OR _user = me THEN RAISE EXCEPTION 'Choose someone else to add' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = _group AND user_id = me) THEN
    RAISE EXCEPTION 'Only members of this group can add people' USING ERRCODE = '42501';
  END IF;
  -- Friends only, so groups can't be used to pull in strangers.
  IF NOT EXISTS (
    SELECT 1 FROM friendships f
    WHERE f.status = 'accepted'
      AND ((f.user_id = me AND f.friend_id = _user) OR (f.user_id = _user AND f.friend_id = me))
  ) THEN
    RAISE EXCEPTION 'You can only add your friends' USING ERRCODE = '42501';
  END IF;

  INSERT INTO group_members (group_id, user_id, role)
  VALUES (_group, _user, 'member')
  ON CONFLICT (group_id, user_id) DO NOTHING;

  IF FOUND THEN
    SELECT full_name INTO my_name FROM profiles WHERE id = me;
    SELECT name INTO group_name FROM groups WHERE id = _group;
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    VALUES (_user, 'group_added', COALESCE(my_name, 'Someone') || ' added you to ' || COALESCE(group_name, 'a group'), _group, me);
  END IF;
END;
$$;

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
  IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = _group AND user_id = me AND role = 'admin') THEN
    RAISE EXCEPTION 'Only admins can remove people' USING ERRCODE = '42501';
  END IF;
  IF _user = creator THEN RAISE EXCEPTION 'The group''s creator can''t be removed' USING ERRCODE = '42501'; END IF;
  SELECT role INTO target_role FROM group_members WHERE group_id = _group AND user_id = _user;
  IF target_role = 'admin' AND me IS DISTINCT FROM creator THEN
    RAISE EXCEPTION 'Only the group''s creator can remove an admin' USING ERRCODE = '42501';
  END IF;
  DELETE FROM group_members WHERE group_id = _group AND user_id = _user;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_group_member_role(_group uuid, _user uuid, _role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  creator uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF _role NOT IN ('admin', 'member') THEN RAISE EXCEPTION 'Unknown role' USING ERRCODE = '22023'; END IF;
  SELECT created_by INTO creator FROM groups WHERE id = _group;
  IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = _group AND user_id = me AND role = 'admin') THEN
    RAISE EXCEPTION 'Only admins can change roles' USING ERRCODE = '42501';
  END IF;
  IF _role = 'member' AND (_user = creator OR me IS DISTINCT FROM creator) THEN
    RAISE EXCEPTION 'Only the group''s creator can remove an admin' USING ERRCODE = '42501';
  END IF;
  UPDATE group_members SET role = _role WHERE group_id = _group AND user_id = _user;
END;
$$;

REVOKE ALL ON FUNCTION public.add_group_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_group_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_group_member_role(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_group_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_group_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_group_member_role(uuid, uuid, text) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261012090000_group_invites.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Group invites, as on WhatsApp: adding someone to a group sends them an invite, and they're
-- only in the group once they accept it.

CREATE TABLE IF NOT EXISTS public.group_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_invites_user_idx ON public.group_invites (user_id);

ALTER TABLE public.group_invites ENABLE ROW LEVEL SECURITY;

-- You see invites sent to you and the ones you sent. Changes only happen through the
-- functions below.
DROP POLICY IF EXISTS "See your group invites" ON public.group_invites;
CREATE POLICY "See your group invites" ON public.group_invites
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR invited_by = auth.uid());

-- "Alice invited you to join Lagos Developers"
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type = ANY (ARRAY['like','comment','friend_request','friend_accepted','message','verification','group_added','group_invite']));

-- Adding a friend now invites them (same name as before, so nothing else changes).
CREATE OR REPLACE FUNCTION public.add_group_member(_group uuid, _user uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  my_name text;
  group_name text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF _user IS NULL OR _user = me THEN RAISE EXCEPTION 'Choose someone else to add' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = _group AND user_id = me) THEN
    RAISE EXCEPTION 'Only members of this group can add people' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM friendships f
    WHERE f.status = 'accepted'
      AND ((f.user_id = me AND f.friend_id = _user) OR (f.user_id = _user AND f.friend_id = me))
  ) THEN
    RAISE EXCEPTION 'You can only add your friends' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM group_members WHERE group_id = _group AND user_id = _user) THEN
    RAISE EXCEPTION 'They''re already in this group' USING ERRCODE = '23505';
  END IF;

  INSERT INTO group_invites (group_id, user_id, invited_by)
  VALUES (_group, _user, me)
  ON CONFLICT (group_id, user_id) DO NOTHING;

  IF FOUND THEN
    SELECT full_name INTO my_name FROM profiles WHERE id = me;
    SELECT name INTO group_name FROM groups WHERE id = _group;
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    VALUES (_user, 'group_invite', COALESCE(my_name, 'Someone') || ' invited you to join ' || COALESCE(group_name, 'a group'), _group, me);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_group_invite(_group uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  DELETE FROM group_invites WHERE group_id = _group AND user_id = me;
  IF NOT FOUND THEN RAISE EXCEPTION 'This invite is no longer available' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO group_members (group_id, user_id, role)
  VALUES (_group, me, 'member')
  ON CONFLICT (group_id, user_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.decline_group_invite(_group uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM group_invites WHERE group_id = _group AND user_id = auth.uid();
$$;

-- An invite stops mattering once you're in the group.
CREATE OR REPLACE FUNCTION public.clear_group_invite_on_join()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM group_invites WHERE group_id = NEW.group_id AND user_id = NEW.user_id;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS clear_group_invite_on_join ON public.group_members;
CREATE TRIGGER clear_group_invite_on_join
  AFTER INSERT ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION public.clear_group_invite_on_join();

REVOKE ALL ON FUNCTION public.accept_group_invite(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decline_group_invite(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clear_group_invite_on_join() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_group_invite(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decline_group_invite(uuid) TO authenticated;

-- So the invite list updates live.
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.group_invites;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL;
END $$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261013090000_group_chats.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Group chats (made in Messages, like WhatsApp groups) are separate from community groups
-- (the Groups tab). They share the group tables; is_chat tells them apart.
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS is_chat boolean NOT NULL DEFAULT false;

-- Group chats are private: only their members, the person who made them and people
-- invited can see them (community groups stay visible to everyone, as before).
DROP POLICY IF EXISTS "Group chats are private" ON public.groups;
CREATE POLICY "Group chats are private" ON public.groups
  AS RESTRICTIVE FOR SELECT
  USING (
    NOT is_chat
    OR created_by = auth.uid()
    OR public.is_group_member(auth.uid(), id)
    OR EXISTS (SELECT 1 FROM public.group_invites i WHERE i.group_id = groups.id AND i.user_id = auth.uid())
  );


-- ════════════════════════════════════════════════════════════════════════════
-- 20261014090000_feed_for_you_colour_posts.sql
-- ════════════════════════════════════════════════════════════════════════════

-- The feed's "For you" order, and coloured backgrounds for short text posts.

-- Coloured text posts (Facebook's "background" posts): the name of one of the app's
-- gradients, or null for an ordinary post.
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS background text;

-- The feed. Same as 20261010090000_block_users.sql, plus:
--   * 'foryou': everyone's posts (not only friends'), best first: likes and comments count,
--     your own and your friends' posts get a boost (so what you just shared shows first),
--     and newer posts weigh more (the score falls with age, as on Facebook and Instagram).
--   * returns the post's background.
-- The return type changes, so the old function has to go first.
DROP FUNCTION IF EXISTS public.get_ranked_posts(uuid, text, numeric, uuid, integer);

CREATE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint,
  background text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  blocked_ids AS (
    SELECT CASE WHEN b.blocker_id = _user_id THEN b.blocked_id ELSE b.blocker_id END AS bid
    FROM blocks b
    WHERE b.blocker_id = _user_id OR b.blocked_id = _user_id
  ),
  post_stats AS (
    SELECT
      p.id, p.content, p.image_url, p.video_url, p.created_at, p.user_id, p.background,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      CASE
        WHEN _feed_filter = 'digest'
          THEN (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3)::numeric
        WHEN _feed_filter = 'foryou'
          THEN round((
            (1 + COALESCE(r.cnt, 0) + COALESCE(c.cnt, 0) * 2
               + CASE WHEN p.user_id = _user_id OR p.user_id IN (SELECT fid FROM friend_ids) THEN 4 ELSE 0 END)
            / power(GREATEST(EXTRACT(EPOCH FROM (now() - p.created_at)) / 3600, 0) + 2, 1.3)
          )::numeric, 12)
        ELSE EXTRACT(EPOCH FROM p.created_at)::numeric
      END AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id) r ON r.post_id = p.id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
    WHERE (p.expires_at IS NULL OR p.expires_at > now())
      AND p.user_id NOT IN (SELECT bid FROM blocked_ids)
      AND (
        _feed_filter IN ('all', 'digest', 'foryou')
        OR p.user_id = _user_id
        OR p.user_id IN (SELECT fid FROM friend_ids)
      )
      AND (_feed_filter <> 'digest' OR p.created_at > now() - interval '7 days')
  )
  SELECT
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count, ps.background
  FROM post_stats ps
  WHERE _cursor_score IS NULL
     OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  ORDER BY ps.engagement_score DESC, ps.created_at DESC, ps.id DESC
  LIMIT _page_size;
$$;

REVOKE ALL ON FUNCTION public.get_ranked_posts(uuid, text, numeric, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ranked_posts(uuid, text, numeric, uuid, integer) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261015090000_group_chat_extras.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Group chats catch up with one-to-one chats: replies, reactions, editing your messages,
-- and group admins (not only whoever made the group) can change its name and picture.

-- Replying to a message: the message it quotes, which has to be in the same group.
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS reply_to uuid REFERENCES public.group_messages(id) ON DELETE SET NULL;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;

CREATE OR REPLACE FUNCTION public.check_group_message_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.reply_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM group_messages m WHERE m.id = NEW.reply_to AND m.group_id = NEW.group_id
  ) THEN
    RAISE EXCEPTION 'The message you are replying to is not in this group';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_group_message_reply ON public.group_messages;
CREATE TRIGGER check_group_message_reply
  BEFORE INSERT ON public.group_messages
  FOR EACH ROW EXECUTE FUNCTION public.check_group_message_reply();

-- Editing: only the text of your own message, and it's marked as edited.
CREATE OR REPLACE FUNCTION public.edit_group_message(_id uuid, _content text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(trim(_content), '') = '' THEN
    RAISE EXCEPTION 'A message can''t be empty';
  END IF;
  UPDATE group_messages
     SET content = trim(_content), edited_at = now()
   WHERE id = _id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You can only edit your own messages';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.edit_group_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_group_message(uuid, text) TO authenticated;

-- Reactions on group messages: one per person per message, seen by the group's members.
CREATE TABLE IF NOT EXISTS public.group_message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.group_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_message_reactions_message ON public.group_message_reactions(message_id);

ALTER TABLE public.group_message_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members see reactions in their groups" ON public.group_message_reactions;
CREATE POLICY "Members see reactions in their groups" ON public.group_message_reactions
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.group_messages m
    WHERE m.id = message_id AND public.is_group_member(auth.uid(), m.group_id)
  ));

DROP POLICY IF EXISTS "Members react in their groups" ON public.group_message_reactions;
CREATE POLICY "Members react in their groups" ON public.group_message_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.group_messages m
      WHERE m.id = message_id AND public.is_group_member(auth.uid(), m.group_id)
    )
  );

DROP POLICY IF EXISTS "People remove their own reactions" ON public.group_message_reactions;
CREATE POLICY "People remove their own reactions" ON public.group_message_reactions
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.group_message_reactions;
EXCEPTION WHEN duplicate_object THEN NULL;
END;
$$;

-- Changing the group's name, description and picture: its creator or any of its admins.
CREATE OR REPLACE FUNCTION public.update_group_details(_group uuid, _name text, _description text, _image_url text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(trim(_name), '') = '' THEN
    RAISE EXCEPTION 'The group needs a name';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM groups g WHERE g.id = _group AND g.created_by = auth.uid())
     AND NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = _group AND gm.user_id = auth.uid() AND gm.role = 'admin') THEN
    RAISE EXCEPTION 'Only group admins can change the group''s details';
  END IF;
  UPDATE groups
     SET name = left(trim(_name), 100),
         description = nullif(trim(coalesce(_description, '')), ''),
         image_url = _image_url
   WHERE id = _group;
END;
$$;

REVOKE ALL ON FUNCTION public.update_group_details(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_group_details(uuid, text, text, text) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261016090000_forward_star_messages.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Forwarding and starring messages, as on WhatsApp.

-- A forwarded message is labelled "Forwarded" in the chat it was sent on to.
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS forwarded boolean NOT NULL DEFAULT false;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS forwarded boolean NOT NULL DEFAULT false;

-- Starred messages: your own bookmarks, in one-to-one chats ('dm') or group chats ('group').
-- Only you can see your stars. Reading the starred message itself still goes through that
-- chat's own rules, so a star never shows you a message you can no longer see.
CREATE TABLE IF NOT EXISTS public.starred_messages (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id uuid NOT NULL,
  chat_kind text NOT NULL CHECK (chat_kind IN ('dm', 'group')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id)
);

ALTER TABLE public.starred_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "People see their own stars" ON public.starred_messages;
CREATE POLICY "People see their own stars" ON public.starred_messages
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "People star messages" ON public.starred_messages;
CREATE POLICY "People star messages" ON public.starred_messages
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "People unstar messages" ON public.starred_messages;
CREATE POLICY "People unstar messages" ON public.starred_messages
  FOR DELETE TO authenticated USING (user_id = auth.uid());


-- ════════════════════════════════════════════════════════════════════════════
-- 20261016100000_feed_closeness.sql
-- ════════════════════════════════════════════════════════════════════════════

-- For you: posts from the people you're closest to come first (likes, comments and messages
-- in the last 60 days), as Facebook ranks its feed. Same signature; only the score changes.
CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint,
  background text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  blocked_ids AS (
    SELECT CASE WHEN b.blocker_id = _user_id THEN b.blocked_id ELSE b.blocker_id END AS bid
    FROM blocks b
    WHERE b.blocker_id = _user_id OR b.blocked_id = _user_id
  ),
  -- How close you are to each person, as Facebook ranks it: what you've liked, commented on and
  -- messaged in the last 60 days. Their posts rise in For you.
  closeness AS (
    SELECT author, COUNT(*) AS n FROM (
      SELECT p.user_id AS author FROM reactions r JOIN posts p ON p.id = r.post_id
        WHERE r.user_id = _user_id AND r.created_at > now() - interval '60 days'
      UNION ALL
      SELECT p.user_id FROM comments c JOIN posts p ON p.id = c.post_id
        WHERE c.user_id = _user_id AND c.created_at > now() - interval '60 days'
      UNION ALL
      SELECT m.receiver_id FROM messages m
        WHERE m.sender_id = _user_id AND m.created_at > now() - interval '60 days'
    ) x
    WHERE author <> _user_id
    GROUP BY author
  ),
  post_stats AS (
    SELECT
      p.id, p.content, p.image_url, p.video_url, p.created_at, p.user_id, p.background,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      CASE
        WHEN _feed_filter = 'digest'
          THEN (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3)::numeric
        WHEN _feed_filter = 'foryou'
          THEN round((
            (1 + COALESCE(r.cnt, 0) + COALESCE(c.cnt, 0) * 2
               + CASE WHEN p.user_id = _user_id OR p.user_id IN (SELECT fid FROM friend_ids) THEN 4 ELSE 0 END
               + 3 * ln(1 + COALESCE((SELECT cl.n FROM closeness cl WHERE cl.author = p.user_id), 0)))
            / power(GREATEST(EXTRACT(EPOCH FROM (now() - p.created_at)) / 3600, 0) + 2, 1.3)
          )::numeric, 12)
        ELSE EXTRACT(EPOCH FROM p.created_at)::numeric
      END AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id) r ON r.post_id = p.id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
    WHERE (p.expires_at IS NULL OR p.expires_at > now())
      AND p.user_id NOT IN (SELECT bid FROM blocked_ids)
      AND (
        _feed_filter IN ('all', 'digest', 'foryou')
        OR p.user_id = _user_id
        OR p.user_id IN (SELECT fid FROM friend_ids)
      )
      AND (_feed_filter <> 'digest' OR p.created_at > now() - interval '7 days')
  )
  SELECT
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count, ps.background
  FROM post_stats ps
  WHERE _cursor_score IS NULL
     OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  ORDER BY ps.engagement_score DESC, ps.created_at DESC, ps.id DESC
  LIMIT _page_size;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261017090000_message_delivered.sql
-- ════════════════════════════════════════════════════════════════════════════

-- "Delivered" ticks, as on WhatsApp: two grey ticks once the message has reached the other
-- person's app (they had CloudBook open somewhere), blue once they've read it.
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

-- Messages already read were delivered too.
UPDATE public.messages SET delivered_at = created_at WHERE read AND delivered_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_undelivered ON public.messages (receiver_id) WHERE delivered_at IS NULL;

-- Called by the receiver's app: marks everything sent to them as delivered. It only touches
-- the caller's own incoming messages and only that one column.
CREATE OR REPLACE FUNCTION public.mark_messages_delivered()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE messages SET delivered_at = now()
  WHERE receiver_id = auth.uid() AND delivered_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.mark_messages_delivered() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_messages_delivered() TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261017100000_notification_controls.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Notifications, as on Facebook: remove one from your list, or turn off notifications about a
-- post (or anything else a notification is about).

-- Remove a notification from your own list.
DROP POLICY IF EXISTS "Users can delete their own notifications" ON public.notifications;
CREATE POLICY "Users can delete their own notifications"
  ON public.notifications FOR DELETE
  USING (auth.uid() = user_id);

-- What you've turned off notifications about (a post, a reel, a group...).
CREATE TABLE IF NOT EXISTS public.notification_mutes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  related_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, related_id)
);
ALTER TABLE public.notification_mutes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage their own notification mutes" ON public.notification_mutes;
CREATE POLICY "Users manage their own notification mutes"
  ON public.notification_mutes FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Every notification passes here first: a muted one is never created (so it never pushes either).
CREATE OR REPLACE FUNCTION public.skip_muted_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.related_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM notification_mutes m WHERE m.user_id = NEW.user_id AND m.related_id = NEW.related_id
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS skip_muted_notification ON public.notifications;
CREATE TRIGGER skip_muted_notification
  BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.skip_muted_notification();


-- ════════════════════════════════════════════════════════════════════════════
-- 20261018090000_web_push.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Push notifications that reach a locked phone or a closed app (Web Push).
--
-- Each phone or browser that allows notifications saves a subscription here. When a message,
-- group message or notification is created, the database asks the send-push function to
-- deliver it to every subscription of the person it's for. The function's address and a
-- shared secret live in private.push_config (filled in once, by hand; see docs/push-notifications.md).

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "See your own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "See your own push subscriptions" ON public.push_subscriptions
  FOR SELECT USING (auth.uid() = user_id);

-- Save this device for the signed-in person. A device that someone else used before moves
-- over to you (the endpoint is the device), so one phone never gets two people's alerts.
CREATE OR REPLACE FUNCTION public.save_push_subscription(_endpoint TEXT, _p256dh TEXT, _auth TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;
  IF _endpoint IS NULL OR _endpoint !~ '^https://' OR length(_endpoint) > 2000 THEN
    RAISE EXCEPTION 'Invalid push endpoint';
  END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES (auth.uid(), _endpoint, _p256dh, _auth)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = auth.uid(), p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, created_at = now();
END;
$$;

-- Forget this device (turning notifications off, or logging out).
CREATE OR REPLACE FUNCTION public.remove_push_subscription(_endpoint TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.push_subscriptions WHERE endpoint = _endpoint AND user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_push_subscription(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_push_subscription(TEXT) TO authenticated;

-- Where to send: the send-push function's URL and the secret it checks. Not reachable
-- through the API (the private schema isn't exposed).
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS private.push_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  function_url TEXT NOT NULL,
  secret TEXT NOT NULL
);

-- Hand one alert to send-push, if the person has a device and wants this kind of alert.
-- Never gets in the way of the message or notification itself: any problem is ignored.
CREATE OR REPLACE FUNCTION private.queue_push(_user UUID, _kind TEXT, _title TEXT, _body TEXT, _url TEXT, _tag TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  cfg private.push_config;
  prefs public.notification_preferences;
BEGIN
  SELECT * INTO cfg FROM private.push_config WHERE id = 1;
  IF cfg IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = _user) THEN RETURN; END IF;

  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = _user;
  IF FOUND THEN
    IF NOT prefs.push_enabled
      OR (_kind = 'message' AND NOT prefs.messages)
      OR (_kind = 'like' AND NOT prefs.likes)
      OR (_kind = 'comment' AND NOT prefs.comments)
      OR (_kind = 'friend_request' AND NOT prefs.friend_requests)
      OR (_kind = 'friend_accepted' AND NOT prefs.friend_accepted)
      OR (_kind = 'share' AND NOT prefs.shares) THEN
      RETURN;
    END IF;
  END IF;

  PERFORM net.http_post(
    url := cfg.function_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || cfg.secret),
    body := jsonb_build_object(
      'user_id', _user,
      'title', left(coalesce(_title, 'Ember'), 120),
      'body', left(coalesce(_body, ''), 240),
      'url', coalesce(_url, '/'),
      'tag', _tag
    )
  );
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.queue_push(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- What a message says on the lock screen: the text, or what kind of attachment it is.
CREATE OR REPLACE FUNCTION private.message_preview(_content TEXT, _image TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN coalesce(_content, '') ~ '^\[sticker\]' THEN 'Sent a sticker'
    WHEN coalesce(_content, '') <> '' THEN _content
    WHEN _image IS NOT NULL THEN 'Sent a photo'
    ELSE 'Sent a message'
  END;
$$;

-- A direct message: "Alice Johnson" / "See you at 6".
CREATE OR REPLACE FUNCTION private.push_on_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sender_name TEXT;
BEGIN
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

DROP TRIGGER IF EXISTS push_on_message ON public.messages;
CREATE TRIGGER push_on_message
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION private.push_on_message();

-- A group message, to everyone else in the group: "The Squad" / "Tunde: Who's in?".
CREATE OR REPLACE FUNCTION private.push_on_group_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sender_name TEXT;
  group_name TEXT;
  member UUID;
BEGIN
  SELECT split_part(coalesce(full_name, 'Someone'), ' ', 1) INTO sender_name FROM public.profiles WHERE id = NEW.user_id;
  SELECT name INTO group_name FROM public.groups WHERE id = NEW.group_id;
  FOR member IN
    SELECT user_id FROM public.group_members WHERE group_id = NEW.group_id AND user_id <> NEW.user_id
  LOOP
    PERFORM private.queue_push(
      member, 'message', coalesce(group_name, 'Group'),
      sender_name || ': ' || private.message_preview(NEW.content, NEW.image_url),
      '/messages?group=' || NEW.group_id, 'group-' || NEW.group_id
    );
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS push_on_group_message ON public.group_messages;
CREATE TRIGGER push_on_group_message
  AFTER INSERT ON public.group_messages
  FOR EACH ROW EXECUTE FUNCTION private.push_on_group_message();

-- Everything in the Notifications tab: likes, comments, friend requests, group invites...
CREATE OR REPLACE FUNCTION private.push_on_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link TEXT;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share') AND NEW.related_id IS NOT NULL THEN '/post/' || NEW.related_id
    WHEN NEW.type IN ('friend_request', 'friend_accepted') THEN '/friends'
    WHEN NEW.type IN ('group_added', 'group_invite') THEN '/groups'
    ELSE '/notifications'
  END;
  PERFORM private.queue_push(NEW.user_id, NEW.type, 'Ember', NEW.content, link, 'n-' || NEW.type || '-' || coalesce(NEW.related_id::text, NEW.id::text));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS push_on_notification ON public.notifications;
CREATE TRIGGER push_on_notification
  AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION private.push_on_notification();


-- ════════════════════════════════════════════════════════════════════════════
-- 20261019090000_viewers_highlights_tags_previews.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Story viewers, story highlights, tagging friends in posts, and blurred photo previews.

-- 1. Who watched your story: only the story's owner sees the list (and each viewer sees
--    their own view, so "seen" rings keep working). Before, anyone could read every view.
DROP POLICY IF EXISTS "Story views are viewable by everyone" ON public.story_views;
DROP POLICY IF EXISTS "Story owners and viewers see story views" ON public.story_views;
CREATE POLICY "Story owners and viewers see story views"
  ON public.story_views FOR SELECT
  USING (
    viewer_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_id AND s.user_id = auth.uid())
  );

-- 2. Story highlights: stories kept as circles on your profile ("Lagos 🌴", "Birthday").
CREATE TABLE IF NOT EXISTS public.story_highlights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 30),
  story_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(story_ids) <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS story_highlights_user_idx ON public.story_highlights (user_id, created_at);
ALTER TABLE public.story_highlights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Highlights are viewable by everyone" ON public.story_highlights;
CREATE POLICY "Highlights are viewable by everyone"
  ON public.story_highlights FOR SELECT USING (true);
DROP POLICY IF EXISTS "Users manage their own highlights" ON public.story_highlights;
CREATE POLICY "Users manage their own highlights"
  ON public.story_highlights FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. Tag friends in a post ("Ayo is with Tolu and 2 others"). Only the post's author can tag,
--    and only their friends; the author or the tagged person can remove a tag.
CREATE TABLE IF NOT EXISTS public.post_tags (
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS post_tags_user_idx ON public.post_tags (user_id);
ALTER TABLE public.post_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Post tags are viewable by everyone" ON public.post_tags;
CREATE POLICY "Post tags are viewable by everyone"
  ON public.post_tags FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authors tag their friends" ON public.post_tags;
CREATE POLICY "Authors tag their friends"
  ON public.post_tags FOR INSERT
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE f.status = 'accepted'
        AND ((f.user_id = auth.uid() AND f.friend_id = post_tags.user_id)
          OR (f.friend_id = auth.uid() AND f.user_id = post_tags.user_id))
    )
  );

DROP POLICY IF EXISTS "Authors and tagged people remove tags" ON public.post_tags;
CREATE POLICY "Authors and tagged people remove tags"
  ON public.post_tags FOR DELETE
  USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid())
  );

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type = ANY (ARRAY['like','comment','friend_request','friend_accepted','message','verification','group_added','group_invite','tag']));

-- "Ayo tagged you in a post"
CREATE OR REPLACE FUNCTION public.notify_post_tag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  author uuid;
  author_name text;
BEGIN
  SELECT p.user_id, pr.full_name INTO author, author_name
  FROM posts p LEFT JOIN profiles pr ON pr.id = p.user_id
  WHERE p.id = NEW.post_id;
  IF author IS NOT NULL AND author <> NEW.user_id THEN
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    VALUES (NEW.user_id, 'tag', COALESCE(author_name, 'Someone') || ' tagged you in a post', NEW.post_id, author);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_post_tag_created ON public.post_tags;
CREATE TRIGGER on_post_tag_created
  AFTER INSERT ON public.post_tags
  FOR EACH ROW EXECUTE FUNCTION public.notify_post_tag();

-- 4. Blurred previews of a post's photos (tiny images, one per photo in image_urls), shown
--    while the real photos load, as on Facebook.
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS image_previews TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_image_previews_size;
ALTER TABLE public.posts ADD CONSTRAINT posts_image_previews_size
  CHECK (cardinality(image_previews) <= 20 AND octet_length(array_to_string(image_previews, '')) <= 40000);


-- ════════════════════════════════════════════════════════════════════════════
-- 20261020090000_comment_likes.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Liking a comment, as on Facebook: "Like" under each comment, a count, and a notification
-- for the comment's author ("Ayo liked your comment").
CREATE TABLE IF NOT EXISTS public.comment_likes (
  comment_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE INDEX IF NOT EXISTS comment_likes_user_idx ON public.comment_likes (user_id);
ALTER TABLE public.comment_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Comment likes are viewable by everyone" ON public.comment_likes;
CREATE POLICY "Comment likes are viewable by everyone"
  ON public.comment_likes FOR SELECT USING (true);
DROP POLICY IF EXISTS "People like comments as themselves" ON public.comment_likes;
CREATE POLICY "People like comments as themselves"
  ON public.comment_likes FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "People remove their own comment likes" ON public.comment_likes;
CREATE POLICY "People remove their own comment likes"
  ON public.comment_likes FOR DELETE USING (auth.uid() = user_id);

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
  VALUES (author, 'like', COALESCE(liker_name, 'Someone') || ' liked your comment', post, NEW.user_id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- A notification problem never stops the like.
END;
$$;

DROP TRIGGER IF EXISTS on_comment_like_created ON public.comment_likes;
CREATE TRIGGER on_comment_like_created
  AFTER INSERT ON public.comment_likes
  FOR EACH ROW EXECUTE FUNCTION public.notify_comment_like();


-- ════════════════════════════════════════════════════════════════════════════
-- 20261020100000_push_test.sql
-- ════════════════════════════════════════════════════════════════════════════

-- "Test push notifications" (Admin dashboard): sends you a test alert through the same path as
-- real ones, and reports each step, so a broken setup says where it's broken.

-- Checks the setup and queues a test push to yourself. Returns what it found, and the id of the
-- request to send-push (to read its answer with push_test_result).
CREATE OR REPLACE FUNCTION public.push_test()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  me uuid := auth.uid();
  fn_url text;
  fn_secret text;
  fcm int;
  web int;
  push_on boolean;
  req bigint;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  SELECT count(*) FILTER (WHERE endpoint LIKE 'https://fcm.googleapis.com/v1/ember-device/%'),
         count(*) FILTER (WHERE endpoint NOT LIKE 'https://fcm.googleapis.com/v1/ember-device/%')
    INTO fcm, web
    FROM public.push_subscriptions WHERE user_id = me;
  SELECT push_enabled INTO push_on FROM public.notification_preferences WHERE user_id = me;

  BEGIN
    EXECUTE 'SELECT function_url, secret FROM private.push_config WHERE id = 1' INTO fn_url, fn_secret;
  EXCEPTION WHEN undefined_table OR invalid_schema_name THEN
    RETURN jsonb_build_object('setup', false, 'fcm', fcm, 'web', web, 'push_enabled', coalesce(push_on, true));
  END;
  IF fn_url IS NULL THEN
    RETURN jsonb_build_object('setup', true, 'config', false, 'fcm', fcm, 'web', web, 'push_enabled', coalesce(push_on, true));
  END IF;

  SELECT net.http_post(
    url := fn_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || fn_secret),
    body := jsonb_build_object('user_id', me, 'title', 'Ember', 'body', 'Test notification: push works 🎉', 'url', '/notifications', 'tag', 'push-test')
  ) INTO req;

  RETURN jsonb_build_object('setup', true, 'config', true, 'fcm', fcm, 'web', web,
    'push_enabled', coalesce(push_on, true), 'request', req, 'function_url', fn_url);
END;
$$;

-- What send-push answered to a test (null until it has answered). Written so this file runs
-- even where push was never set up (no pg_net yet).
CREATE OR REPLACE FUNCTION public.push_test_result(_request bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  EXECUTE 'SELECT jsonb_build_object(''status'', status_code, ''body'', left(content::text, 600), ''error'', error_msg, ''timed_out'', timed_out)
           FROM net._http_response WHERE id = $1'
    INTO result USING _request;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.push_test() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.push_test_result(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.push_test() TO authenticated;
GRANT EXECUTE ON FUNCTION public.push_test_result(bigint) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261107090000_groups_v2.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Groups, Facebook style: a category to browse by, private groups you ask to join (admins
-- approve), pinned posts, muting members, and admins deleting posts.

ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false;
ALTER TABLE public.groups DROP CONSTRAINT IF EXISTS groups_category_check;
ALTER TABLE public.groups ADD CONSTRAINT groups_category_check
  CHECK (category IS NULL OR category IN ('church', 'school', 'estate', 'hobbies', 'business', 'sports', 'family', 'other'));

ALTER TABLE public.group_posts ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
ALTER TABLE public.group_members ADD COLUMN IF NOT EXISTS muted_until timestamptz;

CREATE OR REPLACE FUNCTION public.is_group_admin(_user_id uuid, _group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = _group_id AND user_id = _user_id AND role = 'admin'
  )
$$;
REVOKE ALL ON FUNCTION public.is_group_admin(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_admin(uuid, uuid) TO authenticated;

-- Joining: anyone can join a public group; a private group only through an approved request
-- (approve_group_request) or an invite. The creator may still add themselves as admin.
DROP POLICY IF EXISTS "Users can join groups" ON public.group_members;
CREATE POLICY "Users can join groups"
ON public.group_members
FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND (
    (
      role = 'member'
      AND NOT EXISTS (SELECT 1 FROM public.groups g WHERE g.id = group_id AND g.is_private)
    )
    OR (
      role = 'admin'
      AND EXISTS (SELECT 1 FROM public.groups g WHERE g.id = group_id AND g.created_by = auth.uid())
    )
  )
);

-- Requests to join a private group.
CREATE TABLE IF NOT EXISTS public.group_join_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);
ALTER TABLE public.group_join_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "See your own requests, or a group's as its admin" ON public.group_join_requests;
CREATE POLICY "See your own requests, or a group's as its admin" ON public.group_join_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_group_admin(auth.uid(), group_id));

DROP POLICY IF EXISTS "Ask to join a private group" ON public.group_join_requests;
CREATE POLICY "Ask to join a private group" ON public.group_join_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.groups g WHERE g.id = group_id AND g.is_private)
    AND NOT public.is_group_member(auth.uid(), group_id)
  );

DROP POLICY IF EXISTS "Cancel your request, or decline one as admin" ON public.group_join_requests;
CREATE POLICY "Cancel your request, or decline one as admin" ON public.group_join_requests
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_group_admin(auth.uid(), group_id));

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
  IF NOT public.is_group_admin(auth.uid(), req.group_id) THEN
    RAISE EXCEPTION 'Only admins can approve requests' USING ERRCODE = '42501';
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

-- Posts: pinned ones (admins), muted members can't post, authors and admins can delete.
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
  IF NOT public.is_group_admin(auth.uid(), gid) THEN
    RAISE EXCEPTION 'Only admins can pin posts' USING ERRCODE = '42501';
  END IF;
  UPDATE group_posts SET pinned_at = CASE WHEN _pinned THEN now() ELSE NULL END WHERE id = _post;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_post_pinned(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_group_post_pinned(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.mute_group_member(_group uuid, _user uuid, _until timestamptz)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  creator uuid;
BEGIN
  IF NOT public.is_group_admin(auth.uid(), _group) THEN
    RAISE EXCEPTION 'Only admins can mute people' USING ERRCODE = '42501';
  END IF;
  SELECT created_by INTO creator FROM groups WHERE id = _group;
  IF _user = creator OR public.is_group_admin(_user, _group) THEN
    RAISE EXCEPTION 'Admins can''t be muted' USING ERRCODE = '42501';
  END IF;
  UPDATE group_members SET muted_until = _until WHERE group_id = _group AND user_id = _user;
END;
$$;
REVOKE ALL ON FUNCTION public.mute_group_member(uuid, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mute_group_member(uuid, uuid, timestamptz) TO authenticated;

DROP POLICY IF EXISTS "Group members can create posts" ON public.group_posts;
CREATE POLICY "Group members can create posts"
ON public.group_posts
FOR INSERT
WITH CHECK (
  auth.uid() = user_id
  AND public.is_group_member(auth.uid(), group_id)
  AND NOT EXISTS (
    SELECT 1 FROM public.group_members m
    WHERE m.group_id = group_posts.group_id AND m.user_id = auth.uid() AND m.muted_until > now()
  )
);

DROP POLICY IF EXISTS "Authors and admins delete group posts" ON public.group_posts;
CREATE POLICY "Authors and admins delete group posts"
ON public.group_posts
FOR DELETE
TO authenticated
USING (auth.uid() = user_id OR public.is_group_admin(auth.uid(), group_id));

-- A few member faces for a group page you haven't joined (public groups only; members see
-- everyone through group_members).
CREATE OR REPLACE FUNCTION public.group_member_preview(_group uuid, _limit integer DEFAULT 6)
RETURNS TABLE (user_id uuid, full_name text, avatar_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.full_name, p.avatar_url
  FROM group_members gm
  JOIN profiles p ON p.id = gm.user_id
  JOIN groups g ON g.id = gm.group_id
  WHERE gm.group_id = _group
    AND (NOT g.is_private OR public.is_group_member(auth.uid(), _group))
  ORDER BY (gm.role = 'admin') DESC, gm.joined_at
  LIMIT LEAST(GREATEST(_limit, 1), 12);
$$;
REVOKE ALL ON FUNCTION public.group_member_preview(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.group_member_preview(uuid, integer) TO authenticated;

CREATE INDEX IF NOT EXISTS group_posts_group_created_idx ON public.group_posts (group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS group_join_requests_group_idx ON public.group_join_requests (group_id);

-- Admins change a group's category and who can see it (Edit group).
CREATE OR REPLACE FUNCTION public.set_group_settings(_group uuid, _category text, _is_private boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_group_admin(auth.uid(), _group)
     AND NOT EXISTS (SELECT 1 FROM groups g WHERE g.id = _group AND g.created_by = auth.uid()) THEN
    RAISE EXCEPTION 'Only group admins can change the group''s settings' USING ERRCODE = '42501';
  END IF;
  UPDATE groups SET category = _category, is_private = _is_private WHERE id = _group;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_settings(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_group_settings(uuid, text, boolean) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261108090000_security_hardening.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Security review, November 2026. Fixes found by reading every table's access rules:
--   1. Signed-out visitors (the public "anon" key in the app) could read every post, comment,
--      story and online status. Every page needs you signed in, so anon gets nothing.
--   2. Anyone could give themselves the verified tick by editing their own profile.
--   3. Whoever received a message could rewrite it (its words, or who it's from); only marking
--      it read or delivered was meant.
--   4. Whoever sent a friend request could accept it themselves.
--   5. Online status was visible to everyone, not just friends.
--   6. Tips (who tipped whom, how much, the note) were readable by anyone.

-- 1. Nothing for signed-out visitors. Sign-up and sign-in go through Supabase Auth, not these
--    tables; server functions use the service role.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;

-- People using the app run as "authenticated"; the server's own functions (SECURITY DEFINER)
-- and the dashboard run as their owner, so the guards below only hold back people.
CREATE OR REPLACE FUNCTION public.acting_as_user()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT current_user IN ('authenticated', 'anon') $$;

-- 2. The verified tick comes from the server (100 friends) or an admin, never from yourself.
CREATE OR REPLACE FUNCTION public.guard_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF public.acting_as_user()
     AND NEW.is_verified IS DISTINCT FROM OLD.is_verified
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    NEW.is_verified := OLD.is_verified;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_profile_update ON public.profiles;
CREATE TRIGGER guard_profile_update BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_update();

-- 3. The sender may edit or unsend; the receiver may only mark it read or delivered.
--    Nobody changes who it's between or when it was sent.
CREATE OR REPLACE FUNCTION public.guard_message_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT public.acting_as_user() THEN RETURN NEW; END IF;
  IF NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A message''s sender, receiver and time can''t be changed' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS DISTINCT FROM OLD.sender_id
     AND (NEW.content IS DISTINCT FROM OLD.content
          OR NEW.image_url IS DISTINCT FROM OLD.image_url
          OR NEW.edited IS DISTINCT FROM OLD.edited
          OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
          OR NEW.reply_to IS DISTINCT FROM OLD.reply_to
          OR NEW.forwarded IS DISTINCT FROM OLD.forwarded
          OR NEW.expires_at IS DISTINCT FROM OLD.expires_at) THEN
    RAISE EXCEPTION 'Only the sender can change a message' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS DISTINCT FROM OLD.receiver_id
     AND (NEW.read IS DISTINCT FROM OLD.read OR NEW.delivered_at IS DISTINCT FROM OLD.delivered_at) THEN
    RAISE EXCEPTION 'Only the receiver can mark a message read' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_message_update ON public.messages;
CREATE TRIGGER guard_message_update BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_message_update();

-- 4. Only the person who was asked can accept a friend request, and nobody swaps the people.
CREATE OR REPLACE FUNCTION public.guard_friendship_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT public.acting_as_user() THEN RETURN NEW; END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.friend_id IS DISTINCT FROM OLD.friend_id THEN
    RAISE EXCEPTION 'A friendship''s people can''t be changed' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND auth.uid() IS DISTINCT FROM OLD.friend_id THEN
    RAISE EXCEPTION 'Only the person you asked can accept your request' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_friendship_update ON public.friendships;
CREATE TRIGGER guard_friendship_update BEFORE UPDATE ON public.friendships
  FOR EACH ROW EXECUTE FUNCTION public.guard_friendship_update();

-- 5. Online status: yours, and your friends'.
CREATE OR REPLACE FUNCTION public.is_friend_of(_other uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM friendships
    WHERE status = 'accepted'
      AND ((user_id = auth.uid() AND friend_id = _other) OR (user_id = _other AND friend_id = auth.uid()))
  );
$$;
REVOKE ALL ON FUNCTION public.is_friend_of(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_friend_of(uuid) TO authenticated;

DROP POLICY IF EXISTS "Anyone can view user status" ON public.user_status;
DROP POLICY IF EXISTS "You and your friends see your status" ON public.user_status;
CREATE POLICY "You and your friends see your status" ON public.user_status
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_friend_of(user_id));

-- 6. Tips: only the two people involved.
DROP POLICY IF EXISTS "Anyone can view tips" ON public.post_tips;
DROP POLICY IF EXISTS "Tippers see the tips they gave" ON public.post_tips;
CREATE POLICY "Tippers see the tips they gave" ON public.post_tips
  FOR SELECT TO authenticated
  USING (auth.uid() = tipper_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 20261108100000_usage_alerts.sql
-- ════════════════════════════════════════════════════════════════════════════

-- How close Ember is to the Supabase free plan's limits, for the Admin page, and a daily check
-- on the server that tells admins (a notification) once something passes 80%.
-- The database can measure its own size and how many people signed in this month; bandwidth
-- (egress) is only on Supabase's usage page, which the Admin card links to.

-- Notifications get three new kinds this month: usage alerts, @mentions and event reminders.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder'
]));

CREATE OR REPLACE FUNCTION public.admin_usage()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can see usage' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'db_limit_bytes', 500 * 1024 * 1024,
    'monthly_users', (SELECT count(*) FROM auth.users WHERE last_sign_in_at > now() - interval '30 days'),
    'monthly_users_limit', 50000,
    'total_users', (SELECT count(*) FROM auth.users),
    'largest_tables', COALESCE((
      SELECT jsonb_agg(t ORDER BY (t->>'bytes')::bigint DESC)
      FROM (
        SELECT jsonb_build_object('name', c.relname, 'bytes', pg_total_relation_size(c.oid)) AS t
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
        ORDER BY pg_total_relation_size(c.oid) DESC
        LIMIT 6
      ) s
    ), '[]'::jsonb),
    'checked_at', now()
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_usage() TO authenticated;

-- Once a day: past 80% of a limit, each admin gets a notification (at most one a day each).
CREATE OR REPLACE FUNCTION public.check_usage_limits()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u jsonb := public.admin_usage();
  db_pct numeric := round(100.0 * (u->>'db_bytes')::numeric / (u->>'db_limit_bytes')::numeric);
  mau_pct numeric := round(100.0 * (u->>'monthly_users')::numeric / (u->>'monthly_users_limit')::numeric);
  message text;
BEGIN
  IF db_pct < 80 AND mau_pct < 80 THEN RETURN; END IF;
  message := 'Supabase usage: '
    || CASE WHEN db_pct >= 80 THEN 'database ' || db_pct || '% full' ELSE '' END
    || CASE WHEN db_pct >= 80 AND mau_pct >= 80 THEN ', ' ELSE '' END
    || CASE WHEN mau_pct >= 80 THEN 'monthly users at ' || mau_pct || '% of the limit' ELSE '' END
    || '. Open Admin to see more.';
  INSERT INTO notifications (user_id, type, content)
  SELECT r.user_id, 'usage_alert', message
  FROM user_roles r
  WHERE r.role = 'admin'
    AND NOT EXISTS (
      SELECT 1 FROM notifications n
      WHERE n.user_id = r.user_id AND n.type = 'usage_alert' AND n.created_at > now() - interval '20 hours'
    );
END;
$$;
REVOKE ALL ON FUNCTION public.check_usage_limits() FROM PUBLIC, anon, authenticated;

-- Run it every morning (07:10 UTC) with pg_cron, where the project has it.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ember-usage-check';
  PERFORM cron.schedule('ember-usage-check', '10 7 * * *', 'SELECT public.check_usage_limits()');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron is not available here, so the daily usage check is not scheduled: %', SQLERRM;
END;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261108110000_mentions_close_friends_trending_reminders.sql
-- ════════════════════════════════════════════════════════════════════════════

-- November 2026 features: @mentions that notify, close friends for stories, trending hashtags,
-- and event reminders by push. (Post drafts live on the phone, so they need nothing here.)

-- ── @mentions ──────────────────────────────────────────────────────────────────────────────
-- The app writes a mention as @[Name](user id). When a post or comment with mentions is
-- created, each person mentioned gets a notification (and so a push): at most 10 a time,
-- never yourself, never across a block.
CREATE OR REPLACE FUNCTION public.notify_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mentioned uuid;
  author_name text;
  post_id uuid;
  what text;
BEGIN
  IF NEW.content IS NULL OR position('@[' in NEW.content) = 0 THEN RETURN NEW; END IF;
  SELECT COALESCE(full_name, 'Someone') INTO author_name FROM profiles WHERE id = NEW.user_id;
  IF TG_TABLE_NAME = 'posts' THEN
    post_id := NEW.id; what := 'a post';
  ELSE
    post_id := NEW.post_id; what := 'a comment';
  END IF;
  FOR mentioned IN
    SELECT DISTINCT (m[1])::uuid
    FROM regexp_matches(NEW.content, '@\[[^\]\n]{1,80}\]\(([0-9a-fA-F-]{36})\)', 'g') AS m
    LIMIT 10
  LOOP
    CONTINUE WHEN mentioned = NEW.user_id;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM profiles WHERE id = mentioned);
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM blocks
      WHERE (blocker_id = mentioned AND blocked_id = NEW.user_id) OR (blocker_id = NEW.user_id AND blocked_id = mentioned)
    );
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    VALUES (mentioned, 'mention', author_name || ' mentioned you in ' || what, post_id, NEW.user_id);
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- a mention must never stop the post or comment itself
END;
$$;

DROP TRIGGER IF EXISTS notify_mentions_on_post ON public.posts;
CREATE TRIGGER notify_mentions_on_post AFTER INSERT ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.notify_mentions();
DROP TRIGGER IF EXISTS notify_mentions_on_comment ON public.comments;
CREATE TRIGGER notify_mentions_on_comment AFTER INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_mentions();

-- ── Close friends for stories ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.close_friends (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friend_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, friend_id),
  CHECK (user_id <> friend_id)
);
ALTER TABLE public.close_friends ENABLE ROW LEVEL SECURITY;
-- Your list is yours alone: nobody can see whether they're on it.
DROP POLICY IF EXISTS "Your close friends list" ON public.close_friends;
CREATE POLICY "Your close friends list" ON public.close_friends
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND public.is_friend_of(friend_id));

ALTER TABLE public.stories ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'everyone';
ALTER TABLE public.stories DROP CONSTRAINT IF EXISTS stories_audience_check;
ALTER TABLE public.stories ADD CONSTRAINT stories_audience_check CHECK (audience IN ('everyone', 'close_friends'));

-- Whether you're on this person's close friends list (without showing anyone the list).
CREATE OR REPLACE FUNCTION public.is_close_friend_of(_owner uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM close_friends WHERE user_id = _owner AND friend_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.is_close_friend_of(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_close_friend_of(uuid) TO authenticated;

DROP POLICY IF EXISTS "Close friends stories" ON public.stories;
CREATE POLICY "Close friends stories" ON public.stories AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING (audience = 'everyone' OR user_id = auth.uid() OR public.is_close_friend_of(user_id));

-- ── Trending hashtags ──────────────────────────────────────────────────────────────────────
-- The most used #tags in recent posts. Runs as the person asking, so blocked people's posts
-- don't count for them.
CREATE OR REPLACE FUNCTION public.trending_hashtags(_days integer DEFAULT 7, _limit integer DEFAULT 10)
RETURNS TABLE (tag text, posts bigint)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT lower(m[1]) AS tag, count(DISTINCT p.id) AS posts
  FROM posts p, regexp_matches(p.content, '#(\w{2,40})', 'g') AS m
  WHERE p.created_at > now() - make_interval(days => LEAST(GREATEST(_days, 1), 30))
    AND p.content LIKE '%#%'
  GROUP BY 1
  ORDER BY 2 DESC, 1
  LIMIT LEAST(GREATEST(_limit, 1), 30);
$$;
REVOKE ALL ON FUNCTION public.trending_hashtags(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trending_hashtags(integer, integer) TO authenticated;
CREATE INDEX IF NOT EXISTS posts_created_at_idx ON public.posts (created_at DESC);

-- ── Event reminders by push ────────────────────────────────────────────────────────────────
-- A day before and an hour before, everyone going or interested (and the host) gets a
-- notification, which the push trigger sends to their phone. Each reminder once.
CREATE TABLE IF NOT EXISTS public.event_reminders_sent (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('day', 'hour')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id, kind)
);
ALTER TABLE public.event_reminders_sent ENABLE ROW LEVEL SECURITY; -- server only: no policies

CREATE OR REPLACE FUNCTION public.send_event_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sent integer := 0;
  r record;
BEGIN
  FOR r IN
    WITH due AS (
      SELECT e.id, e.name, e.start_date, e.location,
             CASE WHEN e.start_date <= now() + interval '75 minutes' THEN 'hour' ELSE 'day' END AS kind
      FROM events e
      WHERE (e.start_date > now() AND e.start_date <= now() + interval '75 minutes')
         OR (e.start_date > now() + interval '23 hours' AND e.start_date <= now() + interval '25 hours')
    ),
    people AS (
      SELECT d.*, rs.user_id FROM due d JOIN event_rsvps rs ON rs.event_id = d.id AND rs.status IN ('going', 'interested')
      UNION
      SELECT d.*, e.created_by FROM due d JOIN events e ON e.id = d.id WHERE e.created_by IS NOT NULL
    ),
    fresh AS (
      INSERT INTO event_reminders_sent (event_id, user_id, kind)
      SELECT id, user_id, kind FROM people
      ON CONFLICT DO NOTHING
      RETURNING event_id, user_id, kind
    )
    SELECT f.user_id, f.kind, p.id, p.name, p.location
    FROM fresh f JOIN people p ON p.id = f.event_id AND p.user_id = f.user_id
  LOOP
    INSERT INTO notifications (user_id, type, content, related_id)
    VALUES (
      r.user_id, 'event_reminder',
      r.name || CASE WHEN r.kind = 'hour' THEN ' starts within the hour' ELSE ' is tomorrow' END
        || COALESCE(' at ' || NULLIF(r.location, ''), ''),
      r.id
    );
    sent := sent + 1;
  END LOOP;
  RETURN sent;
END;
$$;
REVOKE ALL ON FUNCTION public.send_event_reminders() FROM PUBLIC, anon, authenticated;

-- Push links for the new kinds of notification.
CREATE OR REPLACE FUNCTION private.push_on_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link TEXT;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share', 'mention') AND NEW.related_id IS NOT NULL THEN '/post/' || NEW.related_id
    WHEN NEW.type IN ('friend_request', 'friend_accepted') THEN '/friends'
    WHEN NEW.type IN ('group_added', 'group_invite') THEN '/groups'
    WHEN NEW.type = 'event_reminder' THEN '/events'
    WHEN NEW.type = 'usage_alert' THEN '/admin'
    ELSE '/notifications'
  END;
  PERFORM private.queue_push(NEW.user_id, NEW.type, 'Ember', NEW.content, link, 'n-' || NEW.type || '-' || coalesce(NEW.related_id::text, NEW.id::text));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- Every 15 minutes, with pg_cron where the project has it.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ember-event-reminders';
  PERFORM cron.schedule('ember-event-reminders', '*/15 * * * *', 'SELECT public.send_event_reminders()');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron is not available here, so event reminders are not scheduled: %', SQLERRM;
END;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261109090000_stories_stickers_view_once_chat_themes.sql
-- ════════════════════════════════════════════════════════════════════════════

-- November 2026, part 2: story stickers (polls you can vote on, mentions, a post shared to a
-- story), view-once photos in chats, and chat themes both people see.

-- ── Story stickers ─────────────────────────────────────────────────────────────────────────
-- What's drawn on a story (text, drawing, time, place) is part of its picture. What you can
-- tap is kept here: a poll, people mentioned, or the post it shares. For example:
--   {"poll": {"question": "Jollof or fried rice?", "options": ["Jollof", "Fried rice"], "x": 0.5, "y": 0.7},
--    "mentions": [{"id": "<uuid>", "name": "Ada", "x": 0.3, "y": 0.4}],
--    "post_id": "<uuid>"}
ALTER TABLE public.stories ADD COLUMN IF NOT EXISTS overlay jsonb;

CREATE TABLE IF NOT EXISTS public.story_poll_votes (
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option smallint NOT NULL CHECK (option BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, user_id)
);
ALTER TABLE public.story_poll_votes ENABLE ROW LEVEL SECURITY;

-- You vote on stories you can see (the stories policies decide that), once, as yourself.
DROP POLICY IF EXISTS "Vote on story polls you can see" ON public.story_poll_votes;
CREATE POLICY "Vote on story polls you can see" ON public.story_poll_votes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_id));
-- The story's owner sees every vote; others see their own.
DROP POLICY IF EXISTS "See story poll votes" ON public.story_poll_votes;
CREATE POLICY "See story poll votes" ON public.story_poll_votes
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_id AND s.user_id = auth.uid()));

-- The results for everyone who voted: counts only, never who.
CREATE OR REPLACE FUNCTION public.story_poll_results(_story uuid)
RETURNS TABLE (option smallint, votes bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.option, count(*)
  FROM story_poll_votes v
  WHERE v.story_id = _story
    AND EXISTS (SELECT 1 FROM story_poll_votes mine WHERE mine.story_id = _story AND mine.user_id = auth.uid()
                UNION ALL SELECT 1 FROM stories s WHERE s.id = _story AND s.user_id = auth.uid())
  GROUP BY v.option;
$$;
REVOKE ALL ON FUNCTION public.story_poll_results(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.story_poll_results(uuid) TO authenticated;

-- A new kind of notification: mentioned in a story.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder', 'story_mention'
]));

-- People mentioned in a story are told (at most 10, never yourself, never across a block).
CREATE OR REPLACE FUNCTION public.notify_story_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mentioned uuid;
  author_name text;
BEGIN
  IF NEW.overlay IS NULL OR jsonb_typeof(NEW.overlay -> 'mentions') <> 'array' THEN RETURN NEW; END IF;
  SELECT COALESCE(full_name, 'Someone') INTO author_name FROM profiles WHERE id = NEW.user_id;
  FOR mentioned IN
    SELECT DISTINCT (m ->> 'id')::uuid FROM jsonb_array_elements(NEW.overlay -> 'mentions') AS m
    WHERE (m ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
    LIMIT 10
  LOOP
    CONTINUE WHEN mentioned = NEW.user_id;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM profiles WHERE id = mentioned);
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM blocks
      WHERE (blocker_id = mentioned AND blocked_id = NEW.user_id) OR (blocker_id = NEW.user_id AND blocked_id = mentioned)
    );
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    VALUES (mentioned, 'story_mention', author_name || ' mentioned you in their story', NEW.id, NEW.user_id);
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- a mention must never stop the story itself
END;
$$;
DROP TRIGGER IF EXISTS notify_story_mentions ON public.stories;
CREATE TRIGGER notify_story_mentions AFTER INSERT ON public.stories
  FOR EACH ROW EXECUTE FUNCTION public.notify_story_mentions();

-- ── View-once photos in chats ──────────────────────────────────────────────────────────────
-- The message itself has no picture (image_url stays empty); the picture's address is kept
-- here, where nobody can read it. The receiver opens it once through open_view_once, which
-- hands it over and forgets it.
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS view_once boolean NOT NULL DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS view_once_opened_at timestamptz;

CREATE TABLE IF NOT EXISTS public.view_once_media (
  message_id uuid PRIMARY KEY REFERENCES public.messages(id) ON DELETE CASCADE,
  url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.view_once_media ENABLE ROW LEVEL SECURITY;
-- Only the sender adds it, to their own view-once message. Nobody can read it (no SELECT policy).
DROP POLICY IF EXISTS "Senders add view-once media" ON public.view_once_media;
CREATE POLICY "Senders add view-once media" ON public.view_once_media
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND m.sender_id = auth.uid() AND m.view_once));

CREATE OR REPLACE FUNCTION public.open_view_once(_message uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM messages WHERE id = _message AND receiver_id = auth.uid() AND view_once AND view_once_opened_at IS NULL) THEN
    RETURN NULL;
  END IF;
  DELETE FROM view_once_media WHERE message_id = _message RETURNING url INTO link;
  UPDATE messages SET view_once_opened_at = now() WHERE id = _message;
  RETURN link;
END;
$$;
REVOKE ALL ON FUNCTION public.open_view_once(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_view_once(uuid) TO authenticated;

-- A view-once photo's push says so (the message has no text or picture of its own).
CREATE OR REPLACE FUNCTION private.message_preview(_content TEXT, _image TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN coalesce(_content, '') ~ '^\[sticker\]' THEN 'Sent a sticker'
    WHEN coalesce(_content, '') = '[view-once]' THEN 'Sent a view-once photo'
    WHEN coalesce(_content, '') <> '' THEN _content
    WHEN _image IS NOT NULL THEN 'Sent a photo'
    ELSE 'Sent a message'
  END;
$$;

-- ── Chat themes ────────────────────────────────────────────────────────────────────────────
-- One theme per chat, the same for both people (as on Messenger). user_a is the smaller id.
CREATE TABLE IF NOT EXISTS public.chat_themes (
  user_a uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  theme text NOT NULL CHECK (theme ~ '^[a-z0-9-]{1,32}$'),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
ALTER TABLE public.chat_themes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Both people in a chat see and set its theme" ON public.chat_themes;
CREATE POLICY "Both people in a chat see and set its theme" ON public.chat_themes
  FOR ALL TO authenticated
  USING (auth.uid() IN (user_a, user_b))
  WITH CHECK (auth.uid() IN (user_a, user_b) AND updated_by = auth.uid() AND NOT public.is_blocked_with(CASE WHEN auth.uid() = user_a THEN user_b ELSE user_a END));

-- Live updates when the other person changes the theme.
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_themes;
EXCEPTION WHEN OTHERS THEN NULL;
END;
$$;

-- Push links for the new kind of notification.
CREATE OR REPLACE FUNCTION private.push_on_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link TEXT;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share', 'mention') AND NEW.related_id IS NOT NULL THEN '/post/' || NEW.related_id
    WHEN NEW.type = 'story_mention' THEN '/'
    WHEN NEW.type IN ('friend_request', 'friend_accepted') THEN '/friends'
    WHEN NEW.type IN ('group_added', 'group_invite') THEN '/groups'
    WHEN NEW.type = 'event_reminder' THEN '/events'
    WHEN NEW.type = 'usage_alert' THEN '/admin'
    ELSE '/notifications'
  END;
  PERFORM private.queue_push(NEW.user_id, NEW.type, 'Ember', NEW.content, link, 'n-' || NEW.type || '-' || coalesce(NEW.related_id::text, NEW.id::text));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261109130000_messaging_like_whatsapp.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Messages like WhatsApp, part 2: pinned messages, message info (when it was read), documents,
-- polls and events in chats, delete for me, reply privately (a quote from a group), @mentions
-- in group chats, and two privacy settings: hide last seen, and read receipts.
-- Safe to run more than once.

-- ── Message info: when it was read ─────────────────────────────────────────────────────────
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS read_at timestamptz;

CREATE OR REPLACE FUNCTION public.stamp_message_read()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.read AND NOT COALESCE(OLD.read, false) AND NEW.read_at IS NULL THEN
    NEW.read_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS stamp_message_read ON public.messages;
CREATE TRIGGER stamp_message_read BEFORE UPDATE OF read ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.stamp_message_read();

-- ── Documents, polls, events and quotes ride on the message ────────────────────────────────
-- The message's text says what it is ("📄 Report.pdf", "📊 Poll: …", "📅 …"), so older
-- versions of the app still show something sensible.
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS file jsonb;   -- { url, name, size, type }
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS poll jsonb;   -- { question, options[], multiple }
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS event jsonb;  -- { title, starts_at, place }
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS quote jsonb;  -- { name, text, group_id, group_name }

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_extras_size;
ALTER TABLE public.messages ADD CONSTRAINT messages_extras_size CHECK (
  coalesce(pg_column_size(file), 0) < 2048 AND coalesce(pg_column_size(poll), 0) < 4096
  AND coalesce(pg_column_size(event), 0) < 2048 AND coalesce(pg_column_size(quote), 0) < 2048
);

-- Votes on a poll, and going / not going on an event (option 0 = going, 1 = can't go).
CREATE TABLE IF NOT EXISTS public.message_votes (
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option smallint NOT NULL CHECK (option BETWEEN 0 AND 11),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, option)
);
CREATE INDEX IF NOT EXISTS message_votes_message ON public.message_votes (message_id);
ALTER TABLE public.message_votes ENABLE ROW LEVEL SECURITY;

-- Only the two people in the chat see and cast votes, each their own.
CREATE OR REPLACE FUNCTION public.in_message_chat(_message uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM messages WHERE id = _message AND auth.uid() IN (sender_id, receiver_id));
$$;
REVOKE ALL ON FUNCTION public.in_message_chat(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.in_message_chat(uuid) TO authenticated;

DROP POLICY IF EXISTS "People in the chat see votes" ON public.message_votes;
CREATE POLICY "People in the chat see votes" ON public.message_votes
  FOR SELECT TO authenticated USING (public.in_message_chat(message_id));
DROP POLICY IF EXISTS "People in the chat vote" ON public.message_votes;
CREATE POLICY "People in the chat vote" ON public.message_votes
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.in_message_chat(message_id));
DROP POLICY IF EXISTS "People take back their vote" ON public.message_votes;
CREATE POLICY "People take back their vote" ON public.message_votes
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- ── Pinned messages (up to three a chat; both people see them) ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.chat_pins (
  message_id uuid PRIMARY KEY REFERENCES public.messages(id) ON DELETE CASCADE,
  user_a uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pinned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  pinned_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_a <= user_b)
);
CREATE INDEX IF NOT EXISTS chat_pins_chat ON public.chat_pins (user_a, user_b);
ALTER TABLE public.chat_pins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Both people see a chat's pins" ON public.chat_pins;
CREATE POLICY "Both people see a chat's pins" ON public.chat_pins
  FOR SELECT TO authenticated USING (auth.uid() IN (user_a, user_b));
DROP POLICY IF EXISTS "Both people pin in their chat" ON public.chat_pins;
CREATE POLICY "Both people pin in their chat" ON public.chat_pins
  FOR INSERT TO authenticated WITH CHECK (
    pinned_by = auth.uid() AND auth.uid() IN (user_a, user_b)
    AND EXISTS (
      SELECT 1 FROM public.messages m WHERE m.id = message_id
        AND least(m.sender_id, m.receiver_id) = user_a AND greatest(m.sender_id, m.receiver_id) = user_b
    )
    AND (SELECT count(*) FROM public.chat_pins p WHERE p.user_a = chat_pins.user_a AND p.user_b = chat_pins.user_b) < 3
  );
DROP POLICY IF EXISTS "Both people unpin in their chat" ON public.chat_pins;
CREATE POLICY "Both people unpin in their chat" ON public.chat_pins
  FOR DELETE TO authenticated USING (auth.uid() IN (user_a, user_b));

-- ── Delete for me ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.hidden_messages (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id)
);
ALTER TABLE public.hidden_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "People keep their own hidden messages" ON public.hidden_messages;
CREATE POLICY "People keep their own hidden messages" ON public.hidden_messages
  FOR ALL TO authenticated USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND public.in_message_chat(message_id));

-- ── Privacy: hide last seen; read receipts ─────────────────────────────────────────────────
-- Off on either side means neither sees the other's (as on WhatsApp).
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS hide_last_seen boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS read_receipts boolean NOT NULL DEFAULT true;

-- ── @mentions in group chats ───────────────────────────────────────────────────────────────
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS mentions uuid[];

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder', 'story_mention', 'group_mention'
]));

-- Members mentioned in a group message are told (at most 10, members only, never yourself).
CREATE OR REPLACE FUNCTION public.notify_group_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mentioned uuid;
  author_name text;
  chat_name text;
BEGIN
  IF NEW.mentions IS NULL OR cardinality(NEW.mentions) = 0 THEN RETURN NEW; END IF;
  SELECT COALESCE(full_name, 'Someone') INTO author_name FROM profiles WHERE id = NEW.user_id;
  SELECT name INTO chat_name FROM groups WHERE id = NEW.group_id;
  FOR mentioned IN SELECT DISTINCT u FROM unnest(NEW.mentions) AS u LIMIT 10 LOOP
    CONTINUE WHEN mentioned = NEW.user_id;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = NEW.group_id AND user_id = mentioned);
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    VALUES (mentioned, 'group_mention', author_name || ' mentioned you in ' || COALESCE(chat_name, 'a group'), NEW.group_id, NEW.user_id);
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- a mention must never stop the message itself
END;
$$;
DROP TRIGGER IF EXISTS notify_group_mentions ON public.group_messages;
CREATE TRIGGER notify_group_mentions AFTER INSERT ON public.group_messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_group_mentions();

-- Push links: a group mention opens that group's chat.
CREATE OR REPLACE FUNCTION private.push_on_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link TEXT;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share', 'mention') AND NEW.related_id IS NOT NULL THEN '/post/' || NEW.related_id
    WHEN NEW.type = 'story_mention' THEN '/'
    WHEN NEW.type = 'group_mention' AND NEW.related_id IS NOT NULL THEN '/messages?group=' || NEW.related_id
    WHEN NEW.type IN ('friend_request', 'friend_accepted') THEN '/friends'
    WHEN NEW.type IN ('group_added', 'group_invite') THEN '/groups'
    WHEN NEW.type = 'event_reminder' THEN '/events'
    WHEN NEW.type = 'usage_alert' THEN '/admin'
    ELSE '/notifications'
  END;
  PERFORM private.queue_push(NEW.user_id, NEW.type, 'Ember', NEW.content, link, 'n-' || NEW.type || '-' || coalesce(NEW.related_id::text, NEW.id::text));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- Live updates for votes and pins.
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.message_votes;
EXCEPTION WHEN OTHERS THEN NULL;
END;
$$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_pins;
EXCEPTION WHEN OTHERS THEN NULL;
END;
$$;

GRANT SELECT, INSERT, DELETE ON public.message_votes TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_pins TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.hidden_messages TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261110090000_group_chats_like_dms.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Group chats get what one-to-one chats have: documents, polls and events, pinned messages,
-- delete for me, and message info ("read by 4 of 6"). Safe to run more than once.

-- ── Documents, polls and events ────────────────────────────────────────────────────────────
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS file jsonb;   -- { url, name, size, type }
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS poll jsonb;   -- { question, options[], multiple }
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS event jsonb;  -- { title, starts_at, place }
ALTER TABLE public.group_messages DROP CONSTRAINT IF EXISTS group_messages_extras_size;
ALTER TABLE public.group_messages ADD CONSTRAINT group_messages_extras_size CHECK (
  coalesce(pg_column_size(file), 0) < 2048 AND coalesce(pg_column_size(poll), 0) < 4096 AND coalesce(pg_column_size(event), 0) < 2048
);

-- Whether you're in the group a message was sent in.
CREATE OR REPLACE FUNCTION public.in_group_message(_message uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM group_messages gm
    JOIN group_members m ON m.group_id = gm.group_id AND m.user_id = auth.uid()
    WHERE gm.id = _message
  );
$$;
REVOKE ALL ON FUNCTION public.in_group_message(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.in_group_message(uuid) TO authenticated;

-- Votes on a group poll, and going / can't go on a group event (option 0 = going).
CREATE TABLE IF NOT EXISTS public.group_message_votes (
  message_id uuid NOT NULL REFERENCES public.group_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option smallint NOT NULL CHECK (option BETWEEN 0 AND 11),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, option)
);
CREATE INDEX IF NOT EXISTS group_message_votes_message ON public.group_message_votes (message_id);
ALTER TABLE public.group_message_votes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members see group votes" ON public.group_message_votes;
CREATE POLICY "Members see group votes" ON public.group_message_votes
  FOR SELECT TO authenticated USING (public.in_group_message(message_id));
DROP POLICY IF EXISTS "Members vote" ON public.group_message_votes;
CREATE POLICY "Members vote" ON public.group_message_votes
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.in_group_message(message_id));
DROP POLICY IF EXISTS "Members take back their vote" ON public.group_message_votes;
CREATE POLICY "Members take back their vote" ON public.group_message_votes
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- ── Pinned messages (up to three a group; any member can pin or unpin) ──────────────────────
CREATE TABLE IF NOT EXISTS public.group_pins (
  message_id uuid PRIMARY KEY REFERENCES public.group_messages(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  pinned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  pinned_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_pins_group ON public.group_pins (group_id);
ALTER TABLE public.group_pins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members see pins" ON public.group_pins;
CREATE POLICY "Members see pins" ON public.group_pins
  FOR SELECT TO authenticated USING (public.is_group_member(auth.uid(), group_id));
DROP POLICY IF EXISTS "Members pin" ON public.group_pins;
CREATE POLICY "Members pin" ON public.group_pins
  FOR INSERT TO authenticated WITH CHECK (
    pinned_by = auth.uid() AND public.is_group_member(auth.uid(), group_id)
    AND EXISTS (SELECT 1 FROM public.group_messages gm WHERE gm.id = message_id AND gm.group_id = group_pins.group_id)
    AND (SELECT count(*) FROM public.group_pins p WHERE p.group_id = group_pins.group_id) < 3
  );
DROP POLICY IF EXISTS "Members unpin" ON public.group_pins;
CREATE POLICY "Members unpin" ON public.group_pins
  FOR DELETE TO authenticated USING (public.is_group_member(auth.uid(), group_id));

-- ── Delete for me ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.hidden_group_messages (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.group_messages(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id)
);
ALTER TABLE public.hidden_group_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "People keep their own hidden group messages" ON public.hidden_group_messages;
CREATE POLICY "People keep their own hidden group messages" ON public.hidden_group_messages
  FOR ALL TO authenticated USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND public.in_group_message(message_id));

-- ── Message info: who has read it ──────────────────────────────────────────────────────────
-- Each member's "read up to" time; a message is read by those whose time is after it.
ALTER TABLE public.group_members ADD COLUMN IF NOT EXISTS last_read_at timestamptz;

CREATE OR REPLACE FUNCTION public.mark_group_read(_group uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE group_members SET last_read_at = now() WHERE group_id = _group AND user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.mark_group_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_group_read(uuid) TO authenticated;

-- Live updates for votes and pins.
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.group_message_votes; EXCEPTION WHEN OTHERS THEN NULL; END; $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.group_pins; EXCEPTION WHEN OTHERS THEN NULL; END; $$;

GRANT SELECT, INSERT, DELETE ON public.group_message_votes TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.group_pins TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.hidden_group_messages TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261113090000_saved_collections.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Saved collections: folders for saved posts ("Recipes", "Ideas"), as on Facebook and Instagram.
-- Each person's collections are private to them. A saved post sits in at most one collection;
-- deleting a collection keeps its posts saved (they go back to All saved).

CREATE TABLE IF NOT EXISTS public.saved_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_collections_user_idx ON public.saved_collections (user_id, created_at);

ALTER TABLE public.saved_collections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "People manage their own collections" ON public.saved_collections;
CREATE POLICY "People manage their own collections" ON public.saved_collections
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.saved_posts
  ADD COLUMN IF NOT EXISTS collection_id uuid REFERENCES public.saved_collections(id) ON DELETE SET NULL;

-- Moving a saved post between collections is an update of your own row, into your own collection.
DROP POLICY IF EXISTS "Users can move their saved posts" ON public.saved_posts;
CREATE POLICY "Users can move their saved posts" ON public.saved_posts
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (collection_id IS NULL OR EXISTS (
      SELECT 1 FROM public.saved_collections c WHERE c.id = collection_id AND c.user_id = auth.uid()
    ))
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_collections TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261211090000_groups_v3.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261211120000_groups_last_member.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261211150000_comment_reactions.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261211180000_admin_takedown.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Admins can take down reported reels, comments and stories, as they already can posts.
-- Safe to run more than once.
DROP POLICY IF EXISTS "Admins can delete any reel" ON public.reels;
CREATE POLICY "Admins can delete any reel" ON public.reels
  FOR DELETE USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete any comment" ON public.comments;
CREATE POLICY "Admins can delete any comment" ON public.comments
  FOR DELETE USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete any reel comment" ON public.reel_comments;
CREATE POLICY "Admins can delete any reel comment" ON public.reel_comments
  FOR DELETE USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete any story" ON public.stories;
CREATE POLICY "Admins can delete any story" ON public.stories
  FOR DELETE USING (public.has_role(auth.uid(), 'admin'));


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212040000_admin_powers.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Admin powers: ban a person, remove anything, turn the verified badge on or off.
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- It also includes the takedown rules from 20261211180000_admin_takedown.sql, so running this
-- file alone is enough.

-- 1. Banned people ---------------------------------------------------------------------------

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS banned_at timestamptz;

CREATE OR REPLACE FUNCTION public.is_banned(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = _user AND banned_at IS NOT NULL);
$$;

-- Ban or unban someone. Banning also stops them signing in (auth.users.banned_until) and ends
-- their open sessions; their posts stay unless an admin removes them.
CREATE OR REPLACE FUNCTION public.admin_set_ban(_user uuid, _banned boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can do this';
  END IF;
  IF _user = auth.uid() THEN
    RAISE EXCEPTION 'You can''t ban yourself';
  END IF;
  UPDATE public.profiles SET banned_at = CASE WHEN _banned THEN now() ELSE NULL END WHERE id = _user;
  UPDATE auth.users SET banned_until = CASE WHEN _banned THEN 'infinity'::timestamptz ELSE NULL END WHERE id = _user;
  IF _banned THEN
    DELETE FROM auth.sessions WHERE user_id = _user;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_ban(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_ban(uuid, boolean) TO authenticated;

-- A banned person can't add anything new, even with a session that hasn't run out yet.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reels', 'reel_comments', 'stories', 'messages', 'group_posts',
                           'marketplace_listings', 'events', 'groups']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Banned people can''t post" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Banned people can''t post" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT public.is_banned(auth.uid()))',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- 2. Admins can remove anything --------------------------------------------------------------

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reels', 'reel_comments', 'stories', 'group_posts',
                           'marketplace_listings', 'events', 'groups', 'watch_videos']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Admins can remove anything" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Admins can remove anything" ON public.%I FOR DELETE TO authenticated USING (public.has_role(auth.uid(), ''admin''))',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- 3. The verified badge ----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_set_verified(_user uuid, _verified boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can do this';
  END IF;
  UPDATE public.profiles SET is_verified = _verified WHERE id = _user;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_verified(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_verified(uuid, boolean) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212050000_post_audience.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Who can see a post, as on Facebook: Public (everyone on Ember) or Friends (only your friends).
-- Old posts stay public. The author can change it any time from the post's ⋯ menu.

ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'public';
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_audience_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_audience_check CHECK (audience IN ('public', 'friends'));

-- A Friends post is hidden from everyone but the author and their friends, wherever it's read.
DROP POLICY IF EXISTS "Friends-only posts stay with friends" ON public.posts;
CREATE POLICY "Friends-only posts stay with friends" ON public.posts
  AS RESTRICTIVE FOR SELECT
  USING (audience = 'public' OR user_id = auth.uid() OR public.is_friend_of(user_id));

-- The ranked feed reads posts as the database owner, so it applies the same rule itself
-- (by who is signed in, not by the id the app passes).
CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint,
  background text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  blocked_ids AS (
    SELECT CASE WHEN b.blocker_id = _user_id THEN b.blocked_id ELSE b.blocker_id END AS bid
    FROM blocks b
    WHERE b.blocker_id = _user_id OR b.blocked_id = _user_id
  ),
  -- How close you are to each person, as Facebook ranks it: what you've liked, commented on and
  -- messaged in the last 60 days. Their posts rise in For you.
  closeness AS (
    SELECT author, COUNT(*) AS n FROM (
      SELECT p.user_id AS author FROM reactions r JOIN posts p ON p.id = r.post_id
        WHERE r.user_id = _user_id AND r.created_at > now() - interval '60 days'
      UNION ALL
      SELECT p.user_id FROM comments c JOIN posts p ON p.id = c.post_id
        WHERE c.user_id = _user_id AND c.created_at > now() - interval '60 days'
      UNION ALL
      SELECT m.receiver_id FROM messages m
        WHERE m.sender_id = _user_id AND m.created_at > now() - interval '60 days'
    ) x
    WHERE author <> _user_id
    GROUP BY author
  ),
  post_stats AS (
    SELECT
      p.id, p.content, p.image_url, p.video_url, p.created_at, p.user_id, p.background,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      CASE
        WHEN _feed_filter = 'digest'
          THEN (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3)::numeric
        WHEN _feed_filter = 'foryou'
          THEN round((
            (1 + COALESCE(r.cnt, 0) + COALESCE(c.cnt, 0) * 2
               + CASE WHEN p.user_id = _user_id OR p.user_id IN (SELECT fid FROM friend_ids) THEN 4 ELSE 0 END
               + 3 * ln(1 + COALESCE((SELECT cl.n FROM closeness cl WHERE cl.author = p.user_id), 0)))
            / power(GREATEST(EXTRACT(EPOCH FROM (now() - p.created_at)) / 3600, 0) + 2, 1.3)
          )::numeric, 12)
        ELSE EXTRACT(EPOCH FROM p.created_at)::numeric
      END AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id) r ON r.post_id = p.id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
    WHERE (p.expires_at IS NULL OR p.expires_at > now())
      AND p.user_id NOT IN (SELECT bid FROM blocked_ids)
      AND (p.audience = 'public' OR p.user_id = auth.uid() OR public.is_friend_of(p.user_id))
      AND (
        _feed_filter IN ('all', 'digest', 'foryou')
        OR p.user_id = _user_id
        OR p.user_id IN (SELECT fid FROM friend_ids)
      )
      AND (_feed_filter <> 'digest' OR p.created_at > now() - interval '7 days')
  )
  SELECT
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count, ps.background
  FROM post_stats ps
  WHERE _cursor_score IS NULL
     OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  ORDER BY ps.engagement_score DESC, ps.created_at DESC, ps.id DESC
  LIMIT _page_size;
$$;

NOTIFY pgrst, 'reload schema';


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212060000_view_once_kinds.sql
-- ════════════════════════════════════════════════════════════════════════════

-- View once for videos, voice notes and words too, not only photos. The message keeps a marker
-- ('[view-once:video]' and so on); what it carries waits in view_once_media until opened once.
-- The alert says what kind it is, never what's in it.
CREATE OR REPLACE FUNCTION private.message_preview(_content TEXT, _image TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN coalesce(_content, '') ~ '^\[sticker\]' THEN 'Sent a sticker'
    WHEN coalesce(_content, '') = '[view-once]' THEN 'Sent a view-once photo'
    WHEN coalesce(_content, '') = '[view-once:video]' THEN 'Sent a view-once video'
    WHEN coalesce(_content, '') = '[view-once:voice]' THEN 'Sent a view-once voice message'
    WHEN coalesce(_content, '') = '[view-once:text]' THEN 'Sent a view-once message'
    WHEN coalesce(_content, '') <> '' THEN _content
    WHEN _image IS NOT NULL THEN 'Sent a photo'
    ELSE 'Sent a message'
  END;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212070000_chat_mutes_group_posting.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212080000_for_you.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Update 8: For You for Reels and Watch. Safe to run more than once.
--
-- What you watch (how long, whether you finished, rewatched or skipped) is saved in small
-- batches from the app. Each feed is ranked in the database, per person:
--   your interest in the video's hashtags and creator (likes, comments, saves and finished
--   watches over the last 30 days) + how well the video holds people (finish rate, likes for
--   its views) + how new it is + a boost for friends,
-- minus what you've already seen and creators or hashtags you said you're not interested in.
-- About one in five is a newer or less-seen video, so new videos get a chance. With no history
-- yet, it comes down to recent and popular.

-- ─── What people watch ────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.media_views (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('reel', 'watch')),
  item_id uuid NOT NULL,
  seconds real NOT NULL DEFAULT 0 CHECK (seconds >= 0 AND seconds <= 36000),
  completed boolean NOT NULL DEFAULT false,
  rewatched boolean NOT NULL DEFAULT false,
  skipped boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_views_user_idx ON public.media_views (user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS media_views_item_idx ON public.media_views (kind, item_id, created_at DESC);
ALTER TABLE public.media_views ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Save your own views" ON public.media_views;
CREATE POLICY "Save your own views" ON public.media_views
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "See your own views" ON public.media_views;
CREATE POLICY "See your own views" ON public.media_views
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ─── "Not interested": fewer from a creator, or a hashtag ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.not_interested (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('creator', 'tag')),
  value text NOT NULL CHECK (length(value) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, value)
);
ALTER TABLE public.not_interested ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "You manage your own not interested list" ON public.not_interested;
CREATE POLICY "You manage your own not interested list" ON public.not_interested
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ─── Helpers ──────────────────────────────────────────────────────────────────────────────────
CREATE SCHEMA IF NOT EXISTS private;

-- The hashtags in a text, lower case, without the #.
CREATE OR REPLACE FUNCTION private.hashtags(_t text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(array_agg(DISTINCT lower(m[1])), '{}')
  FROM regexp_matches(coalesce(_t, ''), '#(\w{1,60})', 'g') AS m
  WHERE m[1] !~ '^\d+$';
$$;

-- What a person has shown interest in over the last 30 days: hashtags and creators, weighted.
CREATE OR REPLACE FUNCTION private.my_interests(_uid uuid)
RETURNS TABLE (kind text, key text, w double precision)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH signals AS (
    SELECT r.caption AS words, r.user_id AS creator, 3.0 AS w
      FROM reel_likes l JOIN reels r ON r.id = l.reel_id
      WHERE l.user_id = _uid AND l.created_at > now() - interval '30 days'
    UNION ALL
    SELECT r.caption, r.user_id, 4.0
      FROM reel_comments c JOIN reels r ON r.id = c.reel_id
      WHERE c.user_id = _uid AND c.created_at > now() - interval '30 days'
    UNION ALL
    SELECT v.title || ' ' || coalesce(v.description, ''), v.user_id, 3.0
      FROM watch_likes l JOIN watch_videos v ON v.id = l.video_id
      WHERE l.user_id = _uid AND l.created_at > now() - interval '30 days'
    UNION ALL
    SELECT v.title || ' ' || coalesce(v.description, ''), v.user_id, 4.0
      FROM watch_saves s JOIN watch_videos v ON v.id = s.video_id
      WHERE s.user_id = _uid AND s.created_at > now() - interval '30 days'
    UNION ALL
    SELECT v.title || ' ' || coalesce(v.description, ''), v.user_id, 4.0
      FROM watch_comments c JOIN watch_videos v ON v.id = c.video_id
      WHERE c.user_id = _uid AND c.created_at > now() - interval '30 days'
    UNION ALL
    SELECT r.caption, r.user_id,
           CASE WHEN m.skipped THEN -2.0 ELSE (CASE WHEN m.completed THEN 2.0 ELSE 0.5 END) + (CASE WHEN m.rewatched THEN 2.0 ELSE 0 END) END
      FROM media_views m JOIN reels r ON r.id = m.item_id
      WHERE m.user_id = _uid AND m.kind = 'reel' AND m.created_at > now() - interval '30 days'
    UNION ALL
    SELECT v.title || ' ' || coalesce(v.description, ''), v.user_id,
           CASE WHEN m.skipped THEN -2.0 ELSE (CASE WHEN m.completed THEN 2.0 ELSE 0.5 END) + (CASE WHEN m.rewatched THEN 2.0 ELSE 0 END) END
      FROM media_views m JOIN watch_videos v ON v.id = m.item_id
      WHERE m.user_id = _uid AND m.kind = 'watch' AND m.created_at > now() - interval '30 days'
  )
  SELECT 'tag', t, sum(s.w) FROM signals s, unnest(private.hashtags(s.words)) AS t GROUP BY t
  UNION ALL
  SELECT 'creator', s.creator::text, sum(s.w) FROM signals s GROUP BY s.creator;
$$;
REVOKE ALL ON FUNCTION private.my_interests(uuid) FROM PUBLIC, anon, authenticated;

-- ─── The ranked feeds ─────────────────────────────────────────────────────────────────────────
-- Both take the ids already shown in this session (to page without repeats) and return ids in
-- order, about every fifth an "explore" pick: newer or less-seen videos.

CREATE OR REPLACE FUNCTION public.for_you_reels(_limit integer DEFAULT 10, _exclude uuid[] DEFAULT '{}')
RETURNS TABLE (id uuid, score double precision, explore boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH interest AS (SELECT * FROM private.my_interests(auth.uid())),
  nope AS (SELECT n.kind, n.value FROM not_interested n WHERE n.user_id = auth.uid()),
  seen AS (
    SELECT DISTINCT m.item_id FROM media_views m
    WHERE m.user_id = auth.uid() AND m.kind = 'reel' AND m.created_at > now() - interval '21 days'
  ),
  pool AS (
    SELECT r.id, r.user_id, r.created_at, coalesce(r.likes_count, 0) AS likes, coalesce(r.views_count, 0) AS views,
           private.hashtags(r.caption) AS tags
    FROM reels r
    WHERE r.user_id <> auth.uid()
      AND NOT (r.id = ANY (coalesce(_exclude, '{}')))
      AND NOT public.is_blocked_with(r.user_id)
    ORDER BY r.created_at DESC
    LIMIT 400
  ),
  stats AS (
    SELECT m.item_id, count(*) AS n, avg(m.completed::int) AS done, avg(m.skipped::int) AS skip
    FROM media_views m
    WHERE m.kind = 'reel' AND m.item_id IN (SELECT pool.id FROM pool) AND m.created_at > now() - interval '30 days'
    GROUP BY m.item_id
  ),
  scored AS (
    SELECT p.id,
      coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'tag' AND i.key = ANY (p.tags)), 0)
      + 1.5 * coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'creator' AND i.key = p.user_id::text), 0)
      + 4 * coalesce(s.done, 0.3) - 3 * coalesce(s.skip, 0)
      + 6 * ln(1 + p.likes) / ln(10 + greatest(p.views, coalesce(s.n, 0)))
      + 4 * exp(-extract(epoch FROM now() - p.created_at) / (3600 * 72))
      + CASE WHEN public.is_friend_of(p.user_id) THEN 3 ELSE 0 END
      - CASE WHEN p.id IN (SELECT seen.item_id FROM seen) THEN 100 ELSE 0 END AS score,
      coalesce(s.n, 0) AS n,
      p.id IN (SELECT seen.item_id FROM seen) AS was_seen
    FROM pool p LEFT JOIN stats s ON s.item_id = p.id
    WHERE NOT EXISTS (
      SELECT 1 FROM nope
      WHERE (nope.kind = 'creator' AND nope.value = p.user_id::text) OR (nope.kind = 'tag' AND nope.value = ANY (p.tags))
    )
  ),
  top AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.score DESC) AS rn
    FROM scored sc ORDER BY sc.score DESC LIMIT greatest(1, ceil(_limit * 0.8)::int)
  ),
  pick AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.was_seen, sc.n, random()) AS rn
    FROM scored sc WHERE sc.id NOT IN (SELECT top.id FROM top)
    ORDER BY sc.was_seen, sc.n, random()
    LIMIT greatest(0, least(_limit, 50) - (SELECT count(*) FROM top))
  )
  SELECT u.id, u.score, u.explore FROM (
    SELECT top.id, top.score, false AS explore, top.rn::numeric AS pos FROM top
    UNION ALL
    SELECT pick.id, pick.score, true, pick.rn * 5 - 0.5 FROM pick
  ) u
  ORDER BY u.pos;
$$;
REVOKE ALL ON FUNCTION public.for_you_reels(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.for_you_reels(integer, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.for_you_watch(_limit integer DEFAULT 10, _exclude uuid[] DEFAULT '{}')
RETURNS TABLE (id uuid, score double precision, explore boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH interest AS (SELECT * FROM private.my_interests(auth.uid())),
  nope AS (SELECT n.kind, n.value FROM not_interested n WHERE n.user_id = auth.uid()),
  seen AS (
    SELECT DISTINCT m.item_id FROM media_views m
    WHERE m.user_id = auth.uid() AND m.kind = 'watch' AND m.completed AND m.created_at > now() - interval '30 days'
  ),
  pool AS (
    SELECT v.id, v.user_id, v.created_at, coalesce(v.likes_count, 0) AS likes, coalesce(v.views_count, 0) AS views,
           private.hashtags(v.title || ' ' || coalesce(v.description, '')) AS tags
    FROM watch_videos v
    WHERE NOT (v.id = ANY (coalesce(_exclude, '{}')))
      AND NOT public.is_blocked_with(v.user_id)
    ORDER BY v.created_at DESC
    LIMIT 400
  ),
  stats AS (
    SELECT m.item_id, count(*) AS n, avg(m.completed::int) AS done, avg(m.skipped::int) AS skip
    FROM media_views m
    WHERE m.kind = 'watch' AND m.item_id IN (SELECT pool.id FROM pool) AND m.created_at > now() - interval '30 days'
    GROUP BY m.item_id
  ),
  scored AS (
    SELECT p.id,
      coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'tag' AND i.key = ANY (p.tags)), 0)
      + 1.5 * coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'creator' AND i.key = p.user_id::text), 0)
      + 4 * coalesce(s.done, 0.3) - 3 * coalesce(s.skip, 0)
      + 6 * ln(1 + p.likes) / ln(10 + greatest(p.views, coalesce(s.n, 0)))
      + 4 * exp(-extract(epoch FROM now() - p.created_at) / (3600 * 24 * 7))
      + CASE WHEN public.is_friend_of(p.user_id) THEN 3 ELSE 0 END
      -- Your own videos stay in the list, lower down.
      - CASE WHEN p.user_id = auth.uid() THEN 5 ELSE 0 END
      - CASE WHEN p.id IN (SELECT seen.item_id FROM seen) THEN 50 ELSE 0 END AS score,
      coalesce(s.n, 0) AS n,
      p.id IN (SELECT seen.item_id FROM seen) AS was_seen
    FROM pool p LEFT JOIN stats s ON s.item_id = p.id
    WHERE NOT EXISTS (
      SELECT 1 FROM nope
      WHERE (nope.kind = 'creator' AND nope.value = p.user_id::text) OR (nope.kind = 'tag' AND nope.value = ANY (p.tags))
    )
  ),
  top AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.score DESC) AS rn
    FROM scored sc ORDER BY sc.score DESC LIMIT greatest(1, ceil(_limit * 0.8)::int)
  ),
  pick AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.was_seen, sc.n, random()) AS rn
    FROM scored sc WHERE sc.id NOT IN (SELECT top.id FROM top)
    ORDER BY sc.was_seen, sc.n, random()
    LIMIT greatest(0, least(_limit, 50) - (SELECT count(*) FROM top))
  )
  SELECT u.id, u.score, u.explore FROM (
    SELECT top.id, top.score, false AS explore, top.rn::numeric AS pos FROM top
    UNION ALL
    SELECT pick.id, pick.score, true, pick.rn * 5 - 0.5 FROM pick
  ) u
  ORDER BY u.pos;
$$;
REVOKE ALL ON FUNCTION public.for_you_watch(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.for_you_watch(integer, uuid[]) TO authenticated;

-- "Up next" on a Watch video: others that share its hashtags or creator, then popular and new.
CREATE OR REPLACE FUNCTION public.related_watch(_video uuid, _limit integer DEFAULT 10)
RETURNS TABLE (id uuid, score double precision)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH this AS (
    SELECT v.user_id, private.hashtags(v.title || ' ' || coalesce(v.description, '')) AS tags
    FROM watch_videos v WHERE v.id = _video
  ),
  nope AS (SELECT n.kind, n.value FROM not_interested n WHERE n.user_id = auth.uid())
  SELECT v.id,
    3.0 * coalesce(cardinality(ARRAY(
      SELECT unnest(private.hashtags(v.title || ' ' || coalesce(v.description, ''))) INTERSECT SELECT unnest((SELECT tags FROM this))
    )), 0)
    + CASE WHEN v.user_id = (SELECT user_id FROM this) THEN 2 ELSE 0 END
    + ln(1 + coalesce(v.views_count, 0)) * 0.5 + ln(1 + coalesce(v.likes_count, 0))
    + 2 * exp(-extract(epoch FROM now() - v.created_at) / (3600 * 24 * 14)) AS score
  FROM watch_videos v
  WHERE v.id <> _video
    AND NOT public.is_blocked_with(v.user_id)
    AND NOT EXISTS (
      SELECT 1 FROM nope
      WHERE (nope.kind = 'creator' AND nope.value = v.user_id::text)
         OR (nope.kind = 'tag' AND nope.value = ANY (private.hashtags(v.title || ' ' || coalesce(v.description, ''))))
    )
  ORDER BY score DESC
  LIMIT least(_limit, 30);
$$;
REVOKE ALL ON FUNCTION public.related_watch(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.related_watch(uuid, integer) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212090000_reshare_to_story.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212100000_speed_indexes.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212120000_birthdays_wrapped.sql
-- ════════════════════════════════════════════════════════════════════════════

-- The new Ember app (update 9): who can see your birthday, and Ember Wrapped.
-- Safe to run more than once; changes no existing data.

-- Who sees your birthday: everyone, friends (the default) or only you.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS birthday_visibility text NOT NULL DEFAULT 'friends';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_birthday_visibility_check') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_birthday_visibility_check
      CHECK (birthday_visibility IN ('everyone', 'friends', 'only_me'));
  END IF;
END $$;

-- Ember Wrapped: your own numbers for a month or a year, worked out on the server so the
-- phone downloads a few numbers, not every message. Only ever about the person asking.
CREATE OR REPLACE FUNCTION public.my_wrapped(p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  out jsonb;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Sign in first';
  END IF;
  IF p_to <= p_from OR p_to - p_from > interval '400 days' THEN
    RAISE EXCEPTION 'Pick a month or a year';
  END IF;

  SELECT jsonb_build_object(
    'posts', (SELECT count(*) FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to),
    'photos', (SELECT count(*) FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to
                 AND (image_url IS NOT NULL OR coalesce(array_length(image_urls, 1), 0) > 0)),
    'reels', (SELECT count(*) FROM reels WHERE user_id = me AND created_at >= p_from AND created_at < p_to),
    'stories', (SELECT count(*) FROM stories WHERE user_id = me AND created_at >= p_from AND created_at < p_to),
    'reactions', (SELECT count(*) FROM reactions r JOIN posts p ON p.id = r.post_id
                   WHERE p.user_id = me AND r.user_id <> me AND r.created_at >= p_from AND r.created_at < p_to)
                 + (SELECT count(*) FROM reel_likes l JOIN reels x ON x.id = l.reel_id
                   WHERE x.user_id = me AND l.user_id <> me AND l.created_at >= p_from AND l.created_at < p_to),
    'comments', (SELECT count(*) FROM comments c JOIN posts p ON p.id = c.post_id
                  WHERE p.user_id = me AND c.user_id <> me AND c.created_at >= p_from AND c.created_at < p_to),
    'story_views', (SELECT count(*) FROM story_views v JOIN stories s ON s.id = v.story_id
                     WHERE s.user_id = me AND v.viewer_id <> me AND v.viewed_at >= p_from AND v.viewed_at < p_to),
    'messages', (SELECT count(*) FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to),
    'people', (SELECT count(DISTINCT receiver_id) FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to),
    'new_friends', (SELECT count(*) FROM friendships WHERE status = 'accepted' AND (user_id = me OR friend_id = me)
                     AND coalesce(updated_at, created_at) >= p_from AND coalesce(updated_at, created_at) < p_to),
    'top_friend', (
      SELECT jsonb_build_object('id', pr.id, 'name', pr.full_name, 'avatar', pr.avatar_url, 'messages', t.n)
      FROM (
        SELECT CASE WHEN sender_id = me THEN receiver_id ELSE sender_id END AS other, count(*) AS n
        FROM messages
        WHERE (sender_id = me OR receiver_id = me) AND sender_id <> receiver_id
          AND created_at >= p_from AND created_at < p_to AND deleted_at IS NULL
        GROUP BY 1 ORDER BY 2 DESC LIMIT 1
      ) t JOIN profiles pr ON pr.id = t.other
    ),
    'top_post', (
      SELECT jsonb_build_object('id', p.id, 'content', left(coalesce(p.content, ''), 160),
                                'image', coalesce(p.image_url, p.image_urls[1]), 'reactions', count(r.id))
      FROM posts p LEFT JOIN reactions r ON r.post_id = p.id AND r.user_id <> me
      WHERE p.user_id = me AND p.created_at >= p_from AND p.created_at < p_to
      GROUP BY p.id ORDER BY count(r.id) DESC, p.created_at DESC LIMIT 1
    ),
    'active_days', (SELECT count(DISTINCT d) FROM (
        SELECT created_at::date AS d FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to
        UNION SELECT created_at::date FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to
        UNION SELECT created_at::date FROM stories WHERE user_id = me AND created_at >= p_from AND created_at < p_to
        UNION SELECT created_at::date FROM reels WHERE user_id = me AND created_at >= p_from AND created_at < p_to
      ) days),
    'busiest_weekday', (SELECT w FROM (
        SELECT extract(isodow FROM created_at)::int AS w FROM posts WHERE user_id = me AND created_at >= p_from AND created_at < p_to
        UNION ALL SELECT extract(isodow FROM created_at)::int FROM messages WHERE sender_id = me AND created_at >= p_from AND created_at < p_to
      ) x GROUP BY w ORDER BY count(*) DESC LIMIT 1)
  ) INTO out;
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION public.my_wrapped(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_wrapped(timestamptz, timestamptz) TO authenticated;

-- Separate notification settings on Android: each alert now says what kind it is (message,
-- like, comment…), so the new app can put it in its own channel, each with its own sound and
-- switch in Android's settings. Otherwise unchanged.
CREATE OR REPLACE FUNCTION private.queue_push(_user UUID, _kind TEXT, _title TEXT, _body TEXT, _url TEXT, _tag TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  cfg private.push_config;
  prefs public.notification_preferences;
BEGIN
  SELECT * INTO cfg FROM private.push_config WHERE id = 1;
  IF cfg IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = _user) THEN RETURN; END IF;

  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = _user;
  IF FOUND THEN
    IF NOT prefs.push_enabled
      OR (_kind = 'message' AND NOT prefs.messages)
      OR (_kind = 'like' AND NOT prefs.likes)
      OR (_kind = 'comment' AND NOT prefs.comments)
      OR (_kind = 'friend_request' AND NOT prefs.friend_requests)
      OR (_kind = 'friend_accepted' AND NOT prefs.friend_accepted)
      OR (_kind = 'share' AND NOT prefs.shares) THEN
      RETURN;
    END IF;
  END IF;

  PERFORM net.http_post(
    url := cfg.function_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || cfg.secret),
    body := jsonb_build_object(
      'user_id', _user,
      'kind', coalesce(_kind, ''),
      'title', left(coalesce(_title, 'Ember'), 120),
      'body', left(coalesce(_body, ''), 240),
      'url', coalesce(_url, '/'),
      'tag', _tag
    )
  );
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.queue_push(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Screenshot blocking you switch on for a chat: one setting per pair, for both phones in it.
CREATE TABLE IF NOT EXISTS public.chat_privacy (
  user_a uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  no_screenshots boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
ALTER TABLE public.chat_privacy ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Both people in a chat see and set its privacy" ON public.chat_privacy;
CREATE POLICY "Both people in a chat see and set its privacy" ON public.chat_privacy
  FOR ALL TO authenticated
  USING (auth.uid() IN (user_a, user_b))
  WITH CHECK (auth.uid() IN (user_a, user_b) AND updated_by = auth.uid());
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_privacy;
EXCEPTION WHEN OTHERS THEN NULL;
END;
$$;

-- Live location: where you are, for a time you choose, seen only by the person you share with.
CREATE TABLE IF NOT EXISTS public.live_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shared_with uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  accuracy double precision,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  stopped boolean NOT NULL DEFAULT false,
  CHECK (expires_at <= started_at + interval '8 hours 5 minutes')
);
CREATE INDEX IF NOT EXISTS live_locations_pair_idx ON public.live_locations (user_id, shared_with, started_at DESC);
ALTER TABLE public.live_locations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Live location: the sharer and the person it's shared with" ON public.live_locations;
CREATE POLICY "Live location: the sharer and the person it's shared with" ON public.live_locations
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR auth.uid() = shared_with);
DROP POLICY IF EXISTS "Live location: only the sharer starts it" ON public.live_locations;
CREATE POLICY "Live location: only the sharer starts it" ON public.live_locations
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND NOT public.is_blocked_with(shared_with));
DROP POLICY IF EXISTS "Live location: only the sharer moves or stops it" ON public.live_locations;
CREATE POLICY "Live location: only the sharer moves or stops it" ON public.live_locations
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Live location: only the sharer deletes it" ON public.live_locations;
CREATE POLICY "Live location: only the sharer deletes it" ON public.live_locations
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_locations;
EXCEPTION WHEN OTHERS THEN NULL;
END;
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212150000_moderation_tools.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Moderation tools (update 12): moderators, timed suspensions, warnings, a person lookup, an
-- admin log, announcements, banned words with a review queue, and spam limits.
-- Run once in the Supabase SQL editor. Safe to run more than once. Nobody's private messages are
-- read by any of this.

-- 0. Who is staff --------------------------------------------------------------------------------
-- Admins can do everything here. Moderators can handle reports, remove posts and comments, warn
-- people, limit spam and review held posts; they can't ban, suspend, give badges, make
-- announcements, change the banned words or pick other moderators.

CREATE OR REPLACE FUNCTION public.is_staff(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user AND role IN ('admin', 'moderator'));
$$;
REVOKE ALL ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated;

-- 1. The admin log ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.admin_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_user uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_type text,
  target_id uuid,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_actions_time_idx ON public.admin_actions (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_actions_target_idx ON public.admin_actions (target_user, created_at DESC);
ALTER TABLE public.admin_actions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff can read the admin log" ON public.admin_actions;
CREATE POLICY "Staff can read the admin log" ON public.admin_actions
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
-- Nobody writes to it directly: only the functions below, so the log can't be edited.

CREATE OR REPLACE FUNCTION public.log_admin(_action text, _target_user uuid, _type text, _id uuid, _detail text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO admin_actions (actor_id, action, target_user, target_type, target_id, detail)
  VALUES (auth.uid(), _action, _target_user, _type, _id, left(_detail, 500));
$$;
REVOKE ALL ON FUNCTION public.log_admin(text, uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;

-- Every removal by staff of someone else's post, comment and so on goes in the log.
CREATE OR REPLACE FUNCTION private.log_staff_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb := to_jsonb(OLD);
  owner uuid := coalesce(r->>'user_id', r->>'created_by')::uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND owner IS DISTINCT FROM auth.uid() AND public.is_staff(auth.uid()) THEN
    PERFORM public.log_admin('removed', owner, TG_TABLE_NAME, (r->>'id')::uuid,
      left(coalesce(r->>'content', r->>'caption', r->>'title', r->>'name', ''), 200));
  END IF;
  RETURN OLD;
END;
$$;

-- Moderators can remove posts and comments too (admins already can).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reels', 'reel_comments', 'stories', 'group_posts',
                           'marketplace_listings', 'events', 'groups', 'watch_videos', 'watch_comments']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Moderators can remove anything" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Moderators can remove anything" ON public.%I FOR DELETE TO authenticated USING (public.has_role(auth.uid(), ''moderator''))',
        t
      );
      EXECUTE format('DROP TRIGGER IF EXISTS log_staff_removal ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER log_staff_removal AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.log_staff_removal()',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- Moderators see and handle reports.
DROP POLICY IF EXISTS "Moderators can view all reports" ON public.reports;
CREATE POLICY "Moderators can view all reports" ON public.reports
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'moderator'));
DROP POLICY IF EXISTS "Moderators can update reports" ON public.reports;
CREATE POLICY "Moderators can update reports" ON public.reports
  FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'moderator'));

-- Pick or drop a moderator (admins only).
CREATE OR REPLACE FUNCTION public.admin_set_moderator(_user uuid, _on boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _on THEN
    INSERT INTO user_roles (user_id, role) SELECT _user, 'moderator'
      WHERE NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user AND role = 'moderator');
  ELSE
    DELETE FROM user_roles WHERE user_id = _user AND role = 'moderator';
  END IF;
  PERFORM public.log_admin(CASE WHEN _on THEN 'made moderator' ELSE 'removed moderator' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_moderator(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_moderator(uuid, boolean) TO authenticated;

-- Everyone on the team, for the Admin screen.
CREATE OR REPLACE FUNCTION public.admin_team()
RETURNS TABLE (id uuid, full_name text, avatar_url text, role text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.full_name, p.avatar_url, r.role::text
  FROM user_roles r JOIN profiles p ON p.id = r.user_id
  WHERE r.role IN ('admin', 'moderator') AND public.is_staff(auth.uid())
  ORDER BY r.role, p.full_name;
$$;
REVOKE ALL ON FUNCTION public.admin_team() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_team() TO authenticated;

-- 2. Bans and timed suspensions -----------------------------------------------------------------

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS banned_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS suspended_until timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS suspend_reason text;

-- Banned, or suspended right now: either way they can't post (the policies from the admin powers
-- file already call this).
CREATE OR REPLACE FUNCTION public.is_banned(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = _user AND (banned_at IS NOT NULL OR (suspended_until IS NOT NULL AND suspended_until > now()))
  );
$$;

CREATE OR REPLACE FUNCTION public.admin_set_ban(_user uuid, _banned boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _user = auth.uid() THEN RAISE EXCEPTION 'You can''t ban yourself'; END IF;
  UPDATE public.profiles
    SET banned_at = CASE WHEN _banned THEN now() ELSE NULL END,
        suspended_until = CASE WHEN _banned THEN suspended_until ELSE NULL END,
        suspend_reason = CASE WHEN _banned THEN suspend_reason ELSE NULL END
    WHERE id = _user;
  UPDATE auth.users SET banned_until = CASE WHEN _banned THEN 'infinity'::timestamptz ELSE NULL END WHERE id = _user;
  IF _banned THEN DELETE FROM auth.sessions WHERE user_id = _user; END IF;
  PERFORM public.log_admin(CASE WHEN _banned THEN 'banned' ELSE 'unbanned' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_ban(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_ban(uuid, boolean) TO authenticated;

-- Suspend for a number of days (0 lifts it). They're signed out, can't sign in until it ends, and
-- see the reason and the end date when they try.
CREATE OR REPLACE FUNCTION public.admin_suspend(_user uuid, _days integer, _reason text)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  until timestamptz := CASE WHEN coalesce(_days, 0) > 0 THEN now() + make_interval(days => least(_days, 365)) END;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _user = auth.uid() THEN RAISE EXCEPTION 'You can''t suspend yourself'; END IF;
  UPDATE public.profiles SET suspended_until = until, suspend_reason = CASE WHEN until IS NULL THEN NULL ELSE left(_reason, 300) END
    WHERE id = _user;
  -- A ban stays a ban; otherwise sign-in waits until the suspension ends.
  UPDATE auth.users SET banned_until = until
    WHERE id = _user AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user AND banned_at IS NOT NULL);
  IF until IS NOT NULL THEN DELETE FROM auth.sessions WHERE user_id = _user; END IF;
  PERFORM public.log_admin(CASE WHEN until IS NULL THEN 'lifted suspension' ELSE 'suspended ' || _days || ' days' END,
    _user, 'profile', _user, _reason);
  RETURN until;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_suspend(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_suspend(uuid, integer, text) TO authenticated;

-- Why sign-in is refused, for the sign-in screen. Only says whether an address is banned or
-- suspended and until when; the reason is shown only to the person, once signed in.
CREATE OR REPLACE FUNCTION public.account_block_for_email(_email text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN p.banned_at IS NOT NULL THEN jsonb_build_object('kind', 'banned')
    WHEN p.suspended_until > now() THEN jsonb_build_object('kind', 'suspended', 'until', p.suspended_until)
  END
  FROM auth.users u JOIN public.profiles p ON p.id = u.id
  WHERE lower(u.email) = lower(trim(_email))
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.account_block_for_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.account_block_for_email(text) TO anon, authenticated;

-- 3. Warnings -----------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_warnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_warnings_user_idx ON public.user_warnings (user_id, created_at DESC);
ALTER TABLE public.user_warnings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "You see your own warnings" ON public.user_warnings;
CREATE POLICY "You see your own warnings" ON public.user_warnings
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_staff(auth.uid()));

-- The new alert kinds: a warning and an announcement.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder', 'story_mention', 'group_mention',
  'warning', 'announcement'
]));

CREATE OR REPLACE FUNCTION public.admin_warn(_user uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  why text := left(trim(_reason), 300);
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  IF coalesce(why, '') = '' THEN RAISE EXCEPTION 'Say why you''re warning them'; END IF;
  INSERT INTO user_warnings (user_id, by_id, reason) VALUES (_user, auth.uid(), why);
  INSERT INTO notifications (user_id, type, content)
    VALUES (_user, 'warning', 'Ember''s moderators sent you a warning: ' || why);
  PERFORM public.log_admin('warned', _user, 'profile', _user, why);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_warn(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_warn(uuid, text) TO authenticated;

-- 4. Spam limits --------------------------------------------------------------------------------
-- A limited person can still post, and friends still see it, but it stays out of everyone
-- else's For You (posts, reels and Watch).

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS limited_at timestamptz;

CREATE OR REPLACE FUNCTION public.is_limited(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = _user AND limited_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION public.is_limited(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_limited(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_limited(_user uuid, _on boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  UPDATE profiles SET limited_at = CASE WHEN _on THEN now() ELSE NULL END WHERE id = _user;
  PERFORM public.log_admin(CASE WHEN _on THEN 'limited reach' ELSE 'lifted reach limit' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_limited(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_limited(uuid, boolean) TO authenticated;

-- The verified badge, now logged.
CREATE OR REPLACE FUNCTION public.admin_set_verified(_user uuid, _verified boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  UPDATE public.profiles SET is_verified = _verified WHERE id = _user;
  PERFORM public.log_admin(CASE WHEN _verified THEN 'gave badge' ELSE 'removed badge' END, _user, 'profile', _user, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_verified(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_verified(uuid, boolean) TO authenticated;

-- 5. Announcements ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL
);
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Everyone sees announcements" ON public.announcements;
CREATE POLICY "Everyone sees announcements" ON public.announcements
  FOR SELECT TO authenticated USING (true);

-- Post an announcement for some days; with _notify, everyone also gets it as a notification.
CREATE OR REPLACE FUNCTION public.admin_announce(_title text, _body text, _days integer, _notify boolean)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  t text := left(trim(_title), 80);
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF coalesce(t, '') = '' THEN RAISE EXCEPTION 'Give the announcement a title'; END IF;
  INSERT INTO announcements (title, body, created_by, ends_at)
    VALUES (t, left(coalesce(trim(_body), ''), 600), auth.uid(), now() + make_interval(days => greatest(1, least(coalesce(_days, 3), 30))))
    RETURNING id INTO new_id;
  IF _notify THEN
    INSERT INTO notifications (user_id, type, content, related_id)
      SELECT p.id, 'announcement', t, new_id FROM profiles p
      WHERE p.banned_at IS NULL AND p.id <> auth.uid();
  END IF;
  PERFORM public.log_admin('announced', NULL, 'announcement', new_id, t);
  RETURN new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_announce(text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_announce(text, text, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_end_announcement(_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  UPDATE announcements SET ends_at = now() WHERE id = _id AND ends_at > now();
  PERFORM public.log_admin('ended announcement', NULL, 'announcement', _id, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_end_announcement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_end_announcement(uuid) TO authenticated;

-- 6. Banned words and the review queue ----------------------------------------------------------
-- A post, comment, reel caption or group post with a banned word isn't shared: it waits in the
-- review queue, and staff either let it through as it was or delete it.

CREATE TABLE IF NOT EXISTS public.banned_words (
  word text PRIMARY KEY CHECK (word = lower(word) AND length(word) BETWEEN 2 AND 60),
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.banned_words ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff see banned words" ON public.banned_words;
CREATE POLICY "Staff see banned words" ON public.banned_words
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.admin_set_banned_word(_word text, _on boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w text := lower(trim(_word));
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can do this'; END IF;
  IF _on THEN
    INSERT INTO banned_words (word, added_by) VALUES (w, auth.uid()) ON CONFLICT (word) DO NOTHING;
  ELSE
    DELETE FROM banned_words WHERE word = w;
  END IF;
  PERFORM public.log_admin(CASE WHEN _on THEN 'added banned word' ELSE 'removed banned word' END, NULL, 'word', NULL, w);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_banned_word(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_banned_word(text, boolean) TO authenticated;

CREATE TABLE IF NOT EXISTS public.held_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  text_preview text,
  matched text,
  row_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS held_content_time_idx ON public.held_content (created_at DESC);
ALTER TABLE public.held_content ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff see held posts" ON public.held_content;
CREATE POLICY "Staff see held posts" ON public.held_content
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Whole words only, any case: "ass" doesn't catch "class".
CREATE OR REPLACE FUNCTION public.banned_word_in(_text text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.word FROM banned_words b
  WHERE coalesce(_text, '') <> '' AND lower(_text) ~ ('(^|[^[:alnum:]_])' || regexp_replace(b.word, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '($|[^[:alnum:]_])')
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.banned_word_in(text) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION private.hold_banned_words()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb := to_jsonb(NEW);
  words text := coalesce(r->>'content', r->>'caption', '');
  hit text;
BEGIN
  -- Staff letting something through, and staff's own posts, aren't held.
  IF current_setting('ember.release', true) = 'on' OR public.is_staff(auth.uid()) THEN RETURN NEW; END IF;
  hit := public.banned_word_in(words);
  IF hit IS NULL THEN RETURN NEW; END IF;
  INSERT INTO held_content (table_name, user_id, text_preview, matched, row_data)
    VALUES (TG_TABLE_NAME, (r->>'user_id')::uuid, left(words, 300), hit, r);
  -- Not saved: the app tells the person it's waiting for a moderator.
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'comments', 'reel_comments', 'reels', 'group_posts']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS hold_banned_words ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER hold_banned_words BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION private.hold_banned_words()',
        t
      );
    END IF;
  END LOOP;
END;
$$;

-- Let a held post through exactly as it was written, or delete it.
CREATE OR REPLACE FUNCTION public.admin_release_held(_id uuid, _approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h held_content%ROWTYPE;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  SELECT * INTO h FROM held_content WHERE id = _id;
  IF NOT FOUND THEN RETURN; END IF;
  IF _approve AND h.table_name IN ('posts', 'comments', 'reel_comments', 'reels', 'group_posts') THEN
    PERFORM set_config('ember.release', 'on', true);
    EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_record(NULL::public.%I, $1) ON CONFLICT DO NOTHING',
      h.table_name, h.table_name) USING h.row_data;
    PERFORM set_config('ember.release', 'off', true);
  END IF;
  DELETE FROM held_content WHERE id = _id;
  PERFORM public.log_admin(CASE WHEN _approve THEN 'let through' ELSE 'deleted held' END, h.user_id, h.table_name, _id, h.text_preview);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_release_held(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_release_held(uuid, boolean) TO authenticated;

-- 7. Person lookup ------------------------------------------------------------------------------
-- What staff need to decide about someone: their account, their public activity, reports about
-- them and what's been done before. Never their messages.

CREATE OR REPLACE FUNCTION public.admin_person(_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only admins and moderators can do this'; END IF;
  SELECT jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'avatar_url', p.avatar_url,
    'created_at', p.created_at,
    'is_verified', p.is_verified,
    'banned_at', p.banned_at,
    'suspended_until', CASE WHEN p.suspended_until > now() THEN p.suspended_until END,
    'suspend_reason', CASE WHEN p.suspended_until > now() THEN p.suspend_reason END,
    'limited_at', p.limited_at,
    'roles', coalesce((SELECT jsonb_agg(r.role) FROM user_roles r WHERE r.user_id = p.id AND r.role <> 'user'), '[]'::jsonb),
    'posts', (SELECT count(*) FROM posts WHERE user_id = p.id),
    'reels', (SELECT count(*) FROM reels WHERE user_id = p.id),
    'comments', (SELECT count(*) FROM comments WHERE user_id = p.id),
    'friends', (SELECT count(*) FROM friendships f WHERE (f.user_id = p.id OR f.friend_id = p.id) AND f.status = 'accepted'),
    'reports_against', (
      SELECT count(*) FROM reports rp
      WHERE rp.reported_id = p.id
         OR rp.reported_id IN (SELECT id FROM posts WHERE user_id = p.id)
         OR rp.reported_id IN (SELECT id FROM reels WHERE user_id = p.id)
         OR rp.reported_id IN (SELECT id FROM comments WHERE user_id = p.id)
    ),
    'reports_made', (SELECT count(*) FROM reports WHERE reporter_id = p.id),
    'warnings', coalesce((
      SELECT jsonb_agg(jsonb_build_object('reason', w.reason, 'at', w.created_at) ORDER BY w.created_at DESC)
      FROM user_warnings w WHERE w.user_id = p.id
    ), '[]'::jsonb),
    'history', coalesce((
      SELECT jsonb_agg(jsonb_build_object('action', a.action, 'detail', a.detail, 'at', a.created_at, 'by', ap.full_name) ORDER BY a.created_at DESC)
      FROM (SELECT * FROM admin_actions WHERE target_user = p.id ORDER BY created_at DESC LIMIT 30) a
      LEFT JOIN profiles ap ON ap.id = a.actor_id
    ), '[]'::jsonb)
  ) INTO result
  FROM profiles p WHERE p.id = _user;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_person(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_person(uuid) TO authenticated;

-- The admin log for the Admin screen, newest first, with names.
CREATE OR REPLACE FUNCTION public.admin_log(_limit integer DEFAULT 50)
RETURNS TABLE (id uuid, action text, detail text, target_type text, created_at timestamptz,
               actor_name text, target_id uuid, target_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.action, a.detail, a.target_type, a.created_at, ap.full_name, a.target_user, tp.full_name
  FROM admin_actions a
  LEFT JOIN profiles ap ON ap.id = a.actor_id
  LEFT JOIN profiles tp ON tp.id = a.target_user
  WHERE public.is_staff(auth.uid())
  ORDER BY a.created_at DESC
  LIMIT least(coalesce(_limit, 50), 200);
$$;
REVOKE ALL ON FUNCTION public.admin_log(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_log(integer) TO authenticated;

-- 8. For You leaves out people limited for spam ------------------------------------------------
-- The same feeds as before, with one more line each.

CREATE OR REPLACE FUNCTION public.get_ranked_posts(
  _user_id uuid,
  _feed_filter text DEFAULT 'all',
  _cursor_score numeric DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _page_size int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  content text,
  image_url text,
  video_url text,
  created_at timestamptz,
  user_id uuid,
  profile_id uuid,
  profile_full_name text,
  profile_avatar_url text,
  profile_is_verified boolean,
  engagement_score numeric,
  reaction_count bigint,
  comment_count bigint,
  background text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH friend_ids AS (
    SELECT CASE WHEN f.user_id = _user_id THEN f.friend_id ELSE f.user_id END AS fid
    FROM friendships f
    WHERE (f.user_id = _user_id OR f.friend_id = _user_id)
      AND f.status = 'accepted'
  ),
  blocked_ids AS (
    SELECT CASE WHEN b.blocker_id = _user_id THEN b.blocked_id ELSE b.blocker_id END AS bid
    FROM blocks b
    WHERE b.blocker_id = _user_id OR b.blocked_id = _user_id
  ),
  -- How close you are to each person, as Facebook ranks it: what you've liked, commented on and
  -- messaged in the last 60 days. Their posts rise in For you.
  closeness AS (
    SELECT author, COUNT(*) AS n FROM (
      SELECT p.user_id AS author FROM reactions r JOIN posts p ON p.id = r.post_id
        WHERE r.user_id = _user_id AND r.created_at > now() - interval '60 days'
      UNION ALL
      SELECT p.user_id FROM comments c JOIN posts p ON p.id = c.post_id
        WHERE c.user_id = _user_id AND c.created_at > now() - interval '60 days'
      UNION ALL
      SELECT m.receiver_id FROM messages m
        WHERE m.sender_id = _user_id AND m.created_at > now() - interval '60 days'
    ) x
    WHERE author <> _user_id
    GROUP BY author
  ),
  post_stats AS (
    SELECT
      p.id, p.content, p.image_url, p.video_url, p.created_at, p.user_id, p.background,
      pr.id AS profile_id,
      pr.full_name AS profile_full_name,
      pr.avatar_url AS profile_avatar_url,
      pr.is_verified AS profile_is_verified,
      COALESCE(r.cnt, 0) AS reaction_count,
      COALESCE(c.cnt, 0) AS comment_count,
      CASE
        WHEN _feed_filter = 'digest'
          THEN (COALESCE(r.cnt, 0) * 2 + COALESCE(c.cnt, 0) * 3)::numeric
        WHEN _feed_filter = 'foryou'
          THEN round((
            (1 + COALESCE(r.cnt, 0) + COALESCE(c.cnt, 0) * 2
               + CASE WHEN p.user_id = _user_id OR p.user_id IN (SELECT fid FROM friend_ids) THEN 4 ELSE 0 END
               + 3 * ln(1 + COALESCE((SELECT cl.n FROM closeness cl WHERE cl.author = p.user_id), 0)))
            / power(GREATEST(EXTRACT(EPOCH FROM (now() - p.created_at)) / 3600, 0) + 2, 1.3)
          )::numeric, 12)
        ELSE EXTRACT(EPOCH FROM p.created_at)::numeric
      END AS engagement_score
    FROM posts p
    JOIN profiles pr ON pr.id = p.user_id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM reactions GROUP BY post_id) r ON r.post_id = p.id
    LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
    WHERE (p.expires_at IS NULL OR p.expires_at > now())
      AND p.user_id NOT IN (SELECT bid FROM blocked_ids)
      AND (p.audience = 'public' OR p.user_id = auth.uid() OR public.is_friend_of(p.user_id))
      AND (
        _feed_filter IN ('all', 'digest', 'foryou')
        OR p.user_id = _user_id
        OR p.user_id IN (SELECT fid FROM friend_ids)
      )
      AND (_feed_filter <> 'digest' OR p.created_at > now() - interval '7 days')
      -- Limited for spam: kept out of For you, except for friends and themselves.
      AND (_feed_filter <> 'foryou' OR p.user_id = _user_id OR p.user_id IN (SELECT fid FROM friend_ids) OR NOT public.is_limited(p.user_id))
  )
  SELECT
    ps.id, ps.content, ps.image_url, ps.video_url, ps.created_at, ps.user_id,
    ps.profile_id, ps.profile_full_name, ps.profile_avatar_url, ps.profile_is_verified,
    ps.engagement_score, ps.reaction_count, ps.comment_count, ps.background
  FROM post_stats ps
  WHERE _cursor_score IS NULL
     OR (ps.engagement_score, ps.id) < (_cursor_score, _cursor_id)
  ORDER BY ps.engagement_score DESC, ps.created_at DESC, ps.id DESC
  LIMIT _page_size;
$$;

CREATE OR REPLACE FUNCTION public.for_you_reels(_limit integer DEFAULT 10, _exclude uuid[] DEFAULT '{}')
RETURNS TABLE (id uuid, score double precision, explore boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH interest AS (SELECT * FROM private.my_interests(auth.uid())),
  nope AS (SELECT n.kind, n.value FROM not_interested n WHERE n.user_id = auth.uid()),
  seen AS (
    SELECT DISTINCT m.item_id FROM media_views m
    WHERE m.user_id = auth.uid() AND m.kind = 'reel' AND m.created_at > now() - interval '21 days'
  ),
  pool AS (
    SELECT r.id, r.user_id, r.created_at, coalesce(r.likes_count, 0) AS likes, coalesce(r.views_count, 0) AS views,
           private.hashtags(r.caption) AS tags
    FROM reels r
    WHERE r.user_id <> auth.uid()
      AND NOT (r.id = ANY (coalesce(_exclude, '{}')))
      AND NOT public.is_blocked_with(r.user_id)
      AND NOT public.is_limited(r.user_id)
    ORDER BY r.created_at DESC
    LIMIT 400
  ),
  stats AS (
    SELECT m.item_id, count(*) AS n, avg(m.completed::int) AS done, avg(m.skipped::int) AS skip
    FROM media_views m
    WHERE m.kind = 'reel' AND m.item_id IN (SELECT pool.id FROM pool) AND m.created_at > now() - interval '30 days'
    GROUP BY m.item_id
  ),
  scored AS (
    SELECT p.id,
      coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'tag' AND i.key = ANY (p.tags)), 0)
      + 1.5 * coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'creator' AND i.key = p.user_id::text), 0)
      + 4 * coalesce(s.done, 0.3) - 3 * coalesce(s.skip, 0)
      + 6 * ln(1 + p.likes) / ln(10 + greatest(p.views, coalesce(s.n, 0)))
      + 4 * exp(-extract(epoch FROM now() - p.created_at) / (3600 * 72))
      + CASE WHEN public.is_friend_of(p.user_id) THEN 3 ELSE 0 END
      - CASE WHEN p.id IN (SELECT seen.item_id FROM seen) THEN 100 ELSE 0 END AS score,
      coalesce(s.n, 0) AS n,
      p.id IN (SELECT seen.item_id FROM seen) AS was_seen
    FROM pool p LEFT JOIN stats s ON s.item_id = p.id
    WHERE NOT EXISTS (
      SELECT 1 FROM nope
      WHERE (nope.kind = 'creator' AND nope.value = p.user_id::text) OR (nope.kind = 'tag' AND nope.value = ANY (p.tags))
    )
  ),
  top AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.score DESC) AS rn
    FROM scored sc ORDER BY sc.score DESC LIMIT greatest(1, ceil(_limit * 0.8)::int)
  ),
  pick AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.was_seen, sc.n, random()) AS rn
    FROM scored sc WHERE sc.id NOT IN (SELECT top.id FROM top)
    ORDER BY sc.was_seen, sc.n, random()
    LIMIT greatest(0, least(_limit, 50) - (SELECT count(*) FROM top))
  )
  SELECT u.id, u.score, u.explore FROM (
    SELECT top.id, top.score, false AS explore, top.rn::numeric AS pos FROM top
    UNION ALL
    SELECT pick.id, pick.score, true, pick.rn * 5 - 0.5 FROM pick
  ) u
  ORDER BY u.pos;
$$;
REVOKE ALL ON FUNCTION public.for_you_reels(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.for_you_reels(integer, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.for_you_watch(_limit integer DEFAULT 10, _exclude uuid[] DEFAULT '{}')
RETURNS TABLE (id uuid, score double precision, explore boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH interest AS (SELECT * FROM private.my_interests(auth.uid())),
  nope AS (SELECT n.kind, n.value FROM not_interested n WHERE n.user_id = auth.uid()),
  seen AS (
    SELECT DISTINCT m.item_id FROM media_views m
    WHERE m.user_id = auth.uid() AND m.kind = 'watch' AND m.completed AND m.created_at > now() - interval '30 days'
  ),
  pool AS (
    SELECT v.id, v.user_id, v.created_at, coalesce(v.likes_count, 0) AS likes, coalesce(v.views_count, 0) AS views,
           private.hashtags(v.title || ' ' || coalesce(v.description, '')) AS tags
    FROM watch_videos v
    WHERE NOT (v.id = ANY (coalesce(_exclude, '{}')))
      AND NOT public.is_blocked_with(v.user_id)
      AND NOT public.is_limited(v.user_id)
    ORDER BY v.created_at DESC
    LIMIT 400
  ),
  stats AS (
    SELECT m.item_id, count(*) AS n, avg(m.completed::int) AS done, avg(m.skipped::int) AS skip
    FROM media_views m
    WHERE m.kind = 'watch' AND m.item_id IN (SELECT pool.id FROM pool) AND m.created_at > now() - interval '30 days'
    GROUP BY m.item_id
  ),
  scored AS (
    SELECT p.id,
      coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'tag' AND i.key = ANY (p.tags)), 0)
      + 1.5 * coalesce((SELECT sum(i.w) FROM interest i WHERE i.kind = 'creator' AND i.key = p.user_id::text), 0)
      + 4 * coalesce(s.done, 0.3) - 3 * coalesce(s.skip, 0)
      + 6 * ln(1 + p.likes) / ln(10 + greatest(p.views, coalesce(s.n, 0)))
      + 4 * exp(-extract(epoch FROM now() - p.created_at) / (3600 * 24 * 7))
      + CASE WHEN public.is_friend_of(p.user_id) THEN 3 ELSE 0 END
      -- Your own videos stay in the list, lower down.
      - CASE WHEN p.user_id = auth.uid() THEN 5 ELSE 0 END
      - CASE WHEN p.id IN (SELECT seen.item_id FROM seen) THEN 50 ELSE 0 END AS score,
      coalesce(s.n, 0) AS n,
      p.id IN (SELECT seen.item_id FROM seen) AS was_seen
    FROM pool p LEFT JOIN stats s ON s.item_id = p.id
    WHERE NOT EXISTS (
      SELECT 1 FROM nope
      WHERE (nope.kind = 'creator' AND nope.value = p.user_id::text) OR (nope.kind = 'tag' AND nope.value = ANY (p.tags))
    )
  ),
  top AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.score DESC) AS rn
    FROM scored sc ORDER BY sc.score DESC LIMIT greatest(1, ceil(_limit * 0.8)::int)
  ),
  pick AS (
    SELECT sc.id, sc.score, row_number() OVER (ORDER BY sc.was_seen, sc.n, random()) AS rn
    FROM scored sc WHERE sc.id NOT IN (SELECT top.id FROM top)
    ORDER BY sc.was_seen, sc.n, random()
    LIMIT greatest(0, least(_limit, 50) - (SELECT count(*) FROM top))
  )
  SELECT u.id, u.score, u.explore FROM (
    SELECT top.id, top.score, false AS explore, top.rn::numeric AS pos FROM top
    UNION ALL
    SELECT pick.id, pick.score, true, pick.rn * 5 - 0.5 FROM pick
  ) u
  ORDER BY u.pos;
$$;
REVOKE ALL ON FUNCTION public.for_you_watch(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.for_you_watch(integer, uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212160000_friends_list_privacy.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212170000_update_13.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Update 13: disappearing messages, scheduled messages, and ads (with bank transfer or card).
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- Close friends for stories needs nothing new here: its table is already in place.

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Disappearing messages ----------------------------------------------------------------------
-- A chat's timer is shared: whoever set it last, either of you, decides it for both. New messages
-- then carry an end time, disappear for both people when it passes, and are deleted soon after.

CREATE OR REPLACE FUNCTION public.chat_timer_between(_a uuid, _b uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT disappearing_minutes FROM chat_preferences
  WHERE (user_id = _a AND other_user_id = _b) OR (user_id = _b AND other_user_id = _a)
  ORDER BY updated_at DESC NULLS LAST
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.chat_timer_between(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- The timer in your chat with someone (null when off).
CREATE OR REPLACE FUNCTION public.chat_timer(_other uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE public.chat_timer_between(auth.uid(), _other) END;
$$;
REVOKE ALL ON FUNCTION public.chat_timer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_timer(uuid) TO authenticated;

-- Turns the timer on (24 hours, 7 days or 90 days) or off (null) for both of you.
CREATE OR REPLACE FUNCTION public.set_chat_timer(_other uuid, _minutes integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR _other IS NULL OR _other = auth.uid() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF _minutes IS NOT NULL AND _minutes NOT IN (1440, 10080, 129600) THEN
    RAISE EXCEPTION 'Pick 24 hours, 7 days or 90 days' USING ERRCODE = '22023';
  END IF;
  INSERT INTO chat_preferences (user_id, other_user_id, disappearing_minutes, updated_at)
  VALUES (auth.uid(), _other, _minutes, now())
  ON CONFLICT (user_id, other_user_id)
  DO UPDATE SET disappearing_minutes = EXCLUDED.disappearing_minutes, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_timer(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_timer(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION private.message_timer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m integer;
BEGIN
  IF NEW.expires_at IS NULL AND NOT coalesce(NEW.view_once, false) THEN
    m := public.chat_timer_between(NEW.sender_id, NEW.receiver_id);
    IF m IS NOT NULL AND m > 0 THEN
      NEW.expires_at := now() + make_interval(mins => m);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS message_timer ON public.messages;
CREATE TRIGGER message_timer BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION private.message_timer();

DROP POLICY IF EXISTS "Disappeared messages are gone" ON public.messages;
CREATE POLICY "Disappeared messages are gone" ON public.messages AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING (expires_at IS NULL OR expires_at > now());

CREATE INDEX IF NOT EXISTS messages_expires_at_idx ON public.messages (expires_at) WHERE expires_at IS NOT NULL;

-- 2. Scheduled messages -------------------------------------------------------------------------
-- Written now, sent at the time you pick. Only you see them until then; they go out as ordinary
-- messages (with their notification), unless one of you has blocked the other by then.

CREATE TABLE IF NOT EXISTS public.scheduled_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  send_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scheduled_messages_send_at_idx ON public.scheduled_messages (send_at);
CREATE INDEX IF NOT EXISTS scheduled_messages_pair_idx ON public.scheduled_messages (sender_id, receiver_id);
ALTER TABLE public.scheduled_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Your scheduled messages" ON public.scheduled_messages;
CREATE POLICY "Your scheduled messages" ON public.scheduled_messages
  FOR SELECT TO authenticated USING (sender_id = auth.uid());
DROP POLICY IF EXISTS "Schedule a message" ON public.scheduled_messages;
CREATE POLICY "Schedule a message" ON public.scheduled_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND receiver_id <> auth.uid()
    AND send_at > now()
    AND send_at < now() + interval '366 days'
    AND NOT public.is_blocked_with(receiver_id)
  );
DROP POLICY IF EXISTS "Change a scheduled message" ON public.scheduled_messages;
CREATE POLICY "Change a scheduled message" ON public.scheduled_messages
  FOR UPDATE TO authenticated
  USING (sender_id = auth.uid())
  WITH CHECK (sender_id = auth.uid() AND send_at > now() - interval '1 minute' AND send_at < now() + interval '366 days');
DROP POLICY IF EXISTS "Cancel a scheduled message" ON public.scheduled_messages;
CREATE POLICY "Cancel a scheduled message" ON public.scheduled_messages
  FOR DELETE TO authenticated USING (sender_id = auth.uid());

-- Sends what's due (everyone's, or one person's).
CREATE OR REPLACE FUNCTION private.release_scheduled(_only uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN
    DELETE FROM scheduled_messages
    WHERE send_at <= now() AND (_only IS NULL OR sender_id = _only)
    RETURNING sender_id, receiver_id, content
  LOOP
    IF NOT EXISTS (
         SELECT 1 FROM blocks
         WHERE (blocker_id = r.sender_id AND blocked_id = r.receiver_id)
            OR (blocker_id = r.receiver_id AND blocked_id = r.sender_id)
       )
       AND NOT public.is_banned(r.sender_id) THEN
      INSERT INTO messages (sender_id, receiver_id, content) VALUES (r.sender_id, r.receiver_id, r.content);
      n := n + 1;
    END IF;
  END LOOP;
  -- Ads past their end date stop showing as running.
  UPDATE ads SET status = 'ended', updated_at = now()
  WHERE _only IS NULL AND status = 'active' AND ends_at IS NOT NULL AND ends_at < now();
  RETURN n;
END;
$$;

-- The app asks for your own due messages when it opens, in case the minute timer isn't there.
CREATE OR REPLACE FUNCTION public.send_my_due_messages()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN 0 ELSE private.release_scheduled(auth.uid()) END;
$$;
REVOKE ALL ON FUNCTION public.send_my_due_messages() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_my_due_messages() TO authenticated;

-- 3. Ads ------------------------------------------------------------------------------------------
-- Anyone can make an ad. It runs once it's paid (bank transfer, marked by an admin, or card
-- through Flutterwave) and an admin has approved it. Admins' own ads are free, with no limit,
-- and go live at once (still written in the admin log). Ads show with a Sponsored label in the
-- feed and Reels, only to people they're meant for, never across a block, never from someone
-- banned or limited, and never with words Ember doesn't allow.

-- Your payment details for transfers and the daily price, filled in by you in Admin.
CREATE TABLE IF NOT EXISTS public.ad_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  bank_name text,
  account_name text,
  account_number text,
  price_per_day integer NOT NULL DEFAULT 2000 CHECK (price_per_day BETWEEN 100 AND 10000000),
  transfer_note text,
  card_payments boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.ad_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.ad_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone signed in reads ad settings" ON public.ad_settings;
CREATE POLICY "Anyone signed in reads ad settings" ON public.ad_settings
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins change ad settings" ON public.ad_settings;
CREATE POLICY "Admins change ad settings" ON public.ad_settings
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  headline text NOT NULL CHECK (char_length(headline) BETWEEN 2 AND 80),
  body text CHECK (body IS NULL OR char_length(body) <= 500),
  cta text NOT NULL DEFAULT 'learn_more'
    CHECK (cta IN ('learn_more', 'shop_now', 'sign_up', 'book_now', 'contact_us', 'download', 'order_now', 'get_offer')),
  link_url text CHECK (link_url IS NULL OR (link_url ~* '^https://[^ ]+$' AND char_length(link_url) <= 500)),
  media jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media) = 'array' AND jsonb_array_length(media) <= 5),
  placements text[] NOT NULL DEFAULT ARRAY['feed', 'reels'] CHECK (placements <@ ARRAY['feed', 'reels'] AND cardinality(placements) > 0),
  audience jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(audience) = 'object'),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  price integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment', 'in_review', 'active', 'paused', 'rejected', 'ended')),
  paid_at timestamptz,
  payment_method text CHECK (payment_method IN ('transfer', 'card', 'admin')),
  payment_ref text,
  reviewed_at timestamptz,
  reject_reason text,
  admin_free boolean NOT NULL DEFAULT false,
  views integer NOT NULL DEFAULT 0,
  clicks integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ads_owner_idx ON public.ads (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ads_running_idx ON public.ads (status, starts_at, ends_at);
ALTER TABLE public.ads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Your ads" ON public.ads;
CREATE POLICY "Your ads" ON public.ads
  FOR SELECT TO authenticated USING (owner_id = auth.uid() OR public.is_staff(auth.uid()));
DROP POLICY IF EXISTS "Make an ad" ON public.ads;
CREATE POLICY "Make an ad" ON public.ads
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS "Change your ad" ON public.ads;
CREATE POLICY "Change your ad" ON public.ads
  FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS "Delete your unpaid ad" ON public.ads;
CREATE POLICY "Delete your unpaid ad" ON public.ads
  FOR DELETE TO authenticated USING (owner_id = auth.uid() AND (paid_at IS NULL OR admin_free));

-- The price is worked out here, never taken from the app: the daily price times the days.
CREATE OR REPLACE FUNCTION private.ad_price(_starts timestamptz, _ends timestamptz)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (SELECT price_per_day FROM ad_settings WHERE id = 1)
       * GREATEST(1, ceil(extract(epoch FROM (_ends - _starts)) / 86400.0))::integer;
$$;

CREATE OR REPLACE FUNCTION private.guard_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin boolean := public.has_role(auth.uid(), 'admin');
  word text;
  content_changed boolean;
BEGIN
  IF NOT public.acting_as_user() THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF public.is_banned(auth.uid()) OR public.is_limited(auth.uid()) THEN
    RAISE EXCEPTION 'This account can''t run ads right now' USING ERRCODE = '42501';
  END IF;
  word := public.banned_word_in(coalesce(NEW.headline, '') || ' ' || coalesce(NEW.body, ''));
  IF word IS NOT NULL THEN
    RAISE EXCEPTION 'Your ad uses a word Ember doesn''t allow: %', word USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.owner_id := auth.uid();
    NEW.views := 0;
    NEW.clicks := 0;
    NEW.reject_reason := NULL;
    NEW.payment_ref := NULL;
    IF admin THEN
      -- Yours as admin: free, no limit, live at once.
      NEW.admin_free := true;
      NEW.price := 0;
      NEW.status := 'active';
      NEW.paid_at := now();
      NEW.payment_method := 'admin';
      NEW.reviewed_at := now();
    ELSE
      IF NEW.ends_at IS NULL THEN
        RAISE EXCEPTION 'Pick when your ad ends' USING ERRCODE = '22023';
      END IF;
      IF NEW.starts_at < now() - interval '1 hour' THEN NEW.starts_at := now(); END IF;
      IF NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.admin_free := false;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at);
      NEW.status := 'pending_payment';
      NEW.paid_at := NULL;
      NEW.payment_method := NULL;
      NEW.reviewed_at := NULL;
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Changes you make to your own ad. What only Ember and the admins set stays as it was.
  NEW.owner_id := OLD.owner_id;
  NEW.views := OLD.views;
  NEW.clicks := OLD.clicks;
  NEW.paid_at := OLD.paid_at;
  NEW.payment_method := OLD.payment_method;
  NEW.payment_ref := OLD.payment_ref;
  NEW.admin_free := OLD.admin_free;
  NEW.reviewed_at := OLD.reviewed_at;
  NEW.reject_reason := OLD.reject_reason;
  NEW.created_at := OLD.created_at;

  IF NOT OLD.admin_free THEN
    IF OLD.paid_at IS NOT NULL THEN
      -- Paid for: the dates and price are fixed.
      NEW.starts_at := OLD.starts_at;
      NEW.ends_at := OLD.ends_at;
      NEW.price := OLD.price;
    ELSE
      IF NEW.ends_at IS NULL OR NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at);
    END IF;
  END IF;

  content_changed := NEW.headline IS DISTINCT FROM OLD.headline
    OR NEW.body IS DISTINCT FROM OLD.body
    OR NEW.cta IS DISTINCT FROM OLD.cta
    OR NEW.link_url IS DISTINCT FROM OLD.link_url
    OR NEW.media IS DISTINCT FROM OLD.media
    OR NEW.audience IS DISTINCT FROM OLD.audience
    OR NEW.placements IS DISTINCT FROM OLD.placements;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- You can pause and restart an approved ad; nothing else.
    IF NOT ((OLD.status = 'active' AND NEW.status = 'paused')
         OR (OLD.status = 'paused' AND NEW.status = 'active' AND OLD.reviewed_at IS NOT NULL)) THEN
      NEW.status := OLD.status;
    END IF;
  END IF;

  IF content_changed AND NOT OLD.admin_free THEN
    -- A changed ad is checked again before it shows.
    NEW.status := CASE WHEN OLD.paid_at IS NULL THEN 'pending_payment' ELSE 'in_review' END;
    NEW.reviewed_at := NULL;
    NEW.reject_reason := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_ad ON public.ads;
CREATE TRIGGER guard_ad BEFORE INSERT OR UPDATE ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.guard_ad();

-- An admin's own ad is written in the admin log.
CREATE OR REPLACE FUNCTION private.log_admin_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.admin_free AND public.acting_as_user() THEN
    PERFORM public.log_admin('ad_created_free', NEW.owner_id, 'ad', NEW.id, NEW.headline);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS log_admin_ad ON public.ads;
CREATE TRIGGER log_admin_ad AFTER INSERT ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.log_admin_ad();

-- People who hid an ad, and what people did with ads.
CREATE TABLE IF NOT EXISTS public.ad_hidden (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ad_id uuid NOT NULL REFERENCES public.ads(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ad_id)
);
ALTER TABLE public.ad_hidden ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Your hidden ads" ON public.ad_hidden;
CREATE POLICY "Your hidden ads" ON public.ad_hidden
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.ad_events (
  id bigserial PRIMARY KEY,
  ad_id uuid NOT NULL REFERENCES public.ads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('view', 'click', 'hide', 'report')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_events_ad_idx ON public.ad_events (ad_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS ad_events_user_idx ON public.ad_events (user_id, ad_id, kind, created_at DESC);
ALTER TABLE public.ad_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read ad events" ON public.ad_events;
CREATE POLICY "Staff read ad events" ON public.ad_events
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Counts a view (once per person per ad every 6 hours), a click, a hide or a report.
CREATE OR REPLACE FUNCTION public.log_ad_event(_ad uuid, _kind text, _reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  IF me IS NULL OR _kind NOT IN ('view', 'click', 'hide', 'report') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM ads WHERE id = _ad) THEN RETURN; END IF;
  IF _kind = 'view' THEN
    IF EXISTS (SELECT 1 FROM ad_events WHERE user_id = me AND ad_id = _ad AND kind = 'view' AND created_at > now() - interval '6 hours') THEN
      RETURN;
    END IF;
    UPDATE ads SET views = views + 1 WHERE id = _ad;
  ELSIF _kind = 'click' THEN
    IF EXISTS (SELECT 1 FROM ad_events WHERE user_id = me AND ad_id = _ad AND kind = 'click' AND created_at > now() - interval '1 minute') THEN
      RETURN;
    END IF;
    UPDATE ads SET clicks = clicks + 1 WHERE id = _ad;
  ELSE
    INSERT INTO ad_hidden (user_id, ad_id) VALUES (me, _ad) ON CONFLICT DO NOTHING;
    IF EXISTS (SELECT 1 FROM ad_events WHERE user_id = me AND ad_id = _ad AND kind = _kind) THEN RETURN; END IF;
  END IF;
  INSERT INTO ad_events (ad_id, user_id, kind, reason) VALUES (_ad, me, _kind, left(_reason, 300));
END;
$$;
REVOKE ALL ON FUNCTION public.log_ad_event(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_ad_event(uuid, text, text) TO authenticated;

-- The ads to show you now, for the feed or Reels.
CREATE OR REPLACE FUNCTION public.ads_for_me(_placement text, _limit integer DEFAULT 3)
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, owner_verified boolean,
  headline text, body text, cta text, link_url text, media jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT p.id, lower(coalesce(p.location, '')) AS loc, p.birthday,
           lower(coalesce(p.bio, '') || ' ' || coalesce(p.work, '') || ' ' || coalesce(p.education, '')) AS about
    FROM profiles p WHERE p.id = auth.uid()
  ),
  my_words AS (
    SELECT lower(string_agg(left(po.content, 500), ' ')) AS words
    FROM (SELECT content FROM posts WHERE user_id = auth.uid() ORDER BY created_at DESC LIMIT 30) po
  )
  SELECT a.id, a.owner_id, o.full_name, o.avatar_url, coalesce(o.is_verified, false),
         a.headline, a.body, a.cta, a.link_url, a.media
  FROM ads a
  JOIN profiles o ON o.id = a.owner_id
  CROSS JOIN me
  CROSS JOIN my_words w
  WHERE a.status = 'active'
    AND _placement = ANY (a.placements)
    AND a.starts_at <= now()
    AND (a.ends_at IS NULL OR a.ends_at > now())
    AND a.owner_id <> me.id
    AND NOT public.is_banned(a.owner_id)
    AND NOT public.is_limited(a.owner_id)
    AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.blocker_id = me.id AND b.blocked_id = a.owner_id) OR (b.blocker_id = a.owner_id AND b.blocked_id = me.id)
    )
    AND NOT EXISTS (SELECT 1 FROM ad_hidden h WHERE h.user_id = me.id AND h.ad_id = a.id)
    -- Where: anywhere, or one of the places named.
    AND (
      jsonb_array_length(coalesce(a.audience -> 'locations', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'locations') l
        WHERE me.loc <> '' AND me.loc LIKE '%' || lower(trim(l)) || '%'
      )
    )
    -- Age: only checked when we know your birthday.
    AND (
      me.birthday IS NULL
      OR (
        (a.audience ->> 'age_min' IS NULL OR date_part('year', age(me.birthday)) >= (a.audience ->> 'age_min')::int)
        AND (a.audience ->> 'age_max' IS NULL OR date_part('year', age(me.birthday)) <= (a.audience ->> 'age_max')::int)
      )
    )
    -- Interests: matched with what you write about (your posts and profile).
    AND (
      jsonb_array_length(coalesce(a.audience -> 'interests', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'interests') i
        WHERE length(trim(i)) > 1
          AND (me.about LIKE '%' || lower(trim(i)) || '%' OR coalesce(w.words, '') LIKE '%' || lower(trim(i)) || '%')
      )
    )
  ORDER BY random()
  LIMIT LEAST(GREATEST(_limit, 1), 5);
$$;
REVOKE ALL ON FUNCTION public.ads_for_me(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_for_me(text, integer) TO authenticated;

-- Admin: mark paid, approve, reject (with a reason), pause or restart any ad. Each is logged.
CREATE OR REPLACE FUNCTION public.admin_ad_action(_ad uuid, _action text, _reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a ads%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can do that' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM ads WHERE id = _ad FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That ad is gone'; END IF;

  IF _action = 'mark_paid' THEN
    UPDATE ads SET paid_at = coalesce(paid_at, now()), payment_method = coalesce(payment_method, 'transfer'),
      status = CASE WHEN status = 'pending_payment' THEN 'in_review' ELSE status END
    WHERE id = _ad;
  ELSIF _action = 'approve' THEN
    IF a.paid_at IS NULL AND NOT a.admin_free THEN
      RAISE EXCEPTION 'Mark it paid first' USING ERRCODE = '22023';
    END IF;
    UPDATE ads SET status = 'active', reviewed_at = now(), reject_reason = NULL WHERE id = _ad;
  ELSIF _action = 'reject' THEN
    UPDATE ads SET status = 'rejected', reviewed_at = NULL, reject_reason = left(coalesce(nullif(trim(_reason), ''), 'It doesn''t follow Ember''s ad rules'), 300)
    WHERE id = _ad;
    INSERT INTO notifications (user_id, type, content, related_id)
    VALUES (a.owner_id, 'warning', 'Your ad "' || left(a.headline, 60) || '" wasn''t approved: ' || left(coalesce(nullif(trim(_reason), ''), 'it doesn''t follow Ember''s ad rules'), 200), a.id);
  ELSIF _action = 'pause' THEN
    UPDATE ads SET status = 'paused' WHERE id = _ad AND status = 'active';
  ELSIF _action = 'resume' THEN
    UPDATE ads SET status = 'active' WHERE id = _ad AND status = 'paused' AND reviewed_at IS NOT NULL;
  ELSE
    RAISE EXCEPTION 'Unknown action';
  END IF;
  PERFORM public.log_admin('ad_' || _action, a.owner_id, 'ad', _ad, coalesce(_reason, a.headline));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_ad_action(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ad_action(uuid, text, text) TO authenticated;

-- Admin: the ads waiting (unpaid or to review) and every other, with reports.
CREATE OR REPLACE FUNCTION public.admin_ads(_filter text DEFAULT 'waiting')
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, headline text, body text, cta text,
  link_url text, media jsonb, audience jsonb, placements text[], starts_at timestamptz,
  ends_at timestamptz, price integer, status text, paid_at timestamptz, payment_method text,
  reject_reason text, admin_free boolean, views integer, clicks integer, reports bigint, created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.owner_id, o.full_name, o.avatar_url, a.headline, a.body, a.cta, a.link_url, a.media,
         a.audience, a.placements, a.starts_at, a.ends_at, a.price, a.status, a.paid_at, a.payment_method,
         a.reject_reason, a.admin_free, a.views, a.clicks,
         (SELECT count(*) FROM ad_events e WHERE e.ad_id = a.id AND e.kind = 'report'),
         a.created_at
  FROM ads a JOIN profiles o ON o.id = a.owner_id
  WHERE public.is_staff(auth.uid())
    AND (_filter = 'all' OR (_filter = 'waiting' AND a.status IN ('pending_payment', 'in_review'))
         OR (_filter = 'running' AND a.status IN ('active', 'paused')))
  ORDER BY (a.status = 'in_review') DESC, a.created_at DESC
  LIMIT 200;
$$;
REVOKE ALL ON FUNCTION public.admin_ads(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ads(text) TO authenticated;

-- 4. The minute timer -------------------------------------------------------------------------
-- Sends scheduled messages, clears disappeared messages and ends finished ads. Uses pg_cron
-- where the project has it; without it, scheduled messages go when their sender next opens Ember.
CREATE OR REPLACE FUNCTION private.clear_disappeared()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at < now() - interval '5 minutes';
$$;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('ember-scheduled-messages', 'ember-clear-disappeared');
  PERFORM cron.schedule('ember-scheduled-messages', '* * * * *', 'SELECT private.release_scheduled(NULL)');
  PERFORM cron.schedule('ember-clear-disappeared', '*/15 * * * *', 'SELECT private.clear_disappeared()');
EXCEPTION WHEN others THEN
  RAISE NOTICE 'pg_cron is not available here, so scheduled messages go when their sender next opens Ember: %', SQLERRM;
END $$;

NOTIFY pgrst, 'reload schema';


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212180000_update_14.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Update 14: ad prices (day packs and Boost a post) and an estimated reach before you pay.
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- Admins' own ads stay free, with no limit.

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Prices you set in Admin ----------------------------------------------------------------------
-- price_per_day stays as the 1 day price. New: the 3 day and 7 day packs, and the daily price
-- for boosting a post.
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS pack_3_days integer NOT NULL DEFAULT 5000;
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS pack_7_days integer NOT NULL DEFAULT 10000;
ALTER TABLE public.ad_settings ADD COLUMN IF NOT EXISTS boost_per_day integer NOT NULL DEFAULT 500;
ALTER TABLE public.ad_settings DROP CONSTRAINT IF EXISTS ad_settings_packs_check;
ALTER TABLE public.ad_settings ADD CONSTRAINT ad_settings_packs_check CHECK (
  pack_3_days BETWEEN 100 AND 10000000 AND pack_7_days BETWEEN 100 AND 10000000 AND boost_per_day BETWEEN 100 AND 10000000
);

-- 2. A boosted post: the ad remembers which of your posts it came from ---------------------------
ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS boost_post_id uuid REFERENCES public.posts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ads_boost_post_idx ON public.ads (boost_post_id) WHERE boost_post_id IS NOT NULL;

-- 3. The price, worked out on the server ---------------------------------------------------------
-- Boost: the boost price times the days. Other ads: 1 day, 3 days and 7 days are the pack prices;
-- in between and beyond, each day costs what a day costs in the biggest pack you've reached.
CREATE OR REPLACE FUNCTION private.ad_price(_starts timestamptz, _ends timestamptz, _boost boolean)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s ad_settings%ROWTYPE;
  d integer := GREATEST(1, ceil(extract(epoch FROM (_ends - _starts)) / 86400.0))::integer;
BEGIN
  SELECT * INTO s FROM ad_settings WHERE id = 1;
  IF _boost THEN
    RETURN s.boost_per_day * d;
  ELSIF d >= 7 THEN
    RETURN ceil(s.pack_7_days::numeric * d / 7)::integer;
  ELSIF d >= 3 THEN
    RETURN ceil(s.pack_3_days::numeric * d / 3)::integer;
  ELSE
    RETURN s.price_per_day * d;
  END IF;
END;
$$;

-- The old two-argument form, kept for anything that still calls it.
CREATE OR REPLACE FUNCTION private.ad_price(_starts timestamptz, _ends timestamptz)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT private.ad_price(_starts, _ends, false);
$$;

-- 4. The ad guard, now checking boosts -------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin boolean := public.has_role(auth.uid(), 'admin');
  word text;
  content_changed boolean;
BEGIN
  IF NOT public.acting_as_user() THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF public.is_banned(auth.uid()) OR public.is_limited(auth.uid()) THEN
    RAISE EXCEPTION 'This account can''t run ads right now' USING ERRCODE = '42501';
  END IF;
  word := public.banned_word_in(coalesce(NEW.headline, '') || ' ' || coalesce(NEW.body, ''));
  IF word IS NOT NULL THEN
    RAISE EXCEPTION 'Your ad uses a word Ember doesn''t allow: %', word USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.owner_id := auth.uid();
    NEW.views := 0;
    NEW.clicks := 0;
    NEW.reject_reason := NULL;
    NEW.payment_ref := NULL;
    IF NEW.boost_post_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM posts p
      WHERE p.id = NEW.boost_post_id AND p.user_id = auth.uid()
        AND coalesce(p.audience, 'public') = 'public'
        AND (p.expires_at IS NULL OR p.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'You can only boost your own public posts' USING ERRCODE = '42501';
    END IF;
    IF admin THEN
      -- Yours as admin: free, no limit, live at once.
      NEW.admin_free := true;
      NEW.price := 0;
      NEW.status := 'active';
      NEW.paid_at := now();
      NEW.payment_method := 'admin';
      NEW.reviewed_at := now();
    ELSE
      IF NEW.ends_at IS NULL THEN
        RAISE EXCEPTION 'Pick when your ad ends' USING ERRCODE = '22023';
      END IF;
      IF NEW.starts_at < now() - interval '1 hour' THEN NEW.starts_at := now(); END IF;
      IF NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.admin_free := false;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL);
      NEW.status := 'pending_payment';
      NEW.paid_at := NULL;
      NEW.payment_method := NULL;
      NEW.reviewed_at := NULL;
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Changes you make to your own ad. What only Ember and the admins set stays as it was.
  NEW.owner_id := OLD.owner_id;
  NEW.views := OLD.views;
  NEW.clicks := OLD.clicks;
  NEW.paid_at := OLD.paid_at;
  NEW.payment_method := OLD.payment_method;
  NEW.payment_ref := OLD.payment_ref;
  NEW.admin_free := OLD.admin_free;
  NEW.reviewed_at := OLD.reviewed_at;
  NEW.reject_reason := OLD.reject_reason;
  NEW.created_at := OLD.created_at;
  NEW.boost_post_id := OLD.boost_post_id;

  IF NOT OLD.admin_free THEN
    IF OLD.paid_at IS NOT NULL THEN
      -- Paid for: the dates and price are fixed.
      NEW.starts_at := OLD.starts_at;
      NEW.ends_at := OLD.ends_at;
      NEW.price := OLD.price;
    ELSE
      IF NEW.ends_at IS NULL OR NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL);
    END IF;
  END IF;

  content_changed := NEW.headline IS DISTINCT FROM OLD.headline
    OR NEW.body IS DISTINCT FROM OLD.body
    OR NEW.cta IS DISTINCT FROM OLD.cta
    OR NEW.link_url IS DISTINCT FROM OLD.link_url
    OR NEW.media IS DISTINCT FROM OLD.media
    OR NEW.audience IS DISTINCT FROM OLD.audience
    OR NEW.placements IS DISTINCT FROM OLD.placements;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- You can pause and restart an approved ad; nothing else.
    IF NOT ((OLD.status = 'active' AND NEW.status = 'paused')
         OR (OLD.status = 'paused' AND NEW.status = 'active' AND OLD.reviewed_at IS NOT NULL)) THEN
      NEW.status := OLD.status;
    END IF;
  END IF;

  IF content_changed AND NOT OLD.admin_free THEN
    -- A changed ad is checked again before it shows.
    NEW.status := CASE WHEN OLD.paid_at IS NULL THEN 'pending_payment' ELSE 'in_review' END;
    NEW.reviewed_at := NULL;
    NEW.reject_reason := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 5. Ads people see now say which post they boost, so the button can open it -------------------
DROP FUNCTION IF EXISTS public.ads_for_me(text, integer);
CREATE OR REPLACE FUNCTION public.ads_for_me(_placement text, _limit integer DEFAULT 3)
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, owner_verified boolean,
  headline text, body text, cta text, link_url text, media jsonb, boost_post_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT p.id, lower(coalesce(p.location, '')) AS loc, p.birthday,
           lower(coalesce(p.bio, '') || ' ' || coalesce(p.work, '') || ' ' || coalesce(p.education, '')) AS about
    FROM profiles p WHERE p.id = auth.uid()
  ),
  my_words AS (
    SELECT lower(string_agg(left(po.content, 500), ' ')) AS words
    FROM (SELECT content FROM posts WHERE user_id = auth.uid() ORDER BY created_at DESC LIMIT 30) po
  )
  SELECT a.id, a.owner_id, o.full_name, o.avatar_url, coalesce(o.is_verified, false),
         a.headline, a.body, a.cta, a.link_url, a.media, a.boost_post_id
  FROM ads a
  JOIN profiles o ON o.id = a.owner_id
  CROSS JOIN me
  CROSS JOIN my_words w
  WHERE a.status = 'active'
    AND _placement = ANY (a.placements)
    AND a.starts_at <= now()
    AND (a.ends_at IS NULL OR a.ends_at > now())
    AND a.owner_id <> me.id
    AND NOT public.is_banned(a.owner_id)
    AND NOT public.is_limited(a.owner_id)
    AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.blocker_id = me.id AND b.blocked_id = a.owner_id) OR (b.blocker_id = a.owner_id AND b.blocked_id = me.id)
    )
    AND NOT EXISTS (SELECT 1 FROM ad_hidden h WHERE h.user_id = me.id AND h.ad_id = a.id)
    -- Where: anywhere, or one of the places named.
    AND (
      jsonb_array_length(coalesce(a.audience -> 'locations', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'locations') l
        WHERE me.loc <> '' AND me.loc LIKE '%' || lower(trim(l)) || '%'
      )
    )
    -- Age: only checked when we know your birthday.
    AND (
      me.birthday IS NULL
      OR (
        (a.audience ->> 'age_min' IS NULL OR date_part('year', age(me.birthday)) >= (a.audience ->> 'age_min')::int)
        AND (a.audience ->> 'age_max' IS NULL OR date_part('year', age(me.birthday)) <= (a.audience ->> 'age_max')::int)
      )
    )
    -- Interests: matched with what you write about (your posts and profile).
    AND (
      jsonb_array_length(coalesce(a.audience -> 'interests', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'interests') i
        WHERE length(trim(i)) > 1
          AND (me.about LIKE '%' || lower(trim(i)) || '%' OR coalesce(w.words, '') LIKE '%' || lower(trim(i)) || '%')
      )
    )
  ORDER BY random()
  LIMIT LEAST(GREATEST(_limit, 1), 5);
$$;
REVOKE ALL ON FUNCTION public.ads_for_me(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_for_me(text, integer) TO authenticated;

-- 6. Estimated reach, shown before you pay --------------------------------------------------------
-- How many people who used Ember in the last week match who you picked, and from that a range
-- of how many may see the ad over the days you chose. Only counts come back, rounded, and small
-- numbers are shown as "fewer than 20", so it can't be used to find out about one person.
CREATE OR REPLACE FUNCTION public.ad_reach_estimate(_audience jsonb, _days integer)
RETURNS TABLE (matched integer, low integer, high integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
  d integer := LEAST(GREATEST(coalesce(_days, 7), 1), 90);
  lo numeric;
  hi numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  _audience := coalesce(_audience, '{}'::jsonb);
  SELECT count(*) INTO n
  FROM profiles p
  JOIN user_status us ON us.user_id = p.id AND us.last_seen > now() - interval '7 days'
  WHERE p.id <> auth.uid()
    AND NOT public.is_banned(p.id)
    AND (
      jsonb_array_length(coalesce(_audience -> 'locations', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(_audience -> 'locations') l
        WHERE coalesce(p.location, '') <> '' AND lower(p.location) LIKE '%' || lower(trim(l)) || '%'
      )
    )
    AND (
      p.birthday IS NULL
      OR (
        (_audience ->> 'age_min' IS NULL OR date_part('year', age(p.birthday)) >= (_audience ->> 'age_min')::int)
        AND (_audience ->> 'age_max' IS NULL OR date_part('year', age(p.birthday)) <= (_audience ->> 'age_max')::int)
      )
    )
    AND (
      jsonb_array_length(coalesce(_audience -> 'interests', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(_audience -> 'interests') i
        WHERE length(trim(i)) > 1
          AND (
            lower(coalesce(p.bio, '') || ' ' || coalesce(p.work, '') || ' ' || coalesce(p.education, '')) LIKE '%' || lower(trim(i)) || '%'
            OR EXISTS (
              SELECT 1 FROM posts po
              WHERE po.user_id = p.id AND po.created_at > now() - interval '60 days'
                AND lower(po.content) LIKE '%' || lower(trim(i)) || '%'
            )
          )
      )
    );
  -- Not everyone opens Ember every day: more days reach more of them.
  lo := n * LEAST(0.85, 0.2 + 0.05 * d);
  hi := n * LEAST(1.0, 0.45 + 0.08 * d);
  IF n < 20 THEN
    RETURN QUERY SELECT 0, 0, 0;
  ELSE
    RETURN QUERY SELECT (round(n / 10.0) * 10)::integer,
                        GREATEST(10, (round(lo / 10.0) * 10)::integer),
                        GREATEST(20, (round(hi / 10.0) * 10)::integer);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.ad_reach_estimate(jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_reach_estimate(jsonb, integer) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212190000_ads_guard_fix.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Update 17 fix: the ad rules now really run for people's own changes.
-- Run once in the Supabase SQL editor. Safe to run more than once.
--
-- What was wrong: the ad guard runs with the database owner's rights (it has to, to read the
-- price settings), and inside it the database always looked like the owner, never like the
-- person. So it thought every change came from Ember's own server and let it through: ads were
-- saved with whatever price, status and other fields the app sent (₦0, not free, unpaid).
-- Only the two ad triggers had this problem; the guards on profiles, messages and friendships
-- run with the person's own rights and were working.
--
-- The fix: a tiny trigger that runs first, with the rights of whoever made the change, notes
-- who that was, and the ad guard reads that note. A person's change from the app is checked;
-- Ember's own functions (admin approve, payments, scheduled jobs) are not, as before.

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.note_ads_actor()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Runs with the rights of whoever changed the ad: "authenticated" for a person in the app,
  -- the owner inside Ember's own functions, "service_role" for Ember's server code.
  PERFORM set_config('ember.ads_actor', current_user::text, true);
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION private.note_ads_actor() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.ads_actor_is_user()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(current_setting('ember.ads_actor', true), '') IN ('authenticated', 'anon');
$$;

-- Named to run before the other ad triggers (they run in name order).
DROP TRIGGER IF EXISTS "00_ads_actor_before" ON public.ads;
CREATE TRIGGER "00_ads_actor_before" BEFORE INSERT OR UPDATE OR DELETE ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.note_ads_actor();
DROP TRIGGER IF EXISTS "00_ads_actor_after" ON public.ads;
CREATE TRIGGER "00_ads_actor_after" AFTER INSERT OR UPDATE OR DELETE ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.note_ads_actor();

-- The ad guard, now asking who really made the change.
CREATE OR REPLACE FUNCTION private.guard_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin boolean := public.has_role(auth.uid(), 'admin');
  word text;
  content_changed boolean;
BEGIN
  IF NOT private.ads_actor_is_user() THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF public.is_banned(auth.uid()) OR public.is_limited(auth.uid()) THEN
    RAISE EXCEPTION 'This account can''t run ads right now' USING ERRCODE = '42501';
  END IF;
  word := public.banned_word_in(coalesce(NEW.headline, '') || ' ' || coalesce(NEW.body, ''));
  IF word IS NOT NULL THEN
    RAISE EXCEPTION 'Your ad uses a word Ember doesn''t allow: %', word USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.owner_id := auth.uid();
    NEW.views := 0;
    NEW.clicks := 0;
    NEW.reject_reason := NULL;
    NEW.payment_ref := NULL;
    IF NEW.boost_post_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM posts p
      WHERE p.id = NEW.boost_post_id AND p.user_id = auth.uid()
        AND coalesce(p.audience, 'public') = 'public'
        AND (p.expires_at IS NULL OR p.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'You can only boost your own public posts' USING ERRCODE = '42501';
    END IF;
    IF admin THEN
      -- Yours as admin: free, no limit, live at once.
      NEW.admin_free := true;
      NEW.price := 0;
      NEW.status := 'active';
      NEW.paid_at := now();
      NEW.payment_method := 'admin';
      NEW.reviewed_at := now();
    ELSE
      IF NEW.ends_at IS NULL THEN
        RAISE EXCEPTION 'Pick when your ad ends' USING ERRCODE = '22023';
      END IF;
      IF NEW.starts_at < now() - interval '1 hour' THEN NEW.starts_at := now(); END IF;
      IF NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.admin_free := false;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL);
      NEW.status := 'pending_payment';
      NEW.paid_at := NULL;
      NEW.payment_method := NULL;
      NEW.reviewed_at := NULL;
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Changes you make to your own ad. What only Ember and the admins set stays as it was.
  NEW.owner_id := OLD.owner_id;
  NEW.views := OLD.views;
  NEW.clicks := OLD.clicks;
  NEW.paid_at := OLD.paid_at;
  NEW.payment_method := OLD.payment_method;
  NEW.payment_ref := OLD.payment_ref;
  NEW.admin_free := OLD.admin_free;
  NEW.reviewed_at := OLD.reviewed_at;
  NEW.reject_reason := OLD.reject_reason;
  NEW.created_at := OLD.created_at;
  NEW.boost_post_id := OLD.boost_post_id;

  IF NOT OLD.admin_free THEN
    IF OLD.paid_at IS NOT NULL THEN
      -- Paid for: the dates and price are fixed.
      NEW.starts_at := OLD.starts_at;
      NEW.ends_at := OLD.ends_at;
      NEW.price := OLD.price;
    ELSE
      IF NEW.ends_at IS NULL OR NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL);
    END IF;
  END IF;

  content_changed := NEW.headline IS DISTINCT FROM OLD.headline
    OR NEW.body IS DISTINCT FROM OLD.body
    OR NEW.cta IS DISTINCT FROM OLD.cta
    OR NEW.link_url IS DISTINCT FROM OLD.link_url
    OR NEW.media IS DISTINCT FROM OLD.media
    OR NEW.audience IS DISTINCT FROM OLD.audience
    OR NEW.placements IS DISTINCT FROM OLD.placements;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- You can pause and restart an approved ad; nothing else.
    IF NOT ((OLD.status = 'active' AND NEW.status = 'paused')
         OR (OLD.status = 'paused' AND NEW.status = 'active' AND OLD.reviewed_at IS NOT NULL)) THEN
      NEW.status := OLD.status;
    END IF;
  END IF;

  IF content_changed AND NOT OLD.admin_free THEN
    -- A changed ad is checked again before it shows.
    NEW.status := CASE WHEN OLD.paid_at IS NULL THEN 'pending_payment' ELSE 'in_review' END;
    NEW.reviewed_at := NULL;
    NEW.reject_reason := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;


-- An admin's own ad is written in the admin log.
CREATE OR REPLACE FUNCTION private.log_admin_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.admin_free AND private.ads_actor_is_user() THEN
    PERFORM public.log_admin('ad_created_free', NEW.owner_id, 'ad', NEW.id, NEW.headline);
  END IF;
  RETURN NEW;
END;
$$;

-- Ads saved while the guard was off, put right (run here as the owner, so the guard lets it be).
-- An admin's unpaid ad: free and live, as admins' ads always are.
UPDATE public.ads a
SET admin_free = true, price = 0, status = 'active', paid_at = now(), payment_method = 'admin',
    reviewed_at = now(), updated_at = now()
WHERE a.paid_at IS NULL AND NOT a.admin_free AND public.has_role(a.owner_id, 'admin');
-- Everyone else's unpaid ad: the price the server works out, waiting for payment, no fake stats.
UPDATE public.ads a
SET price = private.ad_price(a.starts_at, coalesce(a.ends_at, a.starts_at + interval '1 day'), a.boost_post_id IS NOT NULL),
    ends_at = coalesce(a.ends_at, a.starts_at + interval '1 day'),
    status = 'pending_payment', admin_free = false, payment_method = NULL, payment_ref = NULL,
    reviewed_at = NULL, views = 0, clicks = 0, updated_at = now()
WHERE a.paid_at IS NULL AND NOT public.has_role(a.owner_id, 'admin');

-- What's there now, to check: every unpaid ad should have a price and be waiting for payment,
-- and admins' ads should be free.
SELECT id, status, price, admin_free, paid_at IS NOT NULL AS paid FROM public.ads ORDER BY created_at;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261212200000_update_18.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Update 18, part 1: admins get notified (in Ember and on their phone) when something needs them.
--  - An ad is waiting for review (a bank transfer to check, or a paid ad that was changed):
--    every admin, opens that ad in Admin.
--  - An ad paid through Flutterwave started running by itself: every admin is told, so it can be
--    paused if it breaks the rules.
--  - Someone reports a post, comment or person: every admin and moderator, opens Admin's reports
--    (at most one alert per person every 10 minutes, so a wave of reports doesn't flood them).
-- Part 2 (at the end): people can boost their reels, not only their posts, at the same price.
-- Run once in the Supabase SQL editor. Safe to run more than once.

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Two new kinds of notification (everything already allowed stays allowed).
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'like', 'comment', 'friend_request', 'friend_accepted', 'message', 'verification', 'group_added',
  'group_invite', 'tag', 'usage_alert', 'mention', 'event_reminder', 'story_mention', 'group_mention',
  'warning', 'announcement', 'admin_ad', 'admin_report'
]));

-- 2. Where tapping the phone alert takes you (as before, plus the two new kinds).
CREATE OR REPLACE FUNCTION private.push_on_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  link TEXT;
BEGIN
  link := CASE
    WHEN NEW.type IN ('like', 'comment', 'share', 'mention') AND NEW.related_id IS NOT NULL THEN '/post/' || NEW.related_id
    WHEN NEW.type = 'story_mention' THEN '/'
    WHEN NEW.type = 'group_mention' AND NEW.related_id IS NOT NULL THEN '/messages?group=' || NEW.related_id
    WHEN NEW.type IN ('friend_request', 'friend_accepted') THEN '/friends'
    WHEN NEW.type IN ('group_added', 'group_invite') THEN '/groups'
    WHEN NEW.type = 'event_reminder' THEN '/events'
    WHEN NEW.type = 'usage_alert' THEN '/admin'
    WHEN NEW.type = 'admin_ad' THEN '/admin?tab=ads' || coalesce('&ad=' || NEW.related_id, '')
    WHEN NEW.type = 'admin_report' THEN '/admin?tab=open'
    ELSE '/notifications'
  END;
  PERFORM private.queue_push(NEW.user_id, NEW.type, 'Ember', NEW.content, link, 'n-' || NEW.type || '-' || coalesce(NEW.related_id::text, NEW.id::text));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- 3. An ad waiting for review: tell every admin.
CREATE OR REPLACE FUNCTION private.notify_admins_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'in_review' AND OLD.status IS DISTINCT FROM 'in_review' THEN
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    SELECT DISTINCT r.user_id, 'admin_ad',
           left('An ad is waiting for your review: ' || NEW.headline, 200), NEW.id, NEW.owner_id
    FROM user_roles r
    WHERE r.role = 'admin' AND r.user_id <> NEW.owner_id;
  ELSIF NEW.status = 'active' AND OLD.status IN ('pending_payment', 'in_review')
        AND NEW.payment_method = 'card' AND NOT NEW.admin_free THEN
    INSERT INTO notifications (user_id, type, content, related_id, actor_id)
    SELECT DISTINCT r.user_id, 'admin_ad',
           left('A paid ad started running: ' || NEW.headline || '. Pause it if it breaks the rules.', 200), NEW.id, NEW.owner_id
    FROM user_roles r
    WHERE r.role = 'admin' AND r.user_id <> NEW.owner_id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- An alert must never stop the ad itself from being saved.
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notify_admins_ad ON public.ads;
CREATE TRIGGER notify_admins_ad AFTER UPDATE OF status ON public.ads
  FOR EACH ROW EXECUTE FUNCTION private.notify_admins_ad();

-- 4. A new report: tell admins and moderators (not the person who reported it).
CREATE OR REPLACE FUNCTION private.notify_staff_report()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO notifications (user_id, type, content, related_id)
  SELECT DISTINCT r.user_id, 'admin_report',
         left('New report: ' || coalesce(NEW.reported_type, 'something') || ' reported for ' || coalesce(NEW.reason, 'a reason'), 200),
         NEW.id
  FROM user_roles r
  WHERE r.role IN ('admin', 'moderator')
    AND r.user_id IS DISTINCT FROM NEW.reporter_id
    AND NOT EXISTS (
      SELECT 1 FROM notifications n
      WHERE n.user_id = r.user_id AND n.type = 'admin_report' AND n.created_at > now() - interval '10 minutes'
    );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notify_staff_report ON public.reports;
CREATE TRIGGER notify_staff_report AFTER INSERT ON public.reports
  FOR EACH ROW EXECUTE FUNCTION private.notify_staff_report();

-- 5. Ads already paid through Flutterwave and waiting: they run now, as card-paid ads do from today.
UPDATE public.ads
SET status = 'active', reviewed_at = now(), updated_at = now()
WHERE status = 'in_review' AND payment_method = 'card' AND paid_at IS NOT NULL AND NOT admin_free;

-- 6. Any ad still waiting for review gets its alert now, so you can tap straight to it.
INSERT INTO public.notifications (user_id, type, content, related_id, actor_id)
SELECT DISTINCT r.user_id, 'admin_ad', left('An ad is waiting for your review: ' || a.headline, 200), a.id, a.owner_id
FROM public.ads a
JOIN public.user_roles r ON r.role = 'admin' AND r.user_id <> a.owner_id
WHERE a.status = 'in_review'
  AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.type = 'admin_ad' AND n.related_id = a.id AND n.user_id = r.user_id);


-- ===============================================================================================
-- Update 18, part 2: boost a reel.
-- A boosted reel works like a boosted post: same price (the boost price per day), same review
-- rules, and with no link its button opens the reel. Admins' boosts stay free.

-- 7. Which reel an ad boosts (an ad boosts a post or a reel, never both).
ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS boost_reel_id uuid REFERENCES public.reels(id) ON DELETE SET NULL;
ALTER TABLE public.ads DROP CONSTRAINT IF EXISTS ads_boost_one_thing;
ALTER TABLE public.ads ADD CONSTRAINT ads_boost_one_thing CHECK (boost_post_id IS NULL OR boost_reel_id IS NULL);
CREATE INDEX IF NOT EXISTS ads_boost_reel_id_idx ON public.ads (boost_reel_id) WHERE boost_reel_id IS NOT NULL;

-- 8. The ad guard (as in Update 17), now also checking the reel is yours and pricing it as a boost.
CREATE OR REPLACE FUNCTION private.guard_ad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin boolean := public.has_role(auth.uid(), 'admin');
  word text;
  content_changed boolean;
BEGIN
  IF NOT private.ads_actor_is_user() THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF public.is_banned(auth.uid()) OR public.is_limited(auth.uid()) THEN
    RAISE EXCEPTION 'This account can''t run ads right now' USING ERRCODE = '42501';
  END IF;
  word := public.banned_word_in(coalesce(NEW.headline, '') || ' ' || coalesce(NEW.body, ''));
  IF word IS NOT NULL THEN
    RAISE EXCEPTION 'Your ad uses a word Ember doesn''t allow: %', word USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.owner_id := auth.uid();
    NEW.views := 0;
    NEW.clicks := 0;
    NEW.reject_reason := NULL;
    NEW.payment_ref := NULL;
    IF NEW.boost_post_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM posts p
      WHERE p.id = NEW.boost_post_id AND p.user_id = auth.uid()
        AND coalesce(p.audience, 'public') = 'public'
        AND (p.expires_at IS NULL OR p.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'You can only boost your own public posts' USING ERRCODE = '42501';
    END IF;
    IF NEW.boost_reel_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM reels r WHERE r.id = NEW.boost_reel_id AND r.user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'You can only boost your own reels' USING ERRCODE = '42501';
    END IF;
    IF admin THEN
      -- Yours as admin: free, no limit, live at once.
      NEW.admin_free := true;
      NEW.price := 0;
      NEW.status := 'active';
      NEW.paid_at := now();
      NEW.payment_method := 'admin';
      NEW.reviewed_at := now();
    ELSE
      IF NEW.ends_at IS NULL THEN
        RAISE EXCEPTION 'Pick when your ad ends' USING ERRCODE = '22023';
      END IF;
      IF NEW.starts_at < now() - interval '1 hour' THEN NEW.starts_at := now(); END IF;
      IF NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.admin_free := false;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL OR NEW.boost_reel_id IS NOT NULL);
      NEW.status := 'pending_payment';
      NEW.paid_at := NULL;
      NEW.payment_method := NULL;
      NEW.reviewed_at := NULL;
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Changes you make to your own ad. What only Ember and the admins set stays as it was.
  NEW.owner_id := OLD.owner_id;
  NEW.views := OLD.views;
  NEW.clicks := OLD.clicks;
  NEW.paid_at := OLD.paid_at;
  NEW.payment_method := OLD.payment_method;
  NEW.payment_ref := OLD.payment_ref;
  NEW.admin_free := OLD.admin_free;
  NEW.reviewed_at := OLD.reviewed_at;
  NEW.reject_reason := OLD.reject_reason;
  NEW.created_at := OLD.created_at;
  NEW.boost_post_id := OLD.boost_post_id;
  NEW.boost_reel_id := OLD.boost_reel_id;

  IF NOT OLD.admin_free THEN
    IF OLD.paid_at IS NOT NULL THEN
      -- Paid for: the dates and price are fixed.
      NEW.starts_at := OLD.starts_at;
      NEW.ends_at := OLD.ends_at;
      NEW.price := OLD.price;
    ELSE
      IF NEW.ends_at IS NULL OR NEW.ends_at <= NEW.starts_at OR NEW.ends_at > NEW.starts_at + interval '90 days' THEN
        RAISE EXCEPTION 'An ad runs for 1 to 90 days' USING ERRCODE = '22023';
      END IF;
      NEW.price := private.ad_price(NEW.starts_at, NEW.ends_at, NEW.boost_post_id IS NOT NULL OR NEW.boost_reel_id IS NOT NULL);
    END IF;
  END IF;

  content_changed := NEW.headline IS DISTINCT FROM OLD.headline
    OR NEW.body IS DISTINCT FROM OLD.body
    OR NEW.cta IS DISTINCT FROM OLD.cta
    OR NEW.link_url IS DISTINCT FROM OLD.link_url
    OR NEW.media IS DISTINCT FROM OLD.media
    OR NEW.audience IS DISTINCT FROM OLD.audience
    OR NEW.placements IS DISTINCT FROM OLD.placements;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- You can pause and restart an approved ad; nothing else.
    IF NOT ((OLD.status = 'active' AND NEW.status = 'paused')
         OR (OLD.status = 'paused' AND NEW.status = 'active' AND OLD.reviewed_at IS NOT NULL)) THEN
      NEW.status := OLD.status;
    END IF;
  END IF;

  IF content_changed AND NOT OLD.admin_free THEN
    -- A changed ad is checked again before it shows.
    NEW.status := CASE WHEN OLD.paid_at IS NULL THEN 'pending_payment' ELSE 'in_review' END;
    NEW.reviewed_at := NULL;
    NEW.reject_reason := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 9. Ads shown to people now say which reel they boost, so the button can open it.
DROP FUNCTION IF EXISTS public.ads_for_me(text, integer);
CREATE OR REPLACE FUNCTION public.ads_for_me(_placement text, _limit integer DEFAULT 3)
RETURNS TABLE (
  id uuid, owner_id uuid, owner_name text, owner_avatar text, owner_verified boolean,
  headline text, body text, cta text, link_url text, media jsonb, boost_post_id uuid,
  boost_reel_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT p.id, lower(coalesce(p.location, '')) AS loc, p.birthday,
           lower(coalesce(p.bio, '') || ' ' || coalesce(p.work, '') || ' ' || coalesce(p.education, '')) AS about
    FROM profiles p WHERE p.id = auth.uid()
  ),
  my_words AS (
    SELECT lower(string_agg(left(po.content, 500), ' ')) AS words
    FROM (SELECT content FROM posts WHERE user_id = auth.uid() ORDER BY created_at DESC LIMIT 30) po
  )
  SELECT a.id, a.owner_id, o.full_name, o.avatar_url, coalesce(o.is_verified, false),
         a.headline, a.body, a.cta, a.link_url, a.media, a.boost_post_id, a.boost_reel_id
  FROM ads a
  JOIN profiles o ON o.id = a.owner_id
  CROSS JOIN me
  CROSS JOIN my_words w
  WHERE a.status = 'active'
    AND _placement = ANY (a.placements)
    AND a.starts_at <= now()
    AND (a.ends_at IS NULL OR a.ends_at > now())
    AND a.owner_id <> me.id
    AND NOT public.is_banned(a.owner_id)
    AND NOT public.is_limited(a.owner_id)
    AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.blocker_id = me.id AND b.blocked_id = a.owner_id) OR (b.blocker_id = a.owner_id AND b.blocked_id = me.id)
    )
    AND NOT EXISTS (SELECT 1 FROM ad_hidden h WHERE h.user_id = me.id AND h.ad_id = a.id)
    -- Where: anywhere, or one of the places named.
    AND (
      jsonb_array_length(coalesce(a.audience -> 'locations', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'locations') l
        WHERE me.loc <> '' AND me.loc LIKE '%' || lower(trim(l)) || '%'
      )
    )
    -- Age: only checked when we know your birthday.
    AND (
      me.birthday IS NULL
      OR (
        (a.audience ->> 'age_min' IS NULL OR date_part('year', age(me.birthday)) >= (a.audience ->> 'age_min')::int)
        AND (a.audience ->> 'age_max' IS NULL OR date_part('year', age(me.birthday)) <= (a.audience ->> 'age_max')::int)
      )
    )
    -- Interests: matched with what you write about (your posts and profile).
    AND (
      jsonb_array_length(coalesce(a.audience -> 'interests', '[]'::jsonb)) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(a.audience -> 'interests') i
        WHERE length(trim(i)) > 1
          AND (me.about LIKE '%' || lower(trim(i)) || '%' OR coalesce(w.words, '') LIKE '%' || lower(trim(i)) || '%')
      )
    )
  ORDER BY random()
  LIMIT LEAST(GREATEST(_limit, 1), 5);
$$;
REVOKE ALL ON FUNCTION public.ads_for_me(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_for_me(text, integer) TO authenticated;

-- What's there now, to check: the new column, and the waiting ads.
SELECT count(*) FILTER (WHERE boost_reel_id IS NOT NULL) AS reel_boosts,
       count(*) FILTER (WHERE status = 'in_review') AS waiting_for_review,
       count(*) FILTER (WHERE status = 'active') AS running
FROM public.ads;


-- ════════════════════════════════════════════════════════════════════════════
-- 20261213000000_update_20.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261213060000_update_21.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Update 21: calls.
--  - Call history: each one-to-one call is kept (who called, voice or video, answered or missed,
--    how long), so chats show "Missed voice call" and "Video call · 3:12", and there's a list of calls.
--  - A missed call sends an alert ("Missed voice call"), even when Ember is closed.
-- Run once in the Supabase SQL editor (the Cloudbook project). Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.call_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  video boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'answered', 'missed', 'declined', 'busy')),
  started_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz,
  duration integer CHECK (duration IS NULL OR duration >= 0)
);
CREATE INDEX IF NOT EXISTS call_logs_caller_idx ON public.call_logs (caller_id, started_at DESC);
CREATE INDEX IF NOT EXISTS call_logs_callee_idx ON public.call_logs (callee_id, started_at DESC);
ALTER TABLE public.call_logs ENABLE ROW LEVEL SECURITY;

-- Both people in a call see it; the caller's phone writes it (it knows how the call went).
DROP POLICY IF EXISTS "Both people see their calls" ON public.call_logs;
CREATE POLICY "Both people see their calls" ON public.call_logs
  FOR SELECT USING (auth.uid() = caller_id OR auth.uid() = callee_id);
DROP POLICY IF EXISTS "Callers log their calls" ON public.call_logs;
CREATE POLICY "Callers log their calls" ON public.call_logs
  FOR INSERT WITH CHECK (auth.uid() = caller_id AND caller_id <> callee_id);
DROP POLICY IF EXISTS "Callers update their calls" ON public.call_logs;
CREATE POLICY "Callers update their calls" ON public.call_logs
  FOR UPDATE USING (auth.uid() = caller_id) WITH CHECK (auth.uid() = caller_id);
DROP POLICY IF EXISTS "Callers remove a call that never was" ON public.call_logs;
CREATE POLICY "Callers remove a call that never was" ON public.call_logs
  FOR DELETE USING (auth.uid() = caller_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'call_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_logs;
  END IF;
END $$;

-- "Missed voice call" on the phone of the person who was called, once the call is marked missed.
CREATE OR REPLACE FUNCTION private.alert_missed_call()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  who TEXT;
BEGIN
  IF NEW.status = 'missed' AND OLD.status IS DISTINCT FROM 'missed' THEN
    -- Never through a block.
    IF EXISTS (
      SELECT 1 FROM blocks
      WHERE (blocker_id = NEW.callee_id AND blocked_id = NEW.caller_id) OR (blocker_id = NEW.caller_id AND blocked_id = NEW.callee_id)
    ) THEN
      RETURN NEW;
    END IF;
    SELECT coalesce(nullif(full_name, ''), 'Someone') INTO who FROM profiles WHERE id = NEW.caller_id;
    PERFORM private.queue_push(
      NEW.callee_id,
      'missed_call',
      coalesce(who, 'Someone'),
      CASE WHEN NEW.video THEN 'Missed video call' ELSE 'Missed voice call' END,
      '/messages?user=' || NEW.caller_id,
      'missed-' || NEW.id
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS alert_missed_call ON public.call_logs;
CREATE TRIGGER alert_missed_call AFTER UPDATE OF status ON public.call_logs
  FOR EACH ROW EXECUTE FUNCTION private.alert_missed_call();

-- What's there now, to check: should list alert_missed_call and call_logs.
SELECT tgname AS name FROM pg_trigger WHERE tgname = 'alert_missed_call'
UNION ALL
SELECT relname FROM pg_class WHERE relname = 'call_logs' AND relkind = 'r'
ORDER BY 1;

NOTIFY pgrst, 'reload schema';


-- ════════════════════════════════════════════════════════════════════════════
-- 20261213090000_update_22.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- ════════════════════════════════════════════════════════════════════════════
-- 20261213120000_update_23.sql
-- ════════════════════════════════════════════════════════════════════════════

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


-- Make the API see the new tables straight away.
NOTIFY pgrst, 'reload schema';

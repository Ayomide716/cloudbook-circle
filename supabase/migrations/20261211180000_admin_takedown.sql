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

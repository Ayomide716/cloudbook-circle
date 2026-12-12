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

/**
 * What's in each over-the-air update, newest first, for Settings > About Ember and the one-time
 * "What's new" sheet. Each new update adds one entry at the top and raises CURRENT_UPDATE.
 */
export const CURRENT_UPDATE = 9;

export type Release = { update: number; date: string; title: string; highlights: string[] };

export const RELEASES: Release[] = [
  {
    update: 9,
    date: "Dec 12, 2026",
    title: "The new Ember app",
    highlights: [
      "Send documents: PDFs, Word, Excel, PowerPoint, text and zip files, from the paperclip",
      "Tap a document in a chat to open it in an app on your phone",
      "View once photos, videos, voice messages and texts can't be screenshotted or screen recorded",
      "Screen sharing in video calls works",
      "When you answer a call on one device, your other devices stop ringing",
      "Photos sent together delete, forward and star as one, all at once",
      "Hold a shared post, a story reply or a file in a chat for the same menu as any message",
      "The paperclip shows your videos too, Video picks one from your phone, and Send sits above the phone's buttons",
      "Signed with Ember's own key, so future versions install over this one",
    ],
  },
  {
    update: 8,
    date: "Dec 12, 2026",
    title: "Faster everywhere, and a real Explore",
    highlights: [
      "Screens slide open in half the time, and chats open with your last messages already there",
      "Chats, profiles and Watch videos start loading as your finger touches them, and a post opens at once from the feed",
      "Chats and Reels redraw less while you type and scroll, so they stay smooth",
      "Stories load faster: a preview shows at once, the next story gets ready while you watch, and your own story plays from your phone",
      "Explore: trending hashtags, people you may know, and popular photos, reels and Watch videos",
      "Posts with several photos swipe sideways in the feed, with dots underneath",
      "Full-screen videos have the same like, comment and share buttons as photos",
      "The paperclip: tap recent photos and videos to pick them and send, or open Gallery and send straight away",
      "Your new reels show at the top of For You, and in Friends",
      "Reels you were watching stay put when you come back, so they play from your phone",
      "Reels only move to the next one by themselves when Auto scroll is on",
      "Holding a message no longer stretches it, and replies show the quoted message properly",
      "The list of who saw your story opens smaller, and you can drag it up",
    ],
  },
  {
    update: 7,
    date: "Dec 12, 2026",
    title: "For You, sharing, and chats you can make your own",
    highlights: [
      "Stories: one bar per story, videos play by themselves, swipe sideways for the next person, captions with See more",
      "Reply to a story with a quick face, like it, or share it to your own story",
      "Share a post, reel or Watch video into your chats and chat groups, to your story, or to other apps",
      "Story replies and shared posts show as cards in the chat, and tap through to them",
      "Hold a message for faces, Forward, Pin, Star, Edit, Info, Select and Delete for me or for everyone",
      "Voice notes: tap the mic for the full recorder, or hold it, let go to send, slide left to cancel, slide up to lock",
      "Send videos in chats, with a progress circle and the video's length",
      "Post photos show the name, caption and buttons, and can be saved to your phone",
      "A setting to stop others sharing your posts and stories to their story",
      "Group calls play a soft chime while you wait for the first person to join",
      "For You on Reels and Watch: suggestions based on the hashtags and creators you watch, like, comment on and save, with new videos mixed in",
      "Not interested and Don't recommend, on Reels and Watch, so suggestions learn what you skip",
      "Up next on a Watch video shows videos with the same hashtags or creator",
      "A new way to send photos: tap the paperclip for Gallery, Camera and your recent photos, pick several, add a caption, send in HD",
      "Photos sent together show as one album, with a thin frame and the time on the photo",
      "Tap a photo in a post to see it full screen and swipe through all of them",
      "Each chat has its own theme colour, wallpaper, mute, search, shared photos and links, and a nickname only you see",
      "Chat settings in one place, from the gear on Chats: read receipts, last seen, typing, notifications and media",
      "Smoother voice recording, and quicker sheets, menus and settings",
      "Groups: only members can post, and admins can choose who posts and approve posts first",
      "Watch videos and story archive tiles show a picture from the video",
      "This page: what's new and which update you're on",
      "Report a problem in Ember's own style, by shaking your phone or from Settings (you can turn shaking off)",
      "Updated Terms and Privacy Policy, readable right in the app",
    ],
  },
  {
    update: 6,
    date: "Dec 12, 2026",
    title: "Groups fixed",
    highlights: ["Groups no longer go blank after a second", "Clearer crash reports, so problems get fixed faster"],
  },
  {
    update: 5,
    date: "Dec 12, 2026",
    title: "View once, Watch and hashtags",
    highlights: [
      "View once photos, videos, voice messages and texts",
      "A new voice message panel: pause, listen back, delete or send",
      "Tap a chat photo or video to see it full screen",
      "Posts can be for everyone or friends only",
      "Watch looks like YouTube, with likes, comments and Up next",
      "Hashtags work everywhere: tap one to see its posts, reels and videos",
      "Undo after removing a post or reel",
      "Double-tap a video in the feed to like it, and photos keep their shape",
    ],
  },
  {
    update: 4,
    date: "Dec 12, 2026",
    title: "Smoother reels and safer Ember",
    highlights: [
      "Reels reworked: covers until the video starts, no more stuck pauses",
      "Reactions: slide to a face and let go to pick it",
      "A soft chime while a call rings",
      "Sheets swipe down to close",
      "Admin tools to keep Ember safe",
    ],
  },
  {
    update: 3,
    date: "Dec 12, 2026",
    title: "Polls and comments",
    highlights: ["Vote in your own story poll and see who voted", "A better comments sheet", "Reels pause and play on their own as you move around"],
  },
  {
    update: 2,
    date: "Dec 12, 2026",
    title: "Reels and more",
    highlights: [
      "A Reels ⋯ menu with auto scroll, speed and clear display",
      "Your new reel opens on its own once it's up",
      "Covers for Watch videos",
      "Voice note and photo preview fixes, and calmer vibrations",
    ],
  },
  {
    update: 1,
    date: "Dec 12, 2026",
    title: "First update",
    highlights: ["Stories fill the screen", "Story photo picker and reel delete fixed"],
  },
];

/** What Ember does, in a few lines, for the About page. */
export const FEATURES: { icon: string; title: string; body: string }[] = [
  { icon: "Home", title: "Feed", body: "Posts from friends and people you follow, with photos, videos, polls and hashtags" },
  { icon: "Film", title: "Reels", body: "Short videos you swipe through, with likes, comments and speed" },
  { icon: "MonitorPlay", title: "Watch", body: "Longer videos, saved for offline when you want" },
  { icon: "MessageCircle", title: "Chats", body: "Messages, voice notes, photos, view once, themes and wallpapers" },
  { icon: "Phone", title: "Calls", body: "Voice and video calls, one to one or with a group" },
  { icon: "Sparkles", title: "Stories", body: "Photos, videos, text and polls that last a day, kept in your archive" },
  { icon: "UsersRound", title: "Groups", body: "Public or private groups with posts, members and admin tools" },
  { icon: "CalendarDays", title: "Events, Pages and Marketplace", body: "Plan things, follow Pages, buy and sell" },
];

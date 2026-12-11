/**
 * Features that need database updates the live project hasn't had yet
 * (supabase/migrations/20261009090000_profile_details_post_location.sql and
 * 20261010090000_block_users.sql). They stay off until those have been run, so the app
 * never asks the database for columns or functions it doesn't have.
 *
 * Turn them on by setting VITE_DB_UPDATES_2026_10=true (in Vercel: Settings → Environment
 * Variables, then redeploy). The tests turn them on, since their database has every update.
 */
import { knownDbUpdates } from "@/lib/db-updates";

// Each one is also switched on by itself once the app finds the update in the database
// (lib/db-updates), so running the SQL is enough.
const found = knownDbUpdates();
const on = import.meta.env.VITE_DB_UPDATES_2026_10 === "true" || !!found["2026_10"];
/**
 * November 2026's database updates (supabase/migrations/2026110*.sql). Same idea: off until
 * they've been run, then VITE_DB_UPDATES_2026_11=true.
 */
const nov = import.meta.env.VITE_DB_UPDATES_2026_11 === "true" || !!found["2026_11"];
/**
 * The second November update (20261109090000_stories_stickers_view_once_chat_themes.sql):
 * VITE_DB_UPDATES_2026_11B=true once it's been run.
 */
const nov2 = import.meta.env.VITE_DB_UPDATES_2026_11B === "true" || !!found["2026_11B"];
/**
 * The third (20261109130000_messaging_like_whatsapp.sql): VITE_DB_UPDATES_2026_11C=true.
 */
const nov3 = import.meta.env.VITE_DB_UPDATES_2026_11C === "true" || !!found["2026_11C"];
/** The fourth (20261110090000_group_chats_like_dms.sql): VITE_DB_UPDATES_2026_11D=true. */
const nov4 = import.meta.env.VITE_DB_UPDATES_2026_11D === "true" || !!found["2026_11D"];
/** The fifth (20261113090000_saved_collections.sql): VITE_DB_UPDATES_2026_11E=true. */
const nov5 = import.meta.env.VITE_DB_UPDATES_2026_11E === "true" || !!found["2026_11E"];
/** December's (20261211090000_groups_v3.sql): VITE_DB_UPDATES_2026_12=true. */
const dec = import.meta.env.VITE_DB_UPDATES_2026_12 === "true" || !!found["2026_12"];

export const features = {
  /**
   * Chats like WhatsApp, part 2: pinned messages, message info, documents, polls and events,
   * delete for me, reply privately, @mentions in group chats, hide last seen, read receipts.
   */
  messaging2: nov3,
  /** Group chats get documents, polls, events, pins, delete for me and "read by". */
  groupChats2: nov4,
  /** Saved posts sorted into collections ("Recipes", "Ideas"). */
  savedCollections: nov5,
  /** Polls and mentions you can tap on stories, and posts shared to a story (stories.overlay). */
  storyStickers: nov2,
  /** View-once photos in chats. */
  viewOnce: nov2,
  /** A theme per chat that both people see. */
  chatThemes: nov2,
  /**
   * Groups: categories, private groups with join requests, pinned posts and muting
   * (20261107090000_groups_v2.sql).
   */
  groupsV2: nov,
  /**
   * Groups, part 3: moderators, a group always keeps an admin, and dots for groups with new
   * posts (20261211090000_groups_v3.sql).
   */
  groupsV3: dec,
  /** Supabase usage on the Admin page, and the daily server check (20261108100000_usage_alerts.sql). */
  usageAlerts: nov,
  /**
   * @mentions saved with the person's id (linked, and they get a notification), close friends
   * for stories, trending hashtags from the server, and event reminders
   * (20261108110000_mentions_close_friends_trending_reminders.sql).
   */
  mentions: nov,
  closeFriends: nov,
  trendingHashtags: nov,
  /** "Lekki, Lagos · 2h" on posts, and the place field when posting. */
  postLocation: on,
  /** Hometown, birthday and relationship on profiles. */
  profileDetails: on,
  /** Blocking people (Block in menus, Settings → Blocked people). */
  blocking: on,
  /**
   * Ember AI (once called CloudBuddy), the AI chat. Off for now: its server function uses Lovable's AI service,
   * which doesn't work outside Lovable. Turn on with VITE_CLOUDBUDDY=true once ai-chat
   * uses another AI provider.
   */
  cloudBuddy: import.meta.env.VITE_CLOUDBUDDY === "true",
  /**
   * "Continue with Google". Off until Google is set up on the Supabase project
   * (Authentication → Providers → Google); then set VITE_GOOGLE_SIGN_IN=true.
   */
  googleSignIn: import.meta.env.VITE_GOOGLE_SIGN_IN === "true",
  /**
   * Marketplace, Watch, Pages and the Ad Manager. Muted for now (hidden from the Menu and the
   * desktop bar; their links still open) while Ember focuses on friends, groups, chat and
   * reels. Turn back on with VITE_EXTRAS=true.
   */
  extras: import.meta.env.VITE_EXTRAS === "true",
  /**
   * The "We'll be right back" screen when Supabase blocks the project (a 402: paused or over
   * its plan's limits). See components/OutageScreen.
   */
  outageScreen: true,
  /**
   * Also show it after several server errors in a row. Off: that guess showed the screen at
   * times when nothing was wrong.
   */
  outageScreenOnErrors: false,
} as const;

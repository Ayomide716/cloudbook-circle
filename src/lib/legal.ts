/**
 * Ember's Terms of Service and Privacy Policy, as plain data: the website (src/pages) and the
 * native app (mobile/src/app/legal) both draw from here, so the two always match.
 * A section is paragraphs, then an optional list. Change the date when the words change.
 */
/** Where people write when something goes wrong, above all with money. */
export const SUPPORT_EMAIL = "ayomidefamoyegun1@gmail.com";

export type LegalDoc = {
  title: string;
  updated: string;
  summary: string[];
  sections: {
    id: string;
    title: string;
    paragraphs?: string[];
    list?: string[];
    after?: string[];
  }[];
  contact: { email: string; label: string };
};

export const TERMS: LegalDoc = {
  title: "Terms of Service",
  updated: "December 12, 2026",
  summary: [
    "You must be 13 or older and give accurate details.",
    "What you post stays yours; you let Ember show it to the people you choose.",
    "Be kind: no harassment, spam, fake accounts or anything illegal.",
    "We can remove content or suspend accounts that break these rules, and you can leave any time.",
  ],
  sections: [
    {
      id: "acceptance",
      title: "Accepting these terms",
      paragraphs: [
        "By using Ember (\"the Platform\"), on the website or the Android app, you agree to these Terms of Service. If you don't agree, please don't use Ember.",
      ],
    },
    {
      id: "account",
      title: "Your account",
      paragraphs: [
        "Give accurate information when you sign up and keep your password safe. You must be at least 13 years old to use Ember. You're responsible for what happens on your account.",
      ],
    },
    {
      id: "content",
      title: "Your content",
      paragraphs: [
        "You own what you post: posts, photos, videos, reels, stories, Watch videos, comments and messages. By posting, you give Ember a non-exclusive, worldwide, royalty-free licence to store, show and distribute it on the Platform to the people you share it with.",
        "You choose who sees a post: everyone, or friends only. Stories disappear from your bubble after a day and stay in your own archive. A view once message can be opened one time by the person you send it to, but Ember can't stop someone taking a photo of their screen.",
        "You're responsible for what you post, and it must not be illegal, harmful or infringe anyone's rights.",
      ],
    },
    {
      id: "acceptable-use",
      title: "What's not allowed",
      list: [
        "Harassing, bullying or threatening other people",
        "Spam, scams, misleading content or malware",
        "Pretending to be someone else or making fake accounts",
        "Sexual content involving anyone under 18, or sharing intimate images without consent",
        "Trying to get into systems or accounts you shouldn't",
        "Using Ember for anything illegal",
        "Scraping or collecting people's data without consent",
      ],
    },
    {
      id: "groups",
      title: "Groups, Pages and events",
      paragraphs: [
        "Group admins set their group's rules: whether it's public or private, who can post, and whether posts wait for approval. Admins and moderators can remove posts and members from their group. Only members can post in a group.",
      ],
    },
    {
      id: "calls",
      title: "Calls and messages",
      paragraphs: [
        "Voice and video calls, including group calls, connect directly between phones where they can, and otherwise through a relay run by Cloudflare. Don't use calls or messages to harass anyone. You can block someone at any time, and you can report a chat from its menu.",
      ],
    },
    {
      id: "moderation",
      title: "Keeping Ember safe",
      paragraphs: [
        "Ember's admins can remove content that breaks these terms, give or take away verified badges, and suspend accounts. A suspended account is signed out and can't post or message. If you think we got it wrong, write to us.",
      ],
    },
    {
      id: "ads",
      title: "Advertising and credits",
      paragraphs: [
        "Ember offers advertising paid for with credits. Credits can't be refunded or transferred. We can reject or remove any ad that breaks our policies.",
      ],
    },
    {
      id: "updates",
      title: "App updates",
      paragraphs: [
        "The app updates itself over the air: by default it downloads updates on Wi-Fi only, and you can allow mobile data in Settings. An update starts the next time you open Ember.",
      ],
    },
    {
      id: "privacy",
      title: "Privacy",
      paragraphs: [
        "Your use of Ember is also covered by our Privacy Policy, which explains what we collect and why.",
      ],
    },
    {
      id: "termination",
      title: "Ending your account",
      paragraphs: [
        "We may suspend or close accounts that break these terms. You can delete your account at any time in Settings, which removes your profile, posts and messages from Ember. Photos, videos, voice notes and other files you uploaded can stay in our storage after that, so email us if you want them deleted too.",
      ],
    },
    {
      id: "disclaimers",
      title: "Disclaimers",
      paragraphs: [
        'Ember is provided "as is", without warranties of any kind. We don\'t promise it will always work without interruptions or errors.',
      ],
    },
    {
      id: "liability",
      title: "Limitation of liability",
      paragraphs: [
        "Ember isn't liable for indirect, incidental or consequential damages that come from using the Platform.",
      ],
    },
    {
      id: "changes",
      title: "Changes to these terms",
      paragraphs: [
        "We may update these terms, and we'll tell you about big changes in Ember. If you keep using Ember after a change, you accept the new terms.",
      ],
    },
  ],
  contact: { email: SUPPORT_EMAIL, label: "Questions about these terms?" },
};

export const PRIVACY: LegalDoc = {
  title: "Privacy Policy",
  updated: "December 12, 2026",
  summary: [
    "We collect what you give us (your profile, posts, messages) and what helps Ember work, like what you watch so we can suggest videos.",
    "We use it to run Ember, show you things you care about and keep people safe.",
    "We don't sell your personal information.",
    "You can change your settings or delete your account at any time.",
  ],
  sections: [
    {
      id: "collect",
      title: "Information we collect",
      paragraphs: ["Information you give us:"],
      list: [
        "Account info: name, email, password",
        "Profile details: bio, location, work, education, photos",
        "What you share: posts, photos, videos, reels, stories, Watch videos, comments, reactions and hashtags",
        "Messages: texts, photos, videos, voice messages and view once messages (a view once item is removed from what the other person can open after they open it)",
        "Your location, only when you choose to share it in a chat",
        "Group, Page and event activity, and ad and credit transactions",
      ],
      after: [
        'Collected as you use Ember: your device type and operating system, IP address and general location, which features you use, when you were last online (you can hide this), and what you watch on Reels and Watch: how long you watched, whether you finished, watched again or skipped, and any "Not interested" you choose.',
      ],
    },
    {
      id: "use",
      title: "How we use it",
      list: [
        "Run Ember and keep your account working",
        "Suggest reels and videos you may like (For You), based on the hashtags and creators you watch, like, comment on and save",
        "Show your posts to the people you choose (everyone or friends only)",
        "Send notifications you've allowed, like new messages and friend requests (you can mute a chat or turn message notifications off)",
        "Keep people safe: find and remove abuse, and let admins act on reports",
        "Fix problems: if the app crashes, a crash report goes to Sentry with what went wrong and details about your phone, and if you shake your phone to report a problem, what you write goes there too",
        "Show adverts and run the credits system",
      ],
    },
    {
      id: "sharing",
      title: "Who we share it with",
      paragraphs: [
        "We do not sell your personal information. We share data only with:",
      ],
      list: [
        "Service providers who help run Ember: Supabase (accounts, data and notifications), Cloudflare (photos and videos, and the relay that connects calls when phones can't connect directly), Google Firebase (delivering notifications to Android phones), Sentry (crash reports), Expo (app updates) and Vercel (the website)",
        "Law enforcement when the law requires it",
        "Other people on Ember: only what you choose to share, with the audience you pick",
      ],
    },
    {
      id: "calls",
      title: "Calls",
      paragraphs: [
        "Calls aren't recorded. When phones can't connect directly, the call's audio and video pass through Cloudflare's relay without being stored. We use who's calling whom only to ring the right phone.",
      ],
    },
    {
      id: "security",
      title: "Keeping it safe",
      paragraphs: [
        "We use industry-standard security, including encryption in transit, secure sign-in and row-level security in the database, so people only see what they're allowed to.",
      ],
    },
    {
      id: "rights",
      title: "Your choices and rights",
      list: [
        "See and correct your profile",
        "Choose who sees each post, hide when you were last online, and turn off read receipts and the typing indicator",
        "Mute a chat, block someone, or report them",
        'Tell Ember you\'re "Not interested" in a creator or hashtag',
        "Stop others sharing your public posts and your stories to their own story",
        "Delete your account at any time in Settings, which removes your profile, posts and messages. To have your uploaded photos, videos, voice notes and other files deleted too, email us",
      ],
    },
    {
      id: "on-device",
      title: "Kept on your phone",
      paragraphs: [
        "Some things stay only on your phone: chat wallpapers, nicknames you give people, sound and data-saving settings, videos you save for offline, and a copy of recent content so Ember opens fast.",
      ],
    },
    {
      id: "children",
      title: "Children",
      paragraphs: [
        "Ember is not for children under 13. We do not knowingly collect data from children under 13.",
      ],
    },
    {
      id: "changes",
      title: "Changes to this policy",
      paragraphs: [
        "We may update this policy from time to time. We'll tell you about significant changes in Ember.",
      ],
    },
  ],
  contact: { email: SUPPORT_EMAIL, label: "Questions about your privacy?" },
};

// Preview-only sample data for the design preview. Not part of the real app.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const now = Date.now();
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const ahead = (min: number) => new Date(now + min * 60_000).toISOString();
const pic = (seed: string, w = 900, h = 700) => `https://picsum.photos/seed/${seed}/${w}/${h}`;
const face = (n: number) => `https://i.pravatar.cc/240?img=${n}`;

export const ME = "00000000-0000-4000-8000-000000000001";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const people: [string, number, string][] = [
  ["Kemi Adeyemi", 47, "Product designer. Lagos."],
  ["Tunde Bakare", 12, "Building things on weekends."],
  ["Zainab Musa", 45, "Coffee, books and long walks."],
  ["Chidi Okafor", 15, "Photographer in Yaba."],
  ["Ada Nwosu", 44, "Runner. Reader. Cook."],
  ["Femi Ojo", 33, "Music and code."],
  ["Ife Bello", 25, "Architect. Plants everywhere."],
  ["Seun Lawal", 53, "Football on Sundays."],
  ["Bisi Ogun", 32, "Teacher and baker."],
];

const profiles: Row[] = people.map(([full_name, img, bio], i) => ({
  id: i === 0 ? ME : id(i + 1),
  full_name,
  avatar_url: face(img),
  bio,
  cover_url: pic(`cover${i}`, 1200, 500),
  created_at: ago(60 * 24 * 200),
  is_verified: i === 3,
  location: "Lagos, Nigeria",
  hometown: "Ibadan",
  work: i === 0 ? "Designer at Paystack" : null,
  education: "University of Lagos",
  website: null,
  birthday: null,
  relationship_status: null,
  read_receipts: true,
  hide_last_seen: false,
}));
export const P = (i: number) => profiles[i].id;

const postText = [
  "Sunday morning at Tarkwa Bay. The water was perfectly still for once.",
  "Finally finished the reading nook. Took three weekends and one very patient carpenter.",
  "Anyone know a good place for jollof near Yaba? Asking for a hungry team.",
  "Shot this on the walk home. Lagos light at 6pm is something else.",
  "Small wins: ran my first 10K this morning. Slow, but done.",
  "New track is out tonight. Thank you to everyone who listened to the early versions.",
];
const posts: Row[] = postText.map((content, i) => ({
  id: id(100 + i),
  user_id: P(((i + 1) % 8) + 1),
  content,
  image_url: [0, 1, 3].includes(i) ? (i === 1 ? pic("post1", 900, 1600) : pic(`post${i}`)) : null,
  image_urls: [0, 1, 3].includes(i) ? [i === 1 ? pic("post1", 900, 1600) : pic(`post${i}`)] : null,
  image_previews: null,
  video_url: null,
  location: i === 0 ? "Tarkwa Bay" : null,
  background: null,
  expires_at: null,
  created_at: ago(25 + i * 95),
}));

const ranked = posts.map((p, i) => {
  const pr = profiles.find((x) => x.id === p.user_id)!;
  return {
    id: p.id,
    content: p.content,
    created_at: p.created_at,
    image_url: p.image_url,
    video_url: null,
    user_id: p.user_id,
    profile_id: pr.id,
    profile_full_name: pr.full_name,
    profile_avatar_url: pr.avatar_url,
    profile_is_verified: pr.is_verified,
    engagement_score: 100 - i,
    reaction_count: 12 - i,
    comment_count: 4 - (i % 4),
    background: null,
  };
});

const friendships: Row[] = [1, 2, 3, 4, 5, 6].map((i) => ({
  id: id(300 + i),
  user_id: ME,
  friend_id: P(i),
  status: "accepted",
  created_at: ago(60 * 24 * 30),
  updated_at: ago(60 * 24 * 30),
}));
friendships.push({ id: id(320), user_id: P(7), friend_id: ME, status: "pending", created_at: ago(90), updated_at: ago(90) });

const stories: Row[] = [1, 2, 3, 4, 5].map((i) => ({
  id: id(400 + i),
  user_id: P(i),
  media_url: pic(`story${i}`, 720, 1280),
  media_type: "image",
  caption: null,
  overlay: null,
  audience: "friends",
  created_at: ago(30 * i),
  expires_at: ahead(60 * 20),
}));

const chats: [number, string, boolean, number][] = [
  [1, "See you at 7 then", false, 4],
  [2, "Haha that photo is perfect", true, 38],
  [3, "Sent the files over, check when you can", false, 120],
  [4, "Thank you so much!", true, 60 * 5],
  [5, "Are we still on for Saturday?", true, 60 * 26],
];
const messages: Row[] = [];
chats.forEach(([who, last, fromMe, min], c) => {
  const thread = [
    ["Hey! How did the presentation go?", !fromMe, min + 50],
    ["Really well actually. They loved the new layout.", fromMe, min + 40],
    ["That's great news. Drinks to celebrate?", !fromMe, min + 20],
    [last, fromMe, min],
  ] as const;
  thread.forEach(([content, mine, m], k) =>
    messages.push({
      id: id(500 + c * 10 + k),
      sender_id: mine ? ME : P(who),
      receiver_id: mine ? P(who) : ME,
      content,
      image_url: null,
      read: c > 0 || mine,
      read_at: null,
      delivered_at: ago(m),
      created_at: ago(m),
      deleted_at: null,
      edited: false,
      forwarded: false,
      reply_to: null,
      expires_at: null,
      view_once: false,
      view_once_opened_at: null,
      file: null,
      poll: null,
      event: null,
      quote: null,
    }),
  );
});

// Two voice notes in the first chat: one from them (not played yet), one from you.
const origin = typeof window !== "undefined" ? window.location.origin : "";
[[false, 1, 12, 3], [true, 2, 7, 1]].forEach(([mine, n, secs, min], k) => {
  messages.push({
    ...messages[0],
    id: id(590 + k),
    sender_id: mine ? ME : P(1),
    receiver_id: mine ? P(1) : ME,
    content: `🎤 Voice message (0:${String(secs).padStart(2, "0")})`,
    image_url: `${origin}/demo/storage/v1/object/public/voice${n}.m4a`,
    read: !!mine,
    created_at: ago(min as number),
    delivered_at: ago(min as number),
  });
});

const groups: Row[] = [
  ["Lagos Runners", "Weekend long runs around the island.", false],
  ["Yaba Creatives", "Designers, writers and photographers.", false],
  ["Book Club", "One book a month. Kind people only.", false],
  ["Family", "", true],
].map(([name, description, is_chat], i) => ({
  id: id(600 + i),
  name,
  description,
  image_url: pic(`group${i}`, 600, 400),
  is_chat,
  is_private: i === 3,
  category: ["sports", "business", "hobbies", "family"][i],
  created_by: ME,
  created_at: ago(60 * 24 * 60),
  updated_at: ago(60),
}));
// Groups you're not in, for Discover.
groups.push(
  ...[
    ["Lekki Estate Residents", "Security, power and the monthly levy.", "estate", false],
    ["RCCG Youth, Surulere", "Sunday service notes and choir rehearsals.", "church", false],
    ["Unilag Class of 2019", "Catching up after graduation.", "school", true],
    ["Small Business Owners Lagos", "Suppliers, pricing and payments.", "business", false],
  ].map(([name, description, category, is_private], i) => ({
    id: id(640 + i),
    name,
    description,
    image_url: pic(`dgroup${i}`, 600, 400),
    is_chat: false,
    is_private,
    category,
    created_by: P(5 + i),
    created_at: ago(90 * 24 * 60),
    updated_at: ago(300),
  })),
);
const mineGroups = groups.slice(0, 4);
const group_members: Row[] = mineGroups.flatMap((g, gi) =>
  [0, 1, 2, 3, 4].map((pi) => ({
    id: id(700 + gi * 10 + pi),
    group_id: g.id,
    user_id: P(pi),
    role: pi === 0 ? "admin" : gi === 0 && pi === 2 ? "moderator" : "member",
    joined_at: ago(60 * 24 * 20),
    last_read_at: ago(200),
    muted_until: null,
  })),
);
const group_messages: Row[] = mineGroups.map((g, gi) => ({
  id: id(800 + gi),
  group_id: g.id,
  user_id: P(gi + 1),
  content: ["Who's in for Saturday 6am?", "Portfolio review on Thursday", "Chapter 7 was wild", "Dinner at mum's on Sunday"][gi],
  created_at: ago(15 + gi * 70),
  image_url: null,
  reply_to: null,
  forwarded: false,
  edited_at: null,
  file: null,
  poll: null,
  event: null,
  mentions: null,
}));
// A short run of chat in Lagos Runners, with a voice note each way.
const gmBase = { reply_to: null, forwarded: false, edited_at: null, file: null, poll: null, event: null, mentions: null };
group_messages.unshift(
  { ...gmBase, id: id(890), group_id: mineGroups[0].id, user_id: P(2), content: "Count me in. Meeting at the bridge?", created_at: ago(13), image_url: null },
  { ...gmBase, id: id(891), group_id: mineGroups[0].id, user_id: P(3), content: "🎤 Voice message (0:12)", created_at: ago(11), image_url: `${origin}/demo/storage/v1/object/public/voice1.m4a` },
  { ...gmBase, id: id(892), group_id: mineGroups[0].id, user_id: ME, content: "🎤 Voice message (0:07)", created_at: ago(9), image_url: `${origin}/demo/storage/v1/object/public/voice2.m4a` },
  { ...gmBase, id: id(893), group_id: mineGroups[0].id, user_id: P(4), content: "Perfect, see you all there", created_at: ago(6), image_url: null },
);
const group_posts: Row[] = groups.slice(0, 3).map((g, gi) => ({
  id: id(850 + gi),
  group_id: g.id,
  user_id: P(gi + 2),
  content: ["Route for this weekend is up. 15K, easy pace.", "Sharing my latest poster series, feedback welcome.", "Next month we're reading Half of a Yellow Sun."][gi],
  image_url: gi === 1 ? pic("gpost1") : null,
  created_at: ago(40 + gi * 120),
}));

// More from Lagos Runners, so its page reads like a busy group.
group_posts.push(
  { id: id(860), group_id: groups[0].id, user_id: P(4), content: "Sunrise at Bar Beach after the 10K. Same time next week?", image_url: pic("gpost-run1"), created_at: ago(180), pinned_at: null },
  { id: id(861), group_id: groups[0].id, user_id: P(1), content: "Reminder: water stations at the 5K and 10K marks. Bring a bottle.", image_url: null, created_at: ago(60 * 26), pinned_at: ago(60 * 20) },
  { id: id(862), group_id: groups[0].id, user_id: P(3), content: "New here! Is the Saturday run okay for beginners?", image_url: null, created_at: ago(60 * 30), pinned_at: null },
);
const group_join_requests: Row[] = [5, 6, 7].map((pi, i) => ({ id: id(870 + i), group_id: groups[0].id, user_id: P(pi), created_at: ago(30 + i * 90) }));
const events: Row[] = [
  { id: id(880), group_id: groups[0].id, name: "Saturday long run", start_date: new Date(now + 2 * 864e5).toISOString(), location: "Bar Beach, Victoria Island", cover_image: null },
  { id: id(881), group_id: groups[0].id, name: "Lagos City 10K", start_date: new Date(now + 16 * 864e5).toISOString(), location: "Lekki Phase 1", cover_image: null },
];

const notifications: Row[] = ([
  ["reaction", 1, "liked your photo", 6, false],
  ["comment", 2, "commented on your post: \"This light is unreal\"", 45, false],
  ["friend_request", 7, "sent you a friend request", 90, true],
  ["mention", 3, "mentioned you in a comment", 300, true],
  ["like", 4, "liked your post", 60 * 26, true],
  ["like", 5, "liked your post", 60 * 27, true],
  ["group_added", 2, "added you to Lagos Runners", 60 * 50, true],
  ["friend_accepted", 6, "accepted your friend request", 60 * 24 * 9, true],
] as [string, number, string, number, boolean][]).map(([type, who, content, min, read], i) => ({
  id: id(900 + i),
  user_id: ME,
  actor_id: P(who),
  type,
  content: `${people[who][0]} ${content}`,
  related_id: type === "group_added" ? id(600) : type.startsWith("friend") ? null : type === "like" ? posts[1]?.id ?? posts[0].id : posts[0].id,
  read,
  created_at: ago(min),
}));

const comments: Row[] = posts.flatMap((p, pi) =>
  [0, 1].slice(0, pi % 3 === 2 ? 0 : 2).map((k) => ({
    id: id(1000 + pi * 10 + k),
    post_id: p.id,
    user_id: P(((pi + k + 2) % 8) + 1),
    content: ["Beautiful!", "This is so good. Where is this?"][k],
    parent_id: null,
    created_at: ago(10 + k * 5),
  })),
);
const reactions: Row[] = posts.flatMap((p, pi) =>
  [1, 2, 3, 4, 5].slice(0, 5 - (pi % 4)).map((k) => ({
    id: id(1100 + pi * 10 + k),
    post_id: p.id,
    user_id: P(k),
    reaction_type: pi % 2 === 1 && k < 3 ? ["wow", "haha"][k - 1] : k % 3 === 0 ? "love" : "like",
    created_at: ago(20),
  })),
);
const user_status: Row[] = profiles.map((p, i) => ({ id: id(1200 + i), user_id: p.id, is_online: i % 2 === 1, last_seen: ago(i * 7) }));

const reels: Row[] = [1, 2, 3].map((i) => ({
  id: id(1300 + i),
  user_id: P(i),
  caption: "Golden hour in Lekki",
  video_url: `${typeof window !== "undefined" ? window.location.origin : ""}/demo/storage/v1/object/public/reel${i}.mp4`,
  thumbnail_url: pic(`reel${i}`, 720, 1280),
  likes_count: 120 * i,
  shares_count: 4,
  views_count: 1500 * i,
  created_at: ago(200 * i),
}));

// Likes and comments on reels (comments carry their author, since the sample server only
// fills in one level of embedded rows).
const reel_likes: Row[] = reels.flatMap((r, ri) => [1, 2, 3, 4, 5, 6].slice(0, 6 - ri * 2).map((k) => ({ id: id(1350 + ri * 10 + k), reel_id: r.id, user_id: P(k), created_at: ago(30) })));
const reel_comments: Row[] = reels.flatMap((r, ri) =>
  [["This light is unreal", 2], ["Where in Lekki is this?", 4], ["Saving this for later", 6]].slice(0, 3 - ri).map(([content, who], k) => ({
    id: id(1380 + ri * 10 + k),
    reel_id: r.id,
    user_id: P(who as number),
    content,
    parent_id: null,
    created_at: ago(20 + k * 15),
    profiles: { full_name: profiles[who as number].full_name, avatar_url: profiles[who as number].avatar_url },
  })),
);

export const tables: Record<string, Row[]> = {
  reel_likes,
  reel_comments,
  profiles,
  posts,
  friendships,
  stories,
  messages,
  groups,
  group_members,
  group_messages,
  group_posts,
  group_join_requests,
  events,
  notifications,
  comments,
  reactions,
  user_status,
  reels,
  login_streaks: [{ id: id(1400), user_id: ME, current_streak: 6, longest_streak: 12, last_login_date: new Date().toISOString().slice(0, 10), updated_at: ago(1) }],
  user_roles: [],
};

export const rpcs: Record<string, (args: Row) => unknown> = {
  get_ranked_posts: (a) => (a._cursor_id ? [] : ranked),
  friend_suggestions: () => [6, 7, 8].map((i) => ({ user_id: P(i), mutual_count: 9 - i })),
  profile_friend_stats: () => [{ friend_count: 248, mutual_ids: [P(1), P(2), P(3)] }],
  group_member_counts: (a) => (a._group_ids ?? []).map((g: string) => ({ group_id: g, member_count: 1240 })),
  group_member_preview: () => [1, 2, 3, 4, 5].map((i) => ({ user_id: P(i), full_name: profiles[i].full_name, avatar_url: profiles[i].avatar_url })),
  my_group_new_posts: () => [{ group_id: id(600), new_posts: 3 }, { group_id: id(601), new_posts: 1 }],
  mark_group_posts_seen: () => null,
  trending_hashtags: () => [{ tag: "lagos", posts: 120 }, { tag: "design", posts: 64 }, { tag: "running", posts: 31 }],
};

export const meProfile = profiles[0];

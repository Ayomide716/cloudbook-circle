/** Six reactions, as on the web: the button is one heart; the faces show in the picker and beside the count. */
export const REACTIONS = [
  { type: "like", label: "Like", image: require("../../../assets/emoji/like.webp") },
  { type: "love", label: "Love", image: require("../../../assets/emoji/love.webp") },
  { type: "haha", label: "Haha", image: require("../../../assets/emoji/haha.webp") },
  { type: "wow", label: "Wow", image: require("../../../assets/emoji/wow.webp") },
  { type: "sad", label: "Sad", image: require("../../../assets/emoji/sad.webp") },
  { type: "angry", label: "Angry", image: require("../../../assets/emoji/angry.webp") },
] as const;

export const reactionImage = (type: string) => REACTIONS.find((r) => r.type === type)?.image ?? REACTIONS[0].image;

export const reactionLabel = (type: string) => REACTIONS.find((r) => r.type === type)?.label ?? "Like";

/** Emotes a player can throw at another seat. Each id has a matching sound in src/lib/sounds.ts. */
export const EMOTES = [
  { id: "clown", emoji: "🤡", label: "Clown" },
  { id: "poop", emoji: "💩", label: "Poop" },
  { id: "tomato", emoji: "🍅", label: "Tomato" },
  { id: "laugh", emoji: "😂", label: "Laugh" },
  { id: "sad", emoji: "😢", label: "Sad" },
  { id: "clap", emoji: "👏", label: "Clap" },
  { id: "fire", emoji: "🔥", label: "Fire" },
  { id: "money", emoji: "💰", label: "Money" },
  { id: "heart", emoji: "❤️", label: "Love" },
] as const;

export type EmoteId = (typeof EMOTES)[number]["id"];

export const EMOTE_IDS = EMOTES.map((e) => e.id) as [EmoteId, ...EmoteId[]];

export function emojiFor(id: EmoteId): string {
  return EMOTES.find((e) => e.id === id)?.emoji ?? "❓";
}

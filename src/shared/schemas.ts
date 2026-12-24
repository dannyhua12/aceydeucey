import { z } from "zod";
import { EMOTE_IDS } from "./emotes";
import type { GameSettings } from "./types";

export const DEFAULT_SETTINGS: GameSettings = {
  mode: "classic",
  startingBalance: 1000,
  minWager: 10,
  ante: 10,
  potAnte: 10,
  matchPenalty: 2,
  pairPenalty: 3,
  turnTimeSec: 45,
};

export const LIMITS = {
  minPlayers: 2,
  maxPlayers: 10,
  nameMax: 20,
  maxBalance: 1_000_000,
  maxPenalty: 5,
  maxTurnTime: 300,
} as const;

const int = (min: number, max: number) => z.number().int().min(min).max(max);

export const gameModeSchema = z.enum(["classic", "skip-or-pot"]);

export const settingsSchema = z
  .object({
    // Defaults to Classic so clients that don't send a mode (e.g. an old open tab) still work.
    mode: gameModeSchema.default("classic"),
    startingBalance: int(10, LIMITS.maxBalance),
    minWager: int(1, LIMITS.maxBalance),
    ante: int(0, LIMITS.maxBalance),
    // At least 1 so an empty pot can always be rebuilt. Defaults so clients that don't send it (e.g. an old open tab) still work.
    potAnte: int(1, LIMITS.maxBalance).default(10),
    matchPenalty: int(1, LIMITS.maxPenalty),
    // Defaults to 3× so clients that don't send it (e.g. an old open tab) still work.
    pairPenalty: int(1, LIMITS.maxPenalty).default(3),
    turnTimeSec: z.union([z.literal(0), int(10, LIMITS.maxTurnTime)]),
  })
  .refine((s) => s.ante <= s.startingBalance, {
    message: "Ante cannot exceed the starting balance.",
    path: ["ante"],
  })
  .refine((s) => s.potAnte <= s.startingBalance, {
    message: "New-pot ante cannot exceed the starting balance.",
    path: ["potAnte"],
  })
  .refine((s) => s.minWager <= s.startingBalance, {
    message: "Minimum wager cannot exceed the starting balance.",
    path: ["minWager"],
  });

export const playerNameSchema = z
  .string()
  .transform((s) => s.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Please enter a name.")
      .max(LIMITS.nameMax, `Names are limited to ${LIMITS.nameMax} characters.`)
      .regex(/^[^<>]*$/, "Names cannot contain < or >."),
  );

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4,8}$/, "Invalid room code.");

export const createRoomSchema = z.object({
  name: playerNameSchema,
  mode: z.enum(["multiplayer", "practice"]).default("multiplayer"),
  bots: int(1, LIMITS.maxPlayers - 1).optional(),
  settings: settingsSchema.optional(),
});

export const joinRoomSchema = z.object({
  code: roomCodeSchema,
  name: playerNameSchema.optional(),
  playerId: z.string().max(64).optional(),
  token: z.string().max(128).optional(),
});

export const wagerSchema = z.object({
  amount: z.number().int("Wager must be a whole number.").min(1).max(LIMITS.maxBalance),
  /** Required when the posts are a pair (over/under). */
  call: z.enum(["higher", "lower"]).optional(),
  turnId: z.number().int().optional(),
});

export const topUpSchema = z.object({
  amount: z.number().int("Top-up must be a whole number.").min(0).max(LIMITS.maxBalance),
});

export const passSchema = z.object({ turnId: z.number().int().optional() });

export const removePlayerSchema = z.object({ playerId: z.string().min(1).max(64) });

export const emoteSchema = z.object({
  to: z.string().min(1).max(64),
  emote: z.enum(EMOTE_IDS),
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type JoinRoomInput = z.infer<typeof joinRoomSchema>;

/** First human-readable message from a Zod error. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

/**
 * Types shared between the Socket.IO server and the Next.js client.
 * Everything in here must be serialisable (plain JSON).
 */

import type { EmoteId } from "./emotes";

export type Suit = "S" | "H" | "D" | "C";

/** Rank: Ace = 1, 2-10, Jack = 11, Queen = 12, King = 13. */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export interface Card {
  /** Unique within a 52-card deck, e.g. "QH". */
  id: string;
  rank: Rank;
  suit: Suit;
}

/**
 * classic:     must wager every hand, any amount from the table min to max.
 * skip-or-pot: each turn, either skip (no wager) or bet exactly the whole pot.
 *
 * In both modes a player whose balance goes negative automatically buys back
 * in for exactly what they owe, then chooses how much more to top up. Every
 * chip bought in counts against their score.
 */
export type GameMode = "classic" | "skip-or-pot";

export interface GameSettings {
  mode: GameMode;
  startingBalance: number;
  minWager: number;
  /** Paid by every player at the start of each round; 0 = no per-round ante. */
  ante: number;
  /** Paid by every player to rebuild the pot whenever it is empty (including the first round when the ante is 0). */
  potAnte: number;
  /** How many times the wager is lost when the third card matches a post. */
  matchPenalty: number;
  /** How many times the wager is lost when the posts are a pair and the third card matches them. */
  pairPenalty: number;
  /** Seconds a player has to wager before a minimum wager is placed for them; 0 = no limit. */
  turnTimeSec: number;
}

export type Outcome = "win" | "lose" | "match";
/** When the two posts are a pair, the player calls whether the third card will be higher or lower. */
export type PairCall = "higher" | "lower";
/** Result of a turn: a settled wager, or a skip (Skip-or-Pot mode). */
export type TurnResult = Outcome | "pass";

export type RoomMode = "multiplayer" | "practice";
export type GamePhase = "lobby" | "playing" | "finished";
export type PlayerStatus = "active" | "busted" | "left";

export interface PlayerStats {
  wins: number;
  losses: number;
  matches: number;
  passes: number;
  /** Automatic rebuys triggered by going negative. */
  buyIns: number;
  /** Chips bought in after the starting stack (rebuys + top-ups). */
  boughtIn: number;
  /** Net chips won/lost from wagers (excludes antes). */
  net: number;
  antes: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  balance: number;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  status: PlayerStatus;
  stats: PlayerStats;
  lastOutcome: TurnResult | null;
  lastDelta: number;
}

export interface WagerLimits {
  min: number;
  max: number;
  /** False when the pot is empty. */
  canPlay: boolean;
}

export interface Odds {
  win: number;
  lose: number;
  match: number;
}

export interface TurnState {
  /** Monotonic id; changes every turn (useful for animation keys). */
  id: number;
  playerId: string;
  phase: "wagering" | "reveal";
  cards: [Card, Card];
  third: Card | null;
  wager: number | null;
  outcome: TurnResult | null;
  /** Change to the active player's balance (negative on loss). */
  delta: number;
  limits: WagerLimits;
  /** Odds for a normal spread; for a pair, the odds of the better call. */
  odds: Odds;
  /** Pair posts: odds for each call (null when the posts aren't a pair). */
  pairOdds: Record<PairCall, Odds> | null;
  /** The player's higher/lower call on a pair (null otherwise). */
  call: PairCall | null;
  /** Epoch ms when an automatic minimum wager will be placed; null = no limit. */
  deadline: number | null;
  /** True when the wager was placed automatically (timeout / disconnect). */
  auto: boolean;
  /** Chips automatically rebought to cover this turn's loss (0 if none). */
  rebuy: number;
}

export interface HistoryEntry {
  id: number;
  round: number;
  playerId: string;
  playerName: string;
  /** Third card is null when the player passed. */
  cards: [Card, Card, Card | null];
  wager: number;
  /** Higher/lower call when the posts were a pair. */
  call: PairCall | null;
  outcome: TurnResult;
  delta: number;
  potAfter: number;
  auto: boolean;
  rebuy: number;
}

/** A player who went negative, was rebought for `owed`, and must now choose a top-up. */
export interface PendingTopUp {
  playerId: string;
  owed: number;
}

export interface GameEvent {
  id: number;
  ts: number;
  text: string;
}


export interface PublicRoomState {
  code: string;
  mode: RoomMode;
  phase: GamePhase;
  settings: GameSettings;
  players: PublicPlayer[];
  hostId: string | null;
  pot: number;
  round: number;
  turn: TurnState | null;
  /** Cards dealt this game (infinite deck — there is nothing to count). */
  cardsDealt: number;
  history: HistoryEntry[];
  events: GameEvent[];
  /** Player ids ranked by final balance; populated once finished. */
  standings: string[];
  /** Players the game is waiting on to choose a top-up. */
  topUps: PendingTopUp[];
  /** Epoch ms when pending top-ups default to 0; null = no limit. */
  topUpDeadline: number | null;
  serverTime: number;
}

/** One player throwing an emote at another (broadcast to the whole room). */
export interface EmoteEvent {
  id: number;
  from: string;
  to: string;
  emote: EmoteId;
}

/** Credentials stored client-side so a player can rejoin after disconnecting. */
export interface SessionInfo {
  code: string;
  playerId: string;
  token: string;
  name: string;
}

export type Ack<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string };

export interface ServerToClientEvents {
  "room:state": (state: PublicRoomState) => void;
  "room:kicked": (reason: string) => void;
  "room:emote": (event: EmoteEvent) => void;
}

export interface ClientToServerEvents {
  "room:create": (payload: unknown, ack: (res: Ack<SessionInfo>) => void) => void;
  "room:join": (payload: unknown, ack: (res: Ack<SessionInfo>) => void) => void;
  "room:leave": (ack: (res: Ack) => void) => void;
  "room:updateSettings": (payload: unknown, ack: (res: Ack) => void) => void;
  "room:addBot": (ack: (res: Ack) => void) => void;
  "room:removePlayer": (payload: unknown, ack: (res: Ack) => void) => void;
  "game:start": (ack: (res: Ack) => void) => void;
  "game:wager": (payload: unknown, ack: (res: Ack) => void) => void;
  "game:pass": (payload: unknown, ack: (res: Ack) => void) => void;
  "game:topUp": (payload: unknown, ack: (res: Ack) => void) => void;
  "game:emote": (payload: unknown, ack: (res: Ack) => void) => void;
  "game:end": (ack: (res: Ack) => void) => void;
  "game:reset": (ack: (res: Ack) => void) => void;
}

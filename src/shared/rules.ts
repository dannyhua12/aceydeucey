/**
 * Pure In-Between rules. Shared by the server (authoritative) and the client
 * (for UI hints only — the server always re-validates).
 */
import type { Card, GameMode, GameSettings, Odds, Outcome, PairCall, Rank, WagerLimits } from "./types";

export interface Spread {
  low: Rank;
  high: Rank;
}

export function spreadOf(a: Card, b: Card): Spread {
  return { low: Math.min(a.rank, b.rank) as Rank, high: Math.max(a.rank, b.rank) as Rank };
}

export function isPair(a: Card, b: Card): boolean {
  return a.rank === b.rank;
}

/**
 * Classify the third card.
 * - strictly between the two posts → win
 * - same rank as either post → match (penalty loss: matchPenalty×, or pairPenalty× on a pair)
 * - otherwise → lose
 * Consecutive posts have no winning cards; they can only lose or match.
 *
 * Pairs (over/under): the player calls higher or lower. A third card on the
 * called side wins, the other side loses, and the same rank is a match.
 */
export function evaluateThirdCard(first: Card, second: Card, third: Card, call?: PairCall | null): Outcome {
  if (isPair(first, second)) {
    if (third.rank === first.rank) return "match";
    if (!call) return "lose";
    return (call === "higher") === third.rank > first.rank ? "win" : "lose";
  }
  const { low, high } = spreadOf(first, second);
  if (third.rank === low || third.rank === high) return "match";
  if (third.rank > low && third.rank < high) return "win";
  return "lose";
}

/** The call with more winning ranks for a pair (Ace is low, so Aces → higher, Kings → lower; 7s → higher). */
export function bestPairCall(rank: Rank): PairCall {
  return rank <= 7 ? "higher" : "lower";
}

/** How many times the wager is lost when the third card hits a post (pairs use the pair penalty). */
export function postPenalty(settings: Pick<GameSettings, "matchPenalty" | "pairPenalty">, pair: boolean): number {
  return Math.max(1, pair ? settings.pairPenalty : settings.matchPenalty);
}

/** The largest post penalty in play — used to decide whether a player can still cover any wager. */
export function worstPostPenalty(settings: Pick<GameSettings, "matchPenalty" | "pairPenalty">): number {
  return Math.max(postPenalty(settings, false), postPenalty(settings, true));
}

/** Balance change for the wagering player given an outcome. */
export function settlementDelta(outcome: Outcome, wager: number, matchPenalty: number): number {
  switch (outcome) {
    case "win":
      return wager;
    case "lose":
      return -wager;
    case "match":
      return -wager * matchPenalty;
  }
}

/**
 * Legal wager range for a player.
 * - can't wager more than the table maximum
 * - can't wager more than the pot (a win is paid from the pot)
 * - can't wager more than they could pay if the card matches (balance / penalty;
 *   the pair penalty when the posts are a pair)
 * The table minimum is lowered when the cap is below it, because a wager is mandatory.
 *
 * Skip-or-Pot mode: a wager is always the whole pot (table min/max don't apply),
 * even if the player can't cover the loss — a shortfall triggers an automatic
 * buy-in (see settleWithBuyIns).
 */
export function getWagerLimits(
  balance: number,
  pot: number,
  settings: Pick<GameSettings, "minWager" | "maxWager" | "matchPenalty" | "pairPenalty"> & { mode?: GameMode },
  pair = false,
): WagerLimits {
  const penalty = postPenalty(settings, pair);
  const affordable = Math.floor(Math.max(0, balance) / penalty);
  if (settings.mode === "skip-or-pot") {
    return pot < 1 ? { min: 0, max: 0, canPlay: false } : { min: pot, max: pot, canPlay: true };
  }
  const max = Math.min(settings.maxWager, Math.max(0, pot), affordable);
  if (max < 1) return { min: 0, max: 0, canPlay: false };
  return { min: Math.max(1, Math.min(settings.minWager, max)), max, canPlay: true };
}

export type WagerValidation = { ok: true; amount: number } | { ok: false; error: string };

export function validateWager(amount: unknown, limits: WagerLimits): WagerValidation {
  if (!limits.canPlay) return { ok: false, error: "You cannot cover a wager this turn." };
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    return { ok: false, error: "Wager must be a number." };
  }
  if (!Number.isInteger(amount)) return { ok: false, error: "Wager must be a whole number of chips." };
  if (amount < limits.min) return { ok: false, error: `Minimum wager is ${limits.min}.` };
  if (amount > limits.max) return { ok: false, error: `Maximum wager is ${limits.max}.` };
  return { ok: true, amount };
}

/**
 * Skip-or-Pot buy-ins: while a balance is at zero or below, add a fresh
 * starting stack. Returns the new balance and how many buy-ins it took.
 */
export function settleWithBuyIns(balance: number, startingBalance: number): { balance: number; buyIns: number } {
  let buyIns = 0;
  const stack = Math.max(1, startingBalance);
  while (balance <= 0) {
    balance += stack;
    buyIns++;
  }
  return { balance, buyIns };
}

/** Final score: chips held minus every starting stack bought back in. */
export function playerScore(
  player: { balance: number; stats: { buyIns: number } },
  settings: Pick<GameSettings, "startingBalance">,
): number {
  return player.balance - player.stats.buyIns * settings.startingBalance;
}

/**
 * A player's ledger line: total chips bought in (starting stack + buy-ins)
 * and net profit/loss against that.
 */
export function ledgerFor(
  player: { balance: number; stats: { buyIns: number } },
  settings: Pick<GameSettings, "startingBalance">,
): { boughtIn: number; net: number } {
  const boughtIn = settings.startingBalance * (1 + player.stats.buyIns);
  return { boughtIn, net: player.balance - boughtIn };
}

/** Clamp an arbitrary number into the legal range (used for UI shortcuts). */
export function clampWager(amount: number, limits: WagerLimits): number {
  if (!limits.canPlay) return 0;
  const n = Number.isFinite(amount) ? Math.floor(amount) : limits.min;
  return Math.min(limits.max, Math.max(limits.min, n));
}

/** Probability of each outcome when the third card is drawn uniformly from `deck` (the full 52 for an infinite deck). */
export function computeOdds(first: Card, second: Card, remaining: readonly Card[], call?: PairCall | null): Odds {
  if (remaining.length === 0) return { win: 0, lose: 0, match: 0 };
  let win = 0;
  let match = 0;
  for (const c of remaining) {
    const o = evaluateThirdCard(first, second, c, call);
    if (o === "win") win++;
    else if (o === "match") match++;
  }
  const n = remaining.length;
  return { win: win / n, match: match / n, lose: (n - win - match) / n };
}

/** Expected value per chip wagered. */
export function expectedValuePerChip(odds: Odds, matchPenalty: number): number {
  return odds.win - odds.lose - odds.match * matchPenalty;
}

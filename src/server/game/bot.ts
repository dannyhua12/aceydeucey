import { clampWager, expectedValuePerChip } from "../../shared/rules";
import type { GameSettings, TurnState } from "../../shared/types";

export const BOT_NAMES = [
  "Lucky Lou",
  "Vegas Vic",
  "Dealer Dee",
  "Monty",
  "Ivy Ace",
  "Rosa Royale",
  "Duke",
  "Penny Stack",
  "Sly Sam",
  "Queenie",
];

/**
 * Bot wager strategy. Bots use the same public information
 * players see (infinite-deck odds for the spread) and scale their wager with
 * the expected value of the spread. Negative-EV spreads get the minimum wager.
 */
export function decideBotWager(
  turn: Pick<TurnState, "limits" | "odds">,
  pot: number,
  settings: Pick<GameSettings, "matchPenalty">,
  random: () => number = Math.random,
): number {
  const { limits, odds } = turn;
  if (!limits.canPlay) return 0;
  const ev = expectedValuePerChip(odds, settings.matchPenalty);
  if (ev <= 0) return limits.min;

  // Confidence from 0..1, with a little personality noise.
  const confidence = Math.min(1, Math.max(0, ev * 1.6 + (random() - 0.5) * 0.2));
  let wager = limits.min + (limits.max - limits.min) * confidence;
  // Rarely go all-in on a near-certain spread, but avoid draining the whole pot every time.
  if (odds.win < 0.9) wager = Math.min(wager, Math.max(limits.min, pot * 0.6));
  // Round to "chip-like" amounts.
  if (wager >= 50) wager = Math.round(wager / 5) * 5;
  return clampWager(wager, limits);
}

/** Skip-or-Pot mode: bots skip spreads with negative expected value. */
export function shouldBotPass(
  turn: Pick<TurnState, "odds">,
  settings: Pick<GameSettings, "matchPenalty">,
): boolean {
  return expectedValuePerChip(turn.odds, settings.matchPenalty) < 0;
}

export function pickBotName(taken: Set<string>, random: () => number = Math.random): string {
  const free = BOT_NAMES.filter((n) => !taken.has(n.toLowerCase()));
  const pool = free.length > 0 ? free : BOT_NAMES;
  return pool[Math.floor(random() * pool.length)];
}

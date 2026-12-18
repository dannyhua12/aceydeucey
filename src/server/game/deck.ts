import { randomInt } from "node:crypto";
import { createOrderedDeck } from "../../shared/cards";
import type { Card } from "../../shared/types";

/** Returns an integer in [0, maxExclusive). */
export type RandomInt = (maxExclusive: number) => number;

export const cryptoRandomInt: RandomInt = (max) => randomInt(max);

const FULL_DECK: readonly Card[] = Object.freeze(createOrderedDeck());

/**
 * Infinite deck: every draw is an independent, uniformly random card from a
 * full 52-card deck (as if each card were shuffled back in immediately).
 * Past cards carry no information about future ones, so card counting is
 * impossible. The same card can appear more than once in a single turn.
 */
export class InfiniteDeck {
  private dealtCount = 0;
  private rigged: Card[] = [];

  constructor(private readonly rand: RandomInt = cryptoRandomInt) {}

  /** The 52 cards every draw is chosen from. */
  get cards(): readonly Card[] {
    return FULL_DECK;
  }

  /** Total cards dealt this game. */
  get dealt(): number {
    return this.dealtCount;
  }

  draw(): Card {
    this.dealtCount++;
    return this.rigged.shift() ?? FULL_DECK[this.rand(FULL_DECK.length)];
  }

  /** Resets the dealt counter. Stacked test cards are kept so tests can rig the opening deal. */
  reset(): void {
    this.dealtCount = 0;
  }

  /** Test helper: force the next cards drawn. */
  stackNext(cards: Card[]): void {
    this.rigged.push(...cards);
  }
}

import { describe, expect, it } from "vitest";
import { InfiniteDeck } from "../src/server/game/deck";
import { createOrderedDeck } from "../src/shared/cards";

describe("createOrderedDeck", () => {
  it("has 52 unique cards with ranks 1-13 in four suits and no jokers", () => {
    const deck = createOrderedDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck.map((c) => c.id)).size).toBe(52);
    for (const c of deck) {
      expect(c.rank).toBeGreaterThanOrEqual(1);
      expect(c.rank).toBeLessThanOrEqual(13);
    }
  });
});

describe("InfiniteDeck", () => {
  it("always draws from the full 52 cards and never runs out", () => {
    const deck = new InfiniteDeck();
    const ids = new Set(createOrderedDeck().map((c) => c.id));
    for (let i = 0; i < 2000; i++) expect(ids.has(deck.draw().id)).toBe(true);
    expect(deck.dealt).toBe(2000);
    expect(deck.cards).toHaveLength(52);
  });

  it("draws with replacement — the same card can repeat", () => {
    // A fixed "random" source that always picks index 0.
    const deck = new InfiniteDeck(() => 0);
    expect(deck.draw().id).toBe(deck.draw().id);
  });

  it("each draw is independent of earlier draws (roughly uniform)", () => {
    const deck = new InfiniteDeck();
    const counts = new Map<number, number>();
    const n = 52_000;
    for (let i = 0; i < n; i++) {
      const r = deck.draw().rank;
      counts.set(r, (counts.get(r) ?? 0) + 1);
    }
    // Each rank expected 4000 times; allow a generous margin.
    for (let r = 1; r <= 13; r++) {
      expect(counts.get(r)).toBeGreaterThan(3600);
      expect(counts.get(r)).toBeLessThan(4400);
    }
  });

  it("supports forcing the next cards (test helper) and reset", () => {
    const deck = new InfiniteDeck();
    const [a, b] = createOrderedDeck();
    deck.stackNext([a, b]);
    expect(deck.draw().id).toBe(a.id);
    expect(deck.draw().id).toBe(b.id);
    deck.reset();
    expect(deck.dealt).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { makeCard } from "../src/shared/cards";
import {
  bestPairCall,
  clampWager,
  computeOdds,
  evaluateThirdCard,
  expectedValuePerChip,
  getWagerLimits,
  ledgerFor,
  playerScore,
  rebuyOwed,
  settlementDelta,
  validateWager,
  postPenalty,
} from "../src/shared/rules";
import { DEFAULT_SETTINGS } from "../src/shared/schemas";
import { createOrderedDeck } from "../src/shared/cards";
import type { Rank } from "../src/shared/types";

const c = (rank: Rank, suit: "S" | "H" | "D" | "C" = "S") => makeCard(rank, suit);
const settings = { minWager: 10 };

describe("evaluateThirdCard", () => {
  it("wins when strictly between", () => {
    expect(evaluateThirdCard(c(3), c(9), c(5))).toBe("win");
    expect(evaluateThirdCard(c(9), c(3), c(8))).toBe("win"); // order doesn't matter
    expect(evaluateThirdCard(c(1), c(13), c(12))).toBe("win");
  });

  it("loses when outside", () => {
    expect(evaluateThirdCard(c(3), c(9), c(2))).toBe("lose");
    expect(evaluateThirdCard(c(3), c(9), c(10))).toBe("lose");
  });

  it("matches when equal to either post's rank", () => {
    expect(evaluateThirdCard(c(3), c(9), c(3, "H"))).toBe("match");
    expect(evaluateThirdCard(c(3), c(9), c(9, "D"))).toBe("match");
  });

  it("treats Ace as 1 (always low) and King as 13", () => {
    expect(evaluateThirdCard(c(2), c(5), c(1, "H"))).toBe("lose");
    expect(evaluateThirdCard(c(1), c(5), c(1, "H"))).toBe("match");
    expect(evaluateThirdCard(c(1), c(13), c(13, "H"))).toBe("match");
    expect(evaluateThirdCard(c(11), c(13), c(12))).toBe("win"); // Q between J and K
  });

  it("pairs are over/under: the called side wins, the other loses, the same rank matches", () => {
    for (const third of createOrderedDeck()) {
      const higher = evaluateThirdCard(c(7), c(7, "H"), third, "higher");
      const lower = evaluateThirdCard(c(7), c(7, "H"), third, "lower");
      if (third.rank === 7) {
        expect(higher).toBe("match");
        expect(lower).toBe("match");
      } else if (third.rank > 7) {
        expect([higher, lower]).toEqual(["win", "lose"]);
      } else {
        expect([higher, lower]).toEqual(["lose", "win"]);
      }
    }
  });

  it("Aces (low) can only go higher and Kings can only go lower", () => {
    expect(computeOdds(c(1), c(1, "H"), createOrderedDeck(), "lower").win).toBe(0);
    expect(computeOdds(c(1), c(1, "H"), createOrderedDeck(), "higher").win).toBeCloseTo(48 / 52);
    expect(computeOdds(c(13), c(13, "H"), createOrderedDeck(), "higher").win).toBe(0);
    expect(bestPairCall(1)).toBe("higher");
    expect(bestPairCall(13)).toBe("lower");
    expect(bestPairCall(6)).toBe("higher");
    expect(bestPairCall(8)).toBe("lower");
  });

  it("a pair with no call can't win", () => {
    for (const third of createOrderedDeck()) {
      expect(evaluateThirdCard(c(7), c(7, "H"), third)).not.toBe("win");
    }
  });

  it("consecutive cards can never win", () => {
    for (const third of createOrderedDeck()) {
      expect(evaluateThirdCard(c(7), c(8), third)).not.toBe("win");
    }
  });
});

describe("postPenalty", () => {
  it("charges 2× on a post and 3× on a pair post by default", () => {
    expect(postPenalty(DEFAULT_SETTINGS, false)).toBe(2);
    expect(postPenalty(DEFAULT_SETTINGS, true)).toBe(3);
  });
});

describe("settlementDelta", () => {
  it("pays 1x on a win, charges 1x outside and penalty× on a match", () => {
    expect(settlementDelta("win", 50, 2)).toBe(50);
    expect(settlementDelta("lose", 50, 2)).toBe(-50);
    expect(settlementDelta("match", 50, 2)).toBe(-100);
    expect(settlementDelta("match", 50, 3)).toBe(-150);
  });
});

describe("getWagerLimits", () => {
  it("goes from the table minimum up to the whole pot", () => {
    expect(getWagerLimits(2000, settings)).toEqual({ min: 10, max: 2000, canPlay: true });
    expect(getWagerLimits(120, settings)).toEqual({ min: 10, max: 120, canPlay: true });
  });

  it("lowers the minimum to the pot when the pot is smaller (wagering is mandatory)", () => {
    expect(getWagerLimits(4, settings)).toEqual({ min: 4, max: 4, canPlay: true });
  });

  it("reports canPlay=false only when the pot is empty", () => {
    expect(getWagerLimits(0, settings).canPlay).toBe(false);
    expect(getWagerLimits(1, settings)).toEqual({ min: 1, max: 1, canPlay: true });
  });
});

describe("validateWager", () => {
  const limits = { min: 10, max: 100, canPlay: true };
  it("accepts integers within range", () => {
    expect(validateWager(10, limits)).toEqual({ ok: true, amount: 10 });
    expect(validateWager(100, limits)).toEqual({ ok: true, amount: 100 });
  });
  it("rejects out-of-range, fractional and non-numeric wagers", () => {
    expect(validateWager(9, limits).ok).toBe(false);
    expect(validateWager(101, limits).ok).toBe(false);
    expect(validateWager(10.5, limits).ok).toBe(false);
    expect(validateWager(Number.NaN, limits).ok).toBe(false);
    expect(validateWager(Infinity, limits).ok).toBe(false);
    expect(validateWager("50", limits).ok).toBe(false);
    expect(validateWager(0, limits).ok).toBe(false);
    expect(validateWager(-5, limits).ok).toBe(false);
  });
  it("rejects everything when the player can't play", () => {
    expect(validateWager(1, { min: 0, max: 0, canPlay: false }).ok).toBe(false);
  });
});

describe("clampWager", () => {
  it("clamps into range and floors fractions", () => {
    const limits = { min: 10, max: 100, canPlay: true };
    expect(clampWager(5, limits)).toBe(10);
    expect(clampWager(500, limits)).toBe(100);
    expect(clampWager(42.9, limits)).toBe(42);
  });
});

describe("computeOdds", () => {
  it("counts remaining cards in each bucket", () => {
    const remaining = createOrderedDeck().filter((x) => x.id !== "3S" && x.id !== "9S");
    const odds = computeOdds(c(3), c(9), remaining);
    // 5 ranks between (4..8) × 4 suits = 20; matches: 3 threes + 3 nines = 6; lose: 50-26 = 24
    expect(odds.win).toBeCloseTo(20 / 50);
    expect(odds.match).toBeCloseTo(6 / 50);
    expect(odds.lose).toBeCloseTo(24 / 50);
    expect(expectedValuePerChip(odds, 2)).toBeCloseTo((20 - 24 - 12) / 50);
  });
});

describe("getWagerLimits in Skip or Pot mode", () => {
  const sop = { ...settings, mode: "skip-or-pot" as const };
  it("fixes the wager at the pot", () => {
    expect(getWagerLimits(120, sop)).toEqual({ min: 120, max: 120, canPlay: true });
    expect(getWagerLimits(2000, sop)).toEqual({ min: 2000, max: 2000, canPlay: true });
    expect(getWagerLimits(0, sop).canPlay).toBe(false);
  });
});

describe("ledgerFor", () => {
  it("bought in = starting chips + rebuys and top-ups; net = chips − bought in", () => {
    expect(ledgerFor({ balance: 1820, stats: { boughtIn: 0 } }, { startingBalance: 1000 })).toEqual({ boughtIn: 1000, net: 820 });
    expect(ledgerFor({ balance: 1450, stats: { boughtIn: 700 } }, { startingBalance: 1000 })).toEqual({ boughtIn: 1700, net: -250 });
  });
});

describe("rebuyOwed / playerScore", () => {
  it("covers exactly what a negative balance owes", () => {
    expect(rebuyOwed(500)).toBe(0);
    expect(rebuyOwed(0)).toBe(0);
    expect(rebuyOwed(-130)).toBe(130);
  });
  it("scores chips minus every chip bought in after the starting stack", () => {
    expect(playerScore({ balance: 1500, stats: { boughtIn: 0 } })).toBe(1500);
    expect(playerScore({ balance: 1500, stats: { boughtIn: 2000 } })).toBe(-500);
  });
});

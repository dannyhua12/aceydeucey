import { describe, expect, it } from "vitest";
import { decideBotWager, shouldBotPass } from "../src/server/game/bot";
import { GameEngine, GameError } from "../src/server/game/engine";
import { makeCard } from "../src/shared/cards";
import { bestPairCall, evaluateThirdCard, getWagerLimits, ledgerFor } from "../src/shared/rules";
import { DEFAULT_SETTINGS } from "../src/shared/schemas";
import type { GameSettings, Outcome, PairCall } from "../src/shared/types";

function setup(n = 3, overrides: Partial<GameSettings> = {}) {
  const engine = new GameEngine({ ...DEFAULT_SETTINGS, ...overrides });
  const players = Array.from({ length: n }, (_, i) => engine.addPlayer(`P${i + 1}`));
  return { engine, players };
}

/**
 * Put a card with the requested outcome on top of the deck. On a pair, the
 * default (best) call is tried first, then the other one (e.g. a pair of Aces
 * can only lose on a "lower" call). Returns the call to pass to placeWager.
 */
function rigThird(engine: GameEngine, outcome: Outcome): PairCall | null {
  const turn = engine.turn!;
  const best = bestPairCall(turn.cards[0].rank);
  const calls: (PairCall | null)[] = turn.pairOdds ? [best, best === "higher" ? "lower" : "higher"] : [null];
  for (const call of calls) {
    const card = engine.deck.cards.find((c) => evaluateThirdCard(turn.cards[0], turn.cards[1], c, call) === outcome);
    if (card) {
      engine.deck.stackNext([card]);
      return call;
    }
  }
  throw new Error(`no ${outcome} card available`);
}

/** Redeal until the current spread allows a win (so tests can force any outcome). */
function ensureWinnableSpread(engine: GameEngine) {
  for (let i = 0; i < 200; i++) {
    const t = engine.turn!;
    const gap = Math.abs(t.cards[0].rank - t.cards[1].rank);
    if (gap >= 2) return;
    // Settle with a minimal wager and move on.
    engine.placeWager(t.playerId, t.limits.min);
    engine.advance();
  }
  throw new Error("couldn't find a winnable spread");
}

describe("GameEngine setup", () => {
  it("requires at least two players to start", () => {
    const { engine } = setup(1);
    expect(() => engine.start()).toThrow(GameError);
  });

  it("caps tables at 10 players", () => {
    const { engine } = setup(10);
    expect(() => engine.addPlayer("Eleven")).toThrow(/full/);
  });

  it("de-duplicates names", () => {
    const { engine } = setup(0);
    engine.addPlayer("Sam");
    expect(engine.addPlayer("sam").name).toBe("sam 2");
  });

  it("first human becomes host and host transfers when they leave", () => {
    const { engine, players } = setup(3);
    expect(engine.hostId).toBe(players[0].id);
    engine.removePlayer(players[0].id);
    expect(engine.hostId).toBe(players[1].id);
  });
});

describe("GameEngine round flow", () => {
  it("collects antes and deals two face-up cards to the first player", () => {
    const { engine, players } = setup(3, { ante: 25, startingBalance: 1000 });
    engine.start();
    expect(engine.phase).toBe("playing");
    expect(engine.round).toBe(1);
    expect(engine.pot).toBe(75);
    for (const p of players) expect(p.balance).toBe(975);
    expect(engine.turn?.playerId).toBe(players[0].id);
    expect(engine.turn?.phase).toBe("wagering");
    expect(engine.turn?.cards).toHaveLength(2);
    expect(engine.turn?.third).toBeNull();
    expect(engine.deck.dealt).toBe(2);
  });

  it("rejects wagers from the wrong player and illegal amounts", () => {
    const { engine, players } = setup(3);
    engine.start();
    const limits = engine.turn!.limits;
    expect(() => engine.placeWager(players[1].id, limits.min)).toThrow(/isn't your turn/);
    expect(() => engine.placeWager(players[0].id, limits.max + 1)).toThrow(/Maximum/);
    expect(() => engine.placeWager(players[0].id, 0)).toThrow(/Minimum/);
    expect(() => engine.placeWager(players[0].id, 12.5)).toThrow(/whole/);
  });

  it("wins 1x the wager from the pot when the card is in between", () => {
    const { engine } = setup(3, { ante: 100 });
    engine.start();
    ensureWinnableSpread(engine);
    const p = engine.getPlayer(engine.turn!.playerId)!;
    const [balance, pot] = [p.balance, engine.pot];
    rigThird(engine, "win");
    const res = engine.placeWager(p.id, 50);
    expect(res.outcome).toBe("win");
    expect(p.balance).toBe(balance + 50);
    expect(engine.pot).toBe(pot - 50);
    expect(engine.turn?.phase).toBe("reveal");
    expect(engine.turn?.third).not.toBeNull();
  });

  it("loses 1x the wager to the pot when the card is outside", () => {
    const { engine } = setup(3, { ante: 100 });
    engine.deck.stackNext([makeCard(3, "S"), makeCard(9, "H")]); // an A–K deal would have no losing card
    engine.start();
    const p = engine.getPlayer(engine.turn!.playerId)!;
    const [balance, pot] = [p.balance, engine.pot];
    const call = rigThird(engine, "lose");
    engine.placeWager(p.id, 40, call);
    expect(p.balance).toBe(balance - 40);
    expect(engine.pot).toBe(pot + 40);
  });

  it("loses penalty× the wager when the card matches a post", () => {
    const { engine } = setup(3, { ante: 100, matchPenalty: 3 });
    engine.start();
    const p = engine.getPlayer(engine.turn!.playerId)!;
    const [balance, pot] = [p.balance, engine.pot];
    rigThird(engine, "match");
    const res = engine.placeWager(p.id, 40);
    expect(res.outcome).toBe("match");
    expect(res.delta).toBe(-120);
    expect(p.balance).toBe(balance - 120);
    expect(engine.pot).toBe(pot + 120);
    expect(engine.history[0]).toMatchObject({ outcome: "match", delta: -120, wager: 40 });
  });

  it("pairs are over/under: the call decides win or lose, the same rank is a post", () => {
    const { engine } = setup(3, { ante: 100 });
    engine.deck.stackNext([makeCard(5, "S"), makeCard(5, "H")]);
    engine.start();
    const turn = engine.turn!;
    expect(turn.pairOdds).not.toBeNull();
    expect(turn.pairOdds!.higher.win).toBeCloseTo(32 / 52); // 6..K
    expect(turn.pairOdds!.lower.win).toBeCloseTo(16 / 52); // A..4
    expect(turn.odds).toEqual(turn.pairOdds!.higher); // best call

    const p = engine.getPlayer(turn.playerId)!;
    const [balance, pot] = [p.balance, engine.pot];
    engine.deck.stackNext([makeCard(3, "D")]);
    const res = engine.placeWager(p.id, 50, "lower");
    expect(res.outcome).toBe("win");
    expect(p.balance).toBe(balance + 50);
    expect(engine.pot).toBe(pot - 50);
    expect(engine.turn!.call).toBe("lower");
    expect(engine.history[0].call).toBe("lower");
  });

  it("a wrong call loses 1x the wager", () => {
    const { engine } = setup(3, { ante: 100 });
    engine.deck.stackNext([makeCard(9, "S"), makeCard(9, "C"), makeCard(12, "D")]);
    engine.start();
    const p = engine.getPlayer(engine.turn!.playerId)!;
    const balance = p.balance;
    const res = engine.placeWager(p.id, 40, "lower");
    expect(res.outcome).toBe("lose");
    expect(p.balance).toBe(balance - 40);
  });

  it("a third card of the pair's rank is a post whichever way you call, costing the pair penalty (3×)", () => {
    for (const call of ["higher", "lower"] as const) {
      const { engine } = setup(2, { ante: 100, matchPenalty: 2, pairPenalty: 3 });
      engine.deck.stackNext([makeCard(9, "S"), makeCard(9, "C"), makeCard(9, "H")]);
      engine.start();
      const res = engine.placeWager(engine.turn!.playerId, 30, call);
      expect(res.outcome).toBe("match");
      expect(res.delta).toBe(-90);
    }
  });

  it("a non-pair post costs the regular penalty (2×)", () => {
    const { engine } = setup(2, { ante: 100, matchPenalty: 2, pairPenalty: 3 });
    engine.deck.stackNext([makeCard(4, "S"), makeCard(10, "C"), makeCard(10, "H")]);
    engine.start();
    const res = engine.placeWager(engine.turn!.playerId, 30);
    expect(res.outcome).toBe("match");
    expect(res.delta).toBe(-60);
  });

  it("the maximum wager is the whole pot, whatever the player's balance", () => {
    const { engine } = setup(2, { ante: 100, startingBalance: 150, minWager: 5 });
    engine.deck.stackNext([makeCard(6, "S"), makeCard(6, "C")]);
    engine.start();
    // 50 chips left, pot 200: a 3× pair post on 200 would cost 600.
    expect(engine.turn!.limits).toEqual({ min: 5, max: 200, canPlay: true });
  });

  it("non-pair spreads ignore any call that is sent", () => {
    const { engine } = setup(2, { ante: 100 });
    engine.deck.stackNext([makeCard(3, "S"), makeCard(9, "C"), makeCard(5, "H")]);
    engine.start();
    expect(engine.turn!.pairOdds).toBeNull();
    const res = engine.placeWager(engine.turn!.playerId, 20, "higher");
    expect(res.outcome).toBe("win");
    expect(engine.turn!.call).toBeNull();
  });

  it("an automatic wager on a pair uses the better call", () => {
    const { engine } = setup(2, { ante: 100 });
    engine.deck.stackNext([makeCard(12, "S"), makeCard(12, "C"), makeCard(4, "H")]);
    engine.start();
    const res = engine.autoWager()!;
    expect(engine.turn!.call).toBe("lower");
    expect(res.outcome).toBe("win");
  });

  it("rejects a second wager on the same turn", () => {
    const { engine } = setup(2);
    engine.start();
    const id = engine.turn!.playerId;
    engine.placeWager(id, engine.turn!.limits.min);
    expect(() => engine.placeWager(id, engine.turn!.limits.min)).toThrow(GameError);
  });

  it("rotates turns in seat order and starts a new round with fresh antes", () => {
    const { engine, players } = setup(3, { ante: 10, startingBalance: 1000 });
    engine.start();
    const order: string[] = [];
    for (let i = 0; i < 3; i++) {
      order.push(engine.turn!.playerId);
      engine.placeWager(engine.turn!.playerId, engine.turn!.limits.min);
      engine.advance();
    }
    expect(order).toEqual(players.map((p) => p.id));
    expect(engine.round).toBe(2);
    expect(engine.turn?.playerId).toBe(players[0].id);
  });

  it("has no round limit: play continues until the host ends the game", () => {
    const { engine } = setup(2, { startingBalance: 1_000_000, ante: 1, minWager: 1 });
    engine.start();
    for (let i = 0; i < 60; i++) {
      engine.placeWager(engine.turn!.playerId, engine.turn!.limits.min);
      engine.advance();
    }
    expect(engine.phase).toBe("playing");
    expect(engine.round).toBeGreaterThan(25);
    engine.finish("The host ended the game.");
    expect(engine.phase).toBe("finished");
    expect(engine.standings).toHaveLength(2);
  });

  it("the pot is refilled with antes when it is emptied", () => {
    const { engine } = setup(2, { ante: 20, minWager: 1, startingBalance: 1000 });
    engine.start();
    ensureWinnableSpread(engine);
    const potBefore = engine.pot;
    rigThird(engine, "win");
    engine.placeWager(engine.turn!.playerId, engine.turn!.limits.max);
    if (engine.pot === 0) {
      engine.advance();
      expect(engine.pot).toBeGreaterThan(0);
    } else {
      expect(engine.turn!.limits.max).toBeLessThanOrEqual(potBefore);
    }
  });

  it("uses the new-pot ante, not the round ante, to rebuild an empty pot", () => {
    const { engine, players } = setup(2, { ante: 10, potAnte: 50, minWager: 1, startingBalance: 1000 });
    engine.start();
    expect(engine.pot).toBe(20);
    ensureWinnableSpread(engine);
    rigThird(engine, "win");
    engine.placeWager(engine.turn!.playerId, engine.turn!.limits.max);
    expect(engine.pot).toBe(0);
    engine.advance();
    expect(engine.pot).toBe(100);
    for (const p of players) expect(p.stats.antes).toBe(60);
  });

  it("with no round ante, the first pot comes from the new-pot ante", () => {
    const { engine, players } = setup(3, { ante: 0, potAnte: 25, startingBalance: 1000 });
    engine.start();
    expect(engine.pot).toBe(75);
    for (const p of players) expect(p.balance).toBe(975);
  });

  it("limits come from the pot", () => {
    const { engine } = setup(2, { ante: 10, startingBalance: 100, minWager: 5 });
    engine.start();
    expect(engine.turn!.limits).toEqual(getWagerLimits(engine.pot, engine.settings));
    expect(engine.turn!.limits.max).toBe(engine.pot);
  });

  it("auto-wagers the minimum on timeout", () => {
    const { engine } = setup(2);
    engine.start();
    const res = engine.autoWager();
    expect(res?.entry.auto).toBe(true);
    expect(res?.entry.wager).toBe(engine.history[0].wager);
  });

  it("skips a player who leaves mid-game and ends when fewer than two remain", () => {
    const { engine, players } = setup(3);
    engine.start();
    engine.removePlayer(players[0].id); // leaves on their own turn
    expect(engine.turn?.playerId).toBe(players[1].id);
    engine.removePlayer(players[2].id);
    expect(engine.phase).toBe("finished");
    expect(engine.standings[0]).toBe(players[1].id);
  });

  it("uses an infinite deck: odds are fixed by the spread, never by earlier cards", () => {
    const { engine } = setup(2);
    engine.start();
    for (let i = 0; i < 300; i++) {
      const t = engine.turn!;
      const low = Math.min(t.cards[0].rank, t.cards[1].rank);
      const high = Math.max(t.cards[0].rank, t.cards[1].rank);
      // Pairs: the better of higher (ranks above) or lower (ranks below).
      const winRanks = low === high ? Math.max(13 - low, low - 1) : Math.max(0, high - low - 1);
      const matchCards = low === high ? 4 : 8;
      expect(t.odds.win).toBeCloseTo((winRanks * 4) / 52);
      expect(t.odds.match).toBeCloseTo(matchCards / 52);
      engine.placeWager(t.playerId, t.limits.min);
      engine.autoTopUps(); // rebuys from the loss…
      engine.advance();
      engine.autoTopUps(); // …or from the next round's antes
      if (engine.phase !== "playing") break;
    }
    expect(engine.deck.dealt).toBeGreaterThan(52); // far beyond one physical deck
  });

  it("the same card can appear more than once in a turn", () => {
    const { engine } = setup(2);
    engine.start();
    const [a] = engine.turn!.cards;
    engine.deck.stackNext([a]);
    const res = engine.placeWager(engine.turn!.playerId, engine.turn!.limits.min);
    expect(res.entry.cards[2]?.id).toBe(a.id);
    expect(res.outcome).toBe("match");
  });

  it("reset returns everyone to the lobby with starting balances", () => {
    const { engine, players } = setup(2);
    engine.start();
    engine.placeWager(engine.turn!.playerId, engine.turn!.limits.min);
    engine.finish("test");
    engine.resetToLobby();
    expect(engine.phase).toBe("lobby");
    expect(engine.pot).toBe(0);
    for (const p of players) expect(p.balance).toBe(DEFAULT_SETTINGS.startingBalance);
  });
});

const boughtIn = (engine: GameEngine) => engine.players.reduce((sum, p) => sum + p.stats.boughtIn, 0);

describe("full game simulation", () => {
  it.each([
    ["penalty 2", 2],
    ["penalty 3", 3],
    ["penalty 1", 1],
  ] as const)("conserves chips (plus rebuys) and never breaks limits (%s)", (_label, matchPenalty) => {
    for (let game = 0; game < 25; game++) {
      const players = 2 + (game % 9);
      const engine = new GameEngine({
        ...DEFAULT_SETTINGS,
        startingBalance: 200,
        ante: 15,
        minWager: 5,
        matchPenalty,

      });
      for (let i = 0; i < players; i++) engine.addPlayer(`P${i}`, true);
      const total = players * 200;
      engine.start();
      let turns = 0;
      while (engine.phase === "playing" && turns < 3000) {
        const turn = engine.turn!;
        const p = engine.getPlayer(turn.playerId)!;
        expect(p.status).toBe("active");
        const amount = decideBotWager(turn, engine.pot, engine.settings);
        expect(amount).toBeGreaterThanOrEqual(turn.limits.min);
        expect(amount).toBeLessThanOrEqual(turn.limits.max);
        const before = p.balance;
        const res = engine.placeWager(p.id, amount);
        expect(p.balance).toBe(before + res.delta + res.entry.rebuy);
        expect(p.balance).toBeGreaterThanOrEqual(0);
        expect(engine.pot).toBeGreaterThanOrEqual(0);
        expect(engine.totalChips()).toBe(total + boughtIn(engine));
        engine.advance();
        turns++;
      }
      if (engine.phase === "playing") engine.finish("cap");
      expect(engine.totalChips()).toBe(total + boughtIn(engine));
    }
  });
});

describe("Skip or Pot mode", () => {
  const skipOrPot = (n = 3, overrides: Partial<GameSettings> = {}) => setup(n, { mode: "skip-or-pot", ...overrides });

  it("a wager must be exactly the whole pot — no less, no more", () => {
    const { engine } = skipOrPot(3, { ante: 20, startingBalance: 1000 });
    engine.start();
    const t = engine.turn!;
    expect(engine.pot).toBe(60);
    expect(t.limits).toEqual({ min: 60, max: 60, canPlay: true });
    expect(() => engine.placeWager(t.playerId, 59)).toThrow(/Minimum/);
    expect(() => engine.placeWager(t.playerId, 61)).toThrow(/Maximum/);
    const res = engine.placeWager(t.playerId, 60);
    expect(Math.abs(res.delta)).toBeGreaterThanOrEqual(60);
  });

  it("ignores the table min/max wager", () => {
    const { engine } = skipOrPot(3, { ante: 100, minWager: 10, startingBalance: 1000 });
    engine.start();
    expect(engine.turn!.limits.min).toBe(300);
  });

  it("the pot bet is the full pot even if the player can't cover a loss", () => {
    const { engine } = skipOrPot(2, { ante: 100, startingBalance: 300, matchPenalty: 2 });
    engine.start();
    // pot 200, balance 200 — a post would cost 400, more than they have
    expect(engine.turn!.limits).toEqual({ min: 200, max: 200, canPlay: true });
  });

  it("a loss beyond the balance rebuys exactly what is owed, then waits for a top-up", () => {
    const { engine } = skipOrPot(2, { ante: 100, startingBalance: 300, matchPenalty: 2 });
    engine.deck.stackNext([makeCard(3, "S"), makeCard(9, "H")]); // not a pair, so a post is 2×
    engine.start();
    const p = engine.getPlayer(engine.turn!.playerId)!;
    rigThird(engine, "match"); // lose 2 × 200 = 400 with only 200 in hand
    const res = engine.placeWager(p.id, 200);
    expect(res.delta).toBe(-400);
    expect(res.entry.rebuy).toBe(200);
    expect(engine.turn!.rebuy).toBe(200);
    expect(p.balance).toBe(0);
    expect(p.stats.buyIns).toBe(1);
    expect(p.stats.boughtIn).toBe(200);
    expect(engine.pot).toBe(600);
    expect(engine.pendingTopUps).toEqual([{ playerId: p.id, owed: 200 }]);
    engine.finish("test");
    // score = 0 − 200, so the other player (200 chips) ranks first
    expect(engine.standings[0]).not.toBe(p.id);
  });

  it("a loss that lands exactly on zero doesn't rebuy", () => {
    const { engine } = skipOrPot(2, { ante: 100, startingBalance: 300, matchPenalty: 1 });
    engine.deck.stackNext([makeCard(3, "S"), makeCard(9, "H")]);
    engine.start();
    const p = engine.getPlayer(engine.turn!.playerId)!;
    const call = rigThird(engine, "lose"); // lose 200 with exactly 200 in hand
    engine.placeWager(p.id, 200, call);
    expect(p.balance).toBe(0);
    expect(p.stats.buyIns).toBe(0);
    expect(engine.pendingTopUps).toEqual([]);
  });

  it("the ante is always paid in full, rebuying what's owed", () => {
    const { engine, players } = skipOrPot(2, { ante: 100, startingBalance: 150 });
    engine.start(); // both pay 100 → 50 left
    players[0].balance = 30;
    players[1].balance = 30;
    engine.pass(engine.turn!.playerId);
    engine.advance();
    engine.pass(engine.turn!.playerId);
    engine.advance();
    expect(engine.round).toBe(2);
    expect(engine.turn).toBeNull(); // waiting on top-ups
    for (const p of players) {
      expect(p.stats.antes).toBe(200);
      expect(p.balance).toBe(0);
      expect(p.stats.boughtIn).toBe(70);
    }
    engine.topUp(players[0].id, 0);
    expect(engine.turn).toBeNull();
    engine.topUp(players[1].id, 500);
    expect(players[1].balance).toBe(500);
    expect(engine.turn?.phase).toBe("wagering");
  });

  it("a winning pot bet takes the whole pot", () => {
    const { engine } = skipOrPot(3, { ante: 20 });
    engine.start();
    ensureWinnableSpreadSkipping(engine);
    const p = engine.getPlayer(engine.turn!.playerId)!;
    const [balance, pot] = [p.balance, engine.pot];
    rigThird(engine, "win");
    engine.placeWager(p.id, pot);
    expect(p.balance).toBe(balance + pot);
    expect(engine.pot).toBe(0);
    engine.advance();
    expect(engine.pot).toBeGreaterThan(0); // everyone re-antes
  });

  it("players can skip: no chips move and no third card is dealt", () => {
    const { engine, players } = skipOrPot(3);
    engine.start();
    const pot = engine.pot;
    const balance = players[0].balance;
    const dealt = engine.deck.dealt;
    const entry = engine.pass(players[0].id);
    expect(entry).toMatchObject({ outcome: "pass", wager: 0, delta: 0 });
    expect(entry.cards[2]).toBeNull();
    expect(engine.pot).toBe(pot);
    expect(players[0].balance).toBe(balance);
    expect(players[0].stats.passes).toBe(1);
    expect(engine.deck.dealt).toBe(dealt);
    expect(engine.turn?.phase).toBe("reveal");
    engine.advance();
    expect(engine.turn?.playerId).toBe(players[1].id);
  });

  it("timeouts skip instead of betting the pot", () => {
    const { engine } = skipOrPot(2);
    engine.start();
    engine.autoWager();
    expect(engine.history[0]).toMatchObject({ outcome: "pass", auto: true });
  });

  it("skipping is not allowed in Classic mode, and only on your own turn", () => {
    const classic = setup(2);
    classic.engine.start();
    expect(() => classic.engine.pass(classic.engine.turn!.playerId)).toThrow(/Skip or Pot/);
    const { engine, players } = skipOrPot(2);
    engine.start();
    expect(() => engine.pass(players[1].id)).toThrow(/isn't your turn/);
  });

  it("full games conserve chips with bots skipping or betting the pot", () => {
    for (let game = 0; game < 30; game++) {
      const n = 2 + (game % 9);
      const engine = new GameEngine({ ...DEFAULT_SETTINGS, mode: "skip-or-pot", startingBalance: 300, ante: 20 });
      for (let i = 0; i < n; i++) engine.addPlayer(`B${i}`, true);
      engine.start();
      const total = () => n * 300 + boughtIn(engine);
      let guard = 0;
      // No round limit and nobody busts in Skip or Pot, so play a fixed number of turns.
      while (engine.phase === "playing" && guard++ < 12 * n) {
        const t = engine.turn!;
        if (shouldBotPass(t, engine.settings)) engine.pass(t.playerId);
        else {
          const amount = decideBotWager(t, engine.pot, engine.settings);
          expect(amount).toBe(t.limits.max);
          engine.placeWager(t.playerId, amount);
        }
        // Chips are conserved apart from chips added by rebuys.
        expect(engine.totalChips()).toBe(total());
        for (const p of engine.players) {
          expect(p.balance).toBeGreaterThanOrEqual(0);
          expect(p.status).toBe("active");
          // Ledger identity: net profit = bet results − antes paid.
          expect(ledgerFor(p, engine.settings).net).toBe(p.stats.net - p.stats.antes);
        }
        // All nets plus the pot sum to zero — every chip is accounted for.
        const nets = engine.players.reduce((s, p) => s + ledgerFor(p, engine.settings).net, 0);
        expect(nets + engine.pot).toBe(0);
        engine.advance();
      }
      expect(engine.phase).toBe("playing");
      engine.finish("The host ended the game.");
      expect(engine.standings).toHaveLength(n);
    }
  });
});

/** Skip past unwinnable spreads (skip-or-pot mode) until a winnable one is dealt. */
function ensureWinnableSpreadSkipping(engine: GameEngine) {
  for (let i = 0; i < 500; i++) {
    const t = engine.turn!;
    if (Math.abs(t.cards[0].rank - t.cards[1].rank) >= 2) return;
    engine.pass(t.playerId);
    engine.advance();
  }
  throw new Error("couldn't find a winnable spread");
}

describe("rebuys and top-ups", () => {
  function goNegative() {
    const { engine, players } = setup(3, { ante: 100, startingBalance: 150, matchPenalty: 2 });
    engine.deck.stackNext([makeCard(3, "S"), makeCard(9, "H")]);
    engine.start(); // pot 300, everyone at 50
    const p = engine.getPlayer(engine.turn!.playerId)!;
    rigThird(engine, "match");
    engine.placeWager(p.id, 300); // −600 with 50 in hand → owes 550
    return { engine, players, p };
  }

  it("Classic: a loss past zero rebuys what's owed and holds the game for a top-up", () => {
    const { engine, p } = goNegative();
    expect(p.balance).toBe(0);
    expect(p.stats.boughtIn).toBe(550);
    expect(engine.turn!.rebuy).toBe(550);
    expect(engine.pendingTopUps).toEqual([{ playerId: p.id, owed: 550 }]);
    engine.advance(); // reveal timer fires — still waiting
    expect(engine.turn?.phase).toBe("reveal");
    engine.topUp(p.id, 400);
    expect(p.balance).toBe(400);
    expect(p.stats.boughtIn).toBe(950);
    expect(engine.turn?.phase).toBe("wagering");
    expect(engine.turn?.playerId).not.toBe(p.id);
  });

  it("only the rebought player can top up, and only once", () => {
    const { engine, players, p } = goNegative();
    const other = players.find((x) => x.id !== p.id)!;
    expect(() => engine.topUp(other.id, 100)).toThrow(GameError);
    expect(() => engine.topUp(p.id, -1)).toThrow(GameError);
    engine.topUp(p.id, 0);
    expect(() => engine.topUp(p.id, 0)).toThrow(GameError);
  });

  it("a timeout tops up 0 and play resumes", () => {
    const { engine, p } = goNegative();
    engine.autoTopUps();
    expect(p.balance).toBe(0);
    expect(engine.pendingTopUps).toEqual([]);
    expect(engine.turn?.phase).toBe("wagering");
  });

  it("a player at 0 chips can still wager up to the pot", () => {
    const { engine, p } = goNegative();
    engine.topUp(p.id, 0);
    while (engine.turn!.playerId !== p.id) {
      engine.placeWager(engine.turn!.playerId, engine.turn!.limits.min);
      engine.advance();
      for (const t of [...engine.pendingTopUps]) engine.topUp(t.playerId, 0);
    }
    expect(engine.turn!.limits.canPlay).toBe(true);
    expect(engine.turn!.limits.max).toBe(engine.pot);
  });

  it("leaving while choosing a top-up lets play continue", () => {
    const { engine, p } = goNegative();
    engine.removePlayer(p.id);
    expect(engine.pendingTopUps).toEqual([]);
    expect(engine.turn?.phase).toBe("wagering");
  });

  it("bots are rebought without a top-up prompt", () => {
    const engine = new GameEngine({ ...DEFAULT_SETTINGS, ante: 100, startingBalance: 150 });
    engine.addPlayer("Bot", true);
    engine.addPlayer("Human");
    engine.deck.stackNext([makeCard(3, "S"), makeCard(9, "H")]);
    engine.start();
    rigThird(engine, "match");
    engine.placeWager(engine.turn!.playerId, 200);
    expect(engine.players[0].stats.boughtIn).toBe(350);
    expect(engine.pendingTopUps).toEqual([]);
  });
});

import { randomBytes, randomUUID } from "node:crypto";
import {
  bestPairCall,
  isPair,
  playerScore,
  settleWithBuyIns,
  computeOdds,
  evaluateThirdCard,
  getWagerLimits,
  postPenalty,
  worstPostPenalty,
  settlementDelta,
  validateWager,
} from "../../shared/rules";
import { LIMITS } from "../../shared/schemas";
import type {
  GameEvent,
  GamePhase,
  GameSettings,
  HistoryEntry,
  Outcome,
  PairCall,
  PlayerStats,
  PlayerStatus,
  PublicPlayer,
  PublicRoomState,
  RoomMode,
  TurnResult,
  TurnState,
} from "../../shared/types";
import { InfiniteDeck, type RandomInt, cryptoRandomInt } from "./deck";

export class GameError extends Error {}

export interface PlayerState {
  id: string;
  name: string;
  token: string;
  isBot: boolean;
  connected: boolean;
  balance: number;
  status: PlayerStatus;
  stats: PlayerStats;
  lastOutcome: TurnResult | null;
  lastDelta: number;
}

export interface WagerResult {
  outcome: Outcome;
  delta: number;
  entry: HistoryEntry;
}

const MAX_HISTORY = 100;
const MAX_EVENTS = 40;

const emptyStats = (): PlayerStats => ({ wins: 0, losses: 0, matches: 0, passes: 0, buyIns: 0, net: 0, antes: 0 });

export interface EngineOptions {
  rand?: RandomInt;
  now?: () => number;
}

/**
 * Authoritative, transport-agnostic game state machine.
 *
 * Flow: lobby → start() → [round: antes → each player's turn (deal two →
 * placeWager → reveal → advance)] → … → finished.
 */
export class GameEngine {
  settings: GameSettings;
  readonly mode: RoomMode;
  readonly players: PlayerState[] = [];
  hostId: string | null = null;
  phase: GamePhase = "lobby";
  pot = 0;
  round = 0;
  turn: TurnState | null = null;
  history: HistoryEntry[] = [];
  events: GameEvent[] = [];
  standings: string[] = [];
  readonly deck: InfiniteDeck;

  private turnOrder: string[] = [];
  private turnIndex = 0;
  private turnCounter = 0;
  private historyCounter = 0;
  private eventCounter = 0;
  private readonly now: () => number;

  constructor(settings: GameSettings, mode: RoomMode = "multiplayer", opts: EngineOptions = {}) {
    this.settings = { ...settings };
    this.mode = mode;
    this.deck = new InfiniteDeck(opts.rand ?? cryptoRandomInt);
    this.now = opts.now ?? Date.now;
  }

  // ───────────────────────────── players ─────────────────────────────

  get seatedPlayers(): PlayerState[] {
    return this.players.filter((p) => p.status !== "left");
  }

  get activePlayers(): PlayerState[] {
    return this.players.filter((p) => p.status === "active");
  }

  getPlayer(id: string): PlayerState | undefined {
    return this.players.find((p) => p.id === id);
  }

  addPlayer(name: string, isBot = false): PlayerState {
    if (this.seatedPlayers.length >= LIMITS.maxPlayers) {
      throw new GameError(`This table is full (${LIMITS.maxPlayers} players max).`);
    }
    const player: PlayerState = {
      id: randomUUID().slice(0, 12),
      name: this.uniqueName(name),
      token: randomBytes(18).toString("hex"),
      isBot,
      connected: isBot,
      balance: this.settings.startingBalance,
      status: "active",
      stats: emptyStats(),
      lastOutcome: null,
      lastDelta: 0,
    };
    this.players.push(player);
    if (!this.hostId && !isBot) this.hostId = player.id;
    if (this.phase === "playing") this.log(`${player.name} joined and will play from the next round.`);
    else this.log(`${player.name} joined the table.`);
    return player;
  }

  private uniqueName(name: string): string {
    const taken = new Set(this.seatedPlayers.map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const candidate = `${name.slice(0, LIMITS.nameMax - 3)} ${i}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  /**
   * Removes a player. In the lobby they are dropped entirely; mid-game they
   * are marked as having left and are skipped for the rest of the game.
   */
  removePlayer(id: string): void {
    const p = this.getPlayer(id);
    if (!p || p.status === "left") return;
    if (this.phase === "lobby") {
      this.players.splice(this.players.indexOf(p), 1);
    } else {
      p.status = "left";
      p.connected = false;
    }
    this.log(`${p.name} left the table.`);
    if (this.hostId === id) this.transferHost();

    if (this.phase === "playing") {
      if (this.turn?.playerId === id && this.turn.phase === "wagering") {
        // Leaving forfeits the turn; nothing was wagered yet.
        this.turn = null;
        this.turnIndex++;
        this.continueGame();
      } else if (this.activePlayers.length < LIMITS.minPlayers && this.turn?.phase !== "reveal") {
        this.finish("Not enough players remain.");
      }
    }
  }

  transferHost(): void {
    const next =
      this.seatedPlayers.find((p) => !p.isBot && p.connected) ?? this.seatedPlayers.find((p) => !p.isBot);
    this.hostId = next?.id ?? null;
    if (next) this.log(`${next.name} is now the host.`);
  }

  setConnected(id: string, connected: boolean): void {
    const p = this.getPlayer(id);
    if (!p || p.isBot || p.status === "left") return;
    if (p.connected === connected) return;
    p.connected = connected;
    this.log(connected ? `${p.name} reconnected.` : `${p.name} disconnected.`);
  }

  // ──────────────────────────── settings ─────────────────────────────

  updateSettings(settings: GameSettings): void {
    if (this.phase === "playing") throw new GameError("Settings can't change during a game.");
    this.settings = { ...settings };
    for (const p of this.players) p.balance = settings.startingBalance;
    this.log("Table settings updated.");
  }

  // ─────────────────────────── game flow ─────────────────────────────

  start(): void {
    if (this.phase === "playing") throw new GameError("The game has already started.");
    if (this.seatedPlayers.length < LIMITS.minPlayers) {
      throw new GameError(`At least ${LIMITS.minPlayers} players are needed to start.`);
    }
    this.prepareFreshGame();
    this.phase = "playing";
    this.log("The game has started. Good luck!");
    this.startRound();
  }

  /** Back to the lobby with everyone's balance reset, ready for a rematch. */
  resetToLobby(): void {
    this.prepareFreshGame();
    this.phase = "lobby";
    this.log("Back to the lobby.");
  }

  private prepareFreshGame(): void {
    for (let i = this.players.length - 1; i >= 0; i--) {
      if (this.players[i].status === "left") this.players.splice(i, 1);
    }
    for (const p of this.players) {
      p.balance = this.settings.startingBalance;
      p.status = "active";
      p.stats = emptyStats();
      p.lastOutcome = null;
      p.lastDelta = 0;
    }
    this.pot = 0;
    this.round = 0;
    this.turn = null;
    this.turnOrder = [];
    this.turnIndex = 0;
    this.history = [];
    this.standings = [];
    this.deck.reset();
  }

  private startRound(): void {
    this.round++;
    this.turnOrder = this.activePlayers.map((p) => p.id);
    this.turnIndex = 0;
    const total = this.collectAntes();
    this.log(`Round ${this.round}: ${total} chips anted into the pot.`);
    this.sweepBusted();
    this.continueGame();
  }

  /**
   * Every active player antes. Classic: a short-stacked player pays what they can.
   * Skip or Pot: the full ante is always paid, buying back in if that leaves them at zero or below.
   */
  private collectAntes(): number {
    const skipOrPot = this.settings.mode === "skip-or-pot";
    let total = 0;
    for (const p of this.activePlayers) {
      const amount = skipOrPot ? this.settings.ante : Math.min(this.settings.ante, p.balance);
      p.balance -= amount;
      p.stats.antes += amount;
      total += amount;
      if (skipOrPot && p.balance <= 0) {
        const settled = settleWithBuyIns(p.balance, this.settings.startingBalance);
        p.balance = settled.balance;
        p.stats.buyIns += settled.buyIns;
        this.log(`${p.name} couldn't cover the ante and bought back in (${settled.buyIns * this.settings.startingBalance} chips).`);
      }
    }
    this.pot += total;
    return total;
  }

  /** Marks players who can no longer cover a 1-chip wager as busted. */
  private sweepBusted(): void {
    // Skip or Pot: losses are covered by automatic buy-ins, so nobody busts.
    if (this.settings.mode === "skip-or-pot") return;
    for (const p of this.activePlayers) {
      if (Math.floor(p.balance / worstPostPenalty(this.settings)) < 1) {
        p.status = "busted";
        this.log(`${p.name} is out of chips.`);
      }
    }
  }

  /** Begin the next eligible turn, or end the round / game. */
  private continueGame(): void {
    if (this.phase !== "playing") return;
    if (this.activePlayers.length < LIMITS.minPlayers) {
      this.finish(this.activePlayers.length === 1 ? `${this.activePlayers[0].name} is the last player standing!` : "No players remain.");
      return;
    }
    while (this.turnIndex < this.turnOrder.length) {
      const player = this.getPlayer(this.turnOrder[this.turnIndex]);
      if (!player || player.status !== "active") {
        this.turnIndex++;
        continue;
      }
      if (this.pot <= 0) {
        const total = this.collectAntes();
        this.log(`The pot is empty — everyone antes again (${total} chips).`);
        this.sweepBusted();
        if (this.activePlayers.length < LIMITS.minPlayers) {
          this.continueGame();
          return;
        }
        if (this.pot <= 0) {
          this.finish("Nobody can refill the pot.");
          return;
        }
        if (player.status !== "active") {
          this.turnIndex++;
          continue;
        }
      }
      if (this.settings.mode !== "skip-or-pot" && Math.floor(player.balance / worstPostPenalty(this.settings)) < 1) {
        // Can only happen if the balance can't cover the penalty.
        player.status = "busted";
        this.log(`${player.name} is out of chips.`);
        this.turnIndex++;
        continue;
      }
      this.dealTurn(player);
      return;
    }
    this.endRound();
  }

  private dealTurn(player: PlayerState): void {
    const first = this.deck.draw();
    const second = this.deck.draw();
    // Limits depend on the cards: a pair carries the bigger post penalty.
    const limits = getWagerLimits(player.balance, this.pot, this.settings, isPair(first, second));
    const pairOdds = isPair(first, second)
      ? {
          higher: computeOdds(first, second, this.deck.cards, "higher"),
          lower: computeOdds(first, second, this.deck.cards, "lower"),
        }
      : null;
    this.turn = {
      id: ++this.turnCounter,
      playerId: player.id,
      phase: "wagering",
      cards: [first, second],
      third: null,
      wager: null,
      outcome: null,
      delta: 0,
      limits,
      odds: pairOdds ? pairOdds[bestPairCall(first.rank)] : computeOdds(first, second, this.deck.cards),
      pairOdds,
      call: null,
      deadline: null,
      auto: false,
      buyIns: 0,
    };
  }

  /**
   * Settle a wager. On a pair the player calls higher or lower; if no call is
   * given (e.g. an automatic wager) the call with better odds is used.
   */
  placeWager(playerId: string, amount: unknown, call: PairCall | null = null, auto = false): WagerResult {
    const turn = this.turn;
    if (this.phase !== "playing" || !turn) throw new GameError("There is no active turn.");
    if (turn.playerId !== playerId) throw new GameError("It isn't your turn.");
    if (turn.phase !== "wagering") throw new GameError("The wager for this turn is already in.");
    const player = this.getPlayer(playerId);
    if (!player) throw new GameError("Unknown player.");

    // Re-derive the limits in case anything changed since the deal.
    const pair = turn.pairOdds !== null;
    const limits = getWagerLimits(player.balance, this.pot, this.settings, pair);
    const check = validateWager(amount, limits);
    if (!check.ok) throw new GameError(check.error);
    const wager = check.amount;

    const pairCall = turn.pairOdds ? (call ?? bestPairCall(turn.cards[0].rank)) : null;
    const third = this.deck.draw();
    const outcome = evaluateThirdCard(turn.cards[0], turn.cards[1], third, pairCall);
    const delta = settlementDelta(outcome, wager, postPenalty(this.settings, pair));

    player.balance += delta;
    this.pot -= delta;
    player.stats.net += delta;

    let buyIns = 0;
    if (this.settings.mode === "skip-or-pot" && player.balance <= 0) {
      const settled = settleWithBuyIns(player.balance, this.settings.startingBalance);
      buyIns = settled.buyIns;
      player.balance = settled.balance;
      player.stats.buyIns += buyIns;
      this.log(
        `${player.name} couldn't cover the loss and bought back in${buyIns > 1 ? ` ${buyIns} times` : ""} (${buyIns * this.settings.startingBalance} chips).`,
      );
    }
    if (outcome === "win") player.stats.wins++;
    else if (outcome === "lose") player.stats.losses++;
    else player.stats.matches++;
    player.lastOutcome = outcome;
    player.lastDelta = delta;

    Object.assign(turn, { phase: "reveal", third, wager, call: pairCall, outcome, delta, deadline: null, auto, buyIns });

    const entry: HistoryEntry = {
      id: ++this.historyCounter,
      round: this.round,
      playerId,
      playerName: player.name,
      cards: [turn.cards[0], turn.cards[1], third],
      wager,
      call: pairCall,
      outcome,
      delta,
      potAfter: this.pot,
      auto,
      buyIns,
    };
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY) this.history.length = MAX_HISTORY;
    return { outcome, delta, entry };
  }

  /** Skip-or-Pot mode: the active player skips — no wager, no third card, no chips move. */
  pass(playerId: string, auto = false): HistoryEntry {
    const turn = this.turn;
    if (this.phase !== "playing" || !turn) throw new GameError("There is no active turn.");
    if (this.settings.mode !== "skip-or-pot") throw new GameError("Passing is only allowed in Skip or Pot mode.");
    if (turn.playerId !== playerId) throw new GameError("It isn't your turn.");
    if (turn.phase !== "wagering") throw new GameError("This turn is already over.");
    const player = this.getPlayer(playerId);
    if (!player) throw new GameError("Unknown player.");

    player.stats.passes++;
    player.lastOutcome = "pass";
    player.lastDelta = 0;
    Object.assign(turn, { phase: "reveal", third: null, wager: 0, outcome: "pass", delta: 0, deadline: null, auto });

    const entry: HistoryEntry = {
      id: ++this.historyCounter,
      round: this.round,
      playerId,
      playerName: player.name,
      cards: [turn.cards[0], turn.cards[1], null],
      wager: 0,
      call: null,
      outcome: "pass",
      delta: 0,
      potAfter: this.pot,
      auto,
      buyIns: 0,
    };
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY) this.history.length = MAX_HISTORY;
    return entry;
  }

  /**
   * Timeouts / disconnects: skip in Skip-or-Pot mode, otherwise place the minimum
   * legal wager.
   */
  autoWager(): WagerResult | null {
    if (!this.turn || this.turn.phase !== "wagering") return null;
    const player = this.getPlayer(this.turn.playerId);
    if (!player) return null;
    if (this.settings.mode === "skip-or-pot") {
      this.log(`${player.name} ran out of time and skipped.`);
      this.pass(player.id, true);
      return null;
    }
    const limits = getWagerLimits(player.balance, this.pot, this.settings, this.turn.pairOdds !== null);
    this.log(`${player.name} ran out of time — minimum wager placed.`);
    return this.placeWager(player.id, limits.min, null, true);
  }

  /** Called once the reveal has been shown; moves on to the next turn. */
  advance(): void {
    if (this.phase !== "playing" || !this.turn || this.turn.phase !== "reveal") return;
    this.turn = null;
    this.turnIndex++;
    this.sweepBusted();
    this.continueGame();
  }

  /** There is no round limit: a new round always starts. */
  private endRound(): void {
    this.turn = null;
    this.startRound();
  }

  /** Ends the game (last player standing, or host decision). */
  finish(reason: string): void {
    if (this.phase === "finished") return;
    this.phase = "finished";
    this.turn = null;
    // Ranked by score: chips held minus any starting stacks bought back in.
    this.standings = [...this.players]
      .filter((p) => p.status !== "left")
      .sort((a, b) => playerScore(b, this.settings) - playerScore(a, this.settings))
      .map((p) => p.id);
    const winner = this.getPlayer(this.standings[0] ?? "");
    this.log(`Game over. ${reason}${winner ? ` ${winner.name} wins with a score of ${playerScore(winner, this.settings)}.` : ""}`);
  }

  // ─────────────────────────── utilities ─────────────────────────────

  log(text: string): void {
    this.events.push({ id: ++this.eventCounter, ts: this.now(), text });
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
  }

  /** Total chips in play — balances plus pot. Useful for invariant checks. */
  totalChips(): number {
    return this.players.reduce((sum, p) => sum + p.balance, 0) + this.pot;
  }

  toPublic(code: string): PublicRoomState {
    const players: PublicPlayer[] = this.players.map((p) => ({
      id: p.id,
      name: p.name,
      balance: p.balance,
      isBot: p.isBot,
      isHost: p.id === this.hostId,
      connected: p.connected,
      status: p.status,
      stats: { ...p.stats },
      lastOutcome: p.lastOutcome,
      lastDelta: p.lastDelta,
    }));
    return {
      code,
      mode: this.mode,
      phase: this.phase,
      settings: { ...this.settings },
      players,
      hostId: this.hostId,
      pot: this.pot,
      round: this.round,
      turn: this.turn ? structuredClone(this.turn) : null,
      cardsDealt: this.deck.dealt,
      history: this.history.slice(0, 50),
      events: this.events.slice(-20),
      standings: [...this.standings],
      serverTime: this.now(),
    };
  }
}

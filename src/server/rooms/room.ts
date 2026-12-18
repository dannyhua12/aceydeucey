import type { GameSettings, PublicRoomState, RoomMode } from "../../shared/types";
import { decideBotWager, pickBotName, shouldBotPass } from "../game/bot";
import { GameEngine, GameError, type EngineOptions, type PlayerState } from "../game/engine";

export const TIMING = {
  /** How long the revealed third card stays on screen before the next turn. */
  revealMs: 3200,
  /** Shorter pause after a pass (nothing to reveal). */
  passMs: 1600,
  botThinkMinMs: 1400,
  botThinkMaxMs: 2600,
  /** Auto-wager after this long if the active player is disconnected. */
  disconnectGraceMs: 20_000,
};

export type RoomListener = (state: PublicRoomState) => void;

/**
 * A room = one table. Wraps the pure GameEngine with timers (reveal delay,
 * bot thinking, turn clock) and notifies a listener after every change.
 */
export class Room {
  readonly engine: GameEngine;
  /** Epoch ms of the last moment a human was connected. */
  lastHumanSeen: number;

  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerKey = "";
  private listener: RoomListener | null = null;
  private readonly now: () => number;

  constructor(
    readonly code: string,
    mode: RoomMode,
    settings: GameSettings,
    opts: EngineOptions = {},
  ) {
    this.engine = new GameEngine(settings, mode, opts);
    this.now = opts.now ?? Date.now;
    this.lastHumanSeen = this.now();
  }

  get mode(): RoomMode {
    return this.engine.mode;
  }

  onChange(listener: RoomListener): void {
    this.listener = listener;
  }

  state(): PublicRoomState {
    return this.engine.toPublic(this.code);
  }

  hasConnectedHumans(): boolean {
    return this.engine.players.some((p) => !p.isBot && p.connected);
  }

  /** Run a mutation, then reschedule timers and broadcast. */
  mutate<T>(fn: (engine: GameEngine) => T): T {
    const result = fn(this.engine);
    this.commit();
    return result;
  }

  commit(): void {
    if (this.hasConnectedHumans()) this.lastHumanSeen = this.now();
    this.syncTimers();
    this.listener?.(this.state());
  }

  // ───────────────────────────── actions ─────────────────────────────

  addHuman(name: string): PlayerState {
    return this.mutate((e) => {
      const p = e.addPlayer(name, false);
      p.connected = true;
      return p;
    });
  }

  addBot(): PlayerState {
    return this.mutate((e) => {
      const taken = new Set(e.players.map((p) => p.name.toLowerCase()));
      return e.addPlayer(pickBotName(taken), true);
    });
  }

  requireHost(playerId: string): void {
    if (this.engine.hostId !== playerId) throw new GameError("Only the host can do that.");
  }

  dispose(): void {
    this.clearTimer();
    this.listener = null;
  }

  // ───────────────────────────── timers ──────────────────────────────

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.timerKey = "";
  }

  private schedule(key: string, delay: number, fn: () => void): void {
    if (this.timerKey === key) return;
    this.clearTimer();
    this.timerKey = key;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerKey = "";
      try {
        fn();
      } catch (err) {
        if (!(err instanceof GameError)) console.error(`[room ${this.code}]`, err);
      }
      this.commit();
    }, Math.max(0, delay));
  }

  /**
   * Make sure exactly the right timer is pending for the current state.
   * Timers pause while no humans are connected so abandoned rooms don't churn.
   */
  private syncTimers(): void {
    const e = this.engine;
    const turn = e.turn;
    if (e.phase === "playing" && !turn && e.pendingTopUps.length > 0 && this.hasConnectedHumans()) {
      // Between turns (e.g. after the antes) waiting on top-ups.
      this.syncTopUpTimer();
      return;
    }
    if (e.phase !== "playing" || !turn || !this.hasConnectedHumans()) {
      this.clearTimer();
      if (turn) turn.deadline = null;
      e.topUpDeadline = null;
      return;
    }

    if (e.pendingTopUps.length > 0) {
      this.syncTopUpTimer();
      return;
    }

    if (turn.phase === "reveal") {
      const delay = turn.outcome === "pass" ? TIMING.passMs : TIMING.revealMs;
      this.schedule(`reveal:${turn.id}`, delay, () => e.advance());
      return;
    }

    const player = e.getPlayer(turn.playerId);
    if (!player) return;

    if (player.isBot) {
      const think =
        TIMING.botThinkMinMs + Math.random() * (TIMING.botThinkMaxMs - TIMING.botThinkMinMs);
      this.schedule(`bot:${turn.id}`, think, () => {
        if (e.settings.mode === "skip-or-pot" && shouldBotPass(turn, e.settings)) {
          e.pass(player.id);
          return;
        }
        const amount = decideBotWager(turn, e.pot, e.settings);
        e.placeWager(player.id, amount);
      });
      return;
    }

    const key = `human:${turn.id}:${player.connected ? "on" : "off"}`;
    if (this.timerKey === key) return;

    const now = this.now();
    let deadline: number | null = e.settings.turnTimeSec > 0 ? now + e.settings.turnTimeSec * 1000 : null;
    if (!player.connected) {
      const grace = now + TIMING.disconnectGraceMs;
      deadline = deadline === null ? grace : Math.min(deadline, grace);
    }
    // Keep an existing, earlier deadline (e.g. a reconnect shouldn't reset the clock to full).
    if (turn.deadline !== null && deadline !== null && player.connected) {
      deadline = Math.max(turn.deadline, now + 10_000);
    }
    turn.deadline = deadline;
    if (deadline === null) {
      this.clearTimer();
      this.timerKey = key;
      return;
    }
    this.schedule(key, deadline - now, () => e.autoWager());
  }

  /**
   * Waiting on rebought players to choose a top-up. Uses the turn timer (if
   * any) and a shorter grace period for disconnected players; on timeout,
   * everyone still choosing tops up 0.
   */
  private syncTopUpTimer(): void {
    const e = this.engine;
    const pending = e.pendingTopUps.map((t) => e.getPlayer(t.playerId));
    const anyOffline = pending.some((p) => !p || !p.connected);
    const key = `topup:${e.pendingTopUps.map((t) => t.playerId).join(",")}:${anyOffline ? "off" : "on"}`;
    if (this.timerKey === key) return;

    const now = this.now();
    let deadline: number | null = e.settings.turnTimeSec > 0 ? now + e.settings.turnTimeSec * 1000 : null;
    if (anyOffline) {
      const grace = now + TIMING.disconnectGraceMs;
      deadline = deadline === null ? grace : Math.min(deadline, grace);
    }
    // Don't restart a running clock when someone else finishes choosing.
    if (e.topUpDeadline !== null && deadline !== null) deadline = Math.min(e.topUpDeadline, deadline);
    e.topUpDeadline = deadline;
    if (deadline === null) {
      this.clearTimer();
      this.timerKey = key;
      return;
    }
    this.schedule(key, deadline - now, () => e.autoTopUps());
  }
}

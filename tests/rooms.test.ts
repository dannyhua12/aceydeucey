import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TIMING } from "../src/server/rooms/room";
import { RoomManager } from "../src/server/rooms/roomManager";
import { DEFAULT_SETTINGS } from "../src/shared/schemas";

describe("RoomManager", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("creates rooms with unique 5-character codes", () => {
    const rm = new RoomManager();
    const codes = new Set<string>();
    for (let i = 0; i < 50; i++) codes.add(rm.create(`Host${i}`, "multiplayer").room.code);
    expect(codes.size).toBe(50);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-9]{5}$/);
  });

  it("lets players join by code and reconnect with their token", () => {
    const rm = new RoomManager();
    const { room } = rm.create("Host", "multiplayer");
    const { player } = rm.join(room.code.toLowerCase(), { name: "Guest" });
    room.mutate((e) => e.setConnected(player.id, false));
    expect(room.engine.getPlayer(player.id)?.connected).toBe(false);

    const again = rm.join(room.code, { playerId: player.id, token: player.token });
    expect(again.reconnected).toBe(true);
    expect(again.player.id).toBe(player.id);
    expect(room.engine.getPlayer(player.id)?.connected).toBe(true);
    expect(room.engine.seatedPlayers).toHaveLength(2);
  });

  it("rejects bad tokens, unknown rooms and strangers at practice tables", () => {
    const rm = new RoomManager();
    const { room, player } = rm.create("Solo", "practice", DEFAULT_SETTINGS, 2);
    expect(() => rm.join("ZZZZZ", { name: "x" })).toThrow(/not found/);
    expect(() => rm.join(room.code, { playerId: player.id, token: "nope", name: "x" })).toThrow(/practice/);
    expect(rm.join(room.code, { playerId: player.id, token: player.token }).reconnected).toBe(true);
  });

  it("practice rooms start immediately with bots", () => {
    const rm = new RoomManager();
    const { room } = rm.create("Solo", "practice", DEFAULT_SETTINGS, 3);
    expect(room.engine.phase).toBe("playing");
    expect(room.engine.players.filter((p) => p.isBot)).toHaveLength(3);
  });

  it("bots take their turns and reveals advance automatically", () => {
    const rm = new RoomManager();
    const { room, player } = rm.create("Solo", "practice", DEFAULT_SETTINGS, 2);
    const e = room.engine;
    expect(e.turn?.playerId).toBe(player.id);
    e.placeWager(player.id, e.turn!.limits.min);
    room.commit();
    vi.advanceTimersByTime(TIMING.revealMs + 10);
    expect(e.turn?.playerId).not.toBe(player.id);
    expect(e.getPlayer(e.turn!.playerId)?.isBot).toBe(true);
    vi.advanceTimersByTime(TIMING.botThinkMaxMs + 10);
    expect(e.turn?.phase).toBe("reveal");
    expect(e.history).toHaveLength(2);
  });

  it("auto-wagers the minimum when the turn timer expires", () => {
    const rm = new RoomManager();
    const { room } = rm.create("Solo", "practice", { ...DEFAULT_SETTINGS, turnTimeSec: 15 }, 1);
    expect(room.engine.turn?.deadline).not.toBeNull();
    vi.advanceTimersByTime(15_000 + 10);
    expect(room.engine.history[0]?.auto).toBe(true);
    expect(room.engine.history[0]?.wager).toBe(DEFAULT_SETTINGS.minWager);
  });

  it("auto-wagers quickly for a disconnected active player, but pauses when nobody is connected", () => {
    const rm = new RoomManager();
    const { room, player } = rm.create("A", "multiplayer", { ...DEFAULT_SETTINGS, turnTimeSec: 0 });
    const guest = rm.join(room.code, { name: "B" }).player;
    room.mutate((e) => e.start());
    expect(room.engine.turn?.playerId).toBe(player.id);
    expect(room.engine.turn?.deadline).toBeNull(); // no timer configured

    room.mutate((e) => e.setConnected(player.id, false));
    expect(room.engine.turn?.deadline).not.toBeNull();
    vi.advanceTimersByTime(TIMING.disconnectGraceMs + 10);
    expect(room.engine.history[0]?.auto).toBe(true);

    // Everyone gone → the table pauses.
    room.mutate((e) => e.setConnected(guest.id, false));
    const historyLength = room.engine.history.length;
    vi.advanceTimersByTime(10 * 60_000);
    expect(room.engine.history.length).toBe(historyLength);
  });

  it("holds the game for a rebought player's top-up, then defaults to 0 when the timer runs out", () => {
    const rm = new RoomManager();
    const settings = { ...DEFAULT_SETTINGS, ante: 100, startingBalance: 150, turnTimeSec: 30 };
    const { room, player } = rm.create("Solo", "practice", settings, 2);
    const e = room.engine;
    expect(e.turn?.playerId).toBe(player.id);
    player.balance = -50; // as if a loss just took them negative
    e.placeWager(player.id, e.turn!.limits.min);
    room.commit();
    expect(e.pendingTopUps.map((t) => t.playerId)).toEqual([player.id]);
    expect(e.topUpDeadline).not.toBeNull();
    vi.advanceTimersByTime(TIMING.revealMs + 10);
    expect(e.turn?.playerId).toBe(player.id); // still on the reveal, waiting
    vi.advanceTimersByTime(30_000);
    expect(e.pendingTopUps).toEqual([]);
    expect(e.topUpDeadline).toBeNull();
    expect(e.turn?.playerId).not.toBe(player.id);
  });

  it("sweeps rooms that have been idle with no humans connected", () => {
    const rm = new RoomManager();
    const { room, player } = rm.create("A", "multiplayer");
    room.mutate((e) => e.setConnected(player.id, false));
    expect(rm.sweep(Date.now() + 60_000)).toBe(0);
    expect(rm.sweep(Date.now() + 31 * 60_000)).toBe(1);
    expect(rm.get(room.code)).toBeUndefined();
  });
});

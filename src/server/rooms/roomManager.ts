import { randomInt } from "node:crypto";
import { DEFAULT_SETTINGS, LIMITS } from "../../shared/schemas";
import type { GameSettings, RoomMode } from "../../shared/types";
import { GameError, type PlayerState } from "../game/engine";
import { Room, type RoomListener } from "./room";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const MAX_ROOMS = 2000;
/** Rooms with no connected humans for this long are deleted. */
const IDLE_ROOM_MS = 30 * 60 * 1000;

export function generateRoomCode(exists: (code: string) => boolean): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    if (!exists(code)) return code;
  }
  throw new GameError("Could not allocate a room code. Please try again.");
}

export interface JoinResult {
  room: Room;
  player: PlayerState;
  reconnected: boolean;
}

/** In-memory registry of all rooms. No database: restarting the server clears every table. */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private sweeper: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly onRoomChange?: (code: string) => RoomListener) {}

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  create(
    hostName: string,
    mode: RoomMode,
    settings: GameSettings = DEFAULT_SETTINGS,
    bots = 0,
  ): JoinResult {
    if (this.rooms.size >= MAX_ROOMS) {
      this.sweep();
      if (this.rooms.size >= MAX_ROOMS) throw new GameError("The server is busy. Please try again later.");
    }
    const code = generateRoomCode((c) => this.rooms.has(c));
    const room = new Room(code, mode, settings);
    if (this.onRoomChange) room.onChange(this.onRoomChange(code));
    this.rooms.set(code, room);
    const player = room.addHuman(hostName);
    const botCount = Math.min(bots, LIMITS.maxPlayers - 1);
    for (let i = 0; i < botCount; i++) room.addBot();
    if (mode === "practice") room.mutate((e) => e.start());
    return { room, player, reconnected: false };
  }

  /**
   * Join a room as a new player, or reclaim an existing seat when the
   * player id + secret token match (reconnection after refresh / network drop).
   */
  join(code: string, opts: { name?: string; playerId?: string; token?: string }): JoinResult {
    const room = this.get(code);
    if (!room) throw new GameError("Room not found. It may have expired — ask the host for a new link.");

    if (opts.playerId && opts.token) {
      const existing = room.engine.getPlayer(opts.playerId);
      if (existing && !existing.isBot && existing.token === opts.token && existing.status !== "left") {
        room.mutate((e) => e.setConnected(existing.id, true));
        return { room, player: existing, reconnected: true };
      }
    }

    if (room.mode === "practice") throw new GameError("That's a private practice table.");
    if (!opts.name) throw new GameError("Please enter a name to join.");
    const player = room.addHuman(opts.name);
    return { room, player, reconnected: false };
  }

  delete(code: string): void {
    const room = this.rooms.get(code);
    room?.dispose();
    this.rooms.delete(code);
  }

  /** Remove rooms nobody has been connected to for a while. */
  sweep(now = Date.now()): number {
    let removed = 0;
    for (const [code, room] of this.rooms) {
      if (!room.hasConnectedHumans() && now - room.lastHumanSeen > IDLE_ROOM_MS) {
        this.delete(code);
        removed++;
      }
    }
    return removed;
  }

  startSweeper(intervalMs = 60_000): void {
    this.sweeper ??= setInterval(() => this.sweep(), intervalMs);
    this.sweeper.unref?.();
  }

  stopSweeper(): void {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = null;
  }
}

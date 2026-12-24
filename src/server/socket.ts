import type { Server, Socket } from "socket.io";
import { z } from "zod";
import {
  createRoomSchema,
  DEFAULT_SETTINGS,
  emoteSchema,
  firstIssue,
  joinRoomSchema,
  passSchema,
  removePlayerSchema,
  settingsSchema,
  topUpSchema,
  wagerSchema,
} from "../shared/schemas";
import type { Ack, ClientToServerEvents, ServerToClientEvents, SessionInfo } from "../shared/types";
import { GameError } from "./game/engine";
import type { Room } from "./rooms/room";
import { RoomManager } from "./rooms/roomManager";

export interface SocketData {
  code?: string;
  playerId?: string;
}

export type IOServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type IOSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

/** Simple per-socket rate limiter to blunt spam. */
function makeRateLimiter(max: number, windowMs: number) {
  let count = 0;
  let windowStart = Date.now();
  return () => {
    const now = Date.now();
    if (now - windowStart > windowMs) {
      windowStart = now;
      count = 0;
    }
    return ++count <= max;
  };
}

function errorMessage(err: unknown): string {
  if (err instanceof GameError) return err.message;
  if (err instanceof z.ZodError) return firstIssue(err);
  console.error(err);
  return "Something went wrong. Please try again.";
}

export function registerSocketHandlers(io: IOServer): RoomManager {
  const manager = new RoomManager((code) => (state) => io.to(code).emit("room:state", state));
  manager.startSweeper();

  /** room:player → socket id currently representing that seat. */
  const seatSockets = new Map<string, string>();
  const seatKey = (code: string, playerId: string) => `${code}:${playerId}`;

  function currentRoom(socket: IOSocket): { room: Room; playerId: string } {
    const { code, playerId } = socket.data;
    const room = code ? manager.get(code) : undefined;
    if (!room || !playerId) throw new GameError("You're not seated at a table.");
    return { room, playerId };
  }

  /** Detach a socket from its seat (marking the player disconnected if it owned the seat). */
  function detach(socket: IOSocket) {
    const { code, playerId } = socket.data;
    if (!code || !playerId) return;
    socket.leave(code);
    const key = seatKey(code, playerId);
    if (seatSockets.get(key) === socket.id) {
      seatSockets.delete(key);
      const room = manager.get(code);
      room?.mutate((e) => e.setConnected(playerId, false));
    }
    socket.data.code = undefined;
    socket.data.playerId = undefined;
  }

  function attach(socket: IOSocket, room: Room, playerId: string) {
    if (socket.data.code && (socket.data.code !== room.code || socket.data.playerId !== playerId)) {
      detach(socket);
    }
    const key = seatKey(room.code, playerId);
    const previous = seatSockets.get(key);
    if (previous && previous !== socket.id) {
      const old = io.sockets.sockets.get(previous);
      if (old) {
        old.emit("room:kicked", "This seat was opened in another tab or device.");
        old.data.code = undefined;
        old.data.playerId = undefined;
        old.leave(room.code);
      }
    }
    seatSockets.set(key, socket.id);
    socket.data.code = room.code;
    socket.data.playerId = playerId;
    socket.join(room.code);
    socket.emit("room:state", room.state());
  }

  let emoteSeq = 0;

  io.on("connection", (socket: IOSocket) => {
    const allow = makeRateLimiter(40, 5000);
    const allowEmote = makeRateLimiter(5, 4000);

    /** Wrap a handler: rate limit, catch errors, always ack. */
    function handle<A extends unknown[], T>(
      fn: (...args: A) => T,
    ): (...args: [...A, (res: Ack<T extends undefined | void ? undefined : T>) => void]) => void {
      return (...args) => {
        const ack = args[args.length - 1];
        const reply = typeof ack === "function" ? (ack as (res: unknown) => void) : () => {};
        if (!allow()) {
          reply({ ok: false, error: "Slow down a little!" });
          return;
        }
        try {
          const data = fn(...(args.slice(0, -1) as A));
          reply(data === undefined ? { ok: true } : { ok: true, data });
        } catch (err) {
          reply({ ok: false, error: errorMessage(err) });
        }
      };
    }

    socket.on(
      "room:create",
      handle((payload: unknown): SessionInfo => {
        const input = createRoomSchema.parse(payload);
        const settings = input.settings ?? DEFAULT_SETTINGS;
        const bots = input.mode === "practice" ? (input.bots ?? 3) : 0;
        const { room, player } = manager.create(input.name, input.mode, settings, bots);
        attach(socket, room, player.id);
        return { code: room.code, playerId: player.id, token: player.token, name: player.name };
      }),
    );

    socket.on(
      "room:join",
      handle((payload: unknown): SessionInfo => {
        const input = joinRoomSchema.parse(payload);
        const { room, player } = manager.join(input.code, input);
        attach(socket, room, player.id);
        return { code: room.code, playerId: player.id, token: player.token, name: player.name };
      }),
    );

    socket.on(
      "room:leave",
      handle(() => {
        const { code, playerId } = socket.data;
        if (!code || !playerId) return;
        const room = manager.get(code);
        seatSockets.delete(seatKey(code, playerId));
        socket.leave(code);
        socket.data.code = undefined;
        socket.data.playerId = undefined;
        if (!room) return;
        room.mutate((e) => e.removePlayer(playerId));
        if (!room.engine.players.some((p) => !p.isBot && p.status !== "left")) manager.delete(code);
      }),
    );

    socket.on(
      "room:updateSettings",
      handle((payload: unknown) => {
        const { room, playerId } = currentRoom(socket);
        room.requireHost(playerId);
        const settings = settingsSchema.parse(payload);
        room.mutate((e) => e.updateSettings(settings));
      }),
    );

    socket.on(
      "room:addBot",
      handle(() => {
        const { room, playerId } = currentRoom(socket);
        room.requireHost(playerId);
        if (room.engine.phase === "playing") throw new GameError("Add bots before the game starts.");
        room.addBot();
      }),
    );

    socket.on(
      "room:removePlayer",
      handle((payload: unknown) => {
        const { room, playerId } = currentRoom(socket);
        room.requireHost(playerId);
        const { playerId: target } = removePlayerSchema.parse(payload);
        if (target === playerId) throw new GameError("Use “Leave table” to leave.");
        const p = room.engine.getPlayer(target);
        if (!p) throw new GameError("That player isn't here.");
        room.mutate((e) => e.removePlayer(target));
        const sid = seatSockets.get(seatKey(room.code, target));
        if (sid) {
          seatSockets.delete(seatKey(room.code, target));
          const s = io.sockets.sockets.get(sid);
          if (s) {
            s.emit("room:kicked", "The host removed you from the table.");
            s.leave(room.code);
            s.data.code = undefined;
            s.data.playerId = undefined;
          }
        }
      }),
    );

    socket.on(
      "game:start",
      handle(() => {
        const { room, playerId } = currentRoom(socket);
        room.requireHost(playerId);
        room.mutate((e) => e.start());
      }),
    );

    socket.on(
      "game:wager",
      handle((payload: unknown) => {
        const { room, playerId } = currentRoom(socket);
        const { amount, call, turnId } = wagerSchema.parse(payload);
        if (turnId !== undefined && room.engine.turn?.id !== turnId) {
          throw new GameError("That turn has already ended.");
        }
        room.mutate((e) => e.placeWager(playerId, amount, call ?? null));
      }),
    );

    socket.on(
      "game:pass",
      handle((payload: unknown) => {
        const { room, playerId } = currentRoom(socket);
        const { turnId } = passSchema.parse(payload ?? {});
        if (turnId !== undefined && room.engine.turn?.id !== turnId) {
          throw new GameError("That turn has already ended.");
        }
        room.mutate((e) => e.pass(playerId));
      }),
    );

    socket.on(
      "game:topUp",
      handle((payload: unknown) => {
        const { room, playerId } = currentRoom(socket);
        const { amount } = topUpSchema.parse(payload);
        room.mutate((e) => e.topUp(playerId, amount));
      }),
    );

    socket.on(
      "game:emote",
      handle((payload: unknown) => {
        const { room, playerId } = currentRoom(socket);
        const { to, emote } = emoteSchema.parse(payload);
        if (to === playerId) throw new GameError("Pick someone else to throw at.");
        const target = room.engine.getPlayer(to);
        if (!target || target.status === "left") throw new GameError("That player isn't here.");
        if (!allowEmote()) throw new GameError("Easy on the emotes!");
        io.to(room.code).emit("room:emote", { id: ++emoteSeq, from: playerId, to, emote });
      }),
    );

    socket.on(
      "game:end",
      handle(() => {
        const { room, playerId } = currentRoom(socket);
        room.requireHost(playerId);
        if (room.engine.phase !== "playing") throw new GameError("No game in progress.");
        room.mutate((e) => e.finish("The host ended the game."));
      }),
    );

    socket.on(
      "game:reset",
      handle(() => {
        const { room, playerId } = currentRoom(socket);
        room.requireHost(playerId);
        if (room.engine.phase === "playing") throw new GameError("Finish the current game first.");
        room.mutate((e) => (room.mode === "practice" ? e.start() : e.resetToLobby()));
      }),
    );

    socket.on("disconnect", () => detach(socket));
  });

  return manager;
}

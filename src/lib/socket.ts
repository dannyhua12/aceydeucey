"use client";

import { io, type Socket } from "socket.io-client";
import type { Ack, ClientToServerEvents, ServerToClientEvents } from "@/shared/types";

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: GameSocket | null = null;

/** Lazily-created singleton connection to the same origin that served the page. */
export function getSocket(): GameSocket {
  if (!socket) {
    // Same origin by default; set NEXT_PUBLIC_SOCKET_URL when the game server is hosted separately
    // (e.g. frontend on Vercel, Socket.IO server on Render/Railway/Fly).
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || undefined;
    socket = io(url as string, {
      path: "/socket.io",
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
    });
  }
  return socket;
}

type AckEvents = {
  [K in keyof ClientToServerEvents]: Parameters<ClientToServerEvents[K]> extends [
    ...infer A,
    (res: infer R) => void,
  ]
    ? { args: A; res: R }
    : never;
};

/** Emit an event and await the server's acknowledgement (with a timeout). */
export async function request<K extends keyof AckEvents>(
  event: K,
  ...args: AckEvents[K]["args"]
): Promise<AckEvents[K]["res"]> {
  const s = getSocket();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await (s.timeout(8000) as any).emitWithAck(event, ...args)) as AckEvents[K]["res"];
  } catch {
    return { ok: false, error: "The server didn't respond. Check your connection." } as Ack as AckEvents[K]["res"];
  }
}

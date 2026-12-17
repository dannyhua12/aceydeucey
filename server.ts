/**
 * Custom Node server: serves the Next.js app and the Socket.IO game server
 * from a single process / port, so it can be deployed anywhere that runs Node.
 *
 * Set SOCKET_ONLY=1 to run only the game server (e.g. when the frontend is on Vercel).
 */
import { createServer } from "node:http";
import next from "next";
import { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "./src/shared/types";
import { registerSocketHandlers, type SocketData } from "./src/server/socket";

const dev = process.env.NODE_ENV !== "production";
const socketOnly = process.env.SOCKET_ONLY === "1" || process.env.SOCKET_ONLY === "true";
const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const hostname = process.env.HOST ?? "0.0.0.0";

async function main() {
  let handle: ReturnType<ReturnType<typeof next>["getRequestHandler"]> | null = null;
  let upgrade: ReturnType<ReturnType<typeof next>["getUpgradeHandler"]> | null = null;
  if (!socketOnly) {
    const app = next({ dev, port });
    handle = app.getRequestHandler();
    await app.prepare();
    upgrade = app.getUpgradeHandler();
  }

  const httpServer = createServer((req, res) => {
    if (req.url === "/healthz" || !handle) {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(handle ? "ok" : "Acey Deucey game server ok");
      return;
    }
    void handle(req, res);
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(httpServer, {
    path: "/socket.io",
    // Let Next.js handle its own websocket upgrades (dev HMR).
    destroyUpgrade: false,
    // Needed when the frontend is served from a different origin (comma-separated list).
    cors: process.env.CORS_ORIGIN ? { origin: process.env.CORS_ORIGIN.split(",").map((s) => s.trim()) } : undefined,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 16_000,
  });

  httpServer.on("upgrade", (req, socket, head) => {
    if (upgrade && !req.url?.startsWith("/socket.io")) void upgrade(req, socket, head);
  });

  const rooms = registerSocketHandlers(io);

  httpServer.listen(port, hostname, () => {
    console.log(
      `> Acey Deucey ${socketOnly ? "game server" : "ready"} on http://localhost:${port} (${dev ? "development" : "production"})`,
    );
  });

  const shutdown = () => {
    rooms.stopSweeper();
    io.close();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

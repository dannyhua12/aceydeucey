# Acey Deucey — Multiplayer In-Between

A real-time multiplayer **In-Between (Acey Deucey)** card game for 2–10 players using virtual chips. Create a private table, send your friends the link, and play. No accounts required. There's also a single-player practice mode against bots.

Built with **Next.js 16 · TypeScript · Tailwind CSS 4 · Node.js · Socket.IO · Zod**.

---

## Features

- **Server-authoritative game:** shuffling, dealing, wager validation and payouts all happen on the server. Clients only send their wager.
- **Infinite deck (no card counting):** every card is drawn independently from a full 52-card deck using a cryptographic random number generator, as if each card were shuffled straight back in. Earlier cards tell you nothing about the next one, and the same card can even repeat within a turn.
- **Private rooms:** 5-character room codes and shareable links (`/room/ABCDE`).
- **Reconnects:** each player gets a secret seat token stored in `localStorage`. After a refresh, a dropped network or a phone sleep, you rejoin your seat automatically.
- **Turn clock:** if the active player times out or disconnects, the minimum wager is placed for them. Wagering is mandatory, so the game never stalls.
- **Practice mode:** 1–9 bots that size their bets using the odds for the spread.
- **Live ledger:** a Ledger tab (or press **L** anywhere in a game) shows each player's total bought in (starting chips + rebuys + top-ups), current chips, and net profit/loss, sorted like a leaderboard.
- **Two game modes:** Classic and Skip or Pot (see below), chosen by the host in the lobby.
- **Customizable rules:** starting balance, minimum wager, ante, post (match) penalty and pair post penalty multipliers and turn timer. There is no round limit.
- **Polished table:** dark green felt with gold accents, realistic cards (pips and face cards), deal and flip animations, a pot counter, win/lose/post banners, a hand history, a wager slider with manual input, and **Min / ½ Pot / Pot** buttons. Works on desktop and mobile.

## Game modes

| Mode | How a turn works |
| --- | --- |
| **Classic** (default) | You must wager every hand: any amount from the table minimum up to the whole pot. No skipping. |
| **Skip or Pot** | Each turn you choose: **Skip** (no wager, no third card, no chips move) or **Pot!** (bet exactly the whole pot, nothing less). The table minimum doesn't apply. Running out of time counts as a skip. |

**Rebuys and top-ups (both modes):** your own chips never limit your bet. If a loss or an ante takes you below zero, you automatically buy back in for exactly what you owe (e.g. 50 chips, lose 600 → −550 → rebuy 550 → 0). The game then pauses while you choose how many extra chips to top up (0 is fine). If the turn timer runs out, or after 20 seconds if you're disconnected, you top up 0. Bots are rebought but never top up. Nobody is knocked out.

**Scoring:** final standings rank players by **score = chips − every chip bought in after the starting stack** (rebuys + top-ups), so buying in counts against you.

## Rules implemented

| Rule | Behavior |
| --- | --- |
| Deck | Infinite deck: each card is drawn at random from a full standard 52-card deck (no jokers), so there is nothing to count |
| Card values | Ace = 1 (always low), 2–10, J = 11, Q = 12, K = 13 |
| Each turn | Two cards dealt face up, the player **must** wager, then the third card is revealed |
| Strictly between | Player wins 1× the wager from the pot |
| Outside | Player loses 1× the wager to the pot |
| Matches a post | Player loses **post penalty ×** the wager to the pot (default 2×) |
| Pairs (over/under) | The player calls **Higher** or **Lower** before the third card. The called side wins 1×, the other side loses 1×, and a third card of the same rank hits the post, costing the **pair post penalty** (default 3×). Aces can only go higher and Kings only lower. An automatic wager uses the call with better odds. |
| Consecutive | Still require a wager (they can only lose or hit the post) |
| Wager limits | `max = pot`, whatever your balance. You can never win more than the pot. If the pot is below the table minimum, the minimum is lowered to the pot (wagering is mandatory). |
| Ante | Every active player antes in full at the start of each round (rebuying if it takes them negative). If the pot is emptied, everyone antes again. |
| Going negative | Automatic rebuy for what you owe, then an optional top-up (see above). Nobody busts. |
| Game end | No round limit: play continues until the host ends the game or fewer than two players remain at the table |

## Project structure

```
server.ts                  Custom Node server: Next.js + Socket.IO on one port
src/
  shared/                  Code shared by client and server
    types.ts               Game/state/event types (the socket contract)
    rules.ts               Pure rules: evaluate card, payouts, wager limits, odds
    schemas.ts             Zod schemas for settings and every socket payload
    cards.ts               Card helpers
  server/
    game/deck.ts           Infinite deck (independent random draws from 52 cards)
    game/engine.ts         Authoritative game state machine (transport-agnostic)
    game/bot.ts            Bot wager strategy
    rooms/room.ts          A table: engine + timers (reveal, bots, turn clock)
    rooms/roomManager.ts   In-memory room registry, join/reconnect, idle cleanup
    socket.ts              Socket.IO handlers (validation, rate limiting, acks)
  app/                     Next.js App Router pages (/ and /room/[code])
  components/              Table, cards, wager panel, lobby, history, etc.
  hooks/useRoom.ts         Client connection / join / reconnect logic
tests/                     Vitest tests for rules, wager validation, deck, engine, rooms
```

## Running locally

Requires **Node.js 20.9+** (tested on Node 26).

```bash
npm install
npm run dev          # http://localhost:3000 (Next dev + Socket.IO)
```

Open two browser windows (use a private window for the second, because seats are stored per browser) to play against yourself, or choose **Practice vs bots**.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build of the Next.js app |
| `npm start` | Production server (app + game server) on `$PORT` (default 3000) |
| `npm run start:socket` | Game server only (for split deployments, see below) |
| `npm test` | Run the Vitest test suite |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript `--noEmit` |
| `npm run check` | All of the above plus the build |

### Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `PORT` | server | Port to listen on (default `3000`) |
| `HOST` | server | Interface to bind (default `0.0.0.0`) |
| `SOCKET_ONLY` | server | `1` = run only the Socket.IO game server, without serving the Next.js app |
| `CORS_ORIGIN` | server | Comma-separated origins allowed to connect, e.g. `https://your-app.vercel.app`. Only needed when the frontend is on a different domain. |
| `NEXT_PUBLIC_SOCKET_URL` | frontend (build time) | URL of the game server, e.g. `https://acey-server.onrender.com`. Leave unset when both run on the same server. |

## Deployment

> **Important:** the game server keeps a long-lived WebSocket connection and stores rooms **in memory**. It must run as a **single, always-on Node process**. Serverless platforms (Vercel functions, Netlify functions, Lambda) can't host it. Run one instance only: rooms aren't shared between instances, and restarting the server clears all tables.

### Option A — Everything on one Node host (recommended, simplest)

Works on **Render**, **Railway**, **Fly.io**, a VPS, or anything that runs `node`.

- **Build command:** `npm ci && npm run build`
- **Start command:** `npm start`
- **Health check path:** `/healthz`

**Render:** New → Web Service → connect the repo → set the commands above → choose an instance type. Note that free instances sleep when idle, which clears rooms. Render supports WebSockets out of the box.

**Railway:** New Project → Deploy from GitHub → it detects Node. Set the build and start commands, then under *Networking* click *Generate Domain*.

**Fly.io / Docker:** a `Dockerfile` is included:

```bash
fly launch            # accept the Dockerfile, internal port 3000
fly scale count 1     # keep a single instance (in-memory rooms)
fly deploy
```

Or run it anywhere with Docker:

```bash
docker build -t acey-deucey .
docker run -p 3000:3000 acey-deucey
```

### Option B — Frontend on Vercel + game server elsewhere

1. **Deploy the game server** (Render/Railway/Fly) from this same repo:
   - Build: `npm ci`  ·  Start: `npm run start:socket`
   - Env: `CORS_ORIGIN=https://<your-vercel-domain>` (add your custom domain too, comma-separated)
   - Note its public URL, e.g. `https://acey-server.onrender.com`.
2. **Deploy the frontend to Vercel:** import the repo (Vercel detects Next.js) and add the environment variable
   `NEXT_PUBLIC_SOCKET_URL=https://acey-server.onrender.com`, then deploy.
   It must be set **before** building because it's embedded at build time. Redeploy if you change it.
3. Share your Vercel URL with friends. Room links look like `https://<your-app>.vercel.app/room/ABCDE`.

## Testing

```bash
npm test
```

86 tests cover:

- **Rules:** between / outside / post evaluation, Ace-low, pair over/under calls, consecutive cards can never win, payouts, penalty multipliers.
- **Wager validation:** pot cap, double-loss cap, lowered minimum, rejection of fractional, negative, NaN, string and out-of-range wagers. A sweep checks that no allowed wager can ever exceed the pot or the balance.
- **Deck:** 52 unique cards, draws always come from the full deck (with replacement), rank distribution is uniform.
- **Skip or Pot mode:** the bet is always the full pot (min/max ignored), rebuys for exactly what's owed after losses and antes (none when landing exactly on zero), top-ups pausing the game and defaulting to 0 on timeout, bought-in chips lowering the final score, skips move no chips and deal no card, timeouts skip, skipping is rejected in Classic, and full bot games conserve chips.
- **Engine:** antes, turn rotation, round limits, pot refill, leaving mid-turn, host transfer, fixed infinite-deck odds, repeated cards, and randomized full-game simulations (2–10 bot players) asserting chips are conserved on every hand.
- **Rooms:** codes, join/reconnect with tokens, practice privacy, bot turns, turn-timer auto-wager, disconnect grace period, pause when nobody's connected, and idle room cleanup.

## Notes and limits

- Virtual chips only. There is no real money, payment or account system.
- Rooms with nobody connected for 30 minutes are deleted automatically.
- Seats are tied to the browser (`localStorage`). Opening the same seat in a second tab moves the seat to that tab.
- Chips left in the pot when the game ends are not paid out. The winner is the player with the most chips.

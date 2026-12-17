"use client";

import type { PublicPlayer, PublicRoomState } from "@/shared/types";
import { AnimatedNumber, Badge, signed } from "./ui";

const AVATAR_COLORS = [
  "from-amber-300 to-amber-600",
  "from-emerald-300 to-emerald-600",
  "from-sky-300 to-sky-600",
  "from-rose-300 to-rose-600",
  "from-violet-300 to-violet-600",
  "from-teal-300 to-teal-600",
  "from-orange-300 to-orange-600",
  "from-fuchsia-300 to-fuchsia-600",
  "from-lime-300 to-lime-600",
  "from-indigo-300 to-indigo-600",
];

function colorFor(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function Avatar({ player, size = 40 }: { player: Pick<PublicPlayer, "id" | "name" | "isBot">; size?: number }) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${colorFor(player.id)} font-bold text-black/80 shadow-inner`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {player.isBot ? "🤖" : player.name.charAt(0).toUpperCase()}
    </div>
  );
}

function SeatCard({ player, active, isMe }: { player: PublicPlayer; active: boolean; isMe: boolean }) {
  const out = player.status !== "active";
  return (
    <div
      className={`relative flex min-w-[148px] items-center gap-2.5 rounded-2xl px-3 py-2 transition-all duration-300 ${
        active ? "active-glow bg-felt-700/70" : "bg-ink-800/80 ring-1 ring-white/5"
      } ${out ? "opacity-50" : ""}`}
    >
      <div className="relative">
        <Avatar player={player} />
        <span
          className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-ink-900 ${
            player.connected ? "bg-emerald-400" : "bg-zinc-500"
          }`}
          title={player.connected ? "Online" : "Offline"}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-white">{player.name}</span>
          {isMe && <span className="text-[10px] font-bold text-gold-300">YOU</span>}
        </div>
        <div className="flex items-center gap-1 text-[13px] text-gold-200">
          <AnimatedNumber value={player.balance} />
          <span className="text-[10px] text-gold-200/60">chips</span>
        </div>
        <div className="mt-0.5 flex flex-wrap gap-1">
          {player.isHost && <Badge tone="gold">Host</Badge>}
          {player.status === "busted" && <Badge tone="lose">Out</Badge>}
          {player.stats.buyIns > 0 && <Badge tone="post">Buy-in ×{player.stats.buyIns}</Badge>}
          {player.status === "left" && <Badge tone="muted">Left</Badge>}
          {!player.connected && !player.isBot && player.status !== "left" && <Badge tone="muted">Offline</Badge>}
          {player.lastOutcome && player.status === "active" && (
            player.lastOutcome === "pass" ? (
              <Badge tone="muted">Skip</Badge>
            ) : (
              <Badge tone={player.lastOutcome === "win" ? "win" : player.lastOutcome === "match" ? "post" : "lose"}>
                {player.lastOutcome === "win" ? "W" : player.lastOutcome === "match" ? "Post" : "L"} {signed(player.lastDelta)}
              </Badge>
            )
          )}
        </div>
      </div>
    </div>
  );
}

export function PlayersBar({ state, meId }: { state: PublicRoomState; meId: string | null }) {
  const players = state.players.filter((p) => p.status !== "left" || state.phase !== "lobby");
  return (
    <div className="scrollbar-thin -mx-4 flex gap-2.5 overflow-x-auto px-4 py-2 sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0">
      {players.map((p) => (
        <SeatCard key={p.id} player={p} active={state.turn?.playerId === p.id} isMe={p.id === meId} />
      ))}
    </div>
  );
}

"use client";

import { useState } from "react";
import { request } from "@/lib/socket";
import { playerScore } from "@/shared/rules";
import type { PublicRoomState } from "@/shared/types";
import { Avatar } from "./PlayersBar";
import { formatChips, signed } from "./ui";

export function GameOver({
  state,
  meId,
  onLeave,
}: {
  state: PublicRoomState;
  meId: string | null;
  onLeave: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const isHost = state.hostId === meId;
  const ranked = state.standings
    .map((id) => state.players.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p);
  const start = state.settings.startingBalance;
  const anyBuyIns = ranked.some((p) => p.stats.buyIns > 0);

  if (hidden) {
    return (
      <button
        onClick={() => setHidden(false)}
        className="btn-gold fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 rounded-full px-5 py-3 text-sm font-bold shadow-xl"
      >
        Show results
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="panel animate-fade-up w-full max-w-md rounded-3xl p-6 ring-1 ring-gold-400/30">
        <div className="text-center">
          <div className="text-5xl">🏆</div>
          <h2 className="font-display gold-text mt-2 text-3xl font-bold">Game Over</h2>
          {ranked[0] && (
            <p className="mt-1 text-white/70">
              {ranked[0].id === meId ? "You win" : `${ranked[0].name} wins`}{" "}
              {anyBuyIns ? `with a score of ${formatChips(playerScore(ranked[0], state.settings))}` : `with ${formatChips(ranked[0].balance)} chips`}
            </p>
          )}
        </div>
        <ol className="mt-5 space-y-2">
          {ranked.map((p, i) => {
            const net = playerScore(p, state.settings) - start;
            return (
              <li
                key={p.id}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 ${i === 0 ? "bg-gold-400/10 ring-1 ring-gold-400/40" : "bg-white/[0.03]"}`}
              >
                <span className="font-display w-5 text-center text-gold-200">{i + 1}</span>
                <Avatar player={p} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-white">
                    {p.name} {p.id === meId && <span className="text-xs text-gold-300">(you)</span>}
                  </div>
                  <div className="text-[11px] text-white/45">
                    {p.stats.wins}W · {p.stats.losses}L · {p.stats.matches} posts
                    {p.stats.passes > 0 && ` · ${p.stats.passes} skips`}
                    {p.stats.buyIns > 0 && (
                      <span className="text-amber-300">
                        {" "}
                        · {p.stats.buyIns} buy-in{p.stats.buyIns > 1 ? "s" : ""} (−{formatChips(p.stats.buyIns * start)})
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-semibold text-gold-100 tabular-nums">{formatChips(p.balance)}</div>
                  <div className={`text-[11px] tabular-nums ${net >= 0 ? "text-emerald-300" : "text-red-300"}`}>{signed(net)}</div>
                </div>
              </li>
            );
          })}
        </ol>
        {state.pot > 0 && <p className="mt-3 text-center text-xs text-white/45">{formatChips(state.pot)} chips were left in the pot.</p>}
        {error && <p className="mt-3 text-center text-sm text-red-300">{error}</p>}
        <div className="mt-5 grid gap-2">
          {isHost ? (
            <button
              onClick={async () => {
                const res = await request("game:reset");
                if (!res.ok) setError(res.error);
              }}
              className="btn-gold rounded-xl py-3 font-bold tracking-wide uppercase"
            >
              {state.mode === "practice" ? "Play again" : "Back to lobby"}
            </button>
          ) : (
            <p className="text-center text-sm text-white/55">Waiting for the host to start a rematch…</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setHidden(true)} className="rounded-xl bg-white/5 py-2.5 text-sm text-white/80 ring-1 ring-white/10 hover:bg-white/10">
              View table
            </button>
            <button onClick={onLeave} className="rounded-xl bg-white/5 py-2.5 text-sm text-white/80 ring-1 ring-white/10 hover:bg-white/10">
              Leave
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

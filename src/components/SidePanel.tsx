"use client";

import { useState } from "react";
import { ledgerFor } from "@/shared/rules";
import type { PublicRoomState } from "@/shared/types";
import { PlayingCard } from "./PlayingCard";
import { Badge, formatChips, signed } from "./ui";

type Tab = "history" | "ledger" | "log";

function History({ state, meId }: { state: PublicRoomState; meId: string | null }) {
  if (state.history.length === 0) {
    return <p className="py-6 text-center text-sm text-white/45">No hands played yet.</p>;
  }
  return (
    <ul className="space-y-2">
      {state.history.map((h) => (
        <li key={h.id} className="animate-fade-up flex items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2 ring-1 ring-white/5">
          <div className="flex gap-1">
            <PlayingCard card={h.cards[0]} size="xs" />
            <PlayingCard card={h.cards[2]} size="xs" className="-translate-y-1" />
            <PlayingCard card={h.cards[1]} size="xs" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">
              {h.playerId === meId ? "You" : h.playerName}
              {h.auto && <span className="ml-1 text-[10px] text-white/40">(auto)</span>}
            </div>
            <div className="text-[11px] text-white/45">
              R{h.round} · {h.outcome === "pass" ? "skipped" : `bet ${h.wager.toLocaleString()}${h.call ? ` ${h.call === "higher" ? "▲" : "▼"}` : ""}`} · pot {h.potAfter.toLocaleString()}
              {h.buyIns > 0 && <span className="text-amber-300"> · bought in{h.buyIns > 1 ? ` ×${h.buyIns}` : ""}</span>}
            </div>
          </div>
          <div className="flex flex-col items-end gap-0.5">
            <Badge tone={h.outcome === "win" ? "win" : h.outcome === "match" ? "post" : h.outcome === "pass" ? "muted" : "lose"}>
              {h.outcome === "win" ? "Win" : h.outcome === "match" ? "Post" : h.outcome === "pass" ? "Skip" : "Lose"}
            </Badge>
            <span
              className={`text-sm font-semibold tabular-nums ${
                h.delta > 0 ? "text-emerald-300" : h.outcome === "match" ? "text-amber-300" : h.outcome === "pass" ? "text-white/40" : "text-red-300"
              }`}
            >
              {signed(h.delta)}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Ledger({ state, meId }: { state: PublicRoomState; meId: string | null }) {
  const rows = state.players
    .map((p) => ({ player: p, ...ledgerFor(p, state.settings) }))
    .sort((a, b) => b.net - a.net);
  const anyBuyIns = rows.some((r) => r.player.stats.buyIns > 0);

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[10px] tracking-wide text-white/45 uppercase">
              <th className="pb-2 text-left font-semibold">Player</th>
              <th className="pb-2 text-right font-semibold">Bought in</th>
              <th className="pb-2 text-right font-semibold">Chips</th>
              <th className="pb-2 text-right font-semibold">Net</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ player: p, boughtIn, net }) => (
              <tr
                key={p.id}
                className={`border-t border-white/5 ${p.id === meId ? "bg-gold-400/[0.06]" : ""} ${p.status === "left" ? "opacity-50" : ""}`}
              >
                <td className="max-w-[110px] py-2 pr-2">
                  <div className="truncate font-medium text-white">
                    {p.id === meId ? "You" : p.name}
                    {p.status === "left" && <span className="ml-1 text-[10px] text-white/40">(left)</span>}
                  </div>
                  <div className="text-[10px] text-white/40 tabular-nums">
                    bets {signed(p.stats.net)} · antes −{formatChips(p.stats.antes)}
                  </div>
                </td>
                <td className="py-2 text-right tabular-nums">
                  <div className="text-white/80">{formatChips(boughtIn)}</div>
                  {p.stats.buyIns > 0 && (
                    <div className="text-[10px] text-amber-300">
                      +{p.stats.buyIns} buy-in{p.stats.buyIns > 1 ? "s" : ""}
                    </div>
                  )}
                </td>
                <td className="py-2 text-right text-gold-100 tabular-nums">{formatChips(p.balance)}</td>
                <td
                  className={`py-2 pl-2 text-right font-semibold tabular-nums ${
                    net > 0 ? "text-emerald-300" : net < 0 ? "text-red-300" : "text-white/60"
                  }`}
                >
                  {signed(net)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-white/45">
        <span className="text-white/60">Bought in</span> = starting chips{anyBuyIns ? " + every buy-in" : ""}.{" "}
        <span className="text-white/60">Net</span> = chips − bought in. The {formatChips(state.pot)} chips in the pot
        aren&apos;t anyone&apos;s yet, so nets don&apos;t add up to zero until it&apos;s won.
      </p>
    </div>
  );
}

function Log({ state }: { state: PublicRoomState }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {[...state.events].reverse().map((e) => (
        <li key={e.id} className="flex gap-2 text-white/75">
          <span className="shrink-0 text-[11px] text-white/35 tabular-nums">
            {new Date(e.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
          <span>{e.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function SidePanel({ state, meId }: { state: PublicRoomState; meId: string | null }) {
  const [tab, setTab] = useState<Tab>("history");
  const tabs: { id: Tab; label: string }[] = [
    { id: "history", label: "History" },
    { id: "ledger", label: "Ledger" },
    { id: "log", label: "Table log" },
  ];
  return (
    <div className="panel flex h-full min-h-0 flex-col rounded-2xl">
      <div className="flex gap-1 border-b border-white/5 p-1.5" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold tracking-wide uppercase transition ${
              tab === t.id ? "bg-gold-400/15 text-gold-100" : "text-white/50 hover:text-white/80"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="scrollbar-thin max-h-[420px] min-h-[200px] flex-1 overflow-y-auto p-3 lg:max-h-none">
        {tab === "history" && <History state={state} meId={meId} />}
        {tab === "ledger" && <Ledger state={state} meId={meId} />}
        {tab === "log" && <Log state={state} />}
      </div>
    </div>
  );
}

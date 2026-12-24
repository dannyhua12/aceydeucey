"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "@/lib/socket";
import { EMOTES, type EmoteId } from "@/shared/emotes";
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

function SeatCard({
  player,
  active,
  isMe,
  onPick,
}: {
  player: PublicPlayer;
  active: boolean;
  isMe: boolean;
  /** Set when this seat can be targeted with an emote. */
  onPick?: (el: HTMLElement) => void;
}) {
  const out = player.status !== "active";
  const Tag = onPick ? "button" : "div";
  return (
    <Tag
      data-seat={player.id}
      {...(onPick ? { type: "button" as const, onClick: (e: React.MouseEvent<HTMLElement>) => onPick(e.currentTarget), title: `Throw an emote at ${player.name}` } : {})}
      className={`relative flex min-w-[148px] items-center gap-2.5 rounded-2xl px-3 py-2 text-left transition-all duration-300 ${
        active ? "active-glow bg-felt-700/70" : "bg-ink-800/80 ring-1 ring-white/5"
      } ${out ? "opacity-50" : ""} ${onPick ? "cursor-pointer hover:bg-ink-700/80 hover:ring-gold-400/30" : ""}`}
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
    </Tag>
  );
}

const PICKER_WIDTH = 216;

function EmotePicker({ target, rect, onClose }: { target: PublicPlayer; rect: DOMRect; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (ref.current?.contains(t)) return;
      // Clicking the same seat again is handled by its own toggle.
      if (t?.closest(`[data-seat]`)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  const left = Math.min(window.innerWidth - PICKER_WIDTH - 8, Math.max(8, rect.left + rect.width / 2 - PICKER_WIDTH / 2));
  const top = rect.bottom + 8;

  const send = async (emote: EmoteId) => {
    const res = await request("game:emote", { to: target.id, emote });
    if (res.ok) onClose();
    else setError(res.error);
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Throw an emote at ${target.name}`}
      className="panel animate-fade-up fixed z-[65] rounded-2xl p-3 ring-1 ring-gold-400/30"
      style={{ left, top, width: PICKER_WIDTH }}
    >
      <div className="mb-2 truncate text-center text-[11px] tracking-wide text-gold-200/80 uppercase">
        Throw at {target.name}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {EMOTES.map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => void send(e.id)}
            title={e.label}
            aria-label={e.label}
            className="flex h-14 items-center justify-center rounded-xl bg-white/5 text-3xl transition hover:scale-110 hover:bg-white/10 active:scale-95"
          >
            {e.emoji}
          </button>
        ))}
      </div>
      {error && <div className="mt-2 text-center text-xs text-red-300">{error}</div>}
    </div>
  );
}

export function PlayersBar({ state, meId }: { state: PublicRoomState; meId: string | null }) {
  const players = state.players.filter((p) => p.status !== "left" || state.phase !== "lobby");
  const [picker, setPicker] = useState<{ id: string; rect: DOMRect } | null>(null);
  const close = useCallback(() => setPicker(null), []);
  const target = picker ? players.find((p) => p.id === picker.id && p.status !== "left") : undefined;
  return (
    <div className="scrollbar-thin -mx-4 flex gap-2.5 overflow-x-auto px-4 py-2 sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0">
      {players.map((p) => {
        const canTarget = !!meId && p.id !== meId && p.status !== "left";
        return (
          <SeatCard
            key={p.id}
            player={p}
            active={state.turn?.playerId === p.id}
            isMe={p.id === meId}
            onPick={
              canTarget
                ? (el) => setPicker((cur) => (cur?.id === p.id ? null : { id: p.id, rect: el.getBoundingClientRect() }))
                : undefined
            }
          />
        );
      })}
      {picker && target && <EmotePicker key={target.id} target={target} rect={picker.rect} onClose={close} />}
    </div>
  );
}

"use client";

import { rankLabel } from "@/shared/cards";
import { spreadOf } from "@/shared/rules";
import type { PairCall, PublicRoomState, TurnResult } from "@/shared/types";
import { PlayingCard } from "./PlayingCard";
import { AnimatedNumber, Chip, signed } from "./ui";

function ResultBanner({
  outcome,
  delta,
  wager,
  name,
  buyIns,
  stack,
  call,
}: {
  outcome: TurnResult;
  delta: number;
  wager: number;
  name: string;
  buyIns: number;
  stack: number;
  call: PairCall | null;
}) {
  if (outcome === "pass") {
    return (
      <div
        className="animate-pop pointer-events-none absolute top-1/2 left-1/2 z-20 rounded-2xl bg-gradient-to-b from-zinc-900/90 to-ink-950/90 px-6 py-3 text-center shadow-2xl ring-2 ring-white/25 backdrop-blur"
        role="status"
      >
        <div className="font-display text-2xl font-bold text-white/90 sm:text-3xl">Skipped</div>
        <div className="mt-0.5 text-sm text-white/70">{name} sat this one out · no chips moved</div>
      </div>
    );
  }
  const config = {
    win: { title: "In Between!", tone: "text-emerald-300", ring: "ring-emerald-400/50", bg: "from-emerald-950/90 to-ink-950/90" },
    lose: { title: "Outside", tone: "text-red-300", ring: "ring-red-400/50", bg: "from-red-950/90 to-ink-950/90" },
    match: { title: "Hit the Post!", tone: "text-amber-300", ring: "ring-amber-400/60", bg: "from-amber-950/90 to-ink-950/90" },
  }[outcome];
  if (call && outcome === "win") config.title = call === "higher" ? "Higher!" : "Lower!";
  if (call && outcome === "lose") config.title = "Wrong Call";
  return (
    <div
      className={`animate-pop pointer-events-none absolute top-1/2 left-1/2 z-20 rounded-2xl bg-gradient-to-b ${config.bg} px-6 py-3 text-center shadow-2xl ring-2 ${config.ring} backdrop-blur`}
      style={{ animationDelay: "650ms" }}
      role="status"
    >
      <div className={`font-display text-2xl font-bold sm:text-3xl ${config.tone}`}>{config.title}</div>
      <div className="mt-0.5 text-sm text-white/80">
        {name} wagered {wager.toLocaleString()} · <span className={`font-semibold ${config.tone}`}>{signed(delta)}</span>
      </div>
      {buyIns > 0 && (
        <div className="mt-1 text-xs font-semibold text-amber-200">
          Bought back in{buyIns > 1 ? ` ×${buyIns}` : ""} (+{(buyIns * stack).toLocaleString()} chips)
        </div>
      )}
    </div>
  );
}

export function TableCenter({ state, meId }: { state: PublicRoomState; meId: string | null }) {
  const { turn, pot, round, settings } = state;
  const player = turn ? state.players.find((p) => p.id === turn.playerId) : null;
  const isMe = turn?.playerId === meId;
  const spread = turn ? spreadOf(turn.cards[0], turn.cards[1]) : null;
  const gap = spread ? Math.max(0, spread.high - spread.low - 1) : 0;
  const revealed = turn?.phase === "reveal";
  const postHit = (i: 0 | 1) => (revealed && turn?.outcome === "match" && turn.third?.rank === turn.cards[i].rank ? "match" : null);

  return (
    <div className="felt relative mx-auto w-full overflow-hidden rounded-[44px] px-3 pt-4 pb-5 sm:rounded-[999px] sm:px-10 sm:pt-6 sm:pb-8">
      {/* top row: round + pot + deck */}
      <div className="relative z-10 mx-auto flex max-w-[620px] items-start justify-between gap-2 sm:px-6">
        <div className="min-w-[72px] text-left">
          <div className="text-[10px] tracking-[0.2em] text-gold-200/60 uppercase">Round</div>
          <div className="font-display text-xl text-gold-100">
            {round}
            <span className="text-sm text-gold-200/50">{settings.rounds > 0 ? ` / ${settings.rounds}` : " / ∞"}</span>
          </div>
        </div>

        <div className="flex flex-col items-center">
          <div className="text-[10px] tracking-[0.3em] text-gold-200/70 uppercase">Pot</div>
          <div className="flex items-center gap-2 rounded-full bg-black/35 px-4 py-1.5 ring-1 ring-gold-400/40">
            <Chip className="h-6 w-6" />
            <AnimatedNumber value={pot} className="font-display text-2xl font-bold text-gold-100 sm:text-3xl" />
          </div>
        </div>

        <div className="flex min-w-[72px] flex-col items-end">
          <div className="relative h-[46px] w-[33px]">
            {[2, 1, 0].map((i) => (
              <div key={i} className="absolute" style={{ top: -i * 2, left: i * 1.5 }}>
                <PlayingCard card={null} faceDown size="xs" className="!w-[33px]" />
              </div>
            ))}
          </div>
          <div className="mt-1 text-[10px] text-gold-200/70" title="Infinite deck: every card comes from a full 52-card deck">∞ deck</div>
        </div>
      </div>

      {/* cards */}
      <div className="relative mt-3 flex min-h-[150px] items-center justify-center gap-[3vw] sm:mt-4 sm:min-h-[230px] sm:gap-6">
        {turn ? (
          <>
            <PlayingCard key={`${turn.id}-a`} card={turn.cards[0]} deal delayMs={0} highlight={postHit(0)} />
            <PlayingCard
              key={`${turn.id}-c`}
              card={turn.third}
              faceDown={!revealed}
              deal={false}
              size="lg"
              className="animate-fade-up -translate-y-2 sm:-translate-y-4"
              highlight={revealed && turn.outcome !== "pass" ? turn.outcome : null}
            />
            <PlayingCard key={`${turn.id}-b`} card={turn.cards[1]} deal delayMs={180} highlight={postHit(1)} />
            {revealed && turn.outcome && player && turn.wager !== null && (
              <ResultBanner
                outcome={turn.outcome}
                delta={turn.delta}
                wager={turn.wager}
                name={isMe ? "You" : player.name}
                buyIns={turn.buyIns}
                stack={settings.startingBalance}
                call={turn.call}
              />
            )}
          </>
        ) : (
          <div className="flex items-center gap-[3vw] opacity-40 sm:gap-6">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="rounded-xl border-2 border-dashed border-gold-200/30"
                style={{ width: "clamp(76px, 20vw, 140px)", aspectRatio: "5/7" }}
              />
            ))}
          </div>
        )}
      </div>

      {/* status line */}
      <div className="relative z-10 mt-3 text-center text-sm sm:mt-4">
        {turn && player ? (
          <p className="text-white/85">
            <span className="font-semibold text-gold-200">{isMe ? "Your" : `${player.name}'s`}</span> turn ·{" "}
            {spread && spread.low === spread.high
              ? turn.call
                ? `a pair of ${rankLabel(turn.cards[0].rank)}s — called ${turn.call === "higher" ? "▲ higher" : "▼ lower"}`
                : `a pair of ${rankLabel(turn.cards[0].rank)}s — over or under?`
              : gap === 0
                ? "consecutive cards — no cards between"
                : `${gap} rank${gap === 1 ? "" : "s"} between ${rankLabel(spread!.low)} and ${rankLabel(spread!.high)}`}
          </p>
        ) : state.phase === "playing" ? (
          <p className="text-white/60">Shuffling up…</p>
        ) : null}
      </div>
    </div>
  );
}

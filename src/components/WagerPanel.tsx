"use client";

import { useState } from "react";
import { request } from "@/lib/socket";
import { clampWager, expectedValuePerChip } from "@/shared/rules";
import type { PublicRoomState } from "@/shared/types";
import { formatChips, useCountdown } from "./ui";

function pct(n: number) {
  return `${Math.round(n * 100)}%`;
}

function OddsBar({ win, lose, match }: { win: number; lose: number; match: number }) {
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-white/10">
        <div className="bg-emerald-400" style={{ width: pct(win) }} />
        <div className="bg-red-400/80" style={{ width: pct(lose) }} />
        <div className="bg-amber-400" style={{ width: pct(match) }} />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-white/70">
        <span>
          <span className="text-emerald-300">●</span> Win {pct(win)}
        </span>
        <span>
          <span className="text-red-300">●</span> Outside {pct(lose)}
        </span>
        <span>
          <span className="text-amber-300">●</span> Post {pct(match)}
        </span>
      </div>
    </div>
  );
}

export function TurnTimer({ seconds, total }: { seconds: number; total: number }) {
  const frac = total > 0 ? Math.min(1, seconds / total) : 1;
  const urgent = seconds <= 10;
  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center" aria-label={`${seconds} seconds left`}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="3" />
        <circle
          cx="18"
          cy="18"
          r="15.5"
          fill="none"
          stroke={urgent ? "#f87171" : "#e8c872"}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${frac * 97.4} 97.4`}
          style={{ transition: "stroke-dasharray .25s linear" }}
        />
      </svg>
      <span className={`text-sm font-bold tabular-nums ${urgent ? "text-red-300" : "text-gold-100"}`}>{seconds}</span>
    </div>
  );
}

export function WagerPanel({
  state,
  meId,
  clockOffset,
}: {
  state: PublicRoomState;
  meId: string | null;
  clockOffset: number;
}) {
  const turn = state.turn;
  const myTurn = !!turn && turn.playerId === meId && turn.phase === "wagering";
  const limits = turn?.limits ?? { min: 0, max: 0, canPlay: false };
  const turnId = turn?.id ?? -1;
  // Input state is tagged with the turn it belongs to, so each new turn starts at the minimum.
  const [input, setInput] = useState<{ turnId: number; text: string; error: string | null } | null>(null);
  const current = input?.turnId === turnId ? input : null;
  const text = current?.text ?? String(limits.min);
  const error = current?.error ?? null;
  const amount = clampWager(Number(text) || limits.min, limits);
  const setText = (t: string) => setInput({ turnId, text: t, error: null });
  const setError = (e: string | null) => setInput({ turnId, text, error: e });
  const [busy, setBusy] = useState(false);
  const seconds = useCountdown(turn?.phase === "wagering" ? turn.deadline : null, clockOffset);

  const active = turn ? state.players.find((p) => p.id === turn.playerId) : null;
  const skipOrPot = state.settings.mode === "skip-or-pot";

  if (!turn || !myTurn) {
    return (
      <div className="panel flex min-h-[92px] items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="text-sm text-white/70">
          {state.phase !== "playing"
            ? "Waiting for the game to start…"
            : !turn
              ? "Dealing…"
              : turn.phase === "reveal"
                ? turn.outcome === "pass"
                  ? `${active?.name ?? "Player"} skipped.`
                  : "Revealing the card…"
                : active
                  ? (
                      <>
                        Waiting for <span className="font-semibold text-gold-200">{active.name}</span>{" "}
                        {skipOrPot ? "to skip or bet the pot" : "to wager"}
                        {active.isBot ? "…" : !active.connected ? ` (offline — auto-${skipOrPot ? "skip" : "wager"} soon)` : "…"}
                      </>
                    )
                  : "Waiting…"}
        </div>
        {seconds !== null && turn?.phase === "wagering" && <TurnTimer seconds={seconds} total={state.settings.turnTimeSec || 20} />}
      </div>
    );
  }

  const set = (n: number) => {
    const v = clampWager(n, limits);
    setText(String(v));
  };

  const halfPot = clampWager(Math.floor(state.pot / 2), limits);
  const fill = limits.max > limits.min ? ((amount - limits.min) / (limits.max - limits.min)) * 100 : 100;
  const ev = expectedValuePerChip(turn.odds, state.settings.matchPenalty);
  const parsed = Number(text);
  const textValid = text !== "" && Number.isInteger(parsed) && parsed >= limits.min && parsed <= limits.max;

  const submit = async () => {
    if (!textValid) {
      setError(`Enter a whole number between ${limits.min} and ${limits.max}.`);
      return;
    }
    setBusy(true);
    const res = await request("game:wager", { amount: parsed, turnId: turn.id });
    setBusy(false);
    if (!res.ok) setError(res.error);
  };

  if (skipOrPot) {
    const potBet = limits.max;
    const myBalance = state.players.find((p) => p.id === meId)?.balance ?? 0;
    const worstLoss = potBet * state.settings.matchPenalty;
    const mayBuyIn = worstLoss >= myBalance;
    const act = async (kind: "skip" | "pot") => {
      setBusy(true);
      const res =
        kind === "skip"
          ? await request("game:pass", { turnId: turn.id })
          : await request("game:wager", { amount: potBet, turnId: turn.id });
      setBusy(false);
      if (!res.ok) setError(res.error);
    };
    return (
      <div className="panel animate-fade-up rounded-2xl p-4 ring-1 ring-gold-400/30">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <div className="font-display text-lg text-gold-100">Skip or Pot?</div>
            <div className="text-xs text-white/55">
              Bet the whole pot or skip this hand · a post costs {state.settings.matchPenalty}× your bet
            </div>
          </div>
          {seconds !== null && <TurnTimer seconds={seconds} total={state.settings.turnTimeSec} />}
        </div>

        <OddsBar {...turn.odds} />
        <p className={`mt-1 text-[11px] ${ev > 0 ? "text-emerald-300/80" : "text-white/45"}`}>
          Expected value: {ev >= 0 ? "+" : ""}
          {ev.toFixed(2)} chips per chip bet{ev <= 0 ? " — skipping is probably wise." : ""}
        </p>

        {mayBuyIn && (
          <p className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-xs leading-snug text-amber-200 ring-1 ring-amber-400/30">
            Heads up: you have {formatChips(myBalance)} chips. If you bet the pot and lose (up to {formatChips(worstLoss)} on a
            post), you&apos;ll automatically buy back in for {formatChips(state.settings.startingBalance)} chips — and buy-ins
            count against your final score.
          </p>
        )}

        {error && <p className="mt-2 text-sm text-red-300">{error}</p>}

        <div className="mt-4 grid grid-cols-[1fr_1.6fr] gap-2">
          <button
            type="button"
            onClick={() => void act("skip")}
            disabled={busy}
            className="rounded-xl bg-white/5 py-3 text-base font-bold tracking-wide text-white/85 uppercase ring-1 ring-white/15 transition hover:bg-white/10 disabled:opacity-50"
          >
            Skip
          </button>
          <button
            type="button"
            onClick={() => void act("pot")}
            disabled={busy}
            className="btn-gold rounded-xl py-3 text-base font-bold tracking-wide uppercase"
          >
            {busy ? "Dealing…" : `Pot! Bet ${formatChips(potBet)}`}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel animate-fade-up rounded-2xl p-4 ring-1 ring-gold-400/30">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <div className="font-display text-lg text-gold-100">Place your wager</div>
          <div className="text-xs text-white/55">
            Range {formatChips(limits.min)}–{formatChips(limits.max)} · a post costs {state.settings.matchPenalty}× your wager
          </div>
        </div>
        {seconds !== null && <TurnTimer seconds={seconds} total={state.settings.turnTimeSec} />}
      </div>

      <OddsBar {...turn.odds} />
      <p className={`mt-1 text-[11px] ${ev > 0 ? "text-emerald-300/80" : "text-white/45"}`}>
        Expected value: {ev >= 0 ? "+" : ""}
        {ev.toFixed(2)} chips per chip wagered{ev <= 0 ? " — consider the minimum." : ""}
      </p>

      <div className="mt-4 flex items-center gap-3">
        <input
          type="range"
          className="wager-range flex-1"
          min={limits.min}
          max={limits.max}
          step={1}
          value={amount}
          disabled={limits.min === limits.max}
          onChange={(e) => set(Number(e.target.value))}
          style={{ ["--fill" as string]: `${fill}%` }}
          aria-label="Wager amount"
        />
        <input
          type="number"
          inputMode="numeric"
          className="w-24 rounded-xl bg-black/40 px-3 py-2 text-right text-lg font-semibold text-gold-100 tabular-nums ring-1 ring-gold-400/30 outline-none focus:ring-2 focus:ring-gold-300"
          min={limits.min}
          max={limits.max}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onBlur={() => {
            if (!textValid) set(Number(text) || limits.min);
          }}
          onKeyDown={(e) => e.key === "Enter" && void submit()}
          aria-label="Wager amount (chips)"
        />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          { label: "Min", value: limits.min },
          { label: "½ Pot", value: halfPot },
          { label: "Max", value: limits.max },
        ].map((b) => (
          <button
            key={b.label}
            type="button"
            onClick={() => set(b.value)}
            className={`rounded-xl px-2 py-2 text-sm font-semibold ring-1 transition ${
              amount === b.value ? "bg-gold-400/20 text-gold-100 ring-gold-300/70" : "bg-white/5 text-white/80 ring-white/10 hover:bg-white/10"
            }`}
          >
            {b.label}
            <span className="ml-1 text-xs text-white/50 tabular-nums">{formatChips(b.value)}</span>
          </button>
        ))}
      </div>

      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}

      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy || !textValid}
        className="btn-gold mt-3 w-full rounded-xl py-3 text-base font-bold tracking-wide uppercase"
      >
        {busy ? "Dealing…" : `Wager ${textValid ? formatChips(parsed) : "—"} & Deal`}
      </button>
    </div>
  );
}

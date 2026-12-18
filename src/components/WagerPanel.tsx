"use client";

import { useState } from "react";
import { request } from "@/lib/socket";
import { rankLabel } from "@/shared/cards";
import { clampWager, postPenalty } from "@/shared/rules";
import type { Odds, PairCall, PublicRoomState } from "@/shared/types";
import { formatChips, useCountdown } from "./ui";

/** Over/under picker shown when the two posts are a pair. */
function PairCallPicker({
  rank,
  pairOdds,
  call,
  onChange,
}: {
  rank: string;
  pairOdds: Record<PairCall, Odds>;
  call: PairCall | null;
  onChange: (c: PairCall) => void;
}) {
  return (
    <div className="mb-3">
      <p className="mb-2 text-xs text-white/70">
        A pair of {rank}s! Call it: will the next card be <span className="text-gold-200">higher</span> or{" "}
        <span className="text-gold-200">lower</span>? Another {rank} hits the post.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {(["higher", "lower"] as const).map((c) => {
          // Only rules out impossible calls (Aces can't go lower, Kings can't go higher); no odds are shown.
          const impossible = pairOdds[c].win === 0;
          return (
            <button
              key={c}
              type="button"
              onClick={() => onChange(c)}
              disabled={impossible}
              aria-pressed={call === c}
              className={`rounded-xl px-2 py-2.5 text-sm font-bold tracking-wide uppercase ring-1 transition disabled:cursor-not-allowed disabled:opacity-35 ${
                call === c ? "bg-gold-400/25 text-gold-100 ring-gold-300/80" : "bg-white/5 text-white/85 ring-white/15 hover:bg-white/10"
              }`}
            >
              {c === "higher" ? "▲ Higher" : "▼ Lower"}
            </button>
          );
        })}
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

/** Shown after an automatic rebuy: the player chooses how many extra chips to buy (0 is fine). */
function TopUpPanel({
  state,
  owed,
  clockOffset,
}: {
  state: PublicRoomState;
  owed: number;
  clockOffset: number;
}) {
  const stack = state.settings.startingBalance;
  const [text, setText] = useState(String(stack));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seconds = useCountdown(state.topUpDeadline, clockOffset);
  const parsed = Number(text);
  const valid = text !== "" && Number.isInteger(parsed) && parsed >= 0;

  const send = async (amount: number) => {
    setBusy(true);
    const res = await request("game:topUp", { amount });
    setBusy(false);
    if (!res.ok) setError(res.error);
  };

  return (
    <div className="panel animate-fade-up rounded-2xl p-4 ring-1 ring-amber-400/40">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <div className="font-display text-lg text-amber-200">You bought back in</div>
          <div className="text-xs text-white/55">
            {formatChips(owed)} chips covered what you owed, so you&apos;re at 0. Top up with more chips? Everything bought in
            counts against your score.
          </div>
        </div>
        {seconds !== null && <TurnTimer seconds={seconds} total={state.settings.turnTimeSec || 20} />}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          className="w-28 rounded-xl bg-black/40 px-3 py-2 text-right text-lg font-semibold text-gold-100 tabular-nums ring-1 ring-gold-400/30 outline-none focus:ring-2 focus:ring-gold-300"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && valid && void send(parsed)}
          aria-label="Top-up amount (chips)"
        />
        {[stack / 2, stack, stack * 2].map((v) => Math.max(1, Math.floor(v))).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setText(String(v))}
            className={`flex-1 rounded-xl px-2 py-2 text-sm font-semibold tabular-nums ring-1 transition ${
              parsed === v ? "bg-gold-400/20 text-gold-100 ring-gold-300/70" : "bg-white/5 text-white/80 ring-white/10 hover:bg-white/10"
            }`}
          >
            {formatChips(v)}
          </button>
        ))}
      </div>

      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}

      <div className="mt-3 grid grid-cols-[1fr_1.6fr] gap-2">
        <button
          type="button"
          onClick={() => void send(0)}
          disabled={busy}
          className="rounded-xl bg-white/5 py-3 text-sm font-bold tracking-wide text-white/85 uppercase ring-1 ring-white/15 transition hover:bg-white/10 disabled:opacity-50"
        >
          No top-up
        </button>
        <button
          type="button"
          onClick={() => void send(parsed)}
          disabled={busy || !valid}
          className="btn-gold rounded-xl py-3 text-sm font-bold tracking-wide uppercase"
        >
          {busy ? "Buying…" : `Top up ${valid ? formatChips(parsed) : "—"}`}
        </button>
      </div>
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
  const isPairTurn = !!turn?.pairOdds;
  const penalty = postPenalty(state.settings, isPairTurn);
  const penaltyNote = `a post costs ${penalty}× your ${state.settings.mode === "skip-or-pot" ? "bet" : "wager"}${isPairTurn ? " (pair)" : ""}`;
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
  // Higher/lower call on a pair, tagged with its turn like the wager input.
  const [pick, setPick] = useState<{ turnId: number; call: PairCall } | null>(null);
  const call = pick?.turnId === turnId ? pick.call : null;
  const seconds = useCountdown(turn?.phase === "wagering" ? turn.deadline : null, clockOffset);

  const active = turn ? state.players.find((p) => p.id === turn.playerId) : null;
  const skipOrPot = state.settings.mode === "skip-or-pot";

  const myTopUp = state.topUps.find((t) => t.playerId === meId);
  if (state.phase === "playing" && myTopUp) {
    return <TopUpPanel key={`${myTopUp.playerId}:${myTopUp.owed}`} state={state} owed={myTopUp.owed} clockOffset={clockOffset} />;
  }
  if (state.phase === "playing" && state.topUps.length > 0) {
    const names = state.topUps.map((t) => state.players.find((p) => p.id === t.playerId)?.name ?? "a player");
    return (
      <div className="panel flex min-h-[92px] items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="text-sm text-white/70">
          <span className="font-semibold text-amber-200">{names.join(", ")}</span> bought back in — waiting for them to choose a
          top-up…
        </div>
      </div>
    );
  }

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
  const pairOdds = turn.pairOdds;
  const needsCall = !!pairOdds && !call;
  const parsed = Number(text);
  const textValid = text !== "" && Number.isInteger(parsed) && parsed >= limits.min && parsed <= limits.max;
  const picker = pairOdds && (
    <PairCallPicker
      rank={rankLabel(turn.cards[0].rank)}
      pairOdds={pairOdds}
      call={call}
      onChange={(c) => {
        setPick({ turnId, call: c });
        setError(null);
      }}
    />
  );
  const callPayload = pairOdds && call ? { call } : {};

  const submit = async () => {
    if (needsCall) {
      setError("Call higher or lower first.");
      return;
    }
    if (!textValid) {
      setError(`Enter a whole number between ${limits.min} and ${limits.max}.`);
      return;
    }
    setBusy(true);
    const res = await request("game:wager", { amount: parsed, turnId: turn.id, ...callPayload });
    setBusy(false);
    if (!res.ok) setError(res.error);
  };

  if (skipOrPot) {
    const potBet = limits.max;
    const myBalance = state.players.find((p) => p.id === meId)?.balance ?? 0;
    const worstLoss = potBet * penalty;
    const mayBuyIn = worstLoss > myBalance;
    const act = async (kind: "skip" | "pot") => {
      setBusy(true);
      const res =
        kind === "skip"
          ? await request("game:pass", { turnId: turn.id })
          : await request("game:wager", { amount: potBet, turnId: turn.id, ...callPayload });
      setBusy(false);
      if (!res.ok) setError(res.error);
    };
    return (
      <div className="panel animate-fade-up rounded-2xl p-4 ring-1 ring-gold-400/30">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <div className="font-display text-lg text-gold-100">Skip or Pot?</div>
            <div className="text-xs text-white/55">
              Bet the whole pot or skip this hand · {penaltyNote}
            </div>
          </div>
          {seconds !== null && <TurnTimer seconds={seconds} total={state.settings.turnTimeSec} />}
        </div>

        {picker}

        {mayBuyIn && (
          <p className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-xs leading-snug text-amber-200 ring-1 ring-amber-400/30">
            Heads up: you have {formatChips(myBalance)} chips. If you bet the pot and lose (up to {formatChips(worstLoss)} on a
            post), you&apos;ll automatically buy back in for what you owe and can then top up — and everything bought in counts
            against your final score.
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
            disabled={busy || needsCall}
            className="btn-gold rounded-xl py-3 text-base font-bold tracking-wide uppercase"
          >
            {busy ? "Dealing…" : needsCall ? "Call higher or lower" : `Pot! Bet ${formatChips(potBet)}`}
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
            Range {formatChips(limits.min)}–{formatChips(limits.max)} · {penaltyNote}
          </div>
        </div>
        {seconds !== null && <TurnTimer seconds={seconds} total={state.settings.turnTimeSec} />}
      </div>

      {picker}

      <div className="flex items-center gap-3">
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
          { label: "Pot", value: limits.max },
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
        disabled={busy || !textValid || needsCall}
        className="btn-gold mt-3 w-full rounded-xl py-3 text-base font-bold tracking-wide uppercase"
      >
        {busy ? "Dealing…" : needsCall ? "Call higher or lower" : `Wager ${textValid ? formatChips(parsed) : "—"} & Deal`}
      </button>
    </div>
  );
}

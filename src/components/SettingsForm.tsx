"use client";

import { settingsSchema } from "@/shared/schemas";
import type { GameMode, GameSettings } from "@/shared/types";

type NumericKey = Exclude<keyof GameSettings, "mode">;

const NUMBER_FIELDS: { key: NumericKey; label: string; hint: string; classicOnly?: boolean }[] = [
  { key: "startingBalance", label: "Starting chips", hint: "Each player's opening stack" },
  { key: "ante", label: "Ante per round", hint: "Paid into the pot each round" },
  { key: "minWager", label: "Minimum wager", hint: "Lowered automatically if a player can't cover it", classicOnly: true },
  { key: "maxWager", label: "Maximum wager", hint: "Also capped by the pot and the post penalty", classicOnly: true },
  { key: "matchPenalty", label: "Post penalty ×", hint: "Multiplier lost when the card matches a post" },
  { key: "pairPenalty", label: "Pair post penalty ×", hint: "Multiplier lost when the posts are a pair and the card matches" },
  { key: "turnTimeSec", label: "Turn timer (sec)", hint: "0 = off · min wager (Classic) or a skip (Skip or Pot) on timeout" },
];

export const GAME_MODES: { id: GameMode; name: string; blurb: string }[] = [
  {
    id: "classic",
    name: "Classic",
    blurb: "Wager every hand — any amount between the table minimum and maximum. No skipping.",
  },
  {
    id: "skip-or-pot",
    name: "Skip or Pot",
    blurb: "Each turn, either skip (no chips move) or bet the entire pot — nothing less. Can't cover a loss? You auto buy back in (it counts against you).",
  },
];

export function gameModeName(mode: GameMode): string {
  return GAME_MODES.find((m) => m.id === mode)?.name ?? mode;
}

export function validateSettings(s: GameSettings): string | null {
  const res = settingsSchema.safeParse(s);
  return res.success ? null : (res.error.issues[0]?.message ?? "Invalid settings.");
}

export function GameModePicker({
  value,
  onChange,
  readOnly = false,
}: {
  value: GameMode;
  onChange: (m: GameMode) => void;
  readOnly?: boolean;
}) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[11px] font-semibold tracking-wide text-white/60 uppercase">Game mode</div>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Game mode">
        {GAME_MODES.map((m) => {
          const selected = value === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={readOnly && !selected}
              onClick={() => !readOnly && onChange(m.id)}
              className={`rounded-xl px-3.5 py-3 text-left ring-1 transition ${
                selected
                  ? "bg-gold-400/15 ring-gold-300/60"
                  : "bg-black/25 ring-white/10 hover:bg-white/5 disabled:opacity-40 disabled:hover:bg-black/25"
              } ${readOnly ? "cursor-default" : ""}`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-full ring-2 ${
                    selected ? "ring-gold-300" : "ring-white/30"
                  }`}
                >
                  {selected && <span className="h-2 w-2 rounded-full bg-gold-300" />}
                </span>
                <span className={`font-semibold ${selected ? "text-gold-100" : "text-white/85"}`}>{m.name}</span>
              </div>
              <p className="mt-1 pl-6 text-xs leading-snug text-white/55">{m.blurb}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SettingsForm({
  value,
  onChange,
  readOnly = false,
  hideMode = false,
}: {
  value: GameSettings;
  onChange?: (next: GameSettings) => void;
  readOnly?: boolean;
  /** Set when the page shows its own GameModePicker. */
  hideMode?: boolean;
}) {
  const error = validateSettings(value);
  const update = <K extends keyof GameSettings>(key: K, v: GameSettings[K]) => onChange?.({ ...value, [key]: v });
  const fields = NUMBER_FIELDS.filter((f) => !f.classicOnly || value.mode === "classic");

  return (
    <div>
      {!hideMode && <GameModePicker value={value.mode} onChange={(m) => update("mode", m)} readOnly={readOnly} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {fields.map((f) => (
          <label key={f.key} className="flex flex-col gap-1" title={f.hint}>
            <span className="text-[11px] font-semibold tracking-wide text-white/60 uppercase">{f.label}</span>
            <input
              type="number"
              inputMode="numeric"
              disabled={readOnly}
              value={Number.isNaN(value[f.key]) ? "" : value[f.key]}
              onChange={(e) => update(f.key, e.target.value === "" ? Number.NaN : Math.floor(Number(e.target.value)))}
              className="rounded-lg bg-black/40 px-3 py-2 text-sm text-white tabular-nums ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-gold-300 disabled:opacity-70"
            />
          </label>
        ))}
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-3">
          <span className="text-[11px] font-semibold tracking-wide text-white/60 uppercase">Deck</span>
          <p className="rounded-lg bg-black/20 px-3 py-2 text-xs leading-snug text-white/60 ring-1 ring-white/5">
            Infinite deck — every card is drawn from a full 52-card deck, so card counting is impossible.
          </p>
        </div>
      </div>
      {error && !readOnly && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}

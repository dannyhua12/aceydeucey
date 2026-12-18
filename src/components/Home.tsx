"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useClientValue } from "@/hooks/useClientValue";
import { loadName, saveName, saveSession } from "@/lib/session";
import { getSocket, request } from "@/lib/socket";
import { makeCard } from "@/shared/cards";
import { DEFAULT_SETTINGS } from "@/shared/schemas";
import type { GameSettings } from "@/shared/types";
import { PlayingCard } from "./PlayingCard";
import { GameModePicker, SettingsForm, validateSettings } from "./SettingsForm";

type Mode = "host" | "join" | "practice";

const HERO_CARDS = [makeCard(4, "H"), makeCard(9, "S"), makeCard(12, "D")];

function Rules() {
  const items = [
    ["Two posts", "Two cards are dealt face up. Ace is always low (1), Jack 11, Queen 12, King 13."],
    ["Wager", "You must bet every turn — up to the whole pot. Go negative and you automatically buy back in for what you owe, then choose how much to top up."],
    ["In between", "Third card strictly between the posts? You win your wager from the pot."],
    ["Outside", "Lower or higher than both posts — your wager goes into the pot."],
    ["Hit the post", "Matches either post's rank — you pay 2× your wager into the pot (3× if the posts are a pair). Adjustable per table."],
  ];
  return (
    <section className="mx-auto mt-14 max-w-5xl px-4 pb-16">
      <h2 className="font-display text-center text-2xl text-gold-100">How to play</h2>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {items.map(([title, text], i) => (
          <div key={title} className="panel rounded-2xl p-4">
            <div className="font-display text-sm text-gold-300">0{i + 1}</div>
            <div className="mt-1 font-semibold text-white">{title}</div>
            <p className="mt-1 text-sm leading-relaxed text-white/60">{text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Home() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("host");
  const storedName = useClientValue(loadName, "");
  const [typedName, setName] = useState<string | null>(null);
  const name = typedName ?? storedName;
  const [code, setCode] = useState("");
  const [bots, setBots] = useState(3);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSocket(); // warm up the connection
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) return setError("Please enter a display name.");
    saveName(trimmed);

    if (mode === "join") {
      const c = code.trim().toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(c)) return setError("Enter a valid room code.");
      router.push(`/room/${c}`);
      return;
    }
    const problem = validateSettings(settings);
    if (problem) {
      setShowSettings(true);
      return setError(problem);
    }
    setBusy(true);
    const res = await request("room:create", {
      name: trimmed,
      mode: mode === "practice" ? "practice" : "multiplayer",
      bots: mode === "practice" ? bots : undefined,
      settings,
    });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    saveSession(res.data);
    router.push(`/room/${res.data.code}`);
  };

  const tabs: { id: Mode; label: string }[] = [
    { id: "host", label: "Host a table" },
    { id: "join", label: "Join a table" },
    { id: "practice", label: "Practice vs bots" },
  ];

  return (
    <main className="min-h-dvh">
      <section className="mx-auto flex max-w-5xl flex-col items-center px-4 pt-10 text-center sm:pt-16">
        <div className="text-[11px] tracking-[0.4em] text-gold-200/70 uppercase">In-Between · Multiplayer</div>
        <h1 className="font-display gold-text mt-2 text-5xl font-extrabold sm:text-7xl">Acey Deucey</h1>
        <p className="mt-3 max-w-lg text-white/65">
          Will the next card land in between? Gather 2–10 friends at a private table, share a link, and play for virtual chips.
        </p>

        <div className="relative mt-8 flex h-[150px] items-end justify-center sm:h-[190px]" aria-hidden>
          {HERO_CARDS.map((c, i) => (
            <div
              key={c.id}
              className="mx-[-14px]"
              style={{ transform: `rotate(${(i - 1) * 12}deg) translateY(${i === 1 ? -14 : 0}px)` }}
            >
              <PlayingCard card={c} size="md" deal delayMs={i * 150} className="sm:!w-[110px]" />
            </div>
          ))}
        </div>
      </section>

      <form onSubmit={submit} className="panel mx-auto mt-8 w-[calc(100%-2rem)] max-w-xl rounded-3xl p-5 sm:p-6">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/30 p-1" role="tablist">
          {tabs.map((t) => (
            <button
              type="button"
              key={t.id}
              role="tab"
              aria-selected={mode === t.id}
              onClick={() => {
                setMode(t.id);
                setError(null);
              }}
              className={`rounded-lg px-2 py-2 text-xs font-semibold transition sm:text-sm ${
                mode === t.id ? "bg-gold-400/20 text-gold-100 ring-1 ring-gold-300/40" : "text-white/55 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="mt-5 block">
          <span className="text-xs font-semibold tracking-wide text-white/60 uppercase">Display name</span>
          <input
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Lucky Lucy"
            className="mt-1 w-full rounded-xl bg-black/40 px-4 py-3 text-white ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-gold-300"
          />
        </label>

        {mode === "join" && (
          <label className="mt-4 block">
            <span className="text-xs font-semibold tracking-wide text-white/60 uppercase">Room code</span>
            <input
              value={code}
              maxLength={8}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABCDE"
              className="mt-1 w-full rounded-xl bg-black/40 px-4 py-3 font-mono text-lg tracking-[0.3em] text-gold-100 uppercase ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-gold-300"
            />
          </label>
        )}

        {mode === "practice" && (
          <label className="mt-4 block">
            <span className="text-xs font-semibold tracking-wide text-white/60 uppercase">Bot opponents: {bots}</span>
            <input
              type="range"
              min={1}
              max={9}
              value={bots}
              onChange={(e) => setBots(Number(e.target.value))}
              className="wager-range mt-3 w-full"
              style={{ ["--fill" as string]: `${((bots - 1) / 8) * 100}%` }}
            />
          </label>
        )}

        {mode !== "join" && (
          <div className="mt-4">
            <GameModePicker value={settings.mode} onChange={(m) => setSettings({ ...settings, mode: m })} />
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className="flex w-full items-center justify-between rounded-xl bg-white/[0.03] px-4 py-2.5 text-sm text-white/75 ring-1 ring-white/10 hover:bg-white/5"
              aria-expanded={showSettings}
            >
              <span>Customize rules</span>
              <span className="text-xs text-white/45">
                {settings.startingBalance} chips · ante {settings.ante} {showSettings ? "▴" : "▾"}
              </span>
            </button>
            {showSettings && (
              <div className="animate-fade-up mt-3">
                <SettingsForm value={settings} onChange={setSettings} hideMode />
              </div>
            )}
          </div>
        )}

        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}

        <button disabled={busy} className="btn-gold mt-5 w-full rounded-xl py-3.5 text-base font-bold tracking-wider uppercase">
          {busy ? "Shuffling…" : mode === "host" ? "Create table" : mode === "join" ? "Join table" : "Start practice"}
        </button>
      </form>

      <Rules />
    </main>
  );
}

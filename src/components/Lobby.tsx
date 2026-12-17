"use client";

import { useState } from "react";
import { useClientValue } from "@/hooks/useClientValue";
import { request } from "@/lib/socket";
import { LIMITS } from "@/shared/schemas";
import type { GameSettings, PublicRoomState } from "@/shared/types";
import { Avatar } from "./PlayersBar";
import { SettingsForm, validateSettings } from "./SettingsForm";
import { Badge } from "./ui";

export function ShareBox({ code }: { code: string }) {
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const origin = useClientValue(() => window.location.origin, "");
  const link = origin ? `${origin}/room/${code}` : `/room/${code}`;

  const copy = async (what: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(what === "link" ? link : code);
      setCopied(what);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="panel rounded-2xl p-5 text-center">
      <div className="text-[11px] tracking-[0.3em] text-gold-200/70 uppercase">Room code</div>
      <button onClick={() => void copy("code")} className="font-display gold-text mt-1 text-5xl font-bold tracking-[0.18em]" title="Copy code">
        {code}
      </button>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-black/40 p-1.5 pl-3 ring-1 ring-white/10">
        <span className="min-w-0 flex-1 truncate text-left text-sm text-white/70">{link}</span>
        <button onClick={() => void copy("link")} className="btn-gold shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold">
          {copied === "link" ? "Copied!" : "Copy link"}
        </button>
      </div>
      <p className="mt-2 text-xs text-white/45">{copied === "code" ? "Code copied!" : "Send the link to friends — no account needed."}</p>
    </div>
  );
}

export function Lobby({ state, meId }: { state: PublicRoomState; meId: string | null }) {
  const isHost = state.hostId === meId;
  // null = not editing → the form mirrors the server's settings.
  const [edit, setEdit] = useState<GameSettings | null>(null);
  const draft = edit ?? state.settings;
  const dirty = edit !== null;
  const setDraft = (s: GameSettings) => setEdit(s);
  const setDirty = (d: boolean) => {
    if (!d) setEdit(null);
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seated = state.players.filter((p) => p.status !== "left");

  const act = async (fn: () => ReturnType<typeof request>) => {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) setError(res.error);
    return res.ok;
  };

  const saveSettings = async () => {
    const problem = validateSettings(draft);
    if (problem) return setError(problem);
    if (await act(() => request("room:updateSettings", draft))) setDirty(false);
  };

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 lg:grid-cols-[1fr_1.3fr]">
      <div className="flex flex-col gap-4">
        <ShareBox code={state.code} />
        <div className="panel rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg text-gold-100">
              Players <span className="text-sm text-white/50">{seated.length}/{LIMITS.maxPlayers}</span>
            </h2>
            {isHost && (
              <button
                disabled={busy || seated.length >= LIMITS.maxPlayers}
                onClick={() => void act(() => request("room:addBot"))}
                className="rounded-lg bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 ring-1 ring-white/10 hover:bg-white/10 disabled:opacity-40"
              >
                + Add bot
              </button>
            )}
          </div>
          <ul className="space-y-2">
            {seated.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2 ring-1 ring-white/5">
                <Avatar player={p} size={34} />
                <span className="flex-1 truncate font-medium text-white">
                  {p.name} {p.id === meId && <span className="text-xs text-gold-300">(you)</span>}
                </span>
                {p.isHost && <Badge tone="gold">Host</Badge>}
                {p.isBot && <Badge>Bot</Badge>}
                {!p.isBot && !p.connected && <Badge tone="muted">Offline</Badge>}
                {isHost && p.id !== meId && (
                  <button
                    onClick={() => void act(() => request("room:removePlayer", { playerId: p.id }))}
                    className="rounded-md px-2 py-1 text-xs text-white/40 hover:bg-red-500/10 hover:text-red-300"
                    aria-label={`Remove ${p.name}`}
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
          {seated.length < LIMITS.minPlayers && (
            <p className="mt-3 text-sm text-white/50">Waiting for at least one more player{isHost ? " — or add a bot." : "…"}</p>
          )}
        </div>
      </div>

      <div className="panel flex flex-col rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg text-gold-100">Table settings</h2>
          {!isHost && <span className="text-xs text-white/45">Only the host can change these</span>}
        </div>
        <SettingsForm
          value={draft}
          readOnly={!isHost}
          onChange={(s) => {
            setDraft(s);
            setDirty(true);
          }}
        />
        {isHost && dirty && (
          <div className="mt-3 flex gap-2">
            <button onClick={() => void saveSettings()} disabled={busy} className="btn-gold rounded-lg px-4 py-2 text-sm font-semibold">
              Save settings
            </button>
            <button
              onClick={() => {
                setDraft(state.settings);
                setDirty(false);
              }}
              className="rounded-lg px-4 py-2 text-sm text-white/60 hover:text-white"
            >
              Discard
            </button>
          </div>
        )}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
        <div className="mt-auto pt-5">
          {isHost ? (
            <button
              disabled={busy || dirty || seated.length < LIMITS.minPlayers}
              onClick={() => void act(() => request("game:start"))}
              className="btn-gold w-full rounded-xl py-3.5 text-base font-bold tracking-wider uppercase"
            >
              {dirty ? "Save settings to start" : "Start game"}
            </button>
          ) : (
            <p className="rounded-xl bg-black/30 py-3 text-center text-sm text-white/60">Waiting for the host to start the game…</p>
          )}
        </div>
      </div>
    </div>
  );
}

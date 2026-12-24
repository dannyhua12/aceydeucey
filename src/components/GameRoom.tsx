"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useClientValue } from "@/hooks/useClientValue";
import { useRoom } from "@/hooks/useRoom";
import { loadName } from "@/lib/session";
import { isMuted, setMuted } from "@/lib/sounds";
import { request } from "@/lib/socket";
import { EmoteLayer } from "./EmoteLayer";
import { GameOver } from "./GameOver";
import { Lobby } from "./Lobby";
import { PlayersBar } from "./PlayersBar";
import { Ledger, SidePanel } from "./SidePanel";
import { TableCenter } from "./TableCenter";
import { gameModeName } from "./SettingsForm";
import { WagerPanel } from "./WagerPanel";

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2" aria-label="Acey Deucey home">
      <span className={`font-display gold-text font-bold tracking-wide ${small ? "text-xl" : "text-3xl"}`}>Acey Deucey</span>
    </Link>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 items-center justify-center p-4">{children}</div>;
}

function JoinForm({ code, onJoin, error }: { code: string; onJoin: (name: string) => Promise<void>; error: string | null }) {
  const storedName = useClientValue(loadName, "");
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? storedName;
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="panel animate-fade-up w-full max-w-sm rounded-3xl p-6 text-center"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onJoin(name);
        setBusy(false);
      }}
    >
      <div className="text-[11px] tracking-[0.3em] text-gold-200/70 uppercase">You&apos;re invited to table</div>
      <div className="font-display gold-text mt-1 text-4xl font-bold tracking-[0.18em]">{code}</div>
      <label className="mt-6 block text-left">
        <span className="text-xs font-semibold tracking-wide text-white/60 uppercase">Your display name</span>
        <input
          autoFocus
          maxLength={20}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Lucky Lucy"
          className="mt-1 w-full rounded-xl bg-black/40 px-4 py-3 text-white ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-gold-300"
        />
      </label>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
      <button disabled={busy || !name.trim()} className="btn-gold mt-4 w-full rounded-xl py-3 font-bold tracking-wide uppercase">
        {busy ? "Joining…" : "Take a seat"}
      </button>
    </form>
  );
}

export function GameRoom({ code }: { code: string }) {
  const router = useRouter();
  const { status, state, me, connected, error, clockOffset, joinWithName, leave } = useRoom(code);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const meId = me?.playerId ?? null;
  const isHost = !!state && state.hostId === meId;

  useEffect(() => {
    if (status === "left") router.push("/");
  }, [status, router]);

  useEffect(() => {
    if (!confirmLeave && !confirmEnd) return;
    const t = setTimeout(() => {
      setConfirmLeave(false);
      setConfirmEnd(false);
    }, 3500);
    return () => clearTimeout(t);
  }, [confirmLeave, confirmEnd]);

  // Ledger pop-up: press L during a game to toggle it, Esc to close.
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const storedMuted = useClientValue(isMuted, false);
  const [mutedOverride, setMutedOverride] = useState<boolean | null>(null);
  const muted = mutedOverride ?? storedMuted;
  const inGame = status === "joined" && !!state && state.phase !== "lobby";
  useEffect(() => {
    if (!inGame) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        setLedgerOpen((o) => !o);
      } else if (e.key === "Escape") {
        setLedgerOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inGame]);

  const doLeave = () => {
    if (!confirmLeave && state?.phase === "playing") {
      setConfirmLeave(true);
      return;
    }
    void leave();
  };

  let body: React.ReactNode;
  if (status === "error" || status === "kicked") {
    body = (
      <Centered>
        <div className="panel max-w-sm rounded-3xl p-6 text-center">
          <div className="text-4xl">🃏</div>
          <p className="mt-3 text-white/80">{error ?? "Something went wrong."}</p>
          <Link href="/" className="btn-gold mt-5 inline-block rounded-xl px-6 py-2.5 font-semibold">
            Back to lobby
          </Link>
        </div>
      </Centered>
    );
  } else if (status === "need-name") {
    body = (
      <Centered>
        <JoinForm code={code} onJoin={joinWithName} error={error} />
      </Centered>
    );
  } else if (status !== "joined" || !state) {
    body = (
      <Centered>
        <div className="flex flex-col items-center gap-3 text-white/60">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-gold-300/30 border-t-gold-300" />
          {connected ? "Joining table…" : "Connecting…"}
        </div>
      </Centered>
    );
  } else if (state.phase === "lobby") {
    body = (
      <div className="px-4 py-4 sm:py-8">
        <Lobby state={state} meId={meId} />
      </div>
    );
  } else {
    body = (
      <div className="mx-auto w-full max-w-7xl px-4 pt-2 pb-8">
        <PlayersBar state={state} meId={meId} />
        <EmoteLayer />
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex flex-col gap-4">
            <TableCenter state={state} meId={meId} />
            <div className="mx-auto w-full max-w-2xl">
              <WagerPanel state={state} meId={meId} clockOffset={clockOffset} />
            </div>
          </div>
          <div className="lg:h-[calc(100vh-180px)] lg:min-h-[480px]">
            <SidePanel state={state} meId={meId} />
          </div>
        </div>
        {state.phase === "finished" && <GameOver state={state} meId={meId} onLeave={() => void leave()} />}
        {ledgerOpen && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
            onClick={() => setLedgerOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Ledger"
              className="panel animate-fade-up max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-3xl p-5 ring-1 ring-gold-400/30"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-xl text-gold-100">Ledger</h2>
                <button
                  onClick={() => setLedgerOpen(false)}
                  className="rounded-lg px-2 py-1 text-xs text-white/55 ring-1 ring-white/10 hover:bg-white/5 hover:text-white"
                >
                  Close <kbd className="ml-1 font-mono text-[10px] text-white/40">L / Esc</kbd>
                </button>
              </div>
              <Ledger state={state} meId={meId} />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-gold-400/10 bg-ink-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5">
          <Logo small />
          <span className="hidden rounded-md bg-white/5 px-2 py-0.5 font-mono text-xs tracking-widest text-gold-200 ring-1 ring-white/10 sm:inline">
            {code}
          </span>
          {state && (
            <span className="rounded-md bg-gold-400/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-gold-200 uppercase ring-1 ring-gold-400/25">
              {gameModeName(state.settings.mode)}
            </span>
          )}
          {state?.mode === "practice" && (
            <span className="rounded-md bg-sky-400/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-sky-300 uppercase">Practice</span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <span className={`flex items-center gap-1.5 text-xs ${connected ? "text-emerald-300/80" : "text-amber-300"}`}>
              <span className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-400" : "animate-pulse bg-amber-400"}`} />
              <span className="hidden sm:inline">{connected ? "Live" : "Reconnecting…"}</span>
            </span>
            {inGame && (
              <button
                onClick={() => setLedgerOpen((o) => !o)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white/70 ring-1 ring-white/10 transition hover:bg-white/5"
                title="Show the ledger (shortcut: L)"
              >
                Ledger <kbd className="ml-0.5 hidden font-mono text-[10px] text-white/40 sm:inline">L</kbd>
              </button>
            )}
            {inGame && (
              <button
                onClick={() => {
                  setMuted(!muted);
                  setMutedOverride(!muted);
                }}
                className="rounded-lg px-2 py-1.5 text-xs ring-1 ring-white/10 transition hover:bg-white/5"
                title={muted ? "Unmute emote sounds" : "Mute emote sounds"}
                aria-label={muted ? "Unmute emote sounds" : "Mute emote sounds"}
              >
                {muted ? "🔇" : "🔊"}
              </button>
            )}
            {isHost && state?.phase === "playing" && (
              <button
                onClick={async () => {
                  if (!confirmEnd) return setConfirmEnd(true);
                  setConfirmEnd(false);
                  await request("game:end");
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 transition ${
                  confirmEnd ? "bg-red-500/20 text-red-200 ring-red-400/50" : "text-white/70 ring-white/10 hover:bg-white/5"
                }`}
              >
                {confirmEnd ? "Confirm end" : "End game"}
              </button>
            )}
            {status === "joined" && (
              <button
                onClick={doLeave}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 transition ${
                  confirmLeave ? "bg-red-500/20 text-red-200 ring-red-400/50" : "text-white/70 ring-white/10 hover:bg-white/5"
                }`}
              >
                {confirmLeave ? "Forfeit & leave?" : "Leave"}
              </button>
            )}
          </div>
        </div>
      </header>
      {body}
    </div>
  );
}

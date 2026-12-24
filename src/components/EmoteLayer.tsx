"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSocket } from "@/lib/socket";
import { playEmoteSound, primeAudio } from "@/lib/sounds";
import { emojiFor } from "@/shared/emotes";
import type { EmoteEvent } from "@/shared/types";

/** Screen-space centre of a player's seat card (see PlayersBar's data-seat), clamped to the viewport. */
function seatCenter(playerId: string): { x: number; y: number } | null {
  const el = document.querySelector<HTMLElement>(`[data-seat="${CSS.escape(playerId)}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const pad = 28;
  return {
    x: Math.min(window.innerWidth - pad, Math.max(pad, r.left + r.width / 2)),
    y: Math.min(window.innerHeight - pad, Math.max(pad, r.top + r.height / 2)),
  };
}

function Flight({ event, onDone }: { event: EmoteEvent; onDone: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    const to = seatCenter(event.to);
    if (!el || !to) {
      onDone(event.id);
      return;
    }
    const from = seatCenter(event.from) ?? { x: window.innerWidth / 2, y: window.innerHeight - 40 };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    // Arc downward (the seats sit at the top of the page), but never below the viewport.
    const room = window.innerHeight - 40 - (from.y + to.y) / 2;
    const lift = Math.max(0, Math.min(180, 70 + Math.hypot(dx, dy) * 0.3, room));
    el.style.left = `${from.x}px`;
    el.style.top = `${from.y}px`;

    // Thrown in a downward arc, spinning, swelling at the top of the arc.
    const frames: Keyframe[] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = dx * t;
      const y = dy * t + 4 * lift * t * (1 - t);
      const s = 0.9 + 0.6 * Math.sin(Math.PI * t);
      frames.push({ transform: `translate(-50%, -50%) translate(${x}px, ${y}px) rotate(${t * 360}deg) scale(${s})`, offset: t });
    }

    const running: Animation[] = [];
    const fly = el.animate(frames, { duration: reduce ? 1 : 750, easing: "cubic-bezier(0.35, 0.1, 0.45, 1)", fill: "forwards" });
    running.push(fly);
    fly.onfinish = () => {
      playEmoteSound(event.emote);
      const end = `translate(-50%, -50%) translate(${dx}px, ${dy}px)`;
      const impact = el.animate(
        [
          { transform: `${end} scale(1.5)`, opacity: 1 },
          { transform: `${end} scale(2.2)`, opacity: 1, offset: 0.5 },
          { transform: `${end} scale(2.6)`, opacity: 0 },
        ],
        { duration: reduce ? 400 : 900, easing: "ease-out", fill: "forwards" },
      );
      running.push(impact);
      impact.onfinish = () => onDone(event.id);

      const seat = document.querySelector<HTMLElement>(`[data-seat="${CSS.escape(event.to)}"]`);
      if (seat && !reduce) {
        running.push(
          seat.animate(
            [
              { transform: "translateX(0)" },
              { transform: "translateX(-6px) rotate(-2deg)" },
              { transform: "translateX(6px) rotate(2deg)" },
              { transform: "translateX(-4px) rotate(-1deg)" },
              { transform: "translateX(0)" },
            ],
            { duration: 400, easing: "ease-in-out" },
          ),
        );
      }
    };

    return () => running.forEach((a) => a.cancel());
  }, [event, onDone]);

  return (
    <div ref={ref} className="absolute text-4xl drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)] select-none" style={{ transform: "translate(-50%, -50%)" }}>
      {emojiFor(event.emote)}
    </div>
  );
}

/** Listens for emotes thrown at this table and animates each from thrower to target. */
export function EmoteLayer() {
  const [flights, setFlights] = useState<EmoteEvent[]>([]);
  const remove = useCallback((id: number) => setFlights((fs) => fs.filter((f) => f.id !== id)), []);

  useEffect(() => {
    const socket = getSocket();
    const onEmote = (e: EmoteEvent) => setFlights((fs) => [...fs.slice(-11), e]);
    socket.on("room:emote", onEmote);
    const stopPriming = primeAudio();
    return () => {
      socket.off("room:emote", onEmote);
      stopPriming();
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden>
      {flights.map((f) => (
        <Flight key={f.id} event={f} onDone={remove} />
      ))}
    </div>
  );
}

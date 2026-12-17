"use client";

import { useEffect, useRef, useState } from "react";

export function formatChips(n: number): string {
  return n.toLocaleString("en-US");
}

export function signed(n: number): string {
  if (n > 0) return `+${formatChips(n)}`;
  if (n < 0) return `−${formatChips(Math.abs(n))}`;
  return "0";
}

/** Smoothly tweens a displayed number toward its target. */
export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const displayRef = useRef(value);

  useEffect(() => {
    displayRef.current = display;
  }, [display]);

  useEffect(() => {
    fromRef.current = displayRef.current;
    const from = fromRef.current;
    if (from === value) return;
    const start = performance.now();
    const duration = 650;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={`tabular-nums ${className ?? ""}`}>{formatChips(display)}</span>;
}

/** A small casino chip glyph. */
export function Chip({ className = "", color = "gold" }: { className?: string; color?: "gold" | "red" | "green" }) {
  const fills = {
    gold: ["#f3dfa2", "#c09032"],
    red: ["#ef6b7a", "#9b1c2e"],
    green: ["#5ad1a0", "#0e5a34"],
  }[color];
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <radialGradient id={`chip-${color}`} cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor={fills[0]} />
          <stop offset="100%" stopColor={fills[1]} />
        </radialGradient>
      </defs>
      <circle cx="16" cy="16" r="15" fill={`url(#chip-${color})`} stroke="#1b1405" strokeWidth="1" />
      {Array.from({ length: 8 }, (_, i) => (
        <rect
          key={i}
          x="14.5"
          y="1.5"
          width="3"
          height="5"
          rx="1"
          fill="#fff"
          opacity=".85"
          transform={`rotate(${i * 45} 16 16)`}
        />
      ))}
      <circle cx="16" cy="16" r="9" fill="none" stroke="#fff" strokeOpacity=".6" strokeDasharray="2 2" />
    </svg>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "gold" | "win" | "lose" | "post" | "muted";
}) {
  const tones = {
    neutral: "bg-white/10 text-white/80",
    gold: "bg-gold-400/15 text-gold-200 ring-1 ring-gold-400/30",
    win: "bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/30",
    lose: "bg-red-400/15 text-red-300 ring-1 ring-red-400/30",
    post: "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/30",
    muted: "bg-white/5 text-white/45",
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${tones[tone]}`}>
      {children}
    </span>
  );
}

/** Seconds remaining until a server-side deadline. */
export function useCountdown(deadline: number | null, clockOffset: number): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [deadline]);
  if (deadline === null) return null;
  return Math.max(0, Math.ceil((deadline - (now + clockOffset)) / 1000));
}

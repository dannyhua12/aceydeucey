"use client";

import type { CSSProperties } from "react";
import { cardName, isRed, rankLabel, SUIT_SYMBOLS } from "@/shared/cards";
import type { Card } from "@/shared/types";

type Size = "xl" | "lg" | "md" | "sm" | "xs";

const WIDTHS: Record<Size, string> = {
  xl: "clamp(84px, 24vw, 168px)",
  lg: "clamp(76px, 20vw, 140px)",
  md: "72px",
  sm: "44px",
  xs: "28px",
};

/** Pip layout for number cards: [x%, y%] within the inner pip area. */
const PIPS: Record<number, [number, number][]> = {
  2: [[50, 0], [50, 100]],
  3: [[50, 0], [50, 50], [50, 100]],
  4: [[0, 0], [100, 0], [0, 100], [100, 100]],
  5: [[0, 0], [100, 0], [50, 50], [0, 100], [100, 100]],
  6: [[0, 0], [100, 0], [0, 50], [100, 50], [0, 100], [100, 100]],
  7: [[0, 0], [100, 0], [50, 25], [0, 50], [100, 50], [0, 100], [100, 100]],
  8: [[0, 0], [100, 0], [50, 25], [0, 50], [100, 50], [50, 75], [0, 100], [100, 100]],
  9: [[0, 0], [100, 0], [0, 33.3], [100, 33.3], [50, 50], [0, 66.6], [100, 66.6], [0, 100], [100, 100]],
  10: [[0, 0], [100, 0], [50, 16.6], [0, 33.3], [100, 33.3], [0, 66.6], [100, 66.6], [50, 83.3], [0, 100], [100, 100]],
};

const FACE_TITLES: Record<number, string> = { 11: "Jack", 12: "Queen", 13: "King" };
const FACE_GLYPHS: Record<number, string> = { 11: "♝", 12: "♛", 13: "♚" };

function CardFront({ card, compact }: { card: Card; compact: boolean }) {
  const red = isRed(card.suit);
  const color = red ? "#b3122e" : "#14171a";
  const suit = SUIT_SYMBOLS[card.suit];
  const label = rankLabel(card.rank);

  if (compact) {
    return (
      <div className="card-face card-front flex flex-col items-center justify-center leading-none" style={{ color }}>
        <span style={{ fontSize: "38cqw", fontWeight: 700 }}>{label}</span>
        <span style={{ fontSize: "40cqw" }}>{suit}</span>
      </div>
    );
  }

  const corner = (flip: boolean) => (
    <div
      className="absolute flex flex-col items-center leading-none font-semibold"
      style={{
        top: flip ? undefined : "5cqw",
        left: flip ? undefined : "6cqw",
        bottom: flip ? "5cqw" : undefined,
        right: flip ? "6cqw" : undefined,
        transform: flip ? "rotate(180deg)" : undefined,
        fontSize: "17cqw",
        letterSpacing: card.rank === 10 ? "-0.08em" : undefined,
      }}
    >
      <span className="font-display">{label}</span>
      <span style={{ fontSize: "14cqw", marginTop: "1cqw" }}>{suit}</span>
    </div>
  );

  let center: React.ReactNode;
  if (card.rank === 1) {
    center = (
      <div className="absolute inset-0 flex items-center justify-center" style={{ fontSize: "58cqw" }}>
        {suit}
      </div>
    );
  } else if (card.rank >= 11) {
    center = (
      <div
        className="absolute flex flex-col items-center justify-center overflow-hidden"
        style={{
          inset: "20cqw 18cqw",
          borderRadius: "4cqw",
          border: `0.9cqw solid ${red ? "rgba(179,18,46,0.55)" : "rgba(20,23,26,0.55)"}`,
          background: red
            ? "linear-gradient(160deg,#fff5f0,#f7dcd2 60%,#f3d5a0)"
            : "linear-gradient(160deg,#f6f7fb,#dbe1ec 60%,#f3d5a0)",
          boxShadow: "inset 0 0 0 1.6cqw rgba(192,144,50,0.35)",
        }}
      >
        <span style={{ fontSize: "30cqw", lineHeight: 1 }}>{FACE_GLYPHS[card.rank]}</span>
        <span className="font-display font-bold" style={{ fontSize: "26cqw", lineHeight: 1 }}>
          {label}
        </span>
        <span style={{ fontSize: "8cqw", letterSpacing: "0.2em", opacity: 0.7 }} className="uppercase">
          {FACE_TITLES[card.rank]}
        </span>
      </div>
    );
  } else {
    center = (
      <div className="absolute" style={{ inset: "19cqw 26cqw" }}>
        {PIPS[card.rank].map(([x, y], i) => (
          <span
            key={i}
            className="absolute leading-none"
            style={{
              left: `${x}%`,
              top: `${y}%`,
              fontSize: "21cqw",
              transform: `translate(-50%, -50%)${y > 50 ? " rotate(180deg)" : ""}`,
            }}
          >
            {suit}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="card-face card-front select-none" style={{ color }}>
      {corner(false)}
      {center}
      {corner(true)}
    </div>
  );
}

export interface PlayingCardProps {
  card: Card | null;
  size?: Size;
  /** Show the back. Toggling this animates a flip. */
  faceDown?: boolean;
  /** Animate the card sliding in from the deck and flipping face up. */
  deal?: boolean;
  delayMs?: number;
  className?: string;
  highlight?: "win" | "lose" | "match" | null;
}

export function PlayingCard({
  card,
  size = "lg",
  faceDown = false,
  deal = false,
  delayMs = 0,
  className = "",
  highlight = null,
}: PlayingCardProps) {
  const compact = size === "xs" || size === "sm";
  const showBack = faceDown || !card;
  const style: CSSProperties = {
    width: WIDTHS[size],
    aspectRatio: "5 / 7",
    animationDelay: deal ? `${delayMs}ms` : undefined,
  };
  const ring =
    highlight === "win"
      ? "0 0 0 3px #34d399, 0 0 28px 4px rgba(52,211,153,.55)"
      : highlight === "match"
        ? "0 0 0 3px #fbbf24, 0 0 28px 4px rgba(251,191,36,.55)"
        : highlight === "lose"
          ? "0 0 0 3px #f87171, 0 0 28px 4px rgba(248,113,113,.5)"
          : undefined;

  return (
    <div
      className={`card-3d relative shrink-0 ${deal ? "animate-deal" : ""} ${className}`}
      style={style}
      role="img"
      aria-label={card && !faceDown ? cardName(card) : "Face-down card"}
    >
      <div
        className={`card-inner ${showBack ? "is-down" : ""} ${deal && !showBack ? "animate-flip-up" : ""}`}
        style={{ animationDelay: deal ? `${delayMs + 350}ms` : undefined }}
      >
        {card ? <CardFront card={card} compact={compact} /> : <div className="card-face card-front" />}
        <div className="card-face card-back" />
      </div>
      {ring && (
        <div className="pointer-events-none absolute inset-0 transition-shadow duration-500" style={{ borderRadius: "7cqw", boxShadow: ring }} />
      )}
    </div>
  );
}

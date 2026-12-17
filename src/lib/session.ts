"use client";

import type { SessionInfo } from "@/shared/types";

const KEY = (code: string) => `acey:session:${code.toUpperCase()}`;
const NAME_KEY = "acey:name";

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function loadSession(code: string): SessionInfo | null {
  return safe(() => {
    const raw = localStorage.getItem(KEY(code));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionInfo;
    return parsed?.playerId && parsed?.token ? parsed : null;
  }, null);
}

export function saveSession(session: SessionInfo): void {
  safe(() => {
    localStorage.setItem(KEY(session.code), JSON.stringify(session));
    localStorage.setItem(NAME_KEY, session.name);
  }, undefined);
}

export function clearSession(code: string): void {
  safe(() => localStorage.removeItem(KEY(code)), undefined);
}

export function loadName(): string {
  return safe(() => localStorage.getItem(NAME_KEY) ?? "", "");
}

export function saveName(name: string): void {
  safe(() => localStorage.setItem(NAME_KEY, name), undefined);
}

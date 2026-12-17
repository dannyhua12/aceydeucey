"use client";

import { useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};

/**
 * Read a browser-only value (localStorage, window.location…) without a
 * hydration mismatch: the server snapshot is used during SSR/hydration.
 * `get` must return a primitive or a stable reference.
 */
export function useClientValue<T>(get: () => T, serverValue: T): T {
  return useSyncExternalStore(subscribeNoop, get, () => serverValue);
}

"use client";

import { useEffect, useState } from "react";

// setTimeout runs at once when asked to wait longer than this (about 24.8 days)
const MAX_WAIT_MS = 2_147_483_647;

// The time now (ms since 1970), taken once and again when `atMs` comes, so what's worked out from
// it changes right on time while the page stays open, e.g. an event's sales ending (#451).
export function useNowUntil(atMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (atMs === null || now >= atMs) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(Math.max(atMs - Date.now(), 0), MAX_WAIT_MS));
    return () => window.clearTimeout(timer);
  }, [atMs, now]);
  return now;
}

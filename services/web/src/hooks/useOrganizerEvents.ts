"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { fetchOrganizerEvents, type OrganizerEvent } from "@/lib/organizer-events";

// The signed-in organizer's events from GET /api/events/mine (#187)
export function useOrganizerEvents() {
  const [events, setEvents] = useState<OrganizerEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0); // ignore responses from requests that were replaced
  const busy = useRef(false); // a load is running: a quiet refresh then has nothing to add

  // "show": placeholders until it arrives (the first load, Try again). "quiet": refresh what's
  // shown without the placeholders, and keep the rows up if the request fails (#455).
  const load = useCallback(async (mode: "show" | "quiet") => {
    if (mode === "quiet" && busy.current) return;
    const id = ++request.current;
    const quiet = mode === "quiet";
    busy.current = true;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const next = await fetchOrganizerEvents();
      if (id !== request.current) return;
      setEvents(next);
      setError(null); // a quiet refresh that recovers from an error brings the table back
    } catch (err) {
      if (id !== request.current) return;
      // A quiet refresh that fails leaves the rows on screen as they are
      if (!quiet) setError(err instanceof Error ? err.message : "Failed to fetch your events");
    } finally {
      if (id === request.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }, []);

  const reload = useCallback(() => load("show"), [load]);
  const refresh = useCallback(() => load("quiet"), [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Sales happen while the dashboard sits in a background tab. When the tab becomes visible again,
  // read the list again quietly: no placeholders, and no error alert over rows that are already
  // there. The listener alone (no call on mount) avoids a duplicate of the first load (#455).
  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === "visible") void refresh();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [refresh]);

  return { events, loading, error, reload };
}

"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import {
  fetchEventTickets,
  TICKETS_PAGE_SIZE,
  type EventTickets,
  type TicketQuery,
  type TicketSummary,
} from "@/lib/organizer-manage";

const EMPTY_SUMMARY: TicketSummary = { total: 0, sold: 0, issued: 0, valid: 0, used: 0 };
export const TICKETS_REFRESH_MS = 15_000;

type RefetchInterval = number | false | ((data: EventTickets | undefined) => number | false | undefined);

// The event's tickets, owners and check-in state (#190). The listener writes resales and check-ins
// to the API, so this refreshes on its own while the page is open. Callers can shorten the interval
// after issuing free tickets until the listener saves the new rows. A new filter or page keeps the
// rows on screen until its answer arrives, so they can shuffle into the new ones (#443).
export function useEventTickets(eventId: string, query: TicketQuery, refetchInterval: RefetchInterval = TICKETS_REFRESH_MS) {
  const page = query.page ?? 1;
  const limit = query.limit ?? TICKETS_PAGE_SIZE;
  const status = query.status ?? "";
  const kind = query.kind ?? "";
  const ticketTypeId = query.ticketTypeId ?? "";

  const result = useQuery({
    queryKey: ["event-tickets", eventId, page, limit, status, kind, ticketTypeId],
    queryFn: () =>
      fetchEventTickets(eventId, {
        page,
        limit,
        status: query.status,
        kind: query.kind,
        ticketTypeId: query.ticketTypeId,
      }),
    enabled: Boolean(eventId),
    refetchInterval: (q) =>
      typeof refetchInterval === "function" ? refetchInterval(q.state.data) : refetchInterval,
    placeholderData: keepPreviousData,
  });

  return {
    tickets: result.data?.tickets ?? [],
    summary: result.data?.summary ?? EMPTY_SUMMARY,
    total: result.data?.total ?? 0,
    loading: result.isPending,
    fetching: result.isFetching,
    /** The rows are the last filter's or page's, while the new one loads */
    switching: result.isPlaceholderData,
    error: result.error ? "Could not load the event's tickets. Check your connection and try again." : null,
    reload: () => result.refetch(),
  };
}

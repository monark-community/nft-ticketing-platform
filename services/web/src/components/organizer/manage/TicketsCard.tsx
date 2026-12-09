"use client";

import { ExternalLink, RefreshCw, Ticket } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { FlapText, MotionRows, RowCell } from "@/components/motion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { TICKETS_REFRESH_MS, useEventTickets } from "@/hooks/useEventTickets";
import { useScrollsSideways } from "@/hooks/useScrollsSideways";
import type { ApiTicketType } from "@/lib/event-details";
import { sortTicketTypes } from "@/lib/event-details";
import { shortAddress } from "@/lib/format";
import {
  explorerAddressUrl,
  formatTicketPrice,
  TICKETS_PAGE_SIZE,
  type ManageTicket,
} from "@/lib/organizer-manage";
import { cn } from "@/lib/utils";

// After issuing free tickets the listener needs a few seconds to save them, so the table asks
// again quickly until the issued count changes instead of waiting for the regular refresh.
const ISSUE_REFRESH_MS = 2_000;
const ISSUE_REFRESH_WINDOW_MS = 20_000;

interface Props {
  eventId: string;
  ticketTypes: ApiTicketType[];
  usdcDecimals: number;
  explorerUrl: string | null;
  refreshSignal: number;
}

// Every ticket of the event with its current owner and check-in state (#190). Resales and
// check-ins are written by the listener, so the table refreshes on its own every 15 seconds.
export function TicketsCard({ eventId, ticketTypes, usdcDecimals, explorerUrl, refreshSignal }: Props) {
  const [setTableBox, tableScrolls] = useScrollsSideways<HTMLDivElement>();
  const [status, setStatus] = useState<"" | "VALID" | "USED">("");
  const [kind, setKind] = useState<"" | "sale" | "issued">("");
  const [typeId, setTypeId] = useState("");
  const [page, setPage] = useState(1);

  const issuedBefore = useRef<number | null>(null);
  const fastRefreshUntil = useRef(0);
  const latestIssued = useRef(0);
  const latestReload = useRef<() => Promise<unknown>>(async () => undefined);

  const tickets = useEventTickets(
    eventId,
    {
      page,
      limit: TICKETS_PAGE_SIZE,
      status: status || undefined,
      kind: kind || undefined,
      ticketTypeId: typeId || undefined,
    },
    // Poll quickly in the short window after issuing until the listener saves the new rows
    (data) => {
      if (Date.now() >= fastRefreshUntil.current) return TICKETS_REFRESH_MS;
      if (issuedBefore.current !== null && data && data.summary.issued !== issuedBefore.current) {
        return TICKETS_REFRESH_MS;
      }
      return ISSUE_REFRESH_MS;
    },
  );

  // Keep the signal effect below reading the latest query data and reload function
  useEffect(() => {
    latestIssued.current = tickets.summary.issued;
    latestReload.current = tickets.reload;
  });

  // Triggered by the free-tickets card after a successful issue
  useEffect(() => {
    if (refreshSignal === 0) return;
    issuedBefore.current = latestIssued.current;
    fastRefreshUntil.current = Date.now() + ISSUE_REFRESH_WINDOW_MS;
    void latestReload.current();
  }, [refreshSignal]);

  const types = sortTicketTypes(ticketTypes);
  const pages = Math.max(1, Math.ceil(tickets.total / TICKETS_PAGE_SIZE));
  const first = tickets.total === 0 ? 0 : (page - 1) * TICKETS_PAGE_SIZE + 1;
  const last = Math.min(page * TICKETS_PAGE_SIZE, tickets.total);
  const filtered = Boolean(status || kind || typeId);

  function changeFilter(change: () => void) {
    change();
    setPage(1);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-1">
          <CardTitle>Tickets</CardTitle>
          <CardDescription>Who owns each ticket, whether it was bought or issued, and its check-in state.</CardDescription>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => tickets.reload()}
          loading={tickets.fetching && !tickets.loading}
          aria-label="Refresh tickets"
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </CardHeader>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Summary label="Tickets" value={tickets.summary.total} />
        <Summary label="Sold" value={tickets.summary.sold} />
        <Summary label="Issued free" value={tickets.summary.issued} />
        <Summary label="Checked in" value={tickets.summary.used} />
      </dl>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <Filter label="Status">
          <Select value={status} onChange={(e) => changeFilter(() => setStatus(e.target.value as typeof status))}>
            <option value="">All statuses</option>
            <option value="VALID">Valid</option>
            <option value="USED">Checked in</option>
          </Select>
        </Filter>
        <Filter label="Source">
          <Select value={kind} onChange={(e) => changeFilter(() => setKind(e.target.value as typeof kind))}>
            <option value="">Sales and issued</option>
            <option value="sale">Bought</option>
            <option value="issued">Issued free</option>
          </Select>
        </Filter>
        <Filter label="Ticket type">
          <Select value={typeId} onChange={(e) => changeFilter(() => setTypeId(e.target.value))}>
            <option value="">All ticket types</option>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </Select>
        </Filter>
      </div>

      {tickets.loading ? (
        <p className="flex items-center gap-2 type-body-md text-secondary-foreground" role="status">
          <Spinner /> Loading tickets…
        </p>
      ) : tickets.error ? (
        <Alert
          tone="error"
          title="Couldn't load tickets"
          action={
            <Button size="sm" variant="outline" onClick={() => tickets.reload()}>
              <RefreshCw aria-hidden="true" /> Try again
            </Button>
          }
        >
          {tickets.error}
        </Alert>
      ) : tickets.summary.total === 0 ? (
        <EmptyState
          title="No tickets yet"
          text="Tickets appear here after a sale or after you issue free tickets."
        />
      ) : tickets.tickets.length === 0 ? (
        <EmptyState title="No tickets match these filters" text="Clear a filter to see the event's other tickets." stamp />
      ) : (
        <>
          {/* On a phone the table scrolls sideways: the box then takes the focus, so the arrow keys
              can scroll it (#420). Where the table fits, it's no Tab stop. */}
          <div
            ref={setTableBox}
            role="region"
            aria-label="Tickets"
            tabIndex={tableScrolls ? 0 : undefined}
            className="overflow-x-auto rounded-md border border-border outline-none focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/20"
          >
            <table
              // Dimmed only when a new filter or page takes a moment, like the admin's events table, so
              // a quick answer goes straight to the rows shuffling (#443)
              className={cn("w-full min-w-[760px] text-left transition-opacity", tickets.switching && "opacity-60 delay-250")}
              aria-busy={tickets.switching}
            >
              <caption className="sr-only">Tickets of this event</caption>
              <thead className="border-b border-border bg-background/50">
                <tr>
                  <Th>Ticket</Th>
                  <Th>Type</Th>
                  <Th>Owner</Th>
                  <Th>Status</Th>
                  <Th>Source</Th>
                  <Th align="right">Price</Th>
                  <Th>Minted</Th>
                </tr>
              </thead>
              <tbody>
                {/* A new filter or page shuffles the rows like the admin's events table; tickets that
                    arrive (just issued, just bought) open in at the top (#443) */}
                <MotionRows items={tickets.tickets} itemKey={(ticket) => String(ticket.token_id)} change="shuffle" rowClassName="border-b border-border last:border-0">
                  {(ticket) => <TicketCells ticket={ticket} usdcDecimals={usdcDecimals} explorerUrl={explorerUrl} />}
                </MotionRows>
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="type-body-sm text-muted-foreground" aria-live="polite">
              Showing {first}–{last} of {tickets.total}
              {filtered ? ` matching ${filteredLabel(status, kind, typeId, types)}` : ""}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                Previous
              </Button>
              <span className="flex items-center px-2 type-body-sm text-muted-foreground">
                Page {page} of {pages}
              </span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

// One ticket's cells. "Valid" flips to "Checked in" when the table refreshes after a check-in (#443).
function TicketCells({ ticket, usdcDecimals, explorerUrl }: { ticket: ManageTicket; usdcDecimals: number; explorerUrl: string | null }) {
  const ownerUrl = explorerAddressUrl(explorerUrl, ticket.owner_wallet);

  return (
    <>
      <Td className="type-mono-address text-foreground">#{ticket.token_id}</Td>
      <Td className="type-body-sm text-foreground">{ticket.ticket_type.name}</Td>
      <Td>
        <span className="flex items-center gap-1.5">
          <span className="font-mono type-body-sm text-foreground" title={ticket.owner_wallet}>
            {shortAddress(ticket.owner_wallet)}
          </span>
          {ownerUrl && (
            <a
              href={ownerUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
              aria-label={`View owner ${ticket.owner_wallet} on the explorer`}
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          )}
        </span>
      </Td>
      <Td>
        <Badge tone={ticket.status === "USED" ? "neutral" : "success"}>
          <FlapText text={ticket.status === "USED" ? "Checked in" : "Valid"} stagger={20} />
        </Badge>
      </Td>
      <Td>
        <Badge tone={ticket.kind === "issued" ? "highlight" : "neutral"}>
          {ticket.kind === "issued" ? "Issued free" : "Bought"}
        </Badge>
      </Td>
      <Td className="text-right">
        <p className="type-body-sm text-foreground">{formatTicketPrice(ticket.purchase_price, usdcDecimals)}</p>
        {ticket.listing_price !== null && (
          <p className="type-body-sm text-muted-foreground">Listed at {formatTicketPrice(ticket.listing_price, usdcDecimals)}</p>
        )}
      </Td>
      <Td className="type-body-sm text-secondary-foreground">
        <time dateTime={ticket.minted_at}>{formatShortDate(ticket.minted_at)}</time>
      </Td>
    </>
  );
}

// A table cell whose content can close up or open with its row (MotionRows)
function Td({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <td className={cn("px-4 py-3", className)}>
      <RowCell>{children}</RowCell>
    </td>
  );
}

// Mono like the dashboard's numbers, so a new count flips only the digits that changed (#443)
function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-border bg-background/50 px-3 py-2">
      <dt className="type-label-sm text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xl leading-8 font-semibold text-foreground">
        <FlapText text={value.toLocaleString("en-US")} stagger={30} />
      </dd>
    </div>
  );
}

function Filter({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-[160px] flex-1 flex-col gap-1.5 type-label-sm text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

// Arrives like the other empty states (#365). With no match for the filters the icon is stamped on
// instead, like the Events page's "No events found" (#366).
function EmptyState({ title, text, stamp = false }: { title: string; text: string; stamp?: boolean }) {
  return (
    <div
      className="empty-arrive flex flex-col items-center gap-2 rounded-md border border-dashed border-border px-6 py-8 text-center"
      data-arrive={stamp ? "stamp" : undefined}
    >
      <Ticket className="size-7 text-muted-foreground" aria-hidden="true" />
      <p className="type-title-md text-foreground">{title}</p>
      <p className="type-body-sm text-secondary-foreground">{text}</p>
    </div>
  );
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function filteredLabel(status: string, kind: string, typeId: string, types: ApiTicketType[]): string {
  const parts: string[] = [];
  if (status) parts.push(status === "USED" ? "checked-in tickets" : "valid tickets");
  if (kind) parts.push(kind === "issued" ? "issued free tickets" : "bought tickets");
  if (typeId) parts.push(types.find((type) => type.id === typeId)?.name ?? "the chosen type");
  return parts.join(", ");
}

function Th({ children, align = "left" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th scope="col" className={`px-4 py-3 type-label-sm text-muted-foreground ${align === "right" ? "text-right" : "text-left"}`}>
      {children}
    </th>
  );
}

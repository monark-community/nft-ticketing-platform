"use client";

import { ArrowRight, Calendar, CircleCheck, Clock, MapPin, QrCode } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, PointerEvent } from "react";

import { EventImage } from "@/components/event/EventImage";
import { Button } from "@/components/ui/button";
import { printDelay } from "@/lib/motion";
import { ROUTES } from "@/lib/nav";
import {
  formatCheckInDate,
  formatTicketDate,
  listingLabel,
  ticketCountLabel,
  typeBadgeLabel,
  typeTone,
  type TypeTone,
  type TicketGroup,
  type TicketView,
} from "@/lib/my-tickets";
import { cn } from "@/lib/utils";

// One card per event + ticket type + status, from the Figma "My Tickets / Grid" and "List" frames.
// "Sell on Marketplace" opens the Marketplace's Sell popup for the group's first ticket (#295). A
// listed ticket has its own card: it shows the price and opens the same popup to change or cancel (#393).
// Hover: a holographic foil follows the pointer over the picture and the card tilts toward it, up to
// 2.5° (#369, mouse and pen only). Switching the layout fades the cards out (`leaving`), then the
// new ones rise in one after another (`dealOrder`: 300 ms each, 80 ms apart like the print).
export function TicketGroupCard({
  group,
  view,
  onShowQr,
  leaving = false,
  dealOrder,
}: {
  group: TicketGroup;
  view: TicketView;
  onShowQr: () => void;
  leaving?: boolean;
  dealOrder?: number;
}) {
  const past = group.status !== "valid";
  const cardMotion = {
    className: cn(
      "ticket-tilt",
      leaving && "opacity-0",
      dealOrder !== undefined && "animate-[deal-in_300ms_var(--ease-arrive)_backwards]",
    ),
    style: dealOrder !== undefined ? ({ animationDelay: `${printDelay(dealOrder)}ms` } as CSSProperties) : undefined,
    onPointerMove: followPointer,
  };

  if (view === "list") {
    return (
      // Phones: a small thumbnail next to the details, the action underneath. Wider: one row as in Figma.
      <article
        className={cn(
          "grid grid-cols-[88px_minmax(0,1fr)] overflow-hidden rounded-lg border border-border bg-card shadow-[0_4px_24px_rgb(0_0_0/40%)] sm:flex sm:min-h-[140px] sm:flex-row sm:items-stretch",
          past && "opacity-70",
          cardMotion.className,
        )}
        style={cardMotion.style}
        onPointerMove={cardMotion.onPointerMove}
      >
        <div className="relative mt-4 ml-4 h-20 shrink-0 overflow-hidden rounded-sm sm:m-0 sm:my-3 sm:h-auto sm:w-52 sm:rounded-none">
          <EventImage src={group.event?.image_url ?? null} className={cn(past && "grayscale-[60%]")} />
          <div className="absolute inset-0 hidden bg-gradient-to-r from-card/60 via-transparent to-transparent sm:block" aria-hidden="true" />
          <span className="ticket-foil" aria-hidden="true" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 px-4 py-4 sm:px-5">
          <Tags group={group} withType />
          <h3 className="font-serif text-xl leading-7 font-medium tracking-[-0.5px] text-foreground">{group.title}</h3>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <When group={group} />
          </div>
        </div>

        <div className="col-span-2 flex flex-col items-stretch justify-center gap-2.5 px-4 pb-4 sm:min-w-[200px] sm:items-end sm:border-l sm:border-white/5 sm:px-6 sm:py-4">
          <Action group={group} onShowQr={onShowQr} compact />
          <SellLink group={group} />
        </div>
      </article>
    );
  }

  return (
    <article
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card shadow-[0_4px_24px_rgb(0_0_0/40%)]",
        past && "opacity-70",
        cardMotion.className,
      )}
      style={cardMotion.style}
      onPointerMove={cardMotion.onPointerMove}
    >
      <div className="relative h-48 shrink-0 overflow-hidden">
        <EventImage src={group.event?.image_url ?? null} className={cn(past && "grayscale-[60%]")} />
        <div className="absolute inset-0 bg-gradient-to-t from-card/80 via-transparent to-transparent" aria-hidden="true" />
        <span className="ticket-foil" aria-hidden="true" />
      </div>

      <div className="flex flex-1 flex-col justify-between gap-5 p-5">
        <div className="flex flex-col gap-1">
          {/* Past cards leave the type out to fit "Used · Collectible", as in Figma */}
          <Tags group={group} withType={!past} />
          <h3 className="pt-2 font-serif text-xl leading-7 font-medium text-foreground">{group.title}</h3>
          <When group={group} />
        </div>

        <div className="flex flex-col gap-2">
          <Action group={group} onShowQr={onShowQr} />
          <SellLink group={group} />
        </div>
      </div>
    </article>
  );
}

// Where the pointer is on the card, from 0 to 1 each way: the foil and the tilt follow it (globals.css)
function followPointer(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === "touch") return;
  const card = event.currentTarget;
  const box = card.getBoundingClientRect();
  card.style.setProperty("--fx", ((event.clientX - box.left) / box.width).toFixed(3));
  card.style.setProperty("--fy", ((event.clientY - box.top) / box.height).toFixed(3));
}

const TAG = "rounded-xs px-2 py-0.5 font-mono text-xs leading-4 whitespace-nowrap";
const STATUS = "shrink-0";

function StatusTags({ group }: { group: TicketGroup }) {
  if (group.status === "valid") return <span className={cn(TAG, STATUS, "bg-success-bg text-success")}>Valid</span>;
  if (group.status === "expired") return <span className={cn(TAG, STATUS, "bg-muted text-muted-foreground")}>Expired</span>;
  // Checked-in tickets stay in the wallet as collectibles: resale has no price cap after use
  return (
    <>
      <span className={cn(TAG, STATUS, "bg-muted text-muted-foreground")}>Used</span>
      <span className={cn(TAG, STATUS, "border border-primary text-primary")}>Collectible</span>
    </>
  );
}

// Status, type and "Ticket #12" on one line that never wraps: a long type name is shortened with
// "…" (full name on hover and in the QR popup), so cards in a row stay lined up.
function Tags({ group, withType }: { group: TicketGroup; withType: boolean }) {
  const type = withType ? typeBadgeLabel(group) : null;
  const count = ticketCountLabel(group);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <StatusTags group={group} />
      {type && (
        <span className={cn(TAG, "min-w-0 truncate uppercase", TYPE_TONE[typeTone(group.tickets[0].typeId)])} title={type}>
          {type}
        </span>
      )}
      <span className="ml-auto shrink-0 pl-2 font-mono text-xs leading-4 text-muted-foreground">{count}</span>
    </div>
  );
}

// Ticket type colors: white, gold, burgundy (see typeTone). Kept apart from the status colors
// (green valid, red expired/errors) and the orange used for actions.
const TYPE_TONE: Record<TypeTone, string> = {
  white: "bg-white/10 text-zinc-100 ring-1 ring-inset ring-white/20",
  gold: "bg-amber-400/12 text-amber-300 ring-1 ring-inset ring-amber-400/35",
  burgundy: "bg-[#7a1530]/45 text-[#f2b8c6] ring-1 ring-inset ring-[#9b1d3f]/70",
};

function When({ group }: { group: TicketGroup }) {
  const date = group.event ? formatTicketDate(group.event.start_date, group.status === "valid") : null;
  const location = group.event?.location;

  return (
    <>
      {date && (
        <p className="flex items-center gap-1.5 pt-1 text-xs leading-4 text-secondary-foreground">
          <Calendar className="size-3 shrink-0" aria-hidden="true" />
          {date}
        </p>
      )}
      {location && (
        <p className="flex items-center gap-1.5 text-xs leading-4 text-muted-foreground">
          <MapPin className="size-3 shrink-0" aria-hidden="true" />
          {location}
        </p>
      )}
    </>
  );
}

function Action({ group, onShowQr, compact = false }: { group: TicketGroup; onShowQr: () => void; compact?: boolean }) {
  if (group.status === "valid") {
    const count = group.tickets.length;
    return (
      <Button
        onClick={onShowQr}
        className={cn("h-10 text-sm font-semibold tracking-normal normal-case", compact ? "px-5 sm:h-9" : "w-full")}
        aria-label={count > 1 ? `Show entry QR codes for ${count} tickets to ${group.title}` : `Show entry QR for ${group.title}`}
      >
        <QrCode className="size-3.5" aria-hidden="true" />
        Show entry QR
      </Button>
    );
  }

  const text =
    group.status === "used"
      ? group.checkedInAt
        ? `Checked in on ${formatCheckInDate(group.checkedInAt)}`
        : "Checked in"
      : "This event has ended";
  const Icon = group.status === "used" ? CircleCheck : Clock;

  return (
    <p
      className={cn(
        "flex items-center justify-center gap-1.5 rounded-sm bg-background/50 py-2.5 font-mono text-xs leading-4 text-muted-foreground",
        compact ? "px-3" : "w-full",
      )}
    >
      <Icon className={cn("size-3.5 shrink-0", group.status === "used" && "text-success")} aria-hidden="true" />
      {text}
    </p>
  );
}

// Used and past tickets can be sold too: the contract lifts the price cap for collectibles. A listed
// ticket shows its price instead, and the link opens its listing to change the price or cancel it.
function SellLink({ group }: { group: TicketGroup }) {
  const tokenId = group.tickets[0].tokenId.toString();
  const price = listingLabel(group);
  const text = price ? `Listed for ${price} · Edit listing` : "Sell on Marketplace";
  return (
    <Link
      href={`${ROUTES.marketplace}?sell=${tokenId}`}
      className="group flex flex-wrap items-center justify-center gap-1.5 rounded-xs py-1 text-center font-mono text-xs leading-4 text-secondary-foreground transition-colors duration-[140ms] outline-none hover:text-primary focus-visible:text-primary focus-visible:ring-3 focus-visible:ring-ring/50"
      // Starts with the visible text, so saying it reaches it (#417)
      aria-label={`${text}: ticket #${tokenId}, ${group.title}`}
    >
      {price ? (
        <>
          <span className="text-primary">Listed for {price}</span> · Edit listing
        </>
      ) : (
        "Sell on Marketplace"
      )}
      {/* Steps forward on hover */}
      <ArrowRight
        className="size-3 transition-transform duration-[140ms] ease-[var(--ease-arrive)] group-hover:translate-x-1 group-focus-visible:translate-x-1"
        aria-hidden="true"
      />
    </Link>
  );
}

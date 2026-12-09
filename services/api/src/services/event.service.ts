import { EventStatus, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';

// An event is over once its end date has passed. Without an end date it counts as over
// 12 hours after it starts, the same rule My Tickets uses (#310), so both pages agree.
export const NO_END_DATE_GRACE_MS = 12 * 60 * 60 * 1000;

export function notEndedFilter(now: Date = new Date()) {
  return {
    OR: [
      { end_date: { gte: now } },
      { end_date: null, start_date: { gte: new Date(now.getTime() - NO_END_DATE_GRACE_MS) } },
    ],
  };
}

// Ticket sales stop at the contract's endTime, saved as sales_end_at, which defaults to the event's
// start. An event whose sales end isn't saved yet is kept: the end-of-event rule decides for it.
// "Later than now", like the contract, which sells while block.timestamp < endTime.
export function salesNotEndedFilter(now: Date = new Date()) {
  return { OR: [{ sales_end_at: { gt: now } }, { sales_end_at: null }] };
}

// LIKE treats % and _ as wildcards, and Prisma passes them through, so a search for "50%" or
// "rock_n_roll" must escape them to match those characters only
function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, '\\$&');
}

export interface EventFilters {
  q?: string; // searched in the title and the location (venue and city are one free-text field)
  category?: string;
  // Leaves out events whose ticket sales have ended, for the Events page. The scanner keeps
  // them, because doors open after sales end.
  hideSalesEnded?: boolean;
}

// Published events, upcoming and in progress by default (#283).
// includePast lists every published event, for My Tickets to show past tickets' details (#310).
// The filters apply to the list and to the total (#320).
export async function listEvents(page: number, limit: number, includePast = false, filters: EventFilters = {}) {
  const skip = (page - 1) * limit;
  const q = filters.q?.trim();
  const search = q ? escapeLike(q) : null;
  // The date rule and the search are each an OR of their own, so they go in an AND
  const and: Prisma.EventWhereInput[] = [];
  if (!includePast) and.push(notEndedFilter());
  if (filters.hideSalesEnded) and.push(salesNotEndedFilter());
  if (search) {
    and.push({
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { location: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  const where: Prisma.EventWhereInput = {
    status: EventStatus.PUBLISHED,
    ...(filters.category ? { category: filters.category } : {}),
    ...(and.length ? { AND: and } : {}),
  };
  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      skip,
      take: limit,
      orderBy: { start_date: 'asc' },
      include: { ticket_types: true },
    }),
    prisma.event.count({ where }),
  ]);
  return { events, total, page, limit };
}

export async function getEventById(id: string) {
  return prisma.event.findUnique({
    where: { id },
    include: { ticket_types: true },
  });
}

// Every event the organizer owns, whatever its status, for the organizer dashboard (#187, #250).
// Ticket types are in creation order, which is also their on-chain type order.
export async function listEventsForOrganizer(organizerWallet: string) {
  return prisma.event.findMany({
    where: { organizer_wallet: organizerWallet.toLowerCase() },
    orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    include: {
      ticket_types: {
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      },
    },
  });
}

export interface EventTicketFilters {
  page?: number;
  limit?: number;
  status?: 'VALID' | 'USED';
  kind?: 'sale' | 'issued'; // sale = paid, issued = free tickets from the organizer
  ticketTypeId?: string;
}

// The event's tickets with the owner the listener last recorded, so resales and check-ins show
// up here too (#190). Only the event's organizer may read this.
export async function listEventTickets(eventId: string, organizerWallet: string, filters: EventTicketFilters = {}) {
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) return null;
  if (event.organizer_wallet !== organizerWallet) return 'forbidden';
  if (event.status !== EventStatus.PUBLISHED) return 'not_published';

  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const where: Prisma.TicketWhereInput = {
    event_id: eventId,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.ticketTypeId ? { ticket_type_id: filters.ticketTypeId } : {}),
    ...(filters.kind === 'sale' ? { purchase_price: { not: null } } : {}),
    ...(filters.kind === 'issued' ? { purchase_price: null } : {}),
  };

  const [tickets, total, sold, used] = await Promise.all([
    prisma.ticket.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ minted_at: 'desc' }, { token_id: 'desc' }],
      include: {
        ticket_type: { select: { id: true, name: true, contract_type_id: true } },
        listing: { select: { price: true } },
      },
    }),
    prisma.ticket.count({ where }),
    prisma.ticket.count({ where: { event_id: eventId, purchase_price: { not: null } } }),
    prisma.ticket.count({ where: { event_id: eventId, status: 'USED' } }),
  ]);

  const ticketCount = await prisma.ticket.count({ where: { event_id: eventId } });

  return {
    tickets: tickets.map(({ ticket_type: ticketType, listing, ...ticket }) => ({
      token_id: ticket.token_id.toString(),
      owner_wallet: ticket.owner_wallet,
      status: ticket.status,
      used_at: ticket.used_at,
      minted_at: ticket.minted_at,
      face_value: ticket.face_value?.toString() ?? null,
      purchase_price: ticket.purchase_price?.toString() ?? null,
      listing_price: listing?.price?.toString() ?? null,
      kind: ticket.purchase_price === null ? 'issued' : 'sale',
      ticket_type: ticketType,
    })),
    summary: {
      total: ticketCount,
      sold,
      issued: ticketCount - sold,
      valid: ticketCount - used,
      used,
    },
    total,
    page,
    limit,
  };
}

export async function createEvent(
  organizerWallet: string,
  data: {
    title: string;
    description?: string;
    location?: string;
    category?: string;
    start_date: string;
    end_date?: string;
    image_url?: string;
  }
) {
  return prisma.event.create({
    data: {
      organizer_wallet: organizerWallet,
      title: data.title,
      description: data.description,
      location: data.location,
      category: data.category,
      start_date: new Date(data.start_date),
      end_date: data.end_date ? new Date(data.end_date) : undefined,
      image_url: data.image_url,
      status: EventStatus.DRAFT,
    },
  });
}

export async function updateEvent(
  id: string,
  organizerWallet: string,
  data: {
    title?: string;
    description?: string;
    location?: string;
    category?: string;
    start_date?: string;
    end_date?: string | null; // null clears it
    image_url?: string;
  }
) {
  const event = await prisma.event.findUnique({ where: { id } });
  if (!event) return null;
  if (event.organizer_wallet !== organizerWallet) return 'forbidden';
  if (event.status !== EventStatus.DRAFT) return 'frozen';

  // #211: defense in depth — only these fields may change here, even if a
  // caller passes status, organizer_wallet, contract_event_id or ipfs_hash.
  const { title, description, location, category, start_date, end_date, image_url } = data;
  return prisma.event.update({
    where: { id },
    data: {
      title,
      description,
      location,
      category,
      start_date: start_date ? new Date(start_date) : undefined,
      // null removes the end date; leaving it out keeps the current one
      end_date: end_date === null ? null : end_date ? new Date(end_date) : undefined,
      image_url,
    },
  });
}

export async function freezeEvent(
  id: string,
  organizerWallet: string,
  ipfsHash: string,
  ticketPins: Array<{ id: string; ipfsHash: string }> = [],
  imageUrl?: string
) {
  const event = await prisma.event.findUnique({
    where: { id },
    include: { ticket_types: true },
  });
  if (!event) return null;
  if (event.organizer_wallet !== organizerWallet) return 'forbidden';
  if (event.status !== EventStatus.DRAFT) return 'already_frozen';

  const ticketIds = new Set(event.ticket_types.map((t) => t.id));
  for (const pin of ticketPins) {
    if (!ticketIds.has(pin.id)) return 'invalid_ticket_type';
  }

  await prisma.$transaction([
    prisma.event.update({
      where: { id },
      // The cover image pinned at freeze is what the event page and cards show (#187)
      data: { ipfs_hash: ipfsHash, status: EventStatus.FROZEN, ...(imageUrl ? { image_url: imageUrl } : {}) },
    }),
    ...ticketPins.map((pin) =>
      prisma.ticketType.update({
        where: { id: pin.id },
        data: { ipfs_hash: pin.ipfsHash },
      })
    ),
  ]);

  return prisma.event.findUnique({
    where: { id },
    include: { ticket_types: true },
  });
}

export async function publishEvent(
  id: string,
  organizerWallet: string,
  contractEventId: bigint
) {
  const event = await prisma.event.findUnique({ where: { id } });
  if (!event) return null;
  if (event.organizer_wallet !== organizerWallet) return 'forbidden';
  if (event.status !== EventStatus.FROZEN) return 'not_frozen';

  return prisma.event.update({
    where: { id },
    data: { contract_event_id: contractEventId, status: EventStatus.PUBLISHED },
  });
}

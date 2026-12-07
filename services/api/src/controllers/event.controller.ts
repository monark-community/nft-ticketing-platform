import { Request, Response } from 'express';
import {
  listEvents,
  listEventsForOrganizer,
  getEventById,
  createEvent,
  updateEvent,
  freezeEvent,
  publishEvent,
  listEventTickets,
} from '../services/event.service';
import { pinImageToIPFS, pinMetadataToIPFS, buildEventMetadata, buildTicketMetadata } from '../services/ipfs.service';
import { syncEventFromChain, verifyEventSetupOnChain } from '../services/sync.service';
import logger from '../lib/logger';
import { validateEventInput } from '../lib/validation';
import { EVENT_CATEGORIES, isEventCategory } from '../lib/categories';
import { canViewEvent } from '../lib/event-visibility';

const SEARCH_MAX = 100;

// Optional text filter: absent or empty is fine, but a repeated parameter (?q=a&q=b) arrives as an array
function optionalString(value: unknown): { ok: boolean; value?: string } {
  if (value === undefined) return { ok: true };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  return { ok: true, value: trimmed === '' ? undefined : trimmed };
}

export async function getEvents(req: Request, res: Response): Promise<void> {
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
  // Upcoming and in-progress events only, unless ?include_past=true (#310)
  const includePast = req.query.include_past === 'true';
  // The Events page also leaves out events whose ticket sales have ended
  const hideSalesEnded = req.query.hide_sales_ended === 'true';

  // Search and category (#320)
  const q = optionalString(req.query.q);
  if (!q.ok || (q.value !== undefined && q.value.length > SEARCH_MAX)) {
    res.status(400).json({ error: `q must be a single value of ${SEARCH_MAX} characters or fewer` });
    return;
  }
  const category = optionalString(req.query.category);
  if (!category.ok || (category.value !== undefined && !isEventCategory(category.value))) {
    res.status(400).json({ error: `category must be one of: ${EVENT_CATEGORIES.join(', ')}` });
    return;
  }

  try {
    const result = await listEvents(page, limit, includePast, { q: q.value, category: category.value, hideSalesEnded });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch events' });
  }
}

export async function getEvent(req: Request, res: Response): Promise<void> {
  try {
    const event = await getEventById(req.params.id);
    if (!event || !(await canViewEvent(event, req.user))) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    res.json(event);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch event' });
  }
}

// GET /api/events/mine: the signed-in organizer's own events in every status (#187, #250).
export async function getMyEvents(req: Request, res: Response): Promise<void> {
  try {
    res.json(await listEventsForOrganizer(req.user!.wallet_address));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch your events' });
  }
}

// GET /api/events/:id/tickets: the event's sold and issued tickets with their current owner and
// check-in state, for the organizer's manage page (#190). Organizer-only, paginated and filterable.
export async function getEventTickets(req: Request, res: Response): Promise<void> {
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));

  const status = optionalString(req.query.status);
  if (!status.ok || (status.value !== undefined && status.value !== 'VALID' && status.value !== 'USED')) {
    res.status(400).json({ error: 'status must be VALID or USED' });
    return;
  }
  const kind = optionalString(req.query.kind);
  if (!kind.ok || (kind.value !== undefined && kind.value !== 'sale' && kind.value !== 'issued')) {
    res.status(400).json({ error: 'kind must be sale or issued' });
    return;
  }
  const ticketTypeId = optionalString(req.query.ticket_type_id);
  if (!ticketTypeId.ok) {
    res.status(400).json({ error: 'ticket_type_id must be a single value' });
    return;
  }

  try {
    const result = await listEventTickets(req.params.id, req.user!.wallet_address, {
      page,
      limit,
      status: status.value,
      kind: kind.value,
      ticketTypeId: ticketTypeId.value,
    });
    if (result === null) { res.status(404).json({ error: 'Event not found' }); return; }
    if (result === 'forbidden') { res.status(403).json({ error: 'Not your event' }); return; }
    if (result === 'not_published') { res.status(409).json({ error: 'Tickets appear once the event is published' }); return; }
    res.json(result);
  } catch (err) {
    logger.error('Failed to list event tickets', { error: err, eventId: req.params.id });
    res.status(500).json({ error: 'Failed to fetch event tickets' });
  }
}

export async function postEvent(req: Request, res: Response): Promise<void> {
  const { title, description, location, category, start_date, end_date, image_url } = req.body ?? {};

  if (!title || !start_date) {
    res.status(400).json({ error: 'title and start_date are required' });
    return;
  }

  const invalid = validateEventInput(req.body, { partial: false });
  if (invalid) {
    res.status(400).json({ error: invalid });
    return;
  }

  try {
    const event = await createEvent(req.user!.wallet_address, {
      title,
      description,
      location,
      category,
      start_date,
      end_date,
      image_url,
    });
    res.status(201).json(event);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create event' });
  }
}

export async function putEvent(req: Request, res: Response): Promise<void> {
  // #211: only editable metadata may be updated. status, organizer_wallet,
  // contract_event_id and ipfs_hash must never change via this endpoint.
  const { title, description, location, category, start_date, end_date, image_url } = req.body ?? {};

  const invalid = validateEventInput(req.body ?? {}, { partial: true });
  if (invalid) {
    res.status(400).json({ error: invalid });
    return;
  }

  try {
    const result = await updateEvent(req.params.id, req.user!.wallet_address, {
      title,
      description,
      location,
      category,
      start_date,
      end_date,
      image_url,
    });

    if (result === null) { res.status(404).json({ error: 'Event not found' }); return; }
    if (result === 'forbidden') { res.status(403).json({ error: 'Not your event' }); return; }
    if (result === 'frozen') { res.status(409).json({ error: 'Event is frozen and cannot be edited' }); return; }

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update event' });
  }
}

export async function postFreezeEvent(req: Request, res: Response): Promise<void> {
  const file = req.file;

  if (!file) {
    res.status(400).json({ error: 'An image file is required to freeze the event' });
    return;
  }

  try {
    // Ownership and status checks happen BEFORE any IPFS upload so failed
    // requests don't leave orphaned pins.
    const event = await getEventById(req.params.id);
    if (!event) { res.status(404).json({ error: 'Event not found' }); return; }
    if (event.organizer_wallet !== req.user!.wallet_address) {
      res.status(403).json({ error: 'Not your event' });
      return;
    }
    if (event.status !== 'DRAFT') {
      res.status(409).json({ error: 'Event is already frozen' });
      return;
    }
    if (event.ticket_types.length === 0) {
      res.status(400).json({ error: 'Add at least one ticket type before freezing the event' });
      return;
    }

    let imageCid: string;
    let metadataCid: string;
    let ticketPins: Array<{ id: string; ipfsHash: string; uri: string }>;
    try {
      imageCid = await pinImageToIPFS(file.buffer, file.originalname, file.mimetype);

      const metadata = buildEventMetadata(event, imageCid);
      metadataCid = await pinMetadataToIPFS(metadata);

      ticketPins = await Promise.all(
        event.ticket_types.map(async (tt) => {
          const ticketMetadata = buildTicketMetadata(
            { id: tt.id, name: tt.name, description: tt.description, price: tt.price.toString(), supply: tt.supply },
            event,
            imageCid
          );
          const cid = await pinMetadataToIPFS(ticketMetadata);
          return { id: tt.id, ipfsHash: cid, uri: `ipfs://${cid}` };
        })
      );
    } catch (err: any) {
      const message = err.message ?? 'Failed to pin to IPFS';
      if (
        message.includes('Unsupported file type') ||
        message.includes('maximum allowed size')
      ) {
        res.status(400).json({ error: message });
        return;
      }
      if (message.includes('PINATA_JWT is not configured')) {
        // Server misconfiguration, not a client error. The message names the
        // missing variable without exposing any secret.
        logger.error('Freeze failed: PINATA_JWT is not configured');
        res.status(500).json({ error: message });
        return;
      }
      logger.error('IPFS pinning failed during freeze', { error: err, eventId: req.params.id });
      res.status(502).json({ error: 'Failed to pin metadata to IPFS, please try again later' });
      return;
    }

    const result = await freezeEvent(
      req.params.id,
      req.user!.wallet_address,
      metadataCid,
      ticketPins.map((p) => ({ id: p.id, ipfsHash: p.ipfsHash })),
      `ipfs://${imageCid}`
    );

    if (result === null) { res.status(404).json({ error: 'Event not found' }); return; }
    if (result === 'forbidden') { res.status(403).json({ error: 'Not your event' }); return; }
    if (result === 'already_frozen') { res.status(409).json({ error: 'Event is already frozen' }); return; }
    if (result === 'invalid_ticket_type') {
      res.status(409).json({ error: 'Ticket types changed during freeze, please retry' });
      return;
    }

    res.json({ ipfs_hash: metadataCid, ipfs_uri: `ipfs://${metadataCid}`, event: result, ticket_types: ticketPins });
  } catch (err: any) {
    logger.error('Failed to freeze event', { error: err, eventId: req.params.id });
    res.status(500).json({ error: 'Failed to freeze event' });
  }
}

export async function postPublishEvent(req: Request, res: Response): Promise<void> {
  const { contract_event_id } = req.body;

  if (contract_event_id === undefined) {
    res.status(400).json({ error: 'contract_event_id is required' });
    return;
  }

  let contractEventId: bigint;
  try {
    contractEventId = BigInt(contract_event_id);
  } catch {
    res.status(400).json({ error: 'contract_event_id must be an integer' });
    return;
  }
  if (contractEventId < 0n) {
    res.status(400).json({ error: 'contract_event_id must be non-negative' });
    return;
  }

  try {
    // #251: only link a contract event ID that is configured and owned by this organizer. Check
    // before changing the API row, so a failed check leaves the event frozen and retryable.
    const event = await getEventById(req.params.id);
    if (!event) { res.status(404).json({ error: 'Event not found' }); return; }
    if (event.organizer_wallet !== req.user!.wallet_address) { res.status(403).json({ error: 'Not your event' }); return; }
    if (event.status !== 'FROZEN') { res.status(409).json({ error: 'Event must be frozen before publishing' }); return; }

    try {
      const verification = await verifyEventSetupOnChain(contractEventId, req.user!.wallet_address);
      if (verification === 'not_configured') {
        res.status(409).json({
          error: 'This event is not set up on-chain yet. Finish the on-chain setup, then publish again.',
          code: 'EVENT_NOT_CONFIGURED',
        });
        return;
      }
      if (verification === 'not_organizer') {
        res.status(403).json({
          error: 'This event ID belongs to another wallet on-chain. Connect the wallet that created it.',
          code: 'EVENT_NOT_ORGANIZER',
        });
        return;
      }
    } catch (err) {
      logger.error('Could not verify the event on-chain before publishing', { error: err, eventId: req.params.id });
      res.status(502).json({ error: 'Could not check the event on-chain. Try again in a moment.' });
      return;
    }

    const result = await publishEvent(req.params.id, req.user!.wallet_address, contractEventId);

    if (result === null) { res.status(404).json({ error: 'Event not found' }); return; }
    if (result === 'forbidden') { res.status(403).json({ error: 'Not your event' }); return; }
    if (result === 'not_frozen') { res.status(409).json({ error: 'Event must be frozen before publishing' }); return; }

    // The event was set up on-chain before the API knew its contract ID, so the listener couldn't
    // save that setup: copy it now. The event is published either way; the listener keeps it up to date.
    try {
      await syncEventFromChain(result.id);
    } catch (err) {
      logger.error('Could not copy the event\'s on-chain setup after publishing', { error: err, eventId: result.id });
    }

    res.json(await getEventById(result.id));
  } catch (err) {
    res.status(500).json({ error: 'Failed to publish event' });
  }
}

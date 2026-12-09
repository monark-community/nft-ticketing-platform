import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { User } from '@prisma/client';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { pinImageToIPFS, pinMetadataToIPFS } from '../src/services/ipfs.service';
import { resetDb, createUser, createEvent, createTicketType } from './helpers/db';
import { authCookie } from './helpers/auth';

// Pinning is covered in ipfs.test.ts; here it just needs to succeed
vi.mock('../src/services/ipfs.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/services/ipfs.service')>()),
  pinImageToIPFS: vi.fn(async () => 'bafy-image'),
  pinMetadataToIPFS: vi.fn(async () => 'bafy-metadata'),
}));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function freeze(eventId: string, cookie: string) {
  return request(app)
    .post(`/api/events/${eventId}/freeze`)
    .set('Cookie', cookie)
    .attach('image', png, { filename: 'poster.png', contentType: 'image/png' });
}

function publish(eventId: string, cookie: string, contract_event_id: number | string = 1) {
  return request(app).post(`/api/events/${eventId}/publish`).set('Cookie', cookie).send({ contract_event_id });
}

let organizer: User;
let cookie: string;

beforeEach(async () => {
  await resetDb();
  vi.clearAllMocks();
  organizer = await createUser({ role: 'ORGANIZER' });
  cookie = authCookie(organizer.wallet_address, 'ORGANIZER');
});

describe('event status rules', () => {
  it('creates new events as DRAFT, owned by the caller', async () => {
    const res = await request(app)
      .post('/api/events')
      .set('Cookie', cookie)
      .send({ title: 'Launch Party', start_date: '2030-01-01T20:00:00Z' });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.organizer_wallet).toBe(organizer.wallet_address);
  });

  it('goes DRAFT -> FROZEN -> PUBLISHED and only then shows up publicly', async () => {
    const event = await createEvent(organizer.wallet_address);
    await createTicketType(event.id);

    let list = await request(app).get('/api/events');
    expect(list.body.events).toHaveLength(0);

    const frozen = await freeze(event.id, cookie);
    expect(frozen.status).toBe(200);
    expect(frozen.body.event.status).toBe('FROZEN');
    expect(frozen.body.ipfs_hash).toBe('bafy-metadata');

    const published = await publish(event.id, cookie, 42);
    expect(published.status).toBe(200);
    expect(published.body.status).toBe('PUBLISHED');
    expect(published.body.contract_event_id).toBe('42');

    list = await request(app).get('/api/events');
    expect(list.body.events.map((e: { id: string }) => e.id)).toEqual([event.id]);
  });

  it('only lists PUBLISHED events', async () => {
    await createEvent(organizer.wallet_address, { status: 'DRAFT' });
    await createEvent(organizer.wallet_address, { status: 'FROZEN' });
    const published = await createEvent(organizer.wallet_address, { status: 'PUBLISHED', contract_event_id: 7n });

    const res = await request(app).get('/api/events');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.events[0].id).toBe(published.id);
  });

  describe('upcoming filter', () => {
    const HOUR = 60 * 60 * 1000;
    const ago = (h: number) => new Date(Date.now() - h * HOUR);
    const fromNow = (h: number) => new Date(Date.now() + h * HOUR);
    const ids = (res: request.Response) => res.body.events.map((e: { id: string }) => e.id).sort();
    let n = 100n;
    const published = (dates: { start_date: Date; end_date?: Date | null }) =>
      createEvent(organizer.wallet_address, { status: 'PUBLISHED', contract_event_id: n++, ...dates });

    it('lists events in progress and leaves ended ones out of the list and the total', async () => {
      const inProgress = await published({ start_date: ago(2), end_date: fromNow(2) });
      await published({ start_date: ago(5), end_date: ago(1) });
      const upcoming = await published({ start_date: fromNow(24) });

      const res = await request(app).get('/api/events');
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(2);
      expect(ids(res)).toEqual([inProgress.id, upcoming.id].sort());
    });

    it('treats an event with no end date as over 12 hours after it starts', async () => {
      const startedAnHourAgo = await published({ start_date: ago(1) });
      await published({ start_date: ago(13) });

      const res = await request(app).get('/api/events');
      expect(res.body.total).toBe(1);
      expect(ids(res)).toEqual([startedAnHourAgo.id]);
    });

    it('lists every published event with include_past=true, but still not drafts', async () => {
      const ended = await published({ start_date: ago(48), end_date: ago(40) });
      const upcoming = await published({ start_date: fromNow(24) });
      await createEvent(organizer.wallet_address, { status: 'DRAFT', start_date: ago(48) });

      const res = await request(app).get('/api/events').query({ include_past: 'true' });
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(2);
      expect(ids(res)).toEqual([ended.id, upcoming.id].sort());
    });
  });

  // The Events page asks for hide_sales_ended=true; the scanner doesn't, so doors still find the event
  describe('hide_sales_ended', () => {
    const HOUR = 60 * 60 * 1000;
    const ago = (h: number) => new Date(Date.now() - h * HOUR);
    const fromNow = (h: number) => new Date(Date.now() + h * HOUR);
    const ids = (res: request.Response) => res.body.events.map((e: { id: string }) => e.id).sort();
    let n = 300n;
    // sale_active stays false (the default): paused events stay listed while their sales end is ahead
    const published = (data: { start_date: Date; end_date?: Date | null; sales_end_at?: Date; title?: string; category?: string }) =>
      createEvent(organizer.wallet_address, { status: 'PUBLISHED', contract_event_id: n++, ...data });

    it('leaves out events whose sales have ended, from the list and the total', async () => {
      const salesOpen = await published({ start_date: fromNow(48), sales_end_at: fromNow(24) });
      const salesEnded = await published({ start_date: fromNow(48), sales_end_at: ago(1) });

      const res = await request(app).get('/api/events').query({ hide_sales_ended: 'true' });
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(ids(res)).toEqual([salesOpen.id]);

      // Without it (the scanner), both are listed until the events end
      const all = await request(app).get('/api/events');
      expect(all.body.total).toBe(2);
      expect(ids(all)).toEqual([salesOpen.id, salesEnded.id].sort());
    });

    it('keeps an event that has started while its sales are still open', async () => {
      const sellingAtTheDoor = await published({ start_date: ago(1), end_date: fromNow(3), sales_end_at: fromNow(2) });
      await published({ start_date: ago(1), end_date: fromNow(3), sales_end_at: ago(1) });

      const res = await request(app).get('/api/events').query({ hide_sales_ended: 'true' });
      expect(ids(res)).toEqual([sellingAtTheDoor.id]);
    });

    it('falls back to the end-of-event rule while the sales end is not saved', async () => {
      const notSynced = await published({ start_date: fromNow(24) });
      await published({ start_date: ago(5), end_date: ago(1) });

      const res = await request(app).get('/api/events').query({ hide_sales_ended: 'true' });
      expect(res.body.total).toBe(1);
      expect(ids(res)).toEqual([notSynced.id]);
    });

    it('works with the search and the category', async () => {
      const open = await published({ title: 'Ottawa Jazz Night', category: 'Concerts', start_date: fromNow(48), sales_end_at: fromNow(24) });
      await published({ title: 'Ottawa Jazz Brunch', category: 'Concerts', start_date: fromNow(48), sales_end_at: ago(1) });
      await published({ title: 'Ottawa Jazz Lecture', category: 'Theater & Arts', start_date: fromNow(48), sales_end_at: fromNow(24) });

      const res = await request(app).get('/api/events').query({ hide_sales_ended: 'true', q: 'ottawa jazz', category: 'Concerts' });
      expect(res.body.total).toBe(1);
      expect(ids(res)).toEqual([open.id]);
    });

    it('ignores any value other than true', async () => {
      await published({ start_date: fromNow(48), sales_end_at: ago(1) });

      const res = await request(app).get('/api/events').query({ hide_sales_ended: 'yes' });
      expect(res.body.total).toBe(1);
    });
  });

  // #320
  describe('search and category', () => {
    const titles = (res: request.Response) => res.body.events.map((e: { title: string }) => e.title);
    let n = 200n;
    const published = (data: { title: string; location?: string; category?: string; start_date?: Date; end_date?: Date | null }) =>
      createEvent(organizer.wallet_address, { status: 'PUBLISHED', contract_event_id: n++, ...data });
    const list = (query: Record<string, string | number | string[]>) => request(app).get('/api/events').query(query);

    beforeEach(async () => {
      // Listed by start date: Gala, Jazz, Soundfest, Ballet
      await published({ title: 'Gala Opera Concert', location: 'National Arts Centre, Ottawa, ON', category: 'Classical & Opera', start_date: new Date('2030-01-01T20:00:00Z') });
      await published({ title: 'Ottawa Jazz Night', location: 'Bronson Centre', category: 'Concerts', start_date: new Date('2030-02-01T20:00:00Z') });
      await published({ title: 'Montreal Electronic Soundfest', location: 'Parc Jean-Drapeau, Montreal, QC', category: 'Electronic Music', start_date: new Date('2030-03-01T20:00:00Z') });
      await published({ title: 'The National Ballet', location: 'Four Seasons Centre, Toronto, ON', category: 'Theater & Arts', start_date: new Date('2030-04-01T20:00:00Z') });
    });

    it('searches the title and the location, in any letter case', async () => {
      const byTitle = await list({ q: 'soundFEST' });
      expect(byTitle.status).toBe(200);
      expect(titles(byTitle)).toEqual(['Montreal Electronic Soundfest']);
      expect(byTitle.body.total).toBe(1);

      // "ottawa" is in one event's title and another's venue
      const byCity = await list({ q: ' ottawa ' });
      expect(titles(byCity)).toEqual(['Gala Opera Concert', 'Ottawa Jazz Night']);
      expect(byCity.body.total).toBe(2);

      expect((await list({ q: 'four seasons' })).body.total).toBe(1);
      expect((await list({ q: 'edmonton' })).body).toMatchObject({ events: [], total: 0 });
    });

    it('filters by category', async () => {
      const res = await list({ category: 'Concerts' });
      expect(res.status).toBe(200);
      expect(titles(res)).toEqual(['Ottawa Jazz Night']);
      expect(res.body.total).toBe(1);
      expect((await list({ category: 'Sports & Arenas' })).body).toMatchObject({ events: [], total: 0 });
    });

    it('applies both filters together', async () => {
      expect(titles(await list({ q: 'ottawa', category: 'Classical & Opera' }))).toEqual(['Gala Opera Concert']);
      expect((await list({ q: 'ottawa', category: 'Theater & Arts' })).body.total).toBe(0);
    });

    it('rejects a category that is not on the list, and repeated parameters', async () => {
      const unknown = await list({ category: 'Comedy' });
      expect(unknown.status).toBe(400);
      expect(unknown.body.error).toContain('Concerts');
      expect((await list({ category: 'concerts' })).status).toBe(400);
      expect((await list({ category: ['Concerts', 'Web3 & Tech'] })).status).toBe(400);
      expect((await list({ q: ['a', 'b'] })).status).toBe(400);
      expect((await list({ q: 'x'.repeat(101) })).status).toBe(400);
    });

    it('treats an empty search or category as no filter', async () => {
      const res = await list({ q: '  ', category: '' });
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(4);
    });

    it('pages through filtered results, with the filtered total', async () => {
      const first = await list({ q: 'o', limit: 2, page: 1 }); // all four contain an "o"
      expect(first.body.total).toBe(4);
      expect(titles(first)).toEqual(['Gala Opera Concert', 'Ottawa Jazz Night']);
      const second = await list({ q: 'o', limit: 2, page: 2 });
      expect(titles(second)).toEqual(['Montreal Electronic Soundfest', 'The National Ballet']);

      const filtered = await list({ q: 'centre', limit: 1, page: 2 });
      expect(filtered.body.total).toBe(3);
      expect(filtered.body.events).toHaveLength(1);
    });

    it('keeps drafts and ended events out, unless include_past is set', async () => {
      const HOUR = 60 * 60 * 1000;
      await published({ title: 'Ottawa Winter Classic', category: 'Concerts', start_date: new Date(Date.now() - 48 * HOUR), end_date: new Date(Date.now() - 40 * HOUR) });
      await createEvent(organizer.wallet_address, { status: 'DRAFT', title: 'Ottawa Draft Night', category: 'Concerts' });

      expect((await list({ q: 'ottawa' })).body.total).toBe(2);
      expect((await list({ category: 'Concerts' })).body.total).toBe(1);
      const withPast = await list({ q: 'ottawa', include_past: 'true' });
      expect(withPast.body.total).toBe(3);
      expect(titles(withPast)).toContain('Ottawa Winter Classic');
    });

    it('matches % and _ as plain characters', async () => {
      await published({ title: '100% Local_Bands Showcase', category: 'Concerts', start_date: new Date('2030-05-01T20:00:00Z') });
      expect(titles(await list({ q: '100%' }))).toEqual(['100% Local_Bands Showcase']);
      expect(titles(await list({ q: 'local_b' }))).toEqual(['100% Local_Bands Showcase']);
      expect((await list({ q: '%' })).body.total).toBe(1);
      expect((await list({ q: '_' })).body.total).toBe(1);
    });
  });

  it('lets a DRAFT be edited, but never its status, owner or IPFS hash', async () => {
    const event = await createEvent(organizer.wallet_address);
    const res = await request(app).put(`/api/events/${event.id}`).set('Cookie', cookie).send({
      title: 'Renamed',
      status: 'PUBLISHED',
      organizer_wallet: '0x000000000000000000000000000000000000dead',
      ipfs_hash: 'bafy-sneaky',
    });

    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Renamed');
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.organizer_wallet).toBe(organizer.wallet_address);
    expect(res.body.ipfs_hash).toBeNull();
  });

  it.each(['FROZEN', 'PUBLISHED'] as const)('blocks edits once the event is %s', async (status) => {
    const event = await createEvent(organizer.wallet_address, {
      status,
      contract_event_id: status === 'PUBLISHED' ? 1n : undefined,
    });
    const res = await request(app).put(`/api/events/${event.id}`).set('Cookie', cookie).send({ title: 'Too late' });
    expect(res.status).toBe(409);
  });

  it('blocks adding or editing ticket types once the event is frozen', async () => {
    const event = await createEvent(organizer.wallet_address);
    const ticketType = await createTicketType(event.id);
    await prisma.event.update({ where: { id: event.id }, data: { status: 'FROZEN' } });

    const add = await request(app)
      .post(`/api/events/${event.id}/ticket-types`)
      .set('Cookie', cookie)
      .send({ name: 'VIP', price: 100, supply: 10 });
    expect(add.status).toBe(409);

    const edit = await request(app).put(`/api/ticket-types/${ticketType.id}`).set('Cookie', cookie).send({ supply: 5 });
    expect(edit.status).toBe(409);
  });

  it('never lets a ticket type edit change sold or event_id', async () => {
    const event = await createEvent(organizer.wallet_address);
    const other = await createEvent(organizer.wallet_address);
    const ticketType = await createTicketType(event.id);

    const res = await request(app)
      .put(`/api/ticket-types/${ticketType.id}`)
      .set('Cookie', cookie)
      .send({ name: 'Early Bird', sold: 99, event_id: other.id });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Early Bird');
    expect(res.body.sold).toBe(0);
    expect(res.body.event_id).toBe(event.id);
  });

  it('saves the pinned cover image on the event when it freezes', async () => {
    const event = await createEvent(organizer.wallet_address);
    await createTicketType(event.id);

    const res = await freeze(event.id, cookie);
    expect(res.status).toBe(200);
    expect(res.body.event.image_url).toBe('ipfs://bafy-image');
  });

  it('lets a draft clear its end date, and keeps it when the field is left out', async () => {
    const event = await createEvent(organizer.wallet_address);
    const set = await request(app).put(`/api/events/${event.id}`).set('Cookie', cookie).send({ end_date: '2030-01-01T23:00:00Z' });
    expect(set.body.end_date).toBe('2030-01-01T23:00:00.000Z');

    const kept = await request(app).put(`/api/events/${event.id}`).set('Cookie', cookie).send({ title: 'Renamed' });
    expect(kept.body.end_date).toBe('2030-01-01T23:00:00.000Z');

    const cleared = await request(app).put(`/api/events/${event.id}`).set('Cookie', cookie).send({ end_date: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.end_date).toBeNull();
  });

  it('deletes a ticket type while the event is a draft', async () => {
    const event = await createEvent(organizer.wallet_address);
    const ticketType = await createTicketType(event.id);

    const res = await request(app).delete(`/api/ticket-types/${ticketType.id}`).set('Cookie', cookie);
    expect(res.status).toBe(204);
    expect(await prisma.ticketType.findUnique({ where: { id: ticketType.id } })).toBeNull();
  });

  it('will not delete a ticket type once the event is frozen', async () => {
    const event = await createEvent(organizer.wallet_address, { status: 'FROZEN' });
    const ticketType = await createTicketType(event.id);

    const res = await request(app).delete(`/api/ticket-types/${ticketType.id}`).set('Cookie', cookie);
    expect(res.status).toBe(409);
    expect(await prisma.ticketType.findUnique({ where: { id: ticketType.id } })).not.toBeNull();
  });

  it('returns 404 when deleting a ticket type that does not exist', async () => {
    const res = await request(app).delete('/api/ticket-types/00000000-0000-0000-0000-000000000000').set('Cookie', cookie);
    expect(res.status).toBe(404);
  });

  it('will not freeze an event twice, and does not pin anything the second time', async () => {
    const event = await createEvent(organizer.wallet_address, { status: 'FROZEN' });
    await createTicketType(event.id);

    const res = await freeze(event.id, cookie);
    expect(res.status).toBe(409);
    expect(pinImageToIPFS).not.toHaveBeenCalled();
  });

  it('will not freeze an event with no ticket types', async () => {
    const event = await createEvent(organizer.wallet_address);
    const res = await freeze(event.id, cookie);
    expect(res.status).toBe(400);
    expect(pinImageToIPFS).not.toHaveBeenCalled();
  });

  it.each(['DRAFT', 'PUBLISHED'] as const)('will not publish an event that is %s', async (status) => {
    const event = await createEvent(organizer.wallet_address, {
      status,
      contract_event_id: status === 'PUBLISHED' ? 1n : undefined,
    });
    const res = await publish(event.id, cookie, 2);
    expect(res.status).toBe(409);
  });
});

describe('organizer events list', () => {
  it('requires a signed-in organizer', async () => {
    expect((await request(app).get('/api/events/mine')).status).toBe(401);

    const attendee = await createUser({ role: 'USER' });
    const res = await request(app).get('/api/events/mine').set('Cookie', authCookie(attendee.wallet_address, 'USER'));
    expect(res.status).toBe(403);
  });

  it('lists only the signed-in organizer\'s events, in every status, with their ticket types', async () => {
    const draft = await createEvent(organizer.wallet_address, { title: 'Draft event', status: 'DRAFT' });
    const frozen = await createEvent(organizer.wallet_address, { title: 'Frozen event', status: 'FROZEN' });
    const published = await createEvent(organizer.wallet_address, {
      title: 'Published event',
      status: 'PUBLISHED',
      contract_event_id: 9n,
    });
    await createTicketType(draft.id, { name: 'Early Bird' });

    const other = await createUser({ role: 'ORGANIZER' });
    await createEvent(other.wallet_address, { title: 'Another organizer\'s event' });

    const res = await request(app).get('/api/events/mine').set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.map((event: { id: string }) => event.id).sort()).toEqual([draft.id, frozen.id, published.id].sort());
    expect(res.body.map((event: { status: string }) => event.status).sort()).toEqual(['DRAFT', 'FROZEN', 'PUBLISHED']);
    expect(res.body.map((event: { title: string }) => event.title)).not.toContain('Another organizer\'s event');

    const draftRow = res.body.find((event: { id: string }) => event.id === draft.id);
    expect(draftRow.ticket_types).toHaveLength(1);
    expect(draftRow.ticket_types[0]).toMatchObject({ name: 'Early Bird', supply: 100, sold: 0 });
  });

  it('returns an empty list for an organizer without events', async () => {
    const res = await request(app).get('/api/events/mine').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('organizer ownership', () => {
  let otherCookie: string;

  beforeEach(async () => {
    const other = await createUser({ role: 'ORGANIZER' });
    otherCookie = authCookie(other.wallet_address, 'ORGANIZER');
  });

  it('blocks another organizer from editing the event', async () => {
    const event = await createEvent(organizer.wallet_address);
    const res = await request(app).put(`/api/events/${event.id}`).set('Cookie', otherCookie).send({ title: 'Mine now' });
    expect(res.status).toBe(403);
  });

  it('blocks another organizer from freezing the event before anything is pinned', async () => {
    const event = await createEvent(organizer.wallet_address);
    await createTicketType(event.id);

    const res = await freeze(event.id, otherCookie);
    expect(res.status).toBe(403);
    expect(pinImageToIPFS).not.toHaveBeenCalled();
    expect(pinMetadataToIPFS).not.toHaveBeenCalled();
  });

  it('blocks another organizer from publishing the event', async () => {
    const event = await createEvent(organizer.wallet_address, { status: 'FROZEN' });
    const res = await publish(event.id, otherCookie);
    expect(res.status).toBe(403);
  });

  it('blocks another organizer from adding or editing ticket types', async () => {
    const event = await createEvent(organizer.wallet_address);
    const ticketType = await createTicketType(event.id);

    const add = await request(app)
      .post(`/api/events/${event.id}/ticket-types`)
      .set('Cookie', otherCookie)
      .send({ name: 'VIP', price: 100, supply: 10 });
    expect(add.status).toBe(403);

    const edit = await request(app).put(`/api/ticket-types/${ticketType.id}`).set('Cookie', otherCookie).send({ supply: 1 });
    expect(edit.status).toBe(403);
  });

  it('blocks another organizer from deleting a ticket type', async () => {
    const event = await createEvent(organizer.wallet_address);
    const ticketType = await createTicketType(event.id);

    const res = await request(app).delete(`/api/ticket-types/${ticketType.id}`).set('Cookie', otherCookie);
    expect(res.status).toBe(403);
    expect(await prisma.ticketType.findUnique({ where: { id: ticketType.id } })).not.toBeNull();
  });

  it.each(['scanners', 'whitelist'])('blocks another organizer from viewing the %s', async (path) => {
    const event = await createEvent(organizer.wallet_address);
    const res = await request(app).get(`/api/events/${event.id}/${path}`).set('Cookie', otherCookie);
    expect(res.status).toBe(403);
  });

  it('returns 404 for events that do not exist', async () => {
    const missing = '00000000-0000-0000-0000-000000000000';

    expect((await request(app).put(`/api/events/${missing}`).set('Cookie', cookie).send({ title: 'x' })).status).toBe(404);
    expect((await publish(missing, cookie)).status).toBe(404);
    expect((await freeze(missing, cookie)).status).toBe(404);
  });
});

describe('reading one event by its ID', () => {
  const read = (id: string, cookieHeader?: string) => {
    const req = request(app).get(`/api/events/${id}`);
    return cookieHeader ? req.set('Cookie', cookieHeader) : req;
  };
  const readTypes = (id: string, cookieHeader?: string) => {
    const req = request(app).get(`/api/events/${id}/ticket-types`);
    return cookieHeader ? req.set('Cookie', cookieHeader) : req;
  };

  it('shows a published event to everyone', async () => {
    const event = await createEvent(organizer.wallet_address, { status: 'PUBLISHED' });
    await createTicketType(event.id);
    const stranger = await createUser();

    for (const who of [undefined, authCookie(stranger.wallet_address), cookie]) {
      const res = await read(event.id, who);
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(event.id);
      expect((await readTypes(event.id, who)).body).toHaveLength(1);
    }
  });

  it.each(['DRAFT', 'FROZEN'] as const)('shows a %s event to its organizer, with its ticket types', async (status) => {
    const event = await createEvent(organizer.wallet_address, { status });
    await createTicketType(event.id);

    const res = await read(event.id, cookie);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(status);
    expect(res.body.ticket_types).toHaveLength(1);
    expect((await readTypes(event.id, cookie)).body).toHaveLength(1);
  });

  it.each(['DRAFT', 'FROZEN'] as const)('answers 404 for a %s event to anyone else', async (status) => {
    const event = await createEvent(organizer.wallet_address, { status, title: 'Not announced yet' });
    await createTicketType(event.id);
    const otherOrganizer = await createUser({ role: 'ORGANIZER' });
    const attendee = await createUser();

    const callers = {
      'signed out': undefined,
      'another organizer': authCookie(otherOrganizer.wallet_address, 'ORGANIZER'),
      'an attendee': authCookie(attendee.wallet_address),
      'an invalid cookie': 'token=not-a-real-token',
    };
    for (const [who, cookieHeader] of Object.entries(callers)) {
      const res = await read(event.id, cookieHeader);
      expect(res.status, who).toBe(404);
      // The same answer as for an event that doesn't exist, without any of its details
      expect(res.body, who).toEqual({ error: 'Event not found' });
      expect((await readTypes(event.id, cookieHeader)).status, who).toBe(404);
    }
  });

  it('shows an unpublished event to an admin, going by the role in the database', async () => {
    const event = await createEvent(organizer.wallet_address, { status: 'DRAFT' });
    const admin = await createUser({ role: 'ADMIN' });
    // The session says USER: the database decides
    expect((await read(event.id, authCookie(admin.wallet_address))).status).toBe(200);

    // A session that still says ADMIN after the role was taken away doesn't count
    const former = await createUser({ role: 'USER' });
    expect((await read(event.id, authCookie(former.wallet_address, 'ADMIN'))).status).toBe(404);
  });

  it('keeps a published event public even with an invalid or expired cookie', async () => {
    const event = await createEvent(organizer.wallet_address, { status: 'PUBLISHED' });
    expect((await read(event.id, 'token=not-a-real-token')).status).toBe(200);
  });

  it('answers 404 for an event that does not exist', async () => {
    const missing = '00000000-0000-0000-0000-000000000000';
    expect((await read(missing)).status).toBe(404);
    expect((await read(missing, cookie)).status).toBe(404);
  });
});

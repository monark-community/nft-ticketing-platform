// OpenAPI description of every route under /api, served as JSON at /api/openapi.json and
// browsable at /api/docs. test/openapi.test.ts fails when a route is added, renamed or removed
// without updating this file.

const json = (schema: object) => ({ 'application/json': { schema } });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const ok = (description: string, schema?: object) =>
  schema ? { description, content: json(schema) } : { description };
const err = (description: string) => ({ description, content: json(ref('Error')) });

const pathId = (name: string, description: string, schema: object = { type: 'string' }) => ({
  name, in: 'path', required: true, description, schema,
});
const query = (name: string, description: string, schema: object = { type: 'string' }) => ({
  name, in: 'query', required: false, description, schema,
});

const eventId = pathId('id', "The event's ID in the API (a UUID), not its on-chain ID", { type: 'string', format: 'uuid' });
const walletParam = (name: string, description: string) =>
  pathId(name, description, { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' });
const page = query('page', 'Page number, from 1', { type: 'integer', minimum: 1, default: 1 });
const limit = (max: number) => query('limit', `Results per page, at most ${max}`, { type: 'integer', minimum: 1, maximum: max, default: 20 });

const session = [{ sessionCookie: [] }];
const signedIn = { 401: err('Not signed in, or the session expired') };
const complete = { ...signedIn, 403: err('The account has no email yet (`code: EMAIL_REQUIRED`), or lacks the role (`code: ROLE_REQUIRED`)') };
const organizerEvent = {
  ...complete,
  403: err('No email yet (`code: EMAIL_REQUIRED`), not an organizer (`code: ROLE_REQUIRED`), or not your event'),
  404: err('Event not found'),
};

const wallet = { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$', example: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8' };
const usdc = { type: 'string', description: 'Amount in USDC, as a decimal string', example: '35' };
const bigint = { type: 'string', description: 'A uint256 from the contract, as a decimal string', example: '1' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: object) => ({ ...schema, nullable: true });

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'NFTokenPass API',
    version: '0.2.0',
    description:
      'The NFTokenPass API: wallet sign-in, profiles, event drafts and publishing, organizer tools, and fast lists copied from the TicketNFT contract.\n\n' +
      '**Signing in from this page:** the API uses an httpOnly session cookie. Sign in on the web app in the same browser first; ' +
      'requests from this page then carry the cookie. Ownership and check-in are decided by the contract, never by this API.\n\n' +
      'Token IDs and on-chain event IDs are returned as decimal strings. Prices are USDC, as decimal strings.',
  },
  servers: [{ url: '/api', description: 'This API' }],
  tags: [
    { name: 'Auth', description: 'Wallet sign-in and the session cookie' },
    { name: 'Users', description: 'The signed-in user and organizer requests' },
    { name: 'Events', description: 'Public event lists, and the organizer\'s draft → freeze → publish flow' },
    { name: 'Ticket types', description: 'Ticket types of a draft event' },
    { name: 'Organizer tools', description: 'Scanners, guest list and tickets of the organizer\'s own events' },
    { name: 'Tickets', description: 'Tickets, copied from the contract by the listener' },
    { name: 'Marketplace', description: 'Active resale listings' },
    { name: 'Admin', description: 'Organizer requests, organizers and every event' },
  ],
  components: {
    securitySchemes: {
      sessionCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'token',
        description: 'Set by `POST /auth/verify`. httpOnly, SameSite=Strict, lasts `JWT_EXPIRES_IN` (1 hour by default).',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { type: 'string', example: 'Not your event' },
          code: { type: 'string', description: 'Set on some errors, for example EMAIL_REQUIRED, ROLE_REQUIRED, WALLET_NOT_REGISTERED, EVENT_NOT_CONFIGURED' },
        },
      },
      Message: { type: 'object', properties: { message: { type: 'string' } } },
      Role: { type: 'string', enum: ['USER', 'ORGANIZER', 'SCANNER', 'ADMIN'] },
      EventStatus: { type: 'string', enum: ['DRAFT', 'FROZEN', 'PUBLISHED'] },
      Category: {
        type: 'string',
        enum: ['Concerts', 'Theater & Arts', 'Sports & Arenas', 'Web3 & Tech', 'Classical & Opera', 'Electronic Music', 'Culture & Rodeo'],
      },
      Me: {
        type: 'object',
        properties: {
          wallet_address: wallet,
          role: ref('Role'),
          email: nullable({ type: 'string', format: 'email' }),
          first_name: nullable({ type: 'string' }),
          last_name: nullable({ type: 'string' }),
          nickname: nullable({ type: 'string' }),
          created_at: dateTime,
          profile_complete: { type: 'boolean', description: 'False until the email step of sign-up is done' },
          session_expires_at: nullable(dateTime),
        },
      },
      TicketType: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          event_id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Balcony Seat' },
          description: nullable({ type: 'string' }),
          price: usdc,
          supply: { type: 'integer', example: 60 },
          sold: { type: 'integer' },
          metadata: nullable({ type: 'object', additionalProperties: true }),
          ipfs_hash: nullable({ type: 'string', description: "CID of this type's NFT metadata, set at freeze" }),
          contract_type_id: nullable({ type: 'integer', description: "The type's index in the contract" }),
          created_at: dateTime,
          updated_at: dateTime,
        },
      },
      Event: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          organizer_wallet: wallet,
          title: { type: 'string', example: 'Dynast-Jazz Rhapsody' },
          description: nullable({ type: 'string' }),
          location: nullable({ type: 'string' }),
          category: nullable(ref('Category')),
          start_date: dateTime,
          end_date: nullable(dateTime),
          image_url: nullable({ type: 'string', example: 'ipfs://bafy…' }),
          ipfs_hash: nullable({ type: 'string', description: 'CID of the frozen event metadata' }),
          contract_event_id: nullable(bigint),
          status: ref('EventStatus'),
          sale_active: { type: 'boolean' },
          presale_active: { type: 'boolean' },
          royalty_bps: nullable({ type: 'integer', description: '1000 = 10%' }),
          resale_cap_bps: nullable({ type: 'integer', description: '20000 = 2× face value; 0 = no cap' }),
          per_wallet_limit: nullable({ type: 'integer', description: '0 = no limit' }),
          sales_end_at: nullable({ ...dateTime, description: "The contract's endTime" }),
          ticket_types: { type: 'array', items: ref('TicketType') },
          created_at: dateTime,
          updated_at: dateTime,
        },
      },
      EventInput: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: nullable({ type: 'string' }),
          location: nullable({ type: 'string' }),
          category: nullable(ref('Category')),
          start_date: dateTime,
          end_date: nullable(dateTime),
          image_url: nullable({ type: 'string' }),
        },
      },
      TicketTypeInput: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: nullable({ type: 'string' }),
          price: { oneOf: [{ type: 'number' }, { type: 'string' }], description: 'USDC, 0 or more' },
          supply: { type: 'integer', minimum: 1 },
        },
      },
      Ticket: {
        type: 'object',
        properties: {
          token_id: bigint,
          event_id: { type: 'string', format: 'uuid' },
          ticket_type_id: { type: 'string', format: 'uuid' },
          owner_wallet: wallet,
          status: { type: 'string', enum: ['VALID', 'USED'] },
          used_at: nullable(dateTime),
          minted_at: dateTime,
          face_value: nullable(usdc),
          purchase_price: nullable({ ...usdc, description: 'Empty for free tickets' }),
          mint_tx_hash: nullable({ type: 'string' }),
          event: ref('Event'),
          ticket_type: ref('TicketType'),
        },
      },
      OwnerTicket: {
        type: 'object',
        properties: {
          token_id: bigint,
          owner_wallet: wallet,
          status: { type: 'string', enum: ['VALID', 'USED'] },
          used_at: nullable(dateTime),
          minted_at: dateTime,
          face_value: nullable(usdc),
          purchase_price: nullable(usdc),
          listing_price: nullable({ ...usdc, description: 'The resale price while the ticket is listed' }),
          event: { type: 'object', additionalProperties: true },
          ticket_type: { type: 'object', additionalProperties: true },
        },
      },
      EventTicketsPage: {
        type: 'object',
        properties: {
          tickets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                token_id: bigint,
                owner_wallet: wallet,
                status: { type: 'string', enum: ['VALID', 'USED'] },
                used_at: nullable(dateTime),
                minted_at: dateTime,
                face_value: nullable(usdc),
                purchase_price: nullable(usdc),
                listing_price: nullable(usdc),
                kind: { type: 'string', enum: ['sale', 'issued'] },
                ticket_type: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, contract_type_id: nullable({ type: 'integer' }) } },
              },
            },
          },
          summary: {
            type: 'object',
            properties: { total: { type: 'integer' }, sold: { type: 'integer' }, issued: { type: 'integer' }, valid: { type: 'integer' }, used: { type: 'integer' } },
          },
          total: { type: 'integer' },
          page: { type: 'integer' },
          limit: { type: 'integer' },
        },
      },
      Listing: {
        type: 'object',
        properties: {
          token_id: bigint,
          seller_wallet: wallet,
          price: usdc,
          listed_at: dateTime,
          used: { type: 'boolean' },
          collectible: { type: 'boolean', description: 'Used, or the event has ended: no resale cap' },
          max_price: nullable({ ...usdc, description: 'The resale cap, while it applies' }),
          ticket_type: { type: 'object', additionalProperties: true },
          event: { type: 'object', additionalProperties: true },
        },
      },
      OrganizerRequest: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          wallet,
          organization_name: nullable({ type: 'string' }),
          message: nullable({ type: 'string' }),
          status: { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED'] },
          reviewed_by: nullable(wallet),
          reviewed_at: nullable(dateTime),
          rejection_reason: nullable({ type: 'string' }),
          tx_hash: nullable({ type: 'string' }),
          created_at: dateTime,
          updated_at: dateTime,
        },
      },
      WalletEntry: {
        type: 'object',
        description: 'A scanner or a guest list entry',
        properties: {
          id: { type: 'string', format: 'uuid' },
          event_id: { type: 'string', format: 'uuid' },
          wallet,
          assigned_by: { ...wallet, description: 'Scanners only' },
          added_by: { ...wallet, description: 'Guest list only' },
          synced_to_chain: { type: 'boolean', description: 'True once the contract has it' },
          created_at: dateTime,
        },
      },
      Paged: {
        type: 'object',
        properties: { total: { type: 'integer' }, page: { type: 'integer' }, limit: { type: 'integer' } },
      },
    },
  },
  paths: {
    '/auth/nonce': {
      get: {
        tags: ['Auth'],
        summary: 'Get a nonce to sign',
        description:
          'Creates the user on first sign-in and saves a fresh nonce. The wallet then signs exactly:\n\n' +
          '`Sign this message to authenticate with NFTokenPass.` + a blank line + `Nonce: <nonce>`\n\nRate-limited: 10 requests a minute per address.',
        parameters: [{ ...query('wallet', 'The wallet signing in', wallet), required: true }],
        responses: { 200: ok('The nonce', { type: 'object', properties: { nonce: { type: 'string' } } }), 400: err('Missing or invalid wallet'), 429: err('Too many requests') },
      },
    },
    '/auth/verify': {
      post: {
        tags: ['Auth'],
        summary: 'Verify the signature and start a session',
        description: 'Checks that the signature of the nonce message comes from the wallet, clears the nonce, and sets the session cookie.',
        requestBody: { required: true, content: json({ type: 'object', required: ['wallet', 'signature'], properties: { wallet, signature: { type: 'string' } } }) },
        responses: {
          200: ok('Signed in; the `token` cookie is set', { type: 'object', properties: { wallet_address: wallet, role: ref('Role'), profile_complete: { type: 'boolean' } } }),
          400: err('Missing or invalid wallet or signature'),
          401: err('Invalid signature'),
          429: err('Too many requests'),
        },
      },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Clear the session cookie', security: session, responses: { 200: ok('Signed out', ref('Message')), ...signedIn } },
    },
    '/users/me': {
      get: { tags: ['Users'], summary: 'The signed-in user', security: session, responses: { 200: ok('Profile and role', ref('Me')), ...signedIn, 404: err('User not found') } },
      put: {
        tags: ['Users'],
        summary: 'Update the profile',
        description: 'Fields left out are unchanged. The email can be changed but not cleared.',
        security: session,
        requestBody: { content: json({ type: 'object', properties: { email: { type: 'string', format: 'email' }, first_name: { type: 'string' }, last_name: { type: 'string' }, nickname: nullable({ type: 'string' }) } }) },
        responses: { 200: ok('The updated profile', ref('Me')), 400: err('Invalid field'), ...signedIn, 409: err('Email already in use') },
      },
    },
    '/users/me/organizer-request': {
      get: { tags: ['Users'], summary: 'My latest organizer request', security: session, responses: { 200: ok('The request', ref('OrganizerRequest')), ...complete, 404: err('No organizer request found') } },
      post: {
        tags: ['Users'],
        summary: 'Ask to become an organizer',
        description: 'Only users with the USER role, one pending request at a time. The admin approves by granting ORGANIZER_ROLE on-chain.',
        security: session,
        requestBody: { content: json({ type: 'object', properties: { organization_name: { type: 'string', maxLength: 200 }, message: { type: 'string', maxLength: 1000 } } }) },
        responses: { 201: ok('Request created', ref('OrganizerRequest')), 400: err('Text too long'), ...complete, 409: err('Not eligible, or a request is already pending') },
      },
    },
    '/events': {
      get: {
        tags: ['Events'],
        summary: 'Published events',
        description: 'Upcoming published events by start date. Rate-limited: 100 public reads a minute per address.',
        parameters: [
          page,
          limit(50),
          query('q', 'Search, at most 100 characters'),
          query('category', 'One category', ref('Category')),
          query('include_past', '`true` keeps events that have ended', { type: 'string', enum: ['true', 'false'] }),
          query('hide_sales_ended', '`true` leaves out events whose ticket sales have ended (the Events page sends it)', { type: 'string', enum: ['true', 'false'] }),
        ],
        responses: { 200: ok('A page of events', { allOf: [ref('Paged'), { type: 'object', properties: { events: { type: 'array', items: ref('Event') } } }] }), 400: err('Invalid q or category') },
      },
      post: {
        tags: ['Events'],
        summary: 'Create a draft event',
        security: session,
        requestBody: { required: true, content: json({ allOf: [ref('EventInput'), { required: ['title', 'start_date'] }] }) },
        responses: { 201: ok('The draft', ref('Event')), 400: err('Invalid field'), ...complete },
      },
    },
    '/events/mine': {
      get: { tags: ['Events'], summary: "The organizer's own events, in every status", security: session, responses: { 200: ok('Events with their ticket types', { type: 'array', items: ref('Event') }), ...complete } },
    },
    '/events/{id}': {
      get: {
        tags: ['Events'],
        summary: 'One event',
        description: 'Published events are public. A draft or frozen event is only returned to its organizer or the admin.',
        parameters: [eventId],
        responses: { 200: ok('The event with its ticket types', ref('Event')), 404: err('Event not found') },
      },
      put: {
        tags: ['Events'],
        summary: 'Edit a draft',
        description: 'Fields left out are unchanged.',
        security: session,
        parameters: [eventId],
        requestBody: { content: json(ref('EventInput')) },
        responses: { 200: ok('The updated draft', ref('Event')), 400: err('Invalid field'), ...organizerEvent, 409: err('The event is frozen') },
      },
    },
    '/events/{id}/freeze': {
      post: {
        tags: ['Events'],
        summary: 'Freeze: pin the cover and metadata to IPFS',
        description: 'Pins the cover picture, the event metadata and one NFT metadata JSON per ticket type through Pinata, then sets the status to FROZEN. The details can no longer change.',
        security: session,
        parameters: [eventId],
        requestBody: {
          required: true,
          content: { 'multipart/form-data': { schema: { type: 'object', required: ['image'], properties: { image: { type: 'string', format: 'binary', description: 'PNG, JPEG or WebP, at most 10 MB' } } } } },
        },
        responses: {
          200: ok('Frozen', {
            type: 'object',
            properties: {
              ipfs_hash: { type: 'string' },
              ipfs_uri: { type: 'string', example: 'ipfs://bafy…' },
              event: ref('Event'),
              ticket_types: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, ipfsHash: { type: 'string' }, uri: { type: 'string', description: 'The metadata URI to add on-chain' } } } },
            },
          }),
          400: err('No image, wrong type, too large, or no ticket types'),
          ...organizerEvent,
          409: err('Already frozen'),
          502: err('Pinata failed'),
        },
      },
    },
    '/events/{id}/publish': {
      post: {
        tags: ['Events'],
        summary: 'Publish a frozen event',
        description: 'Checks on the contract that this organizer configured the event ID, saves it and sets the status to PUBLISHED, then copies the on-chain setup.',
        security: session,
        parameters: [eventId],
        requestBody: { required: true, content: json({ type: 'object', required: ['contract_event_id'], properties: { contract_event_id: { oneOf: [{ type: 'string' }, { type: 'integer' }], description: "The event's ID in the contract" } } }) },
        responses: {
          200: ok('Published', ref('Event')),
          400: err('Missing or invalid contract_event_id'),
          ...complete,
          404: err('Event not found'),
          409: err('Not frozen, or not set up on-chain yet (`code: EVENT_NOT_CONFIGURED`)'),
          502: err('The contract could not be read'),
        },
      },
    },
    '/events/{id}/tickets': {
      get: {
        tags: ['Organizer tools'],
        summary: "The event's tickets, owners and check-in state",
        security: session,
        parameters: [
          eventId,
          page,
          limit(100),
          query('status', 'VALID or USED', { type: 'string', enum: ['VALID', 'USED'] }),
          query('kind', 'sale (paid) or issued (free)', { type: 'string', enum: ['sale', 'issued'] }),
          query('ticket_type_id', 'One ticket type'),
        ],
        responses: { 200: ok('A page of tickets and a summary', ref('EventTicketsPage')), 400: err('Invalid filter'), ...organizerEvent, 409: err('Not published yet') },
      },
    },
    '/events/{id}/ticket-types': {
      get: {
        tags: ['Ticket types'],
        summary: "An event's ticket types",
        description: 'Same visibility rule as the event.',
        parameters: [eventId],
        responses: { 200: ok('The ticket types', { type: 'array', items: ref('TicketType') }), 404: err('Event not found') },
      },
      post: {
        tags: ['Ticket types'],
        summary: 'Add a ticket type to a draft',
        security: session,
        parameters: [eventId],
        requestBody: { required: true, content: json({ allOf: [ref('TicketTypeInput'), { required: ['name', 'price', 'supply'] }] }) },
        responses: { 201: ok('Created', ref('TicketType')), 400: err('Invalid field'), ...organizerEvent, 409: err('The event is frozen') },
      },
    },
    '/ticket-types/{id}': {
      put: {
        tags: ['Ticket types'],
        summary: 'Edit a ticket type of a draft',
        security: session,
        parameters: [pathId('id', 'Ticket type ID', { type: 'string', format: 'uuid' })],
        requestBody: { content: json(ref('TicketTypeInput')) },
        responses: { 200: ok('Updated', ref('TicketType')), 400: err('Invalid field'), ...complete, 404: err('Ticket type not found'), 409: err('The event is frozen') },
      },
      delete: {
        tags: ['Ticket types'],
        summary: 'Remove a ticket type of a draft',
        security: session,
        parameters: [pathId('id', 'Ticket type ID', { type: 'string', format: 'uuid' })],
        responses: { 204: ok('Removed'), ...complete, 404: err('Ticket type not found'), 409: err('The event is frozen') },
      },
    },
    '/events/{id}/scanners': {
      get: { tags: ['Organizer tools'], summary: "The event's scanners", security: session, parameters: [eventId], responses: { 200: ok('Scanners', { type: 'array', items: ref('WalletEntry') }), ...organizerEvent } },
      post: {
        tags: ['Organizer tools'],
        summary: 'Add a scanner',
        description: 'The wallet must have an account. The organizer then calls setEventScanner on-chain; the listener sets synced_to_chain.',
        security: session,
        parameters: [eventId],
        requestBody: { required: true, content: json({ type: 'object', required: ['wallet'], properties: { wallet } }) },
        responses: { 201: ok('Added', ref('WalletEntry')), 400: err('Invalid wallet'), ...organizerEvent, 422: err('The wallet has no account (`code: WALLET_NOT_REGISTERED`)') },
      },
    },
    '/events/{id}/scanners/{wallet}': {
      delete: {
        tags: ['Organizer tools'],
        summary: 'Remove a scanner',
        security: session,
        parameters: [eventId, walletParam('wallet', 'The scanner wallet')],
        responses: { 200: ok('Removed', ref('Message')), ...complete, 404: err('Event or scanner not found') },
      },
    },
    '/events/{id}/whitelist': {
      get: { tags: ['Organizer tools'], summary: "The event's presale guest list", security: session, parameters: [eventId], responses: { 200: ok('Guest list', { type: 'array', items: ref('WalletEntry') }), ...organizerEvent } },
      post: {
        tags: ['Organizer tools'],
        summary: 'Add wallets to the guest list',
        description: 'At most 100 at a time; every wallet must have an account. Wallets already on the list are skipped.',
        security: session,
        parameters: [eventId],
        requestBody: { required: true, content: json({ type: 'object', required: ['wallets'], properties: { wallets: { type: 'array', items: wallet, minItems: 1, maxItems: 100 } } }) },
        responses: {
          201: ok('Added', { type: 'object', properties: { count: { type: 'integer' } } }),
          400: err('Invalid or too many wallets'),
          ...organizerEvent,
          422: { description: 'Some wallets have no account', content: json({ allOf: [ref('Error'), { type: 'object', properties: { wallets: { type: 'array', items: wallet } } }] }) },
        },
      },
    },
    '/events/{id}/whitelist/{wallet}': {
      delete: {
        tags: ['Organizer tools'],
        summary: 'Remove a wallet from the guest list',
        security: session,
        parameters: [eventId, walletParam('wallet', 'The guest wallet')],
        responses: { 200: ok('Removed', ref('Message')), ...complete, 404: err('Event not found, or the wallet is not on the list') },
      },
    },
    '/tickets': {
      get: { tags: ['Tickets'], summary: "The signed-in wallet's tickets", security: session, responses: { 200: ok('Tickets with their event and type, newest first', { type: 'array', items: ref('Ticket') }), ...complete } },
    },
    '/tickets/owner/{address}': {
      get: {
        tags: ['Tickets'],
        summary: 'Tickets held by a wallet',
        description: 'Ownership is public on-chain, so this needs no sign-in.',
        parameters: [walletParam('address', 'The wallet')],
        responses: { 200: ok('The tickets', { type: 'object', properties: { tickets: { type: 'array', items: ref('OwnerTicket') } } }), 400: err('Invalid address') },
      },
    },
    '/tickets/{tokenId}': {
      get: {
        tags: ['Tickets'],
        summary: 'One ticket',
        parameters: [pathId('tokenId', 'The NFT token ID', { type: 'string', pattern: '^\\d+$' })],
        responses: { 200: ok('The ticket', ref('Ticket')), 400: err('Invalid tokenId'), 404: err('Ticket not found') },
      },
    },
    '/listings': {
      get: {
        tags: ['Marketplace'],
        summary: 'Active resale listings',
        parameters: [
          page,
          limit(50),
          query('sort', 'Order', { type: 'string', enum: ['price_asc', 'price_desc', 'newest', 'event_date'] }),
          query('q', 'Search'),
          query('event_id', 'One event (API ID)'),
          query('category', 'One category', ref('Category')),
          query('seller', "One seller's listings", wallet),
        ],
        responses: { 200: ok('A page of listings', { allOf: [ref('Paged'), { type: 'object', properties: { listings: { type: 'array', items: ref('Listing') } } }] }), 400: err('Invalid filter') },
      },
    },
    '/admin/organizer-requests': {
      get: {
        tags: ['Admin'],
        summary: 'Organizer requests',
        security: session,
        parameters: [query('status', 'Only requests in this status', { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED'] })],
        responses: { 200: ok('Requests with the user\'s profile', { type: 'array', items: ref('OrganizerRequest') }), 400: err('Invalid status'), ...complete },
      },
    },
    '/admin/organizer-requests/{id}/reject': {
      post: {
        tags: ['Admin'],
        summary: 'Turn a request down',
        security: session,
        parameters: [pathId('id', 'Request ID', { type: 'string', format: 'uuid' })],
        requestBody: { content: json({ type: 'object', properties: { reason: { type: 'string', maxLength: 1000 } } }) },
        responses: { 200: ok('Rejected', ref('OrganizerRequest')), 400: err('Reason too long'), ...complete, 404: err('Request not found'), 409: err('Not pending') },
      },
    },
    '/admin/organizers': {
      get: { tags: ['Admin'], summary: 'Current organizers', security: session, responses: { 200: ok('Organizers', { type: 'array', items: { type: 'object', additionalProperties: true } }), ...complete } },
    },
    '/admin/organizers/{wallet}': {
      post: {
        tags: ['Admin'],
        summary: 'Record a promotion to organizer',
        description: 'Call after the admin wallet granted ORGANIZER_ROLE on-chain; the API checks the role on the contract first.',
        security: session,
        parameters: [walletParam('wallet', 'The user to promote')],
        requestBody: { content: json({ type: 'object', properties: { tx_hash: { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' } } }) },
        responses: { 200: ok('Promoted', { type: 'object', additionalProperties: true }), 400: err('Invalid wallet or tx_hash'), ...complete, 404: err('User not found'), 409: err('No role on-chain yet, or the user is the admin'), 503: err('The contract could not be read') },
      },
      delete: {
        tags: ['Admin'],
        summary: 'Record a revocation',
        description: 'Call after the admin wallet revoked ORGANIZER_ROLE on-chain; the API checks the contract first.',
        security: session,
        parameters: [walletParam('wallet', 'The organizer to remove')],
        responses: { 200: ok('Revoked', { type: 'object', additionalProperties: true }), 400: err('Invalid wallet'), ...complete, 404: err('User not found'), 409: err('Still has the role on-chain, or not an organizer'), 503: err('The contract could not be read') },
      },
    },
    '/admin/events': {
      get: {
        tags: ['Admin'],
        summary: 'Every event, in every status',
        description: 'With its sale settings, organizer and totals. Changing settings is done on-chain from the admin wallet (adminUpdateEventSettings); the listener saves them.',
        security: session,
        parameters: [page, limit(50), query('q', 'Search'), query('live', '`true`: published only; `false`: not published yet', { type: 'string', enum: ['true', 'false'] })],
        responses: {
          200: ok('A page of events', {
            allOf: [ref('Paged'), { type: 'object', properties: { events: { type: 'array', items: { allOf: [ref('Event'), { type: 'object', properties: { organizer: { type: 'object', additionalProperties: true }, sold: { type: 'integer' }, supply: { type: 'integer' } } }] } } } }],
          }),
          400: err('Invalid q or live'),
          ...complete,
        },
      },
    },
  },
};

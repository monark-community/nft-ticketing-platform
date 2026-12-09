# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-08

The MVP shown to Monark and in class, running on Sepolia. It contains everything merged into `dev`
since `main` was last updated (#237, Oct 11).

### Added

- **Contract:** TicketNFT, upgradeable, on Sepolia with a test USDC token. Ticket types with a price
  and a supply; a per-wallet limit, a resale price cap and an organizer royalty set per event and
  locked at the first sale; a presale guest list; scanners per event; free tickets; pausing sales;
  withdrawals; and buying several ticket types in one purchase (#294, #335, #486).
- **Signing in with a wallet:** a one-time code signed in MetaMask or through WalletConnect, account
  creation and a profile page (#241, #304, #324).
- **Events page:** search, category filters and a banner for hosts. An event leaves the list once
  its ticket sales end (#302, #332, #488).
- **Event page:** tickets left, the wallet limit and the buyer's balance read live from the contract,
  and the USDC approval and the purchase shown as tracked steps (#244, #303, #331).
- **Organizers:** asking to become one, and approval by the admin, which grants the role on the
  contract (#309). Creating and publishing an event, with its cover and details frozen on IPFS
  through Pinata (#246, #312, #318). A dashboard, and a manage page for tickets, sales, the guest
  list, free tickets, scanners, pausing and withdrawing (#323, #383, #476, #487).
- **Marketplace:** listing, buying and cancelling resale tickets under the cap, with the organizer's
  royalty paid in the same transaction (#325).
- **My Tickets:** tickets from the API, a signed entry QR code that expires after 60 seconds, and
  listed tickets on their own card (#310, #329, #477).
- **Door scanner** at `/scan`: checks the code against the ticket's current owner on the contract,
  then checks the ticket in on the contract (#314).
- **Admin page:** organizer requests, organizers, and every event with its settings (#333).
- **API listener:** keeps the database in step with the contract, and catches up after a restart
  (#319, #321).
- **Design system and motion:** shared components, self-hosted fonts, and animations on every page,
  with the system's reduced-motion setting respected (#291, #298, #390, #395, #402, #403, #409,
  #410, #412, #423, #425, #426, #431, #433, #436, #438, #464).
- **Local development:** `npm run dev:fresh` starts the local chain, the API and seeded data (#301,
  #313, #405, #424).
- **Tests and CI:** API, web and contract tests, and end-to-end tests on desktop and phone screens,
  run on every pull request (#273, #274, #276, #307, #376 and the end-to-end pull requests after it).
- **Hosting:** the web app on Vercel and the API on Render, with the API reached through the web
  app's own address (#473); the Sepolia deploy setup (#482); Sepolia reads through Pinax (#317,
  #475).
- **Handoff:** Swagger API documentation at `/api/docs` (#SWAGGER); the requirements, system
  architecture, smart contract, API and database design documents, their diagrams and a handoff page
  in `docs/` (#DOCS); and the Sepolia file the OpenZeppelin upgrades plugin needs for future
  upgrades (#MANIFEST).

### Changed

- My Tickets loads tickets from the API instead of scanning the chain (#329).
- Scanners and guest list entries need a registered wallet (#235).
- Tickets no longer have an "available" status in the database (#245).

### Removed

- The Mint page and the API's ticket validate route (#326, #327).
- The footer's links to the Terms and Privacy pages, which don't exist yet (#441).

### Fixed

- The wallet and the sign-in stay in step across tabs, reloads and account switches (#432, #474,
  #480, #483).
- Clearer messages when signing in, issuing free tickets or editing the guest list fails (#461,
  #462, #465).
- Accessibility: link names, focus handling, contrast and keyboard scrolling (#439, #440, #460,
  #466, #468).
- Event and ticket type endpoints check their input, and unpublished events are only returned to
  their organizer (#249, #388).
- Smaller fixes on the Events page, the event page, the create event form and the organizer
  dashboard (#384, #389, #434, #463, #469, #470, #471, #472).
- The security policy's "Report a Vulnerability" link (#SECURITY).

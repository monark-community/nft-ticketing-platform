# NFTokenPass — Smart Contracts

Solidity smart contracts for NFTokenPass, a blockchain-based NFT ticketing platform. Built with Hardhat, OpenZeppelin, and deployed on Sepolia testnet.

## What it does

A single upgradeable ERC-721 contract (`TicketNFT.sol`) that manages all events on the platform. Features include:

- **Minting** — Organizers mint NFT tickets with IPFS metadata, individually or in batches (up to 100)
- **Check-in** — Per-event scanners mark tickets as permanently used on-chain
- **Whitelist** — Presale support with per-event address whitelisting
- **Event permissions** — Whitelist, presale, scanners, ticket issuance and organizer check-in are limited to the event's own organizer or the admin. The admin can also update an event's settings after sales start.
- **Royalties** — EIP-2981 royalties configurable per event, paid on secondary sales
- **Resale** — Buyer-initiated platform resale: the seller lists within the price cap, the buyer accepts and pays in USDC; royalties split automatically
- **Upgradeable** — UUPS proxy pattern for MVP iteration, to be permanently locked before public sale

## Tech Stack


| Component       | Version  |
| --------------- | -------- |
| Solidity        | ^0.8.24  |
| Hardhat         | 2.28.6   |
| OpenZeppelin    | 5.1.0    |
| EVM Target      | Shanghai |
| Node.js         | 22 LTS   |
| Package Manager | npm      |


## Setup

```bash
cd packages/contracts
npm install
```

## Compile

```bash
npx hardhat compile
```

> The optimizer is enabled (200 runs) to keep the contract under the 24,576 byte EIP-170 size limit.

## Test

```bash
npx hardhat test
```

Test files cover:

- `AccessControl.test.ts` — Role management, minting restrictions, check-in authorization
- `ScannerRole.test.ts` — Per-event scanner assignment, revocation, cross-event isolation
- `BatchMint.test.ts` — Batch minting scenarios
- `Whitelist.test.ts` — Whitelist management, presale enforcement, public sale transitions
- `Resale.test.ts` — Listing, buying, cancelling, price cap and royalties
- `EventPermissions.test.ts` — Event-scoped organizer/admin permissions
- `AdminEventSettings.test.ts` — Admin updates to an event's settings

## Deploy (Local)

```bash
npx hardhat node
npx hardhat run scripts/deploy.ts --network localhost
```

On a fresh node, a local deploy leaves git clean: `services/web/src/contracts/addresses.json` already holds the local addresses and the block TicketNFT was deployed in (`deployBlock`). On another network, put that block in `CONTRACT_DEPLOY_BLOCK` in `services/api/.env` so the API reads the contract's events from there. If `TicketNFT.json` changes, the contract's ABI changed: commit it with your contract change.

## Local Test Data

One command starts a fresh local environment: a new Hardhat node, the deploy, the database and API in Docker, and test data on both sides: the dev seed, plus mock data so every page looks lived in.

```bash
cd packages/contracts && npm run dev:fresh
```

Leave it running: the node keeps going in that terminal, and Ctrl+C stops it. Then, in a second terminal:

```bash
cd services/web && npm run dev
```

Every run starts from scratch: a new chain, and the database is reset and seeded again. `npm run dev:fresh -- --bare` leaves the mock data out, for only the dev seed the end-to-end tests use.

### One-time setup

1. `npm install` in `packages/contracts`, `services/api` and `services/web`.
2. Create the `.env` files (see the root README). In `services/api/.env`, point the API at the local node. The command checks these two values and stops if they're wrong, but never edits the file:
   ```
   RPC_URL=http://host.docker.internal:8545
   CONTRACT_ADDRESS=0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0
   ```
   The address is the same on every fresh node.
3. MetaMask: add a network with RPC URL `http://127.0.0.1:8545` and chain ID `31337`, then import the test accounts' private keys, printed at the end of `npm run dev:fresh`. These keys are public: never use them on Sepolia or mainnet.

Each run rebuilds the API image when needed and starts a new API container with fresh `node_modules`, so changes to `services/api/Dockerfile` or the API's dependencies are picked up with nothing to rebuild by hand. On Linux, the node listens on all network interfaces so the API container can reach it (Docker Desktop on Windows and macOS doesn't need this).

### What you get

| Account | Role | Starts with |
|---------|------|-------------|
| #0 | Admin | |
| #1 | Organizer of both events | |
| #2 | Attendee | 950 test USDC, 2 General Admission and 2 Early Bird tickets for event 1, on the event 2 guest list |
| #3 | Attendee | 1,000 test USDC, no tickets, not on the guest list |
| #4 | Scanner for event 1 | |

- **Event 1, Gala Opera Concert:** public sale. General Admission 15 USDC, VIP 28 USDC, Early Bird 10 USDC (sold out). 10% royalty, 2x resale cap, 4 tickets per wallet.
- **Event 2, Jazz at the Atrium:** same tiers, presale only, so #3 sees "not on the guest list".

That's the dev seed (`--bare`). The mock data (`services/api/prisma/mock-data.ts`) adds, on top of it:

- **14 more events on the chain** with pictures, by Sophie (#1) and Marcus (#5): 10 upcoming (one sold out, one almost, one in presale), one happening now, and 3 past ones with checked-in tickets. Plus a draft, an event waiting to publish and a draft without a picture.
- **Tickets for #2 and #6 to #9**, bought over the past weeks, some free tickets sent by the organizer, and #2 (Alex) with tickets for 8 events, 2 of them past. #3 (Jordan) still has none, for the empty My Tickets.
- **The Marketplace:** 7 resale listings, including a used past ticket sold as a collectible, and one ticket already resold to #2.
- **Admin:** two organizer requests waiting (#7, #8), one turned down (#9), and Marcus approved.
- #4 (Sam) can check in the event happening now.

| Account | Mock data role |
|---------|----------------|
| #5 | Marcus Bell, organizer: 6 events and a draft |
| #6 | Priya Shah, attendee: tickets, 3 resale listings |
| #7 | Noah Tremblay, attendee: tickets, 2 resale listings, organizer request waiting |
| #8 | Chloé Gagnon, attendee: tickets, organizer request waiting |
| #9 | Ethan Park, attendee: tickets, a resale listing, organizer request turned down |

Dates are relative to the day you run it, so the events stay upcoming. Accounts #10 to #19 have no profile, for trying sign-up. The pictures are drawings in `services/web/public/seed`, served by the web app (no IPFS); events you create yourself still upload their cover to Pinata.

Each run is a new chain, but MetaMask keeps the nonces it saved for each account. So the last step moves every test account's nonce to the number of seconds since 2026, ahead of anything MetaMask saved, and you don't need to clear its activity. If a transaction still fails with "nonce too high", select that account and the local network in MetaMask, then Settings > Developer tools > Delete activity and nonce data (it only clears the network you're on).

### Without Docker

1. Start the node and leave it running: `cd packages/contracts && npx hardhat node`
2. In a second terminal, deploy: `cd packages/contracts && npx hardhat run scripts/deploy.ts --network localhost`
3. In `services/api/.env`, set `RPC_URL=http://127.0.0.1:8545` and the `CONTRACT_ADDRESS` above. Then in `services/api`: `npx prisma migrate reset --force`, `npm run db:seed`, and `npm run dev`.
4. Once the API logs "Blockchain listener connected to contract", seed the chain: `cd packages/contracts && npx hardhat run scripts/seed.ts --network localhost`
5. For the mock data: in `services/api`, `npm run db:seed:mock`; then `cd packages/contracts && npx hardhat run scripts/seed-mock.ts --network localhost`; then in `services/api`, `npm run db:seed:mock -- --finish`.


## Deploy (Sepolia)

The `sepolia` network in `hardhat.config.ts` reads three settings. Each comes from Hardhat's configuration variables, which are stored on your computer outside the repo, or from an environment variable of the same name:

| Setting | What it is | Needed for |
|---|---|---|
| `DEPLOYER_PRIVATE_KEY` | The private key of the wallet that deploys. It becomes the contract's admin. Use a wallet made for this, with Sepolia ETH (the deploy uses about 5.3 million gas) | Deploying |
| `ETHERSCAN_API_KEY` | An API key from your etherscan.io account (API Keys page). One key works for Sepolia | Verifying |
| `SEPOLIA_RPC_URL` | Optional. Defaults to Pinax's keyless endpoint, `https://sepolia.rpc.pinax.network` | Both |

Set them once, from `packages/contracts`. Hardhat asks for each value, so it doesn't land in your shell history. Never commit them or paste them anywhere:

```bash
npx hardhat vars set DEPLOYER_PRIVATE_KEY
npx hardhat vars set ETHERSCAN_API_KEY
npx hardhat vars list
```

Deploy MockUSDC, then TicketNFT behind its UUPS proxy:

```bash
npx hardhat run scripts/deploy.ts --network sepolia
```

It prints the MockUSDC address, the TicketNFT address (the proxy, which is the address everything uses) and the deploy block, and writes them with the ABI to `services/web/src/contracts/` (`addresses.json`, `TicketNFT.json`). With a single key there's no second wallet to make an organizer: approve organizers from the admin page afterwards.

In the repo, those two files stay the local chain's: `dev:fresh` and the tests read `addresses.json`, and the hosted app takes the contract's address and chain from its settings (#206). So once you've noted what it printed, put them back:

```bash
git restore ../../services/web/src/contracts/
```

Verify both on Etherscan, with the addresses it printed:

```bash
npx hardhat verify --network sepolia <MockUSDC address>
npx hardhat verify --network sepolia <TicketNFT address>
```

For the proxy, the OpenZeppelin upgrades plugin verifies the implementation behind it and links the two, so Etherscan shows the contract's functions on the proxy's page.

## Contract Architecture

The contract inherits from:

- `ERC721Upgradeable` + `ERC721URIStorageUpgradeable` — NFT standard with per-token metadata
- `AccessControlUpgradeable` — Role-based permissions (ADMIN, ORGANIZER)
- `ERC2981Upgradeable` — Royalty standard for marketplace compatibility
- `UUPSUpgradeable` — Gas-efficient proxy upgrade pattern
- `ReentrancyGuardUpgradeable` — Protection against reentrancy on USDC transfers

## Key Design Decisions

- **Single contract for all events** — Simpler deployment and management for MVP. Per-event contracts are post-MVP.
- **USDC for payments** — Stable pricing vs ETH volatility.
- **Per-event scanner mapping** — Scanners are authorized per event, not globally. A scanner for event 1 cannot check in tickets for event 2.
- **Used tickets remain transferable** — Maintains full ERC-721 compatibility. Tickets stay permanently marked as used.
- **Price cap enforcement on-platform only** — Off-platform transfers (OpenSea, direct transferFrom) cannot enforce price caps.

## Known Limitations

- MockUSDC has 6 decimals like real USDC, but anyone can mint it: it's for the local chain and Sepolia only. Mainnet needs real USDC's address instead.
- Single admin wallet controls upgrade authority. Multisig governance is post-MVP.
- IPFS metadata pinned on Pinata free tier — not guaranteed long-term.
- No event cancellation or ticket burning mechanism in MVP.


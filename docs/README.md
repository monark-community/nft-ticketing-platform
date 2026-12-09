## NFTokenPass Documentation

Everything a new team needs to pick up NFTokenPass: the design documents, the links, the deployed contracts, the test accounts and the seed data. It describes version 0.2.0, the MVP built for [Monark](https://monark.io) in 2026.

![How the parts of NFTokenPass connect](./diagrams/system-architecture.png)

### Design documents

| Document | What it covers |
|---|---|
| [Requirements](./NFTokenPass_Requirements.docx) | What was asked for, where each requirement stands, the decisions, and the post-MVP features |
| [System Architecture](./NFTokenPass_System_Architecture.docx) | How the web app, wallet, contract, API, database, IPFS, Pinax and hosting fit together |
| [Smart Contract Design](./NFTokenPass_Smart_Contract_Design.docx) | The TicketNFT contract: rules, roles, functions, events, upgrades |
| [API Design](./NFTokenPass_API_Design.docx) | Sign-in, every endpoint, the blockchain listener, IPFS, settings |
| [Database Design](./NFTokenPass_Database_Design.docx) | The PostgreSQL tables and how they follow the chain |

The diagrams are also in [`diagrams/`](./diagrams): the [system](./diagrams/system-architecture.png), the [database tables](./diagrams/database-erd.png) and the [contract's structure](./diagrams/contract-structure.png).

### Links

| What | Where |
|---|---|
| Repository | https://github.com/monark-community/nft-ticketing-platform |
| Issue board | https://github.com/monark-community/nft-ticketing-platform/issues |
| Open pull requests | https://github.com/monark-community/nft-ticketing-platform/pulls |
| API reference (Swagger) | `/api/docs` on a running API, for example http://localhost:3001/api/docs |
| Figma file | https://www.figma.com/design/Jywx9v5Yl1smEUJ7jehdkY/NFTokenPass |
| What changed in each release | [CHANGELOG.md](../CHANGELOG.md) |
| Setup, scripts and local development | [README.md](../README.md), [DOCKER.md](../DOCKER.md) |
| Deploying the web app and API | [DEPLOYMENT.md](../DEPLOYMENT.md) |
| Contract setup, deploy and test data | [packages/contracts/README.md](../packages/contracts/README.md), [UPGRADES.md](../packages/contracts/UPGRADES.md) |
| Browser tests | [e2e/README.md](../e2e/README.md) |
| API tests | [services/api/test/README.md](../services/api/test/README.md) |

### Contracts on Sepolia

| Contract | Address |
|---|---|
| TicketNFT (proxy, the address everything uses) | [`0xadfae02c85f2b373D6c843d8BF9347eB3ebFec06`](https://sepolia.etherscan.io/address/0xadfae02c85f2b373D6c843d8BF9347eB3ebFec06) |
| TicketNFT (implementation behind the proxy) | [`0x0706dFD5196c1403e61782AAc358A8769E371c1c`](https://sepolia.etherscan.io/address/0x0706dFD5196c1403e61782AAc358A8769E371c1c) |
| MockUSDC (test USDC, 6 decimals) | [`0x8B9b015A8fAde291B9048D87f785c9223346bef4`](https://sepolia.etherscan.io/address/0x8B9b015A8fAde291B9048D87f785c9223346bef4) |

Both contracts are verified on Etherscan, so their code and functions can be read there. The contract is still upgradeable: upgrades have not been locked.

This is the demo's deployment, kept as a reference. To run the app, deploy your own copy (see the contracts README and `DEPLOYMENT.md`): the deploying wallet becomes its admin. On Sepolia, gas comes from a faucet, for example [Google's](https://cloud.google.com/application/web3/faucet/ethereum/sepolia), and test USDC from calling `mint` on your MockUSDC in Etherscan's "Write Contract" tab.

### Test accounts

**Never put a private key or a recovery phrase in the repository, an issue or a chat.** Addresses are safe to share.

`npm run dev:fresh` (in `packages/contracts`) starts a local Hardhat chain and gives these accounts their roles and data. It prints their private keys: they are Hardhat's public test keys, for the local chain only. Anyone can empty them on a real network.

| Account | Address | Role in the seed |
|---|---|---|
| #0 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | Admin |
| #1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | Sophie Martin, organizer of the seeded events |
| #2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | Alex Vance, attendee with tickets and test USDC, on the presale guest list |
| #3 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | Jordan Lee, attendee with test USDC and no tickets |
| #4 | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` | Sam Door, scanner |
| #5 to #9 | | Organizer and attendees with tickets, listings and organizer requests (mock data) |
| #10 to #19 | | No profile, for trying sign-up |

### Seed data

`dev:fresh` loads two events (Gala Opera Concert in public sale, Jazz at the Atrium in presale) and the five accounts above, then mock data: 14 more events on the chain (upcoming, sold out, in presale, happening now and past), drafts, tickets, 7 Marketplace listings and organizer requests. The details are in the contracts README, under "Local Test Data". Run `npm run dev:fresh -- --bare` for the two events only.

### Run, test and deploy

| Task | How |
|---|---|
| Run everything locally | Docker Desktop running, then `npm run dev:fresh` in `packages/contracts` and `npm run dev` in `services/web`; open http://localhost:3000 |
| Contract tests | `npx hardhat test` in `packages/contracts` |
| API tests | `npm run test:db:up` then `npm test` in `services/api` |
| Web unit tests | `npm test` in `services/web` |
| Browser tests | `npm test` in `e2e` (see its README) |
| Deploy the contract | `packages/contracts/README.md`, "Deploy (Sepolia)" |
| Deploy the web app and API | `DEPLOYMENT.md` |

Every pull request to `dev` or `main` runs the same checks in GitHub Actions.

# Deploying the Client Demo (#447)

The client demo runs the web app on **Vercel** and the API + PostgreSQL on **Render**. The browser
only talks to the web app's own https origin: Vercel rewrites `/api/*` to Render (see
`services/web/next.config.ts`), so the login cookie belongs to the web app's domain and sign-in
works in every browser, iPhones included.

> The steps below still need someone with Vercel and Render account access. Secrets belong in the
> hosts' environment settings only: never commit them or paste them into chat, issues or PRs.

## 1. Render: PostgreSQL and the API

### PostgreSQL

1. Create a **PostgreSQL** instance in **Virginia (US East)**. Create the API web service in the
   same region: Render's **Internal Database URL** only works within one region, and a service's
   region can't be changed after creation. Virginia is closest to us and next to Washington, D.C.,
   where Vercel runs the app's server code by default; Frankfurt would add a round trip across the
   Atlantic to every API call.
2. Copy its **Internal Database URL** (the API runs in Render too, so the internal URL is enough).
3. Note the free-tier limits: the database expires **30 days after creation** (and is deleted 14
   days later) and has **no backups**. Keep a local dump if the data matters.

### API web service

1. Create a **Web Service** from this repository in **Virginia (US East)**, the same region as the
   database.
2. Root directory: `services/api`.
3. Runtime: Node. Build command:

   ```bash
   npm ci && npx prisma generate && npm run build
   ```

4. Start command (applies the committed migrations on every boot, then starts the API):

   ```bash
   npm run db:migrate:deploy && npm start
   ```

5. Health check path: `/health`.
6. Add these environment variables (values from the hosts' dashboards, not from the repo):

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | the Render PostgreSQL **Internal Database URL** |
   | `JWT_SECRET` | a long random secret |
   | `JWT_EXPIRES_IN` | `1h` (or the team's choice) |
   | `PINATA_JWT` | the Pinata JWT |
   | `PINATA_GATEWAY` | e.g. `gateway.pinata.cloud` |
   | `RPC_URL` | the Pinax Sepolia RPC URL |
   | `CONTRACT_ADDRESS` | the deployed TicketNFT address |
   | `CONTRACT_DEPLOY_BLOCK` | the block the contract was deployed in (`deployBlock` in `services/web/src/contracts/addresses.json`) |
   | `CHAIN_ID` | `11155111` (Sepolia) |
   | `ADMIN_WALLET` | the admin wallet address |
   | `FRONTEND_URL` | the Vercel web app URL (CORS + credentials) |
   | `TRUST_PROXY` | `2` — Vercel forwards to Render, Render forwards to the API |
   | `AUTH_RATE_LIMIT_MAX` | optional; raise it for the demo if sign-ins are frequent |
   | `PUBLIC_RATE_LIMIT_MAX` | optional; raise it for the demo if the audience is large |

7. Deploy from the `dev` branch first. After the release, switch the service's branch to `main`.
8. Confirm the migrations ran: `GET https://<api>.onrender.com/health` returns `{ "status": "ok" }`.
9. Render's free web service sleeps after about **15 minutes idle** and takes about a minute to
   wake. Open the app a few minutes before the meeting.

## 2. Vercel: the web app

1. Import this repository into Vercel.
2. **Root Directory**: `services/web`. Framework: Next.js (auto-detected).
3. Install/build commands: `npm ci` / `npm run build` (defaults are fine).
4. Add these environment variables for Production (and Preview if wanted):

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_API_URL` | the web app's own https origin, e.g. `https://<app>.vercel.app` |
   | `API_ORIGIN` | the Render API origin, e.g. `https://<api>.onrender.com` |
   | `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | a real WalletConnect project ID |
   | `NEXT_PUBLIC_IPFS_GATEWAY` | your dedicated Pinata gateway, `https://<your_gateway>.mypinata.cloud` (Pinata > Gateways), with no trailing slash |
   | `NEXT_PUBLIC_TICKET_NFT_ADDRESS` | the deployed TicketNFT address (the proxy, printed by the deploy) |
   | `NEXT_PUBLIC_TICKET_NFT_CHAIN_ID` | `11155111` (Sepolia) |

   `API_ORIGIN` is **server-only** (the rewrite reads it); do not rename it to `NEXT_PUBLIC_*`.
   `NEXT_PUBLIC_API_URL` must be the Vercel origin, **not** the Render URL: that is what keeps the
   login cookie on the web app's domain. Use the dedicated Pinata gateway, not the public
   `gateway.pinata.cloud`: our covers didn't load from the public one (#448).

   Set both `NEXT_PUBLIC_TICKET_NFT_*` values or neither: half a setting, an address that isn't one,
   or another chain stops the build with a message. Without them, the app uses `addresses.json`,
   which is the local chain's. Like every `NEXT_PUBLIC_` value, they go into the build, so redeploy
   after setting them.

5. Deploy from `dev` first. After the release, switch the production branch to `main` in
   **Settings → Git**.
6. In [WalletConnect Cloud](https://cloud.walletconnect.com), open the project and add the Vercel
   domain (and `http://localhost:3000` for local development) to the allowed domains.

## 3. Secrets

- Keep every value above in the Vercel/Render dashboards.
- Never commit `.env`, never put a secret in the repository, an issue, a PR or chat.
- Rotate a secret immediately if it is exposed.

## 4. Verification checklist

- [ ] `https://<app>.vercel.app` loads over https.
- [ ] `GET https://<app>.vercel.app/api/events` returns the events list as JSON (the rewrite works).
- [ ] Sign in works on desktop and on an iPhone; the session survives a refresh.
- [ ] `/scan` opens the camera over https.
- [ ] A request from the deployed app shows the visitor's address in `req.ip`, not Vercel's or
      Render's proxy address. `services/api/test/trustProxy.test.ts` covers the setting; in Render,
      check the logs from a real browser request (add a temporary `req.ip` log if needed).
- [ ] The rate limiters still reject abuse and do not reject ordinary demo traffic.
- [ ] The API migrations are applied and the events/tickets from the demo are present.
- [ ] WalletConnect connects from the Vercel domain.
- [ ] The Render API is awake a few minutes before the meeting (free tier sleeps when idle).

## 5. Remaining manual steps

These require account access and are not done by the repository:

- [ ] Create the Render PostgreSQL instance and the API web service.
- [ ] Add all API environment variables and set `TRUST_PROXY=2`.
- [ ] Create the Vercel project with root directory `services/web`.
- [ ] Add all web environment variables and set `NEXT_PUBLIC_API_URL` to the Vercel origin.
- [ ] Add the Vercel domain to the WalletConnect project's allowed domains.
- [ ] Deploy `dev` now; switch both hosts to `main` after the release.
- [ ] Run the verification checklist above.

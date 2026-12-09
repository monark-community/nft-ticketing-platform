# Deploying the Client Demo (#447)

The client demo runs the web app on **Vercel** and the API + PostgreSQL on **Render**. The browser
only talks to the web app's own https origin: Vercel rewrites `/api/*` to Render (see
`services/web/next.config.ts`), so the login cookie belongs to the web app's domain and sign-in
works in every browser, iPhones included.

> The steps below still need someone with Vercel and Render account access. Secrets belong in the
> hosts' environment settings only: never commit them or paste them into chat, issues or PRs.

## 1. Render: PostgreSQL and the API

### PostgreSQL

1. Create a **PostgreSQL** instance in **Virginia (US East)**, and choose **PostgreSQL 15**, not
   Render's default 18. The app is developed and tested on 15: `docker-compose.yml`,
   `services/api/docker-compose.test.yml` and CI all use `postgres:15-alpine`. Create the API web
   service in the same region: Render's **Internal Database URL** only works within one region, and
   a service's region can't be changed after creation. Virginia is closest to us and next to
   Washington, D.C., where Vercel runs the app's server code by default; Frankfurt would add a
   round trip across the Atlantic to every API call.
2. Copy its **Internal Database URL** into `DATABASE_URL` on the API web service. The password is
   already part of that URL, so there is no separate password variable. The **External Database
   URL** is only for connecting from your machine (`psql`, Prisma Studio, `pg_dump`); if you use it,
   keep `?sslmode=require`, because Render requires SSL for external connections. Resetting the
   database password changes both URLs: update `DATABASE_URL` and restart the API.
3. Note the free-tier limits: the database expires **30 days after creation** (and is deleted 14
   days later) and has **no backups**. Keep a local dump if the data matters.

### API web service

1. Create a **Web Service** from this repository in **Virginia (US East)**, the same region as the
   database. Choose **Node** as the runtime, not Docker: the API's Dockerfile runs the development
   server (`npm run dev`), not a production build.
2. Root directory: `services/api`.
3. Build command:

   ```bash
   npm ci --include=dev && npx prisma generate && npm run build
   ```

   `--include=dev` matters: `NODE_ENV=production` makes npm skip `devDependencies`, which include
   the TypeScript compiler and the Prisma CLI, so a plain `npm ci` fails the build.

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
   | `PINATA_GATEWAY` | the gateway's hostname only, e.g. `gateway.pinata.cloud` or `<your_gateway>.mypinata.cloud`; no `https://` |
   | `RPC_URL` | `https://sepolia.rpc.pinax.network` (Pinax's keyless Sepolia endpoint) |
   | `CONTRACT_ADDRESS` | the deployed TicketNFT **proxy** address, printed as `TicketNFT deployed to:` |
   | `CONTRACT_DEPLOY_BLOCK` | the block printed as `TicketNFT deploy block:` by the Sepolia deploy |
   | `CHAIN_ID` | `11155111` (Sepolia) |
   | `ADMIN_WALLET` | the admin wallet address |
   | `FRONTEND_URL` | the Vercel web app URL (CORS + credentials) |
   | `TRUST_PROXY` | `2` — Vercel forwards to Render, Render forwards to the API |
   | `AUTH_RATE_LIMIT_MAX` | optional; raise it for the demo if sign-ins are frequent |
   | `PUBLIC_RATE_LIMIT_MAX` | optional; raise it for the demo if the audience is large |

   Use the Sepolia deploy output for `CONTRACT_ADDRESS` and `CONTRACT_DEPLOY_BLOCK`, not
   `services/web/src/contracts/addresses.json`: that file holds the local chain's values
   (`0x9fE467...` and block `3`). With those, the listener asks Sepolia for logs from block 3 and
   Pinax rate-limits it; the logs repeat `Blockchain listener: could not read or save new events`
   every few seconds. The address must be the proxy, not the implementation.

   `PINATA_JWT` is server-only. `PINATA_GATEWAY` is separate from the web app's
   `NEXT_PUBLIC_IPFS_GATEWAY` (section 2): the API uses the former, the browser uses the latter.

7. Deploy from the `dev` branch first. After the release, switch the service's branch to `main`.
8. Confirm it works:
   - `GET https://<api>.onrender.com/health` returns `{ "status": "ok" }`.
   - `GET https://<api>.onrender.com/db-health` returns `{ "status": "ok" }`.
   - `GET https://<api>.onrender.com/api/events` returns the events list as JSON.
   - The logs show the migrations applied, `Blockchain listener connected to contract 0x...`, and
     `reading blocks <deploy block> to <head>`. The first number must be the Sepolia deploy block,
     not `3`.
9. Render's free web service sleeps after about **15 minutes idle** and takes about a minute to
   wake. Open the app a few minutes before the meeting.

## 2. Vercel: the web app

1. Import this repository into Vercel.
2. **Root Directory**: `services/web`. Framework: Next.js (auto-detected).
3. Install/build commands: `npm ci` / `npm run build` (defaults are fine).
4. Add these environment variables for the environment that builds the branch you deploy. Vercel
   scopes variables per environment: a `dev` deployment uses **Preview** unless `dev` is the
   production branch (Settings → Git), in which case it uses **Production**. Set both
   `NEXT_PUBLIC_TICKET_NFT_*` values in the same target: one in Production and the other in Preview
   leaves each deployment with half a setting.

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_API_URL` | the web app's own https origin, e.g. `https://<app>.vercel.app` |
   | `API_ORIGIN` | the Render API origin, e.g. `https://<api>.onrender.com`, with no trailing slash |
   | `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | a real WalletConnect project ID |
   | `NEXT_PUBLIC_IPFS_GATEWAY` | your dedicated Pinata gateway, `https://<your_gateway>.mypinata.cloud` (Pinata > Gateways), with no trailing slash |
   | `NEXT_PUBLIC_TICKET_NFT_ADDRESS` | the deployed TicketNFT address (the proxy, printed by the deploy) |
   | `NEXT_PUBLIC_TICKET_NFT_CHAIN_ID` | `11155111` (Sepolia) |

   Only the variables in this table belong on Vercel. `DATABASE_URL`, `JWT_SECRET`, `PINATA_JWT`,
   `PINATA_GATEWAY`, `RPC_URL`, `CONTRACT_ADDRESS`, `CONTRACT_DEPLOY_BLOCK`, `ADMIN_WALLET`,
   `FRONTEND_URL` and `TRUST_PROXY` are API settings: keep them on Render.

   `API_ORIGIN` is **server-only, but not secret**: it is the API's public URL. The point of not
   prefixing it with `NEXT_PUBLIC_` is to keep the browser on the Vercel origin; the rewrite reads
   it on the server. Changing it needs a new Vercel deployment because `next.config.ts` bakes the
   rewrite into the build.

   `NEXT_PUBLIC_API_URL` must be the Vercel origin, **not** the Render URL: that is what keeps the
   login cookie on the web app's domain. Use the dedicated Pinata gateway, not the public
   `gateway.pinata.cloud`: our covers didn't load from the public one (#448). Replace
   `<your_gateway>` with the real hostname from Pinata > Gateways, and leave the trailing slash off.

   Set both `NEXT_PUBLIC_TICKET_NFT_*` values or neither: half a setting, an address that isn't one,
   or another chain stops the build with a message. A variable that exists but has an empty value
   counts as missing, so remove blank placeholders. Without them, the app uses `addresses.json`,
   which is the local chain's. Like every `NEXT_PUBLIC_` value, they go into the build, so redeploy
   after setting them.

5. Deploy from `dev` first. After the release, switch the production branch to `main` in
   **Settings → Git**.
6. In [Reown](https://dashboard.reown.com) (formerly WalletConnect Cloud), open the project and add
   the Vercel domain (and `http://localhost:3000` for local development) to the allowed domains.

## 3. Secrets

- Keep every value above in the Vercel/Render dashboards.
- Never commit `.env`, never put a secret in the repository, an issue, a PR or chat.
- Rotate a secret immediately if it is exposed.

## 4. Verification checklist

- [ ] `https://<app>.vercel.app` loads over https.
- [ ] `GET https://<app>.vercel.app/api/events` returns the events list as JSON (the rewrite works).
- [ ] The Render API's `/health` and `/db-health` both return `{ "status": "ok" }`.
- [ ] The Render logs show `Blockchain listener connected to contract 0x...` and a
      `reading blocks <deploy block> to <head>` range that starts at the Sepolia deploy block, not
      `3`; `could not read or save new events` does not repeat.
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

- [ ] Create the Render PostgreSQL instance (PostgreSQL 15) and the API web service (Node, not
      Docker).
- [ ] Add all API environment variables and set `TRUST_PROXY=2`.
- [ ] Put the Sepolia contract address and deploy block in Render, not the local values from
      `addresses.json`.
- [ ] Create the Vercel project with root directory `services/web`.
- [ ] Add all web environment variables and set `NEXT_PUBLIC_API_URL` to the Vercel origin.
- [ ] Add the Vercel domain to the Reown project's allowed domains.
- [ ] Deploy `dev` now; switch both hosts to `main` after the release.
- [ ] Run the verification checklist above.

## 6. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Vercel build: `Set both NEXT_PUBLIC_TICKET_NFT_ADDRESS and NEXT_PUBLIC_TICKET_NFT_CHAIN_ID, or neither.` | One of the two is missing or empty for the environment that built this branch, or the two are set in different targets. | Check both names in the Vercel project's environment settings for this deployment's target (Production or Preview). Fill empty values or delete the unused variable, then redeploy. |
| Vercel build: `NEXT_PUBLIC_TICKET_NFT_ADDRESS isn't an address` | The value is not the `0x...` proxy address. | Use the proxy address printed by the deploy; no quotes or angle brackets. |
| Vercel build: `NEXT_PUBLIC_TICKET_NFT_CHAIN_ID must be 11155111 ...` | The value is not Sepolia's chain ID. | Set it to `11155111` (not `sepolia`, `1` or `11155111n`). |
| Render build: `Cannot find module 'typescript'` or `prisma: not found` | `NODE_ENV=production` made `npm ci` skip the devDependencies that contain the build tools. | Use `npm ci --include=dev && npx prisma generate && npm run build`. |
| Render logs: `Blockchain listener: could not read or save new events, trying again` | Usually the API is pointed at the local contract settings, or `CONTRACT_ADDRESS` is a placeholder. `CONTRACT_DEPLOY_BLOCK=3` makes it scan Sepolia from block 3 and Pinax rate-limits it. It can also be a database problem. | Check the startup logs for `connected to contract ...` and `reading blocks ...`. Set the Sepolia proxy address and deploy block from the deploy output, not `addresses.json`. If the range is correct, check `/db-health` and the migrations. |
| Render logs: `CONTRACT_DEPLOY_BLOCK is not set, so events from before now are not read` | The variable is missing, empty or not a number. | Set it to the Sepolia deploy block. |
| Render logs: `Blockchain listener not started: RPC_URL or CONTRACT_ADDRESS is missing` | One of the two is missing. | Set `RPC_URL=https://sepolia.rpc.pinax.network` and the Sepolia proxy address. |
| Render logs: `the RPC is rate limiting` | The listener is catching up over too many blocks, usually because the deploy block is the local `3`, or Pinax is throttling. | Correct `CONTRACT_DEPLOY_BLOCK`; the listener retries with backoff, but it can't catch up from block 3. |
| Render `/db-health` fails | Wrong `DATABASE_URL`, or the database and API are in different regions. | Use the **Internal Database URL** from the Render database in the same region, and let the start command run the migrations. |
| The first request after a while times out | The free web service was asleep. | Open the app a few minutes before the demo; the free tier takes about a minute to wake. |
| Event covers don't load | `NEXT_PUBLIC_IPFS_GATEWAY` is missing or wrong. | Use the dedicated Pinata gateway (`https://<your_gateway>.mypinata.cloud`, no trailing slash) and redeploy. |
| WalletConnect fails on the deployed app | The Vercel domain is not in the Reown project's allowed domains. | Add it in [Reown](https://dashboard.reown.com), under the project's allowed domains. |

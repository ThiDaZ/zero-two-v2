# Deploying Zero Two

| Part | Where | Cost | Deploys from |
|---|---|---|---|
| Bot | **Render** background worker (`render.yaml`), Singapore | $7/mo (Starter) | `main` |
| Admin | **Vercel** (`apps/admin`), functions in Singapore (`apps/admin/vercel.json`) | free (Hobby: personal, non-commercial use) | `main` |
| Database | **Neon** (already set up), Singapore | free tier | — |

Merging `dev` into `main` deploys both. Never put secrets in the repo: paste them into each dashboard.

## 0. Before the first deploy

1. **Merge** this PR into `dev`, then `dev` into `main`.
2. **Slash commands for every server.** With `DISCORD_GUILD_ID` set, `/relationship` and `/forget` exist only in that one server. Register them globally once from your laptop: empty `DISCORD_GUILD_ID` in `.env`, then run `pnpm commands:deploy`. Global commands can take a while to show up.
3. **Recommended: a separate dev bot.** Production and your laptop must not share a token. Thanks to the `bot_lease` lock they can't both reply (the second one just waits), but then your local bot never connects while production runs.
   - Discord Developer Portal → New Application "Zero Two Dev" → Bot → enable **Message Content Intent** → copy its token into your local `.env`.
   - Optional but wise: a **Neon branch** (Neon console → Branches → New branch `dev`), with its pooled URL in your local `.env`, so testing doesn't write into production data.

## 1. Render (bot)

1. render.com → **New → Blueprint** → connect GitHub → pick `ThiDaZ/zero-two-v2`. Render reads `render.yaml`.
2. It asks for the secrets (only this once). Copy the values from your `.env`:
   `DISCORD_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL` (the **pooled** Neon URL), `AI_MODEL`, `AI_FALLBACK_MODEL`.
3. Add a card (Starter worker, $7/mo) → **Apply**.
4. Watch the logs. Each deploy runs migrations (`drizzle-kit migrate`) before the new version starts. Expect:
   - `[lease] another instance is running (omarchy); waiting…` while your laptop bot runs. **Stop the laptop bot (Ctrl+C)** and within ~5 seconds you'll see:
   - `[lease] acquired (render:…)`, then `[bot] logged in as Zero Two#…` and `[guilds] synced N server(s)`.

Later changes: service → **Environment** (it redeploys). On every deploy Render keeps the old instance for ~60s; the lease makes the new one wait until the old one has disconnected, so she pauses for a few seconds but never replies twice.

## 2. Vercel (admin)

1. vercel.com → **Add New → Project** → import `ThiDaZ/zero-two-v2`.
2. **Root Directory: `apps/admin`** (Framework: Next.js, detected). Leave the build and install commands as default.
3. **Environment Variables** (tick **Production** only, so preview deployments stay locked):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the pooled Neon URL |
   | `ADMIN_USER` | your admin username |
   | `ADMIN_PASSWORD` | a **new, long** password: the admin is on the public internet now |
   | `ADMIN_SESSION_SECRET` | a new random value: `openssl rand -base64 48` |
   | `DISCORD_CLIENT_ID` | for the *Add to server* button |
   | `DATABASE_POOL_MAX` | `3` |
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1` (uses the repo's pnpm 12.29 instead of guessing from the lockfile) |
   | `ADMIN_TIMEZONE` | optional, defaults to `Asia/Colombo` |

4. **Deploy.** Then Settings → **Build and Deployment** → Node.js **24.x**, and Settings → **Git** → Production Branch **`main`**.
5. Open `https://<project>.vercel.app` and log in. Servers should list her servers; Usage should say **Live**.

Notes:
- Vercel functions run in `sin1`, next to Neon. On Hobby they stop after 300s, so the live Usage stream reconnects every ~5 minutes on purpose; the page stays "Live".
- A new session secret signs everyone out (just you).

## Updating

`feature/*` → PR into `dev` → PR `dev` into `main` → both redeploy. Migrations run on Render's pre-deploy. They only ever add things, so the admin keeps working if Vercel finishes first.

## If something breaks

| Symptom | Check |
|---|---|
| Bot never says `logged in` | Render logs. `waiting to take over…` means another instance (your laptop?) holds the lease; stop it. If it crashed, the lease frees itself after 45s. |
| She replies twice | Two different apps/tokens can't cause this; two processes with the *same* token can't both connect. Check nothing old (e.g. an earlier host) still runs v1 code without the lease. |
| Admin shows "The admin is locked" | `ADMIN_PASSWORD` / `ADMIN_SESSION_SECRET` missing in Vercel (Production). |
| Admin pages error | `DATABASE_URL` in Vercel; Vercel → Logs. |
| Vercel build picks the wrong pnpm | `ENABLE_EXPERIMENTAL_COREPACK=1` set, then redeploy. |

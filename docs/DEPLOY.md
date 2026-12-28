# Deploying Zero Two

| Part | Where | Cost | Deploys from |
|---|---|---|---|
| Bot | **Render** free web service (`render.yaml`), Singapore, kept awake by **UptimeRobot** | free | `main` |
| Admin | **Vercel** (`apps/admin`), functions in Singapore (`apps/admin/vercel.json`) | free (Hobby: personal, non-commercial use) | `main` |
| Database | **Neon** (already set up), Singapore | free tier | — |

Merging `dev` into `main` deploys both. Never put secrets in the repo: paste them into each dashboard.

## 0. Before the first deploy

1. **Merge** this PR into `dev`, then `dev` into `main`.
2. **Slash commands:** nothing to do. The bot registers them for every server when it starts (Render logs: `[commands] registered 2 globally`). You can delete `DISCORD_GUILD_ID` from your `.env`; it's no longer used.
3. **Recommended: a separate dev bot.** Production and your laptop must not share a token. Thanks to the `bot_lease` lock they can't both reply (the second one just waits), but then your local bot never connects while production runs.
   - Discord Developer Portal → New Application "Zero Two Dev" → Bot → enable **Message Content Intent** → copy its token into your local `.env`.
   - Optional but wise: a **Neon branch** (Neon console → Branches → New branch `dev`), with its pooled URL in your local `.env`, so testing doesn't write into production data.

## 1. Render (bot)

The free tier has no background workers, so the bot runs as a **free web service** with a tiny health server:

| Endpoint | Answers | Used by |
|---|---|---|
| `/live` | 200 whenever the process is up (also while it waits for the lease) | Render's health check, so deploys can go live |
| `/health` | 200 only when she's connected to Discord, otherwise 503 with the phase (`standby`, `disconnected`…) | UptimeRobot: keeps her awake **and** emails you when she's offline |

1. render.com → **New → Blueprint** → connect GitHub → pick `ThiDaZ/zero-two-v2`. Render reads `render.yaml`.
2. It asks for the secrets (only this once). Copy the values from your `.env`:
   `DISCORD_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL` (the **pooled** Neon URL), `AI_MODEL`, `AI_FALLBACK_MODEL`.
3. **Apply.** Each start runs migrations (`drizzle-kit migrate`), then the bot. Expect in the logs:
   - `[health] listening on :10000 (/live, /health)`
   - `[lease] acquired (render:…)`, then `[bot] logged in as Zero Two#…`, `[commands] registered 2 globally` and `[guilds] synced N server(s)`.
   - If it says `another instance is running (…); waiting…`, something else with the same token holds the lease (your laptop, or the old worker). Stop that one and it takes over within ~5 seconds.
4. **Keep her awake with UptimeRobot** (free plan):
   - uptimerobot.com → **New monitor** → type **HTTP(s)**
   - URL: `https://<your-service>.onrender.com/health` (the URL is at the top of the service page)
   - Interval: **5 minutes** (Render sleeps after 15 minutes without requests)
   - Alert contact: your email. You'll hear about it if she's down.

### Switching from the paid worker (if you created it before this change)

Render can't change an existing worker into a web service, so:

1. Render → the old **zero-two-bot** worker → Settings → **Delete Web Service / Delete Worker**. She goes offline for a few minutes.
2. Blueprints → your blueprint → **Manual sync**. It creates the free web service and asks for the secrets again.
3. Add the UptimeRobot monitor (step 4 above).

### Limits of the free plan

- **750 free hours per Render workspace per month.** One always-on service uses ~744 h in a 31-day month, so don't run any other free service in the same workspace. If the hours run out, Render suspends free services until the 1st.
- If Render restarts the instance, she can be offline for up to ~6 minutes (the next ping plus about a minute to boot).
- 0.1 CPU: fine for her, replies may be a touch slower.
- To go always-on: switch to the Starter worker ($7/mo, see the comment at the top of `render.yaml`).

Later changes: service → **Environment** (it redeploys). On every deploy Render keeps the old instance for ~60s; the lease makes the new one wait until the old one has disconnected, so she pauses for a few seconds but never replies twice. UptimeRobot may report that short pause as a blip.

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
   | `DISCORD_CLIENT_ID` | for the *Add to server* button and Discord login |
   | `DATABASE_POOL_MAX` | `3` |
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1` (uses the repo's pnpm 12.29 instead of guessing from the lockfile) |
   | `ADMIN_TIMEZONE` | optional, defaults to `Asia/Colombo` |
   | `GEMINI_API_KEY` | optional, only so the Lore page's *Try a message* box can test meaning search (the bot uses its own) |

4. **Deploy.** Then Settings → **Build and Deployment** → Node.js **24.x**, and Settings → **Git** → Production Branch **`main`**.
5. Open `https://<project>.vercel.app` and log in. Servers should list her servers; Usage should say **Live**.

### Switch the admin to Discord login

The password keeps working until all of this is set, so you can't lock yourself out.

1. Discord Developer Portal → your application → **OAuth2** → Redirects → add `https://<project>.vercel.app/api/auth/discord/callback` → Save.
2. On the same page, **Client Secret** → Reset Secret → copy it.
3. Vercel → Settings → Environment Variables (**Production** only): `DISCORD_CLIENT_SECRET`, `ADMIN_OWNER_DISCORD_ID` (your Discord user ID), and `ADMIN_PASSWORD_LOGIN` = `on` as a safety net. Redeploy.
4. Log out, then **Log in with Discord**. Once that works, delete `ADMIN_PASSWORD_LOGIN` and redeploy: the password is off now. Set it to `on` again if Discord login ever breaks.

Notes:
- Vercel functions run in `sin1`, next to Neon. On Hobby they stop after 300s, so the live Usage stream reconnects every ~5 minutes on purpose; the page stays "Live".
- A new session secret ends password sessions. To end others, use **Devices → Log out everywhere else**.

## Updating

`feature/*` → PR into `dev` → PR `dev` into `main` → both redeploy. Migrations run when the bot starts on Render. They only ever add things, so the admin keeps working if Vercel finishes first.

## If something breaks

| Symptom | Check |
|---|---|
| Bot never says `logged in` | Render logs. `waiting to take over…` means another instance (your laptop, an old worker) holds the lease; stop it. If she crashed on Render, the new one takes over within about 3 minutes. If the holder was somewhere else, stop it there. |
| Neon runs out of compute hours | The free plan has 100 CU-hours a month (about 400 hours awake) and then stops the database until the next period. In production the bot lets it sleep. A **local** bot (`pnpm dev`) polls and keeps it awake, so stop it when you're done. An open Usage page does too. Check Neon → Monitoring. |
| She goes offline for a while | UptimeRobot monitor paused, or the wrong URL? It must hit `/health` on the Render URL every 5 min. Check the free hours in Render → Billing. |
| Render deploy fails with "no open ports" | The service isn't getting `PORT`. It must be a **web** service (not a worker) on this setup. |
| She replies twice | Two different apps/tokens can't cause this; two processes with the *same* token can't both connect. Check nothing old (e.g. an earlier host) still runs v1 code without the lease. |
| Admin shows "Admin is locked" | Neither login is set up in Vercel (Production): add the Discord login or password variables. |
| Discord says "Invalid OAuth2 redirect_uri" | The redirect in the Developer Portal must match the address you opened exactly, including `https`. |
| "This Discord account doesn't have access" | `ADMIN_OWNER_DISCORD_ID` isn't the ID of the account you used. |
| Admin pages error | `DATABASE_URL` in Vercel; Vercel → Logs. |
| Vercel build picks the wrong pnpm | `ENABLE_EXPERIMENTAL_COREPACK=1` set, then redeploy. |

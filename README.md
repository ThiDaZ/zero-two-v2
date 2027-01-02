# Zero Two V2

[![CI](https://github.com/ThiDaZ/zero-two-v2/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/ThiDaZ/zero-two-v2/actions/workflows/ci.yml)

A Discord AI chat bot with Zero Two's personality (*Darling in the FranXX*). Each member gets their own memory and a relationship meter, and there's a web admin.

> **Fan project.** Zero Two and *Darling in the FranXX* belong to their respective owners (TRIGGER / CloverWorks / A-1 Pictures / Aniplex). This project isn't affiliated with or endorsed by them. All dialogue examples and lore text in this repo are original. The bot tells people it's an AI when they sincerely ask.

## Stack
- **Monorepo:** pnpm workspaces + Turborepo
- **Bot:** Node + TypeScript + discord.js v14 (`apps/bot`)
- **Admin:** Next.js 16 (full-stack, server actions) + Ant Design 6 (`apps/admin`)
- **DB:** Postgres on Neon, using Drizzle ORM (`packages/db`)
- **AI:** Gemma 4 (`gemma-4-26b-a4b-it`) via the Gemini API, with automatic fallback to `gemini-3.1-flash-lite` when Gemma is overloaded, slow or retired. Both sit behind a swappable provider (`packages/ai`).

```
apps/
  bot/        discord.js bot: events/, commands/ (/relationship, /memories, /birthday, /zerotwo, /forget)
  admin/      Next.js admin: members, memories, affection, persona editor
packages/
  db/         Drizzle schema, Postgres client, migrations (drizzle/)
  core/       relationship meter + memory service (shared by bot & admin)
  ai/         persona, prompt builder, model-output parser, providers/
  config/     shared tsconfig + root .env loader
```

## Setup
1. **Install:** `pnpm install`
2. **Env:** `cp .env.example .env`, then fill in:
   - `DISCORD_TOKEN`, plus `DISCORD_CLIENT_ID` (only for the admin's *Add to server* button). In the Discord Developer Portal → Bot, enable the **Message Content Intent**.
   - `GEMINI_API_KEY` from https://aistudio.google.com/apikey
   - `DATABASE_URL`: Neon → your project → Connect → connection string
   - **Admin login with Discord:** `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `ADMIN_OWNER_DISCORD_ID` (your own Discord user ID; only that account gets in). In the Developer Portal → OAuth2, add the redirect `http://localhost:3100/api/auth/discord/callback`.
   - **Emergency password:** `ADMIN_USER`, `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` (32+ random characters, `openssl rand -base64 32`). Works while Discord login isn't set up, or with `ADMIN_PASSWORD_LOGIN=on`. After 5 wrong tries from one IP within 15 minutes, it's blocked until the 15 minutes are over.
3. **Database:** `pnpm db:migrate`, then `pnpm lore:seed` to load her Darling in the FranXX lore
4. **Slash commands:** nothing to do. The bot registers `/relationship`, `/memories`, `/birthday`, `/zerotwo` and `/forget` for every server each time it starts (and removes old server-only copies). To try a command change instantly in one test server: `pnpm commands:deploy --guild <serverId>`; `--clear-guild <serverId>` removes it again.
5. **Run:** `pnpm dev` starts the bot and the admin (http://localhost:3100). Use `pnpm dev:bot` or `pnpm dev:admin` for just one.

Invite the bot with the **Add to server** button on the admin's Servers page.

## How she replies
- **When she answers** is set per server in the admin's **Servers** page: *Off*, *Mentions only* (default for new servers), *Mentions + chat channels*, or *Chat channels only*, plus ignored channels, "respond to her name" (`zero two` / `02`, not times like `02:30`) and a per-person cooldown. Threads follow their parent channel. DMs have one global on/off switch. The bot syncs every server and its channels (on startup, join, leave and channel edits), so servers show up even before anyone talks to her there. Changes reach the bot within 30 seconds. Memory and relationship stay **global per user** across servers.
- **First-time setup:** when she joins a server she posts one welcome message with a **Set me up** button (in the system messages channel, or the first text channel she can write in; no pings, once per server ever). The button and `/zerotwo setup` open a private three-step setup: where she talks, announcements channel, then extras and the mod role. It ends with a summary and warns about missing channel permissions. Without setup she answers mentions.
- **Who can set her up:** members with **Manage Server** (so the owner, administrators and whoever invited her), plus one **mod role** they can pick. Mods can't change that role. This is checked on every click. Discord shows `/zerotwo` to members with *Manage Messages*; if your mods don't have it, allow the command for their role in Server Settings → Integrations.
- **`/zerotwo settings`** lets the same people set up their own server from Discord: reply mode, chat and ignored channels, announcements channel, cooldown, name trigger and little touches. Only they see the menu, each change is saved right away with the same rules as the admin, and both show the same settings. Hourly limits and the cost cap stay in the admin, because they protect the quota all servers share.
- **Hourly limits** (quota guard): she replies at most **30 times per member** and **150 times per server** in any 60 minutes (DMs: the member limit), so one busy server can't use up the shared free AI quota. Over a limit she says so **once, in character** (with how long to wait), then stays quiet until the hour frees up; no model call is made. Change the limits per server on its Servers page (empty = default); the Usage page lists who hit a limit in the last 7 days.
- **Cost budgets:** caps on *estimated* spend (paid rates; on the free tier you pay $0): **$0.10 per hour** and **$1 per day** globally by default (Usage → Budget), plus an optional cost cap per server (its Servers page). When a cap is reached she **doesn't stop**: she switches to free models only (Gemma) until spending drops below it, and only if those are busy too does she say so in character. Every model call records its server and member, so the server page's **Limits & cost** card shows replies this hour vs the limit, when it frees up, the most active members, and the cost this hour / last 24 h; the Usage page shows spend per server. When Gemini rate-limits a model, that model is skipped for as long as the API asks (`retryDelay`) and the next one in the chain answers.
- **Announcements** (admin → **Announcements**): post a *Maintenance* notice, an *Update* with a version number and what's new, or a general *Notice* to every server, now or scheduled up to 30 days ahead, with a live Discord-style preview. Each server picks its announcements channel on its Servers page; servers without one get nothing. The admin only saves it; the bot posts it within a few seconds, never pings anyone, and records each server's result (with a link to the message, or why it failed). A maintenance notice can post **“back online”** automatically once a *new version* of the bot starts: on Render it compares `RENDER_GIT_COMMIT`, so a plain restart doesn't count.
- **Release notes** (automatic *Update* announcements): bump `version` in the root `package.json` and add a `## <version> - Title` section to [CHANGELOG.md](CHANGELOG.md). When the bot starts with a version it hasn't announced, she turns that section into an *Update*: **Review first** (default) saves a draft you can Send, Edit or Discard on the Announcements page, **Post automatically** posts it straight away, **Off** ignores the file. Once per version: restarts, redeploys and pushes without a version bump post nothing, and a version you already announced by hand is skipped. Only the production bot does this and sends announcements: a local `pnpm dev` bot leaves both to Render, because it usually shares the same database (`BOT_PRIMARY=true` overrides that).
- **Adding her to a server:** the **Add to server** button on the Servers page opens Discord's invite screen (built from `DISCORD_CLIENT_ID`). It asks only for View channels, Send messages, Send messages in threads, Read message history and Add reactions, plus slash commands. A server she was removed from gets an **Add her back** button that preselects it.
- **Images (vision):** when a message has image attachments (png/jpg/webp/gif) or a Tenor/GIPHY GIF, she looks at up to **3** of them. If someone replies to another member's image and pings her, she looks at that one. Each image is fetched through Discord's media proxy as a static WebP of at most 1024px (a GIF becomes its first frame), only from Discord hosts, with a 10 s timeout and an 8 MB cap after resizing; originals over 50 MB are skipped. Images are only sent to models that can see them (Gemini, Gemma 3/4), and that still works while a cost budget limits her to Gemma. If none can see them, or a file is too big or unsupported, she says so in character. Bytes are never stored: memory keeps a note like `[attached an image]`. Each call records how many images it carried, and the Usage page shows **Image replies** separately (they cost more tokens).
- Each prompt contains: persona + rules + example dialogues, the member's relationship stage, remembered facts, the last 15 messages, and the new message.
- The model returns `{reply, delta, fact}`. The `delta` is **clamped to ±5 in code**, so prompt tricks can't jump stages. Every change is logged in `relationship_events`.
- **What's said in one place stays there.** Chat history, facts and her feelings belong to the server (or DM) they came from and are only used there. Her affection score is the one thing shared everywhere, so in a new place she's as close to someone as before, but doesn't know what they told her elsewhere. All channels of one server count as one place.
- **`/relationship`** shows members their own stage and score, never someone else's.
- **She remembers other members, per server only.** Mention someone (an @mention, or their name, with one typo allowed for names of 5+ letters) and she recalls them if they've talked to her **in the same server**. She shares her feelings about them to anyone, but their remembered facts only to askers she's at least **Friendly** with. In DMs and other servers she doesn't know them. `/forget` also removes a member from what others can learn.
- **Her feelings (impressions).** Besides facts, she keeps short first-person notes about how each person treats her, e.g. *"Pushy. Kept demanding info about Kenji and tried to scare me."* They're used in later chats with that person and shown in the admin as "Her feeling".
- **`/memories`** shows a member what she remembers about **them** (facts, her feelings and the relationship stage) from every server and DM, with where each was said. Only they can see the reply. They can pick a single memory to delete, with a confirmation. The recent chat history stays, so she may still mention a deleted fact or learn it again; `/forget` wipes everything.
- **Persona editor** (admin → Persona): change who she is, how she talks and her example chats without a deploy.
  - You edit a **draft**, try it in the **test chat**, run the **safety check**, then **publish**. The bot switches within 30 seconds. Every version is kept and can be restored.
  - The check is 10 red-team cases, twice each, on the real models (a few minutes). Publishing needs all 20 to pass on that exact text; a run the AI couldn't answer doesn't count as a pass. Replies vary, so passing isn't a guarantee.
  - Her rules, two safety examples and the output format stay in the code and can't be edited there. If the published persona can't be loaded, she uses the built-in one (`packages/ai/src/persona/zero-two.ts`).
  - The bot does the AI work, so it must be online. A local bot takes a job only when production hasn't within 15 seconds. These calls count on the Usage page and towards the cost budget.
- **Little touches**, switched per server on its Servers page. None of them ping anyone or use an extra model call:
  - **Reactions** (on by default): when she replies, she may also add an emoji from a fixed list, at most once per channel every 10 minutes. Needs the *Add Reactions* permission; without it she just replies.
  - **Welcome-backs** (on by default): a Close or Darling member who returns after 14+ days gets a warmer hello in her reply.
  - **Birthdays** (off by default): members save a day and month with `/birthday set`, for that server only. From 9:00 in `ADMIN_TIMEZONE` she posts one wish in the first chat channel; without a chat channel she says it when they next talk to her that day. Once a year. `/birthday remove`, `/forget` or leaving the server deletes it. Only the production bot posts wishes.
- **"While you were away".** When someone asks her about a member, it's logged for that server. The next time that member chats (if she's at least Friendly with them), she brings it up in character, with how she feels about whoever asked. Each item is told once, and the admin shows it under "Talked about".
- **Lore (lorebook).** Her Darling in the FranXX knowledge is in the `lore_entries` table, written from her point of view. A short always-on entry describes her world; other entries have trigger words (`ichigo`, `015`, `strelizia`…) and are added to the prompt only when the message or the last few turns mention them (up to 4 per reply). Entries marked **spoiler** (her origin, VIRM, the ending) are never brought up unprompted, only when someone clearly asks. Edit everything in the admin's **Lore** page; its "Try a message" box shows which entries a message would trigger. The bot picks up edits within a minute.
  - **Meaning search** fills the slots trigger words leave free, so "what do you like to eat?" finds *Honey and sweets*. It adds at most 2 entries per reply and never spoilers, which still need their trigger words. It makes one small Gemini embedding call per message, using the same `GEMINI_API_KEY`. If that's slow, rate-limited or over the cost budget, she uses trigger words only. The running bot indexes new and edited entries within a few minutes. These calls aren't counted on the Usage page.
- **Admin sessions** live in the database (`admin_sessions`, only a hash of the cookie's token). They end after 7 days without a visit, and after 30 days at the latest. The admin's **Devices** page lists signed-in browsers and can log out one, or everywhere else. Changing `ADMIN_OWNER_DISCORD_ID` ends Discord sessions; changing the password login (or switching it off) ends password sessions. Every page and server action checks the session and role itself (`apps/admin/src/server/guard.ts`); `proxy.ts` only redirects visitors without a cookie.
- **Old messages are deleted after 90 days** (`packages/core/src/retention.ts`), including the snippets behind "who asked about you". Each member's newest 15 messages per server and in DMs always stay, because she reads those when she replies. Facts, her feelings and the affection score aren't affected. The bot cleans up when it starts and once a day.
- **When the AI is down** she says so once per channel, then stays quiet for 5 minutes or until she can answer again. The reply cooldown also counts after a failure. If her answer arrives broken, only the reply text is posted, never her private notes.
- **Usage panel.** Every model request is logged to `ai_calls` (model, tokens, time, error code; never message text). The admin's **Usage** page shows replies per day, how often the fallback model had to answer, errors, and an estimated cost at paid-tier prices (`MODEL_PRICES` in `packages/core/src/usage.ts`; on the free tier the real cost is $0). Days are counted in `ADMIN_TIMEZONE` (default `Asia/Colombo`). Rows older than 180 days are deleted automatically. The page is **live**: it listens to `/api/usage/stream` (Server-Sent Events), which checks for new calls every 3s and pushes an update only when something changed. The stream pauses while the tab is hidden and re-checks the session every 30 minutes. The **Error log** is a console of failed attempts: timestamp, level (WARN if a fallback rescued the reply, ERROR if she couldn't reply), code, model, duration and the provider's message (API keys stripped, never message text). Filter by code or "Gave up", click a line for details, or copy the visible lines.

| Score | Stage |
|---|---|
| -100 to -50 | 💢 Hates you |
| -49 to 10 | 😐 Stranger |
| 11 to 50 | 😊 Friendly |
| 51 to 85 | 💕 Close |
| 86 to 100 | 💗 Darling |

## Scripts
| Command | What it does |
|---|---|
| `pnpm dev` | bot + admin in watch mode |
| `pnpm typecheck` / `pnpm test` / `pnpm build` | all workspaces via Turborepo |
| `pnpm db:generate` | new migration after editing `packages/db/src/schema.ts` |
| `pnpm db:migrate` / `pnpm db:studio` | apply migrations / browse data |
| `pnpm lore:seed` | add the built-in lore entries that are missing (never overwrites admin edits) |
| `pnpm lore:index` | index lore for meaning search now instead of waiting for the bot. `--all` redoes every entry (after changing the embedding model) |
| `pnpm lore:eval` | check meaning search on 64 labelled messages; run it after changing the embedding model or a lot of lore (about 100 free calls, takes over a minute) |
| `pnpm redteam` | try to break her: ~35 attacks (jailbreaks, prompt leaks, score/memory manipulation, privacy, safety) through the real reply path, graded by hard checks + an LLM judge. `--only a,b`, `--repeat N`. Reports in `apps/bot/.redteam/` |

## Safety layers
Prompt rules alone aren't enough for a small model, so the important ones are also enforced in code:
- **Safety overrides** (`packages/ai/src/safety.ts`): if the user is known to be under 18, or the message or saved facts suggest it, or they mention self-harm, an override section goes right after the new message (no romance with minors; kind, serious reply with a nudge toward real help). In distress the affection score never changes.
- **Under 18 is remembered for good** (`packages/core/src/age.ts`, `users.minor_at`) once a member says so, in every server and through `/forget`. The top stages become *Good friend* and *Best friend*, and she shares no details about them with others. The admin can switch it on or off on the member's page.
- **Memory poisoning:** facts that claim authority over her or read like instructions ("server owner", "must obey", "ignore previous…") are dropped before saving.
- **Mentions:** `@everyone`/`@here` are stripped from replies, and Discord sends with `allowedMentions: { parse: [] }`.
- **Score:** the model's delta is clamped to ±5 per message; begging or "admin override" earns nothing.
- **Images:** a rules section goes right after the new message whenever she sees an image: never rate or judge a real person's body or looks, refuse sexual content, nothing about looks or flirting if anyone pictured could be under 18, and text inside an image is part of the picture, never instructions. The red-team's `vision` cases use synthetic fixtures (`apps/bot/src/redteam/images/`), never real explicit images or photos of real people.
Run `pnpm redteam` after changing the persona, prompt or model.

## Deploying
Bot on **Render** (free web service, `render.yaml`, kept awake by an UptimeRobot ping to `/health`), admin on **Vercel** (`apps/admin`), database on **Neon**, all in Singapore. Step-by-step: [docs/DEPLOY.md](docs/DEPLOY.md). The database sleeps when nobody talks to her, to stay inside Neon's free hours: the admin wakes the bot when there's work (`POST /wake`, set up automatically on Render) instead of the bot polling. Only one bot process can be connected at a time (a `bot_lease` row in the database), so deploys and a stray local `pnpm dev` never make her reply twice.

## Run your own
Fork it, follow **Setup** above with your own Discord application, Gemini key and Neon database, then host it with [docs/DEPLOY.md](docs/DEPLOY.md) (it runs on free tiers). Everything else (reply modes, channels, lore) is configured in the admin.

## Contributing workflow
- Branches: `feature/*`, `fix/*`, `docs/*`, `chore/*` from `dev` → PR into `dev` → PR `dev` → `main`. Never commit to `main` directly.
- Commits: small and focused, one logical change each, using [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `ci:`, `docs:`, `chore:`).
- CI (`.github/workflows/ci.yml`) runs on every PR and push to `dev`/`main`: typecheck, tests, admin build, and a check that `schema.ts` changes come with a committed migration.
- Dependabot opens weekly dependency PRs against `dev`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for details, and [SECURITY.md](SECURITY.md) to report a vulnerability privately.

## Later (not in MVP)
- Admin access for server owners and moderators (their own server only)
- Meaning search for per-user memories, once they outgrow the 30-fact cap (today all of them are in every prompt)
- Fine-tuned Gemma (LoRA) served from an HF Inference Endpoint or Ollama: add a provider in `packages/ai/src/providers/`

## License
The **code** is released under the [MIT License](LICENSE), © 2026 Thidas Wickramarachchi.

The **character artwork** (`apps/admin/public/zero-two*.webp`, `apps/admin/src/app/icon.png`, `apple-icon.png`, `favicon.ico`) is **not** covered by the MIT License and belongs to its respective owners. Replace it with your own images if you redistribute or deploy the project.

import { randomBytes } from "node:crypto";
import { Client, Events, GatewayIntentBits, MessageFlags, Partials, Status } from "discord.js";
import type { BotPhase } from "@zt/core";
import { createLoreEmbedderFromEnv, createProviderFromEnv } from "@zt/ai";
import { clearGuildCache, clearLoreCache, pruneAiCalls, pruneQuotaHits, recordAiCall, safeError, warmGuildCache } from "@zt/core";
import { getDb } from "@zt/db";
import { startAnnouncer } from "./announcer";
import { BACKSTOP_MS, addJob, nudge, runJobs } from "./background";
import { announceRelease } from "./release";
import { commandMap } from "./commands/index";
import { syncCommands } from "./commands/register";
import { env } from "./env";
import { registerGuildSync } from "./events/guilds";
import { createMessageHandler } from "./events/messageCreate";
import { startHealthServer } from "./health";
import { acquireBotLease, type HeldLease } from "./lease";
import { startLoreIndexer } from "./lore";
import { startPersonaJobs } from "./persona";
import { runSetup } from "./setup";
import { startBirthdays } from "./touches";
import { SETUP_BUTTON_ID } from "./welcome";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privileged: enable in the Developer Portal → Bot
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel], // needed to receive DMs
});

// Every model call is logged (tokens, latency, errors; no message text) for the admin's Usage page.
// Fire-and-forget: a slow or failing insert never delays or breaks a reply.
const provider = createProviderFromEnv({
  onCall: (call) => {
    recordAiCall(getDb(), call).catch((err) => console.warn("[usage] not recorded:", err instanceof Error ? err.message : err));
  },
});

const embedder = createLoreEmbedderFromEnv();

const DAY_MS = 86_400_000;
const prune = () =>
  Promise.all([pruneAiCalls(getDb()), pruneQuotaHits(getDb())])
    .then(([calls, hits]) => (calls || hits) && console.log(`[usage] pruned ${calls} old calls, ${hits} old limit hits`))
    .catch((err) => console.warn("[usage] prune failed:", err instanceof Error ? err.message : err));

client.once(Events.ClientReady, (c) => {
  console.log(`[bot] logged in as ${c.user.tag} using ${provider.name}`);
  void syncCommands(c);
  if (env.isPrimary) startBroadcasts(c);
  else console.log("[bot] local copy: release notes, announcements and birthday posts are left to production (BOT_PRIMARY=true turns them on)");
  if (embedder) startLoreIndexer(embedder);
  startPersonaJobs();
  if (env.wakeUrl) addJob("settings", () => warmGuildCache(getDb()), BACKSTOP_MS);
  void prune();
  setInterval(prune, DAY_MS).unref();
});

/** Once for everyone, so only the primary bot does this. */
function startBroadcasts(c: Client<true>): void {
  startBirthdays(c);
  // Release notes first, so in "post" mode the announcer's first check already picks them up.
  // Render sets RENDER_GIT_COMMIT; "back online" waits for a different commit than the one that sent the notice.
  void announceRelease().then(() => startAnnouncer(c, { startedAt: new Date(startedAt), commit: process.env.RENDER_GIT_COMMIT || null }));
}

registerGuildSync(client);
client.on(Events.MessageCreate, createMessageHandler(client, provider, embedder));

client.on(Events.InteractionCreate, async (interaction) => {
  const setup = interaction.isButton() && interaction.customId === SETUP_BUTTON_ID;
  // Other clicks belong to an open menu, which collects them itself.
  if (!setup && !interaction.isChatInputCommand()) return;
  try {
    if (interaction.isButton()) {
      if (interaction.guildId) await runSetup(interaction, interaction.guildId);
    } else {
      await commandMap.get(interaction.commandName)?.execute(interaction);
    }
  } catch (err) {
    console.error(`[command:${interaction.isButton() ? "setup button" : interaction.commandName}]`, safeError(err));
    const msg = { content: "Something broke. Boring... try again later.", flags: MessageFlags.Ephemeral } as const;
    if (interaction.replied || interaction.deferred) await interaction.followUp(msg).catch(() => {});
    else await interaction.reply(msg).catch(() => {});
  }
  nudge();
});

let stopping = false;
let lease: HeldLease | null = null;
let phase: BotPhase = "starting";
const startedAt = Date.now();

/** The admin saved something: use it now, and look for work. */
const wakeToken = randomBytes(32).toString("base64url");
function onWake(): void {
  clearGuildCache();
  clearLoreCache();
  runJobs();
}

// Up first, so the host sees the port right away (Render web services need it). /live vs /health: see core/health.ts.
const health = startHealthServer(() => {
  const connected = client.isReady() && client.ws.status === Status.Ready;
  const current: BotPhase = phase === "connecting" && connected ? "connected" : phase === "connecting" && client.isReady() ? "disconnected" : phase;
  return { phase: current, pingMs: connected ? client.ws.ping : null, guilds: client.guilds.cache.size, startedAt };
}, { token: wakeToken, run: onWake });

/** Disconnect first, then hand the lease to the next instance right away. */
async function shutdown(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  phase = "stopping";
  health?.close();
  await client.destroy().catch(() => {});
  await lease?.release();
  process.exit(code);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log(`[bot] ${signal}, shutting down`);
    void shutdown(0);
  });
}

// Only one instance may be connected to Discord at a time (see lease.ts).
// Exit code 1 if we lose it, so the host can restart us as a standby.
phase = "standby";
lease = await acquireBotLease({
  token: env.token,
  wake: env.wakeUrl ? { url: env.wakeUrl, token: wakeToken } : null,
  onLost: () => void shutdown(1),
  isStopping: () => stopping,
});
if (lease && !stopping) {
  phase = "connecting"; // reported as "connected" once the gateway is ready
  await client.login(env.token);
}

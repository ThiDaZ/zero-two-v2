import { Client, Events, GatewayIntentBits, MessageFlags, Partials } from "discord.js";
import { createProviderFromEnv } from "@zt/ai";
import { pruneAiCalls, recordAiCall } from "@zt/core";
import { getDb } from "@zt/db";
import { commandMap } from "./commands/index";
import { env } from "./env";
import { registerGuildSync } from "./events/guilds";
import { createMessageHandler } from "./events/messageCreate";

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

const DAY_MS = 86_400_000;
const prune = () =>
  pruneAiCalls(getDb())
    .then((n) => n && console.log(`[usage] pruned ${n} old rows`))
    .catch((err) => console.warn("[usage] prune failed:", err instanceof Error ? err.message : err));

client.once(Events.ClientReady, (c) => {
  console.log(`[bot] logged in as ${c.user.tag} using ${provider.name}`);
  void prune();
  setInterval(prune, DAY_MS).unref();
});

registerGuildSync(client);
client.on(Events.MessageCreate, createMessageHandler(client, provider));

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const command = commandMap.get(interaction.commandName);
  if (!command) return;
  try {
    await command.execute(interaction);
  } catch (err) {
    console.error(`[command:${interaction.commandName}]`, err);
    const msg = { content: "Something broke. Boring... try again later.", flags: MessageFlags.Ephemeral } as const;
    if (interaction.replied || interaction.deferred) await interaction.followUp(msg).catch(() => {});
    else await interaction.reply(msg).catch(() => {});
  }
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log(`[bot] ${signal}, shutting down`);
    void client.destroy().finally(() => process.exit(0));
  });
}

await client.login(env.token);

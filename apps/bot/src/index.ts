import { Client, Events, GatewayIntentBits, MessageFlags, Partials } from "discord.js";
import { createProviderFromEnv } from "@zt/ai";
import { commandMap } from "./commands/index";
import { env } from "./env";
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

const provider = createProviderFromEnv();

client.once(Events.ClientReady, (c) => {
  console.log(`[bot] logged in as ${c.user.tag} using ${provider.name}`);
});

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

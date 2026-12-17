import type { Client, Message } from "discord.js";
import { generateReply, type TextProvider } from "@zt/ai";
import { getChatContext, recordExchange } from "@zt/core";
import { getDb } from "@zt/db";
import { env, USER_COOLDOWN_MS } from "../env";

const lastReplyAt = new Map<string, number>();
const inFlight = new Set<string>();

/** Should she answer this message? Mention, reply to her, or a dedicated chat channel. */
function isForBot(client: Client, message: Message): boolean {
  const me = client.user;
  if (!me) return false;
  if (env.chatChannelIds.has(message.channelId)) return true;
  if (message.mentions.users.has(me.id)) return true;
  return message.mentions.repliedUser?.id === me.id;
}

function cleanContent(client: Client, message: Message): string {
  const id = client.user?.id;
  return message.content
    .replace(id ? new RegExp(`<@!?${id}>`, "g") : /$^/, "")
    .trim();
}

export function createMessageHandler(client: Client, provider: TextProvider) {
  return async function onMessage(message: Message): Promise<void> {
    if (message.author.bot || message.system) return;
    if (!isForBot(client, message)) return;

    const text = cleanContent(client, message);
    if (!text) return;

    const userId = message.author.id;
    const now = Date.now();
    if (inFlight.has(userId) || now - (lastReplyAt.get(userId) ?? 0) < USER_COOLDOWN_MS) return;
    inFlight.add(userId);

    // Discord's typing indicator lasts ~10s; refresh it while the model is slow.
    const channel = message.channel;
    const typing = "sendTyping" in channel ? () => void channel.sendTyping().catch(() => {}) : () => {};
    typing();
    const typingTimer = setInterval(typing, 8000);

    try {
      const db = getDb();
      const speakerName = message.member?.displayName ?? message.author.globalName ?? message.author.username;
      const context = await getChatContext(db, {
        id: userId,
        username: message.author.username,
        displayName: message.author.globalName,
      });

      const result = await generateReply({ provider, context, speakerName, message: text });

      const change = await recordExchange(db, {
        userId,
        guildId: message.guildId,
        channelId: message.channelId,
        userText: text,
        replyText: result.reply,
        rawDelta: result.delta,
        newFact: result.fact,
      });

      const stageNote = change.stageChanged
        ? `\n-# ${change.stageAfter.emoji} Zero Two now sees you as **${change.stageAfter.label}**`
        : "";

      await message.reply({
        content: result.reply + stageNote,
        allowedMentions: { parse: [], repliedUser: false }, // never let the model ping @everyone
      });
      lastReplyAt.set(userId, Date.now());
    } catch (err) {
      console.error("[messageCreate]", err);
      await message
        .reply({ content: "Ugh... my head hurts. Try again in a bit, okay?", allowedMentions: { parse: [], repliedUser: false } })
        .catch(() => {});
    } finally {
      clearInterval(typingTimer);
      inFlight.delete(userId);
    }
  };
}

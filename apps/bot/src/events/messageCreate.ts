import type { Client, Message } from "discord.js";
import { NoAllowedModelError, generateReply, type TextProvider } from "@zt/ai";
import {
  BUDGET_BUSY_NOTICE,
  applyDelta,
  getAwayNews,
  getChatContext,
  getDmsEnabled,
  getLoreForPrompt,
  getMentionedPeople,
  getReplySettings,
  pickImages,
  recordExchange,
  shouldReply,
  withImageNote,
  type LoreContext,
  type ReplySettings,
} from "@zt/core";
import { getDb } from "@zt/db";
import { DM_COOLDOWN_MS } from "../env";
import { budgetFor, isFreeModel } from "../budget";
import { imageSources, loadImages, withLateEmbeds } from "../images";
import { quotaGate } from "../quota";
import { finishTouches, touchesFor } from "../touches";

const lastReplyAt = new Map<string, number>();
const inFlight = new Set<string>();

/**
 * Should she answer, and with what cooldown? DMs: every message while DMs are on.
 * Servers: that server's reply mode, chat/ignored channels and name trigger (admin → Servers).
 */
interface ReplyDecision {
  reply: boolean;
  cooldownMs: number;
  /** The server's settings (hourly limits); null in DMs. */
  settings: ReplySettings | null;
}

async function replyDecision(client: Client, message: Message): Promise<ReplyDecision> {
  const me = client.user;
  if (!me) return { reply: false, cooldownMs: 0, settings: null };
  const db = getDb();
  if (!message.guildId) return { reply: await getDmsEnabled(db), cooldownMs: DM_COOLDOWN_MS, settings: null };

  const settings = await getReplySettings(db, message.guildId);
  const botRole = message.guild?.members.me?.roles.botRole;
  const reply = shouldReply(settings, {
    channelId: message.channelId,
    parentId: message.channel.isThread() ? message.channel.parentId : null,
    isMention: message.mentions.users.has(me.id) || (!!botRole && message.mentions.roles.has(botRole.id)),
    isReplyToBot: message.mentions.repliedUser?.id === me.id,
    text: message.content,
  });
  return { reply, cooldownMs: settings.cooldownSeconds * 1000, settings };
}

function cleanContent(client: Client, message: Message): string {
  const id = client.user?.id;
  return message.content
    .replace(id ? new RegExp(`<@!?${id}>`, "g") : /$^/, "")
    // Other user mentions → readable names so the model knows who is meant.
    .replace(/<@!?(\d+)>/g, (raw, uid: string) => {
      const user = message.mentions.users.get(uid);
      if (!user) return raw;
      const name = message.mentions.members?.get(uid)?.displayName ?? user.globalName ?? user.username;
      return `@${name}`;
    })
    .trim();
}

/** Discord error when the bot lacks "Read Message History" (needed for reply references). */
const CANNOT_REPLY_WITHOUT_HISTORY = 160002;
let warnedHistory = false;

/**
 * Reply to the message; if the bot can't use replies in this channel, post a normal
 * message that names the user instead. Mentions never ping (model output is untrusted).
 */
async function sendReply(message: Message, content: string): Promise<void> {
  try {
    await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
  } catch (err) {
    const code = (err as { code?: unknown }).code;
    if (code !== CANNOT_REPLY_WITHOUT_HISTORY || !("send" in message.channel)) throw err;
    if (!warnedHistory) {
      warnedHistory = true;
      console.warn("[bot] Missing 'Read Message History' permission; sending plain messages instead of replies.");
    }
    await message.channel.send({ content: `<@${message.author.id}> ${content}`, allowedMentions: { parse: [] } });
  }
}

export function createMessageHandler(client: Client, provider: TextProvider) {
  return async function onMessage(message: Message): Promise<void> {
    if (message.author.bot || message.system) return;
    const userId = message.author.id;
    if (inFlight.has(userId)) return;

    let decision: ReplyDecision;
    try {
      decision = await replyDecision(client, message);
    } catch (err) {
      console.error("[messageCreate] reply settings unavailable:", err instanceof Error ? err.message : err);
      return; // stay quiet rather than reply where she may not be wanted
    }
    if (!decision.reply) return;

    const text = cleanContent(client, message);
    // An image with no text still gets a reply (memes!); she can't open some files, and says so.
    const ownImages = pickImages(imageSources(message));
    if (!text && !ownImages.urls.length && !ownImages.skipped) return;

    const now = Date.now();
    if (inFlight.has(userId) || now - (lastReplyAt.get(userId) ?? 0) < decision.cooldownMs) return;
    inFlight.add(userId);

    // Hourly limits (quota guard): checked before any model call.
    const gate = await quotaGate({ userId, guildId: message.guildId, settings: decision.settings, messageId: message.id });
    if (gate.action !== "reply") {
      if (gate.action === "notify") await sendReply(message, gate.text).catch(() => {});
      inFlight.delete(userId);
      return;
    }

    // Discord's typing indicator lasts ~10s; refresh it while the model is slow.
    const channel = message.channel;
    const typing = "sendTyping" in channel ? () => void channel.sendTyping().catch(() => {}) : () => {};
    typing();
    const typingTimer = setInterval(typing, 8000);

    // Cost budget reached → free models only (she keeps chatting instead of stopping).
    const budget = await budgetFor(message.guildId, decision.settings?.serverHourlyBudgetUsd ?? null);

    try {
      const db = getDb();
      const speakerName = message.member?.displayName ?? message.author.globalName ?? message.author.username;
      const context = await getChatContext(db, {
        id: userId,
        username: message.author.username,
        displayName: message.author.globalName,
      });

      // Other members of THIS server the message talks about (@mentions or names),
      // anyone who asked about the speaker while they were away, and matching lore.
      const [others, awayNews, lore, media, touches] = await Promise.all([
        getMentionedPeople(db, {
          guildId: message.guildId,
          askerId: userId,
          askerScore: context.user.affection,
          text,
          mentionedIds: [...message.mentions.users.keys()].filter((id) => id !== client.user?.id && id !== userId),
        }),
        getAwayNews(db, { guildId: message.guildId, userId, listenerScore: context.user.affection }),
        loadLore(db, text, context.history.map((m) => m.content)),
        // A GIF/image link's preview can arrive a moment later; wait for it (typing is already showing).
        withLateEmbeds(client, message, text).then((m) =>
          loadImages(client, m, ownImages.urls.length || ownImages.skipped ? ownImages : pickImages(imageSources(m)), !!text),
        ),
        touchesFor(message, decision.settings, context.user),
      ]);

      const result = await generateReply({
        provider,
        context,
        speakerName,
        message: text,
        others,
        awayNews,
        inServer: !!message.guildId,
        lore,
        images: media.images,
        skippedImages: media.skipped,
        touches,
        generate: {
          meta: { guildId: message.guildId, userId },
          allowModel: budget.freeOnly ? isFreeModel : undefined,
        },
      });

      // Preview the stage change (pure) so we can send first and only save what the user actually saw.
      const preview = applyDelta(context.user.affection, result.delta);
      const stageNote = preview.stageChanged
        ? `\n-# ${preview.stageAfter.emoji} Zero Two now sees you as **${preview.stageAfter.label}**`
        : "";

      await sendReply(message, result.reply + stageNote);
      lastReplyAt.set(userId, Date.now());
      void finishTouches(message, touches, result.react);

      await recordExchange(db, {
        userId,
        guildId: message.guildId,
        channelId: message.channelId,
        userText: withImageNote(text, media.images.length + media.skipped, media.fromReply), // never the image itself
        replyText: result.reply,
        rawDelta: result.delta,
        newFact: result.fact,
        newImpression: result.impression,
        guildDisplayName: message.member?.displayName ?? message.author.globalName,
        mentionedUserIds: others.people.map((p) => p.userId),
        toldMentionIds: awayNews.ids,
      });
    } catch (err) {
      console.error("[messageCreate]", err);
      // On free models only and those failed too: say so instead of a generic error.
      const text = budget.freeOnly || err instanceof NoAllowedModelError ? BUDGET_BUSY_NOTICE : "Ugh... my head hurts. Try again in a bit, okay?";
      await sendReply(message, text).catch(() => {});
    } finally {
      clearInterval(typingTimer);
      inFlight.delete(userId);
    }
  };
}

/** Lore is a bonus: if it can't load (e.g. migration not applied yet), reply without it. */
async function loadLore(db: ReturnType<typeof getDb>, message: string, history: string[]): Promise<LoreContext | undefined> {
  try {
    return await getLoreForPrompt(db, { message, history });
  } catch (err) {
    console.warn("[lore] skipped:", err instanceof Error ? err.message : err);
    return undefined;
  }
}

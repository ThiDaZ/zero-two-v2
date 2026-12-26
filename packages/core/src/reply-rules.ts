/**
 * Per-server reply rules. Pure (no DB imports) so the admin's client form can use
 * the same labels and validation as the server and the bot.
 */

import { BUDGET_RANGE, parseBudget } from "./budget";
import { MEMBER_LIMIT_RANGE, SERVER_LIMIT_RANGE, parseLimit } from "./quota";

export const REPLY_MODES = ["off", "mentions", "mentions_and_channels", "channels_only"] as const;
export type ReplyMode = (typeof REPLY_MODES)[number];

export const REPLY_MODE_INFO: Record<ReplyMode, { label: string; description: string; example: string; needsChannels: boolean }> = {
  off: {
    label: "Off",
    description: "She never replies in this server. Slash commands still work.",
    example: "Use it to pause her in a server without kicking her. Settings and memories are kept.",
    needsChannels: false,
  },
  mentions: {
    label: "Mentions only",
    description: "Replies when someone @mentions her or replies to one of her messages, in any channel she can see.",
    example: "“@Zero Two hi” in #general → she replies. “hi everyone” → she stays quiet. Cheapest and the safest default.",
    needsChannels: false,
  },
  mentions_and_channels: {
    label: "Mentions + chat channels",
    description: "Replies to every message in the chat channels, and to mentions anywhere else.",
    example: "Every message in #zero-two gets a reply; in #general only “@Zero Two …” does. Best when she has her own channel.",
    needsChannels: true,
  },
  channels_only: {
    label: "Chat channels only",
    description: "Replies only inside the chat channels (to every message there). Mentions elsewhere are ignored.",
    example: "She talks in #zero-two and nowhere else, even if someone @mentions her in #general. Keeps her contained.",
    needsChannels: true,
  },
};

export const DEFAULT_REPLY_MODE: ReplyMode = "mentions";
export const COOLDOWN_MIN = 0;
export const COOLDOWN_MAX = 600;
export const MAX_CHANNELS = 50;

export interface ReplySettings {
  replyMode: ReplyMode;
  chatChannelIds: string[];
  ignoredChannelIds: string[];
  respondToName: boolean;
  cooldownSeconds: number;
  /** Hourly reply limits (quota guard). Null = the default. */
  memberHourlyLimit: number | null;
  serverHourlyLimit: number | null;
  /** Estimated USD per hour for this server; over it, free models only. Null = no cap. */
  serverHourlyBudgetUsd: number | null;
  /** Little touches: emoji reactions, a warm hello after a long absence, birthday wishes. */
  reactionsEnabled: boolean;
  welcomeBacksEnabled: boolean;
  birthdaysEnabled: boolean;
}

export const DEFAULT_REPLY_SETTINGS: ReplySettings = {
  replyMode: DEFAULT_REPLY_MODE,
  chatChannelIds: [],
  ignoredChannelIds: [],
  respondToName: false,
  cooldownSeconds: 3,
  memberHourlyLimit: null,
  serverHourlyLimit: null,
  serverHourlyBudgetUsd: null,
  reactionsEnabled: true,
  welcomeBacksEnabled: true,
  birthdaysEnabled: false,
};

/**
 * "zero two", "zerotwo", "02", "002" as a word. Not times or numbers like
 * "02:30", "2.02", "02%", "1/02", "0202".
 */
const NAME = /(?<![\p{L}\p{N}:./,])(?:zero[\s-]?two|002|02)(?![\p{L}\p{N}:./,%])/iu;

export function mentionsName(text: string): boolean {
  return NAME.test(text);
}

export interface IncomingMessage {
  channelId: string;
  /** Parent channel for threads (threads follow their parent's channel lists). */
  parentId?: string | null;
  /** @mentioned her. */
  isMention: boolean;
  /** A reply to one of her messages. */
  isReplyToBot: boolean;
  text: string;
}

/** Should she answer this server message? */
export function shouldReply(s: ReplySettings, m: IncomingMessage): boolean {
  const where = [m.channelId, m.parentId].filter((x): x is string => !!x);
  if (where.some((c) => s.ignoredChannelIds.includes(c))) return false;
  if (s.replyMode === "off") return false;
  const inChat = where.some((c) => s.chatChannelIds.includes(c));
  const addressed = m.isMention || m.isReplyToBot || (s.respondToName && mentionsName(m.text));
  switch (s.replyMode) {
    case "mentions":
      return addressed;
    case "mentions_and_channels":
      return inChat || addressed;
    case "channels_only":
      return inChat;
  }
}

/**
 * What a server's own admins may change with `/zerotwo settings`. Not the hourly limits
 * or the cost cap: those protect the quota that all servers share.
 */
export const SERVER_ADMIN_FIELDS = [
  "replyMode",
  "chatChannelIds",
  "ignoredChannelIds",
  "respondToName",
  "cooldownSeconds",
  "reactionsEnabled",
  "welcomeBacksEnabled",
  "birthdaysEnabled",
] as const satisfies readonly (keyof ReplySettings)[];
export type ServerAdminPatch = Partial<Pick<ReplySettings, (typeof SERVER_ADMIN_FIELDS)[number]>>;

/** Where she posts birthday wishes: the first chat channel. Null = she has none, so she says it in a reply. */
export function birthdayChannel(s: Pick<ReplySettings, "replyMode" | "chatChannelIds">): string | null {
  return REPLY_MODE_INFO[s.replyMode].needsChannels ? (s.chatChannelIds[0] ?? null) : null;
}

export type SettingsValidation = { ok: true; value: ReplySettings } | { ok: false; error: string };

const SNOWFLAKE = /^\d{5,25}$/;

function channelList(raw: unknown): string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id !== "string" || !SNOWFLAKE.test(id)) return null;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * Validate settings from the admin form. `knownChannelIds`: the server's synced
 * channels; ids outside it are rejected (pass null to skip that check).
 */
export function validateGuildSettings(raw: unknown, knownChannelIds: string[] | null): SettingsValidation {
  const r = (raw ?? {}) as Record<string, unknown>;
  const replyMode = REPLY_MODES.includes(r.replyMode as ReplyMode) ? (r.replyMode as ReplyMode) : null;
  if (!replyMode) return { ok: false, error: "Pick a reply mode." };

  const chat = channelList(r.chatChannelIds);
  const ignored = channelList(r.ignoredChannelIds);
  if (!chat || !ignored) return { ok: false, error: "Invalid channel list." };
  if (chat.length > MAX_CHANNELS || ignored.length > MAX_CHANNELS) return { ok: false, error: `At most ${MAX_CHANNELS} channels per list.` };
  if (knownChannelIds) {
    const unknown = [...chat, ...ignored].find((id) => !knownChannelIds.includes(id));
    if (unknown) return { ok: false, error: "One of the channels no longer exists. Refresh and pick again." };
  }
  if (REPLY_MODE_INFO[replyMode].needsChannels && chat.length === 0) {
    return { ok: false, error: `"${REPLY_MODE_INFO[replyMode].label}" needs at least one chat channel.` };
  }
  const overlap = chat.find((id) => ignored.includes(id));
  if (overlap) return { ok: false, error: "A channel can't be both a chat channel and ignored." };

  const cooldown = r.cooldownSeconds;
  if (typeof cooldown !== "number" || !Number.isInteger(cooldown) || cooldown < COOLDOWN_MIN || cooldown > COOLDOWN_MAX) {
    return { ok: false, error: `Cooldown must be a whole number of seconds from ${COOLDOWN_MIN} to ${COOLDOWN_MAX}.` };
  }

  const memberLimit = parseLimit(r.memberHourlyLimit, MEMBER_LIMIT_RANGE);
  if (!memberLimit.ok) {
    return { ok: false, error: `Replies per member: a whole number from ${MEMBER_LIMIT_RANGE.min} to ${MEMBER_LIMIT_RANGE.max}, or empty for the default.` };
  }
  const serverLimit = parseLimit(r.serverHourlyLimit, SERVER_LIMIT_RANGE);
  if (!serverLimit.ok) {
    return { ok: false, error: `Replies per server: a whole number from ${SERVER_LIMIT_RANGE.min} to ${SERVER_LIMIT_RANGE.max}, or empty for the default.` };
  }
  if (memberLimit.value !== null && serverLimit.value !== null && memberLimit.value > serverLimit.value) {
    return { ok: false, error: "The per-member limit can't be higher than the whole server's limit." };
  }
  const budget = parseBudget(r.serverHourlyBudgetUsd);
  if (!budget.ok) {
    return { ok: false, error: `Server budget: $${BUDGET_RANGE.min}–$${BUDGET_RANGE.max} per hour with up to 2 decimals, or empty for no cap.` };
  }

  return {
    ok: true,
    value: {
      replyMode,
      // Chat channels only matter in modes that use them; keep the list so switching back restores it.
      chatChannelIds: chat,
      ignoredChannelIds: ignored,
      respondToName: r.respondToName === true,
      cooldownSeconds: cooldown,
      memberHourlyLimit: memberLimit.value,
      serverHourlyLimit: serverLimit.value,
      serverHourlyBudgetUsd: budget.value,
      reactionsEnabled: r.reactionsEnabled !== false,
      welcomeBacksEnabled: r.welcomeBacksEnabled !== false,
      birthdaysEnabled: r.birthdaysEnabled === true,
    },
  };
}

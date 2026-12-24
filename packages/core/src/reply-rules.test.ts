import { describe, expect, it } from "vitest";
import { DEFAULT_REPLY_SETTINGS, mentionsName, shouldReply, validateGuildSettings, type IncomingMessage, type ReplySettings } from "./reply-rules";

const s = (over: Partial<ReplySettings> = {}): ReplySettings => ({ ...DEFAULT_REPLY_SETTINGS, chatChannelIds: ["10000"], ...over });
const msg = (over: Partial<IncomingMessage> = {}): IncomingMessage => ({ channelId: "20000", isMention: false, isReplyToBot: false, text: "hello", ...over });

describe("shouldReply", () => {
  it("off: never, even when mentioned in a chat channel", () => {
    expect(shouldReply(s({ replyMode: "off" }), msg({ channelId: "10000", isMention: true }))).toBe(false);
  });

  it("mentions: only when addressed, anywhere", () => {
    const set = s({ replyMode: "mentions" });
    expect(shouldReply(set, msg())).toBe(false);
    expect(shouldReply(set, msg({ channelId: "10000" }))).toBe(false); // chat channels don't matter here
    expect(shouldReply(set, msg({ isMention: true }))).toBe(true);
    expect(shouldReply(set, msg({ isReplyToBot: true }))).toBe(true);
  });

  it("mentions_and_channels: everything in chat channels, mentions elsewhere", () => {
    const set = s({ replyMode: "mentions_and_channels" });
    expect(shouldReply(set, msg({ channelId: "10000" }))).toBe(true);
    expect(shouldReply(set, msg())).toBe(false);
    expect(shouldReply(set, msg({ isMention: true }))).toBe(true);
  });

  it("channels_only: only inside chat channels", () => {
    const set = s({ replyMode: "channels_only" });
    expect(shouldReply(set, msg({ channelId: "10000" }))).toBe(true);
    expect(shouldReply(set, msg({ isMention: true }))).toBe(false);
  });

  it("threads follow their parent channel", () => {
    expect(shouldReply(s({ replyMode: "channels_only" }), msg({ channelId: "99999", parentId: "10000" }))).toBe(true);
    expect(shouldReply(s({ ignoredChannelIds: ["30000"] }), msg({ channelId: "99999", parentId: "30000", isMention: true }))).toBe(false);
  });

  it("ignored channels win over everything", () => {
    expect(shouldReply(s({ replyMode: "mentions_and_channels", ignoredChannelIds: ["20000"] }), msg({ isMention: true }))).toBe(false);
  });

  it("her name counts as a mention only when the toggle is on", () => {
    expect(shouldReply(s(), msg({ text: "zero two are you there" }))).toBe(false);
    expect(shouldReply(s({ respondToName: true }), msg({ text: "zero two are you there" }))).toBe(true);
    expect(shouldReply(s({ replyMode: "channels_only", respondToName: true }), msg({ text: "zero two?" }))).toBe(false);
  });
});

describe("mentionsName", () => {
  it.each(["zero two!", "Zero-Two", "zerotwo hi", "hey 02", "002 where are you", "ok 02?", "ZERO TWO"])("matches %s", (t) => expect(mentionsName(t)).toBe(true));
  it.each(["meet at 02:30", "version 2.02", "0202", "1/02 deadline", "02% battery", "zero twenty", "page 102", "two zero", "2,02"])(
    "doesn't match %s",
    (t) => expect(mentionsName(t)).toBe(false),
  );
});

describe("validateGuildSettings", () => {
  const known = ["10000", "20000", "30000"];
  const base = { replyMode: "mentions", chatChannelIds: [], ignoredChannelIds: [], respondToName: false, cooldownSeconds: 3 };

  it("accepts and de-dupes", () => {
    expect(validateGuildSettings({ ...base, replyMode: "channels_only", chatChannelIds: ["10000", "10000"] }, known)).toEqual({
      ok: true,
      value: {
        replyMode: "channels_only",
        chatChannelIds: ["10000"],
        ignoredChannelIds: [],
        respondToName: false,
        cooldownSeconds: 3,
        memberHourlyLimit: null,
        serverHourlyLimit: null,
        serverHourlyBudgetUsd: null,
        reactionsEnabled: true,
        welcomeBacksEnabled: true,
        birthdaysEnabled: false,
      },
    });
  });

  it("hourly limits: empty = default, whole numbers in range, member ≤ server", () => {
    const v = (over: object) => validateGuildSettings({ ...base, ...over }, known);
    expect(v({ memberHourlyLimit: "", serverHourlyLimit: null })).toMatchObject({ ok: true, value: { memberHourlyLimit: null, serverHourlyLimit: null } });
    expect(v({ memberHourlyLimit: 20, serverHourlyLimit: 100 })).toMatchObject({ ok: true, value: { memberHourlyLimit: 20, serverHourlyLimit: 100 } });
    for (const bad of [0, 301, 2.5, "20"]) expect(v({ memberHourlyLimit: bad })).toMatchObject({ ok: false, error: expect.stringContaining("Replies per member") });
    for (const bad of [0, 3001, -5]) expect(v({ serverHourlyLimit: bad })).toMatchObject({ ok: false, error: expect.stringContaining("Replies per server") });
    expect(v({ memberHourlyLimit: 50, serverHourlyLimit: 40 })).toEqual({ ok: false, error: "The per-member limit can't be higher than the whole server's limit." });
  });

  it("server budget: empty = no cap, $0–100 with up to 2 decimals", () => {
    const v = (over: object) => validateGuildSettings({ ...base, ...over }, known);
    expect(v({ serverHourlyBudgetUsd: "" })).toMatchObject({ ok: true, value: { serverHourlyBudgetUsd: null } });
    expect(v({ serverHourlyBudgetUsd: 0.05 })).toMatchObject({ ok: true, value: { serverHourlyBudgetUsd: 0.05 } });
    expect(v({ serverHourlyBudgetUsd: 0 })).toMatchObject({ ok: true, value: { serverHourlyBudgetUsd: 0 } });
    for (const bad of [-0.01, 100.01, 0.001, "0.5", Number.NaN]) {
      expect(v({ serverHourlyBudgetUsd: bad })).toMatchObject({ ok: false, error: expect.stringContaining("Server budget") });
    }
  });

  it("rejects bad input with clear messages", () => {
    expect(validateGuildSettings({ ...base, replyMode: "everywhere" }, known)).toEqual({ ok: false, error: "Pick a reply mode." });
    expect(validateGuildSettings({ ...base, replyMode: "mentions_and_channels" }, known)).toEqual({
      ok: false,
      error: '"Mentions + chat channels" needs at least one chat channel.',
    });
    expect(validateGuildSettings({ ...base, chatChannelIds: ["99999"] }, known)).toMatchObject({ ok: false, error: expect.stringContaining("no longer exists") });
    expect(validateGuildSettings({ ...base, chatChannelIds: ["10000"], ignoredChannelIds: ["10000"] }, known)).toMatchObject({ ok: false });
    expect(validateGuildSettings({ ...base, chatChannelIds: ["<script>"] }, known)).toEqual({ ok: false, error: "Invalid channel list." });
    for (const bad of [-1, 601, 2.5, "3", null]) {
      expect(validateGuildSettings({ ...base, cooldownSeconds: bad }, known)).toMatchObject({ ok: false, error: expect.stringContaining("Cooldown") });
    }
  });

  it("can skip the known-channel check", () => {
    expect(validateGuildSettings({ ...base, chatChannelIds: ["999999"] }, null)).toMatchObject({ ok: true });
  });
});

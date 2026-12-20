"use client";

import { ArrowLeftOutlined } from "@ant-design/icons";
import { Alert, App, Button, Checkbox, Input, InputNumber, Radio, Select, Switch } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { GuildDetail } from "@zt/core";
import {
  COOLDOWN_MAX,
  COOLDOWN_MIN,
  REPLY_MODES,
  REPLY_MODE_INFO,
  shouldReply,
  validateGuildSettings,
  type ReplySettings,
} from "@zt/core/reply-rules";
import {
  DEFAULT_MEMBER_HOURLY_LIMIT,
  DEFAULT_SERVER_HOURLY_LIMIT,
  MEMBER_LIMIT_RANGE,
  SERVER_LIMIT_RANGE,
} from "@zt/core/quota";
import { StageTag } from "@/components/Affection";
import { HelpTip } from "@/components/HelpTip";
import { InviteButton } from "@/components/InviteButton";
import { MemberAvatar } from "@/components/MemberAvatar";
import { PageHeader, Section } from "@/components/Page";
import { ServerIcon } from "@/components/ServerIcon";
import { Time } from "@/components/Time";
import { setAnnounceChannelAction } from "@/server/announcementActions";
import { saveGuildSettingsAction } from "@/server/guildActions";
import styles from "./ServerDetail.module.css";

const int = new Intl.NumberFormat("en-US");
/** Digits only, checked as you type (InputNumber alone only fixes it on blur). */
const DIGIT_KEYS = /^[0-9]$|^(Backspace|Delete|Tab|Arrow\w+|Home|End|Enter)$/;

const settingsOf = (g: GuildDetail["guild"]): ReplySettings => ({
  replyMode: g.replyMode,
  chatChannelIds: g.chatChannelIds,
  ignoredChannelIds: g.ignoredChannelIds,
  respondToName: g.respondToName,
  cooldownSeconds: g.cooldownSeconds,
  memberHourlyLimit: g.memberHourlyLimit,
  serverHourlyLimit: g.serverHourlyLimit,
});

/** Digits only, and never above `max`, checked per keystroke and paste (InputNumber only clamps on blur). */
const digitsUpTo = (max: number) => {
  const next = (el: HTMLInputElement, insert: string) =>
    el.value.slice(0, el.selectionStart ?? el.value.length) + insert + el.value.slice(el.selectionEnd ?? el.value.length);
  return {
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.ctrlKey || e.metaKey) return;
      if (!DIGIT_KEYS.test(e.key)) return e.preventDefault();
      if (/^[0-9]$/.test(e.key) && Number(next(e.currentTarget, e.key)) > max) e.preventDefault();
    },
    onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => {
      const text = e.clipboardData.getData("text").trim();
      if (!/^\d+$/.test(text) || Number(next(e.currentTarget, text)) > max) e.preventDefault();
    },
  };
};

const same = (a: ReplySettings, b: ReplySettings) => JSON.stringify(a) === JSON.stringify(b);

export function ServerDetailView({ detail, rejoin }: { detail: GuildDetail; rejoin: { url: string | null; permissions: string[] } }) {
  const { guild, members } = detail;
  const { message } = App.useApp();
  const router = useRouter();
  const saved = useMemo(() => settingsOf(guild), [guild]);
  const [form, setForm] = useState<ReplySettings>(saved);
  const [cooldownText, setCooldownText] = useState<number | null>(saved.cooldownSeconds);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const knownIds = guild.channels.map((c) => c.id);
  const set = (patch: Partial<ReplySettings>) => {
    setError(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const dirty = !same(form, saved) || cooldownText !== form.cooldownSeconds;
  const usesChannels = REPLY_MODE_INFO[form.replyMode].needsChannels;

  // Grouped by category, in Discord's order. Saved ids that no longer exist stay visible so they can be removed.
  const channelOptions = useMemo(() => {
    const groups = new Map<string, { label: string; value: string }[]>();
    for (const c of guild.channels) {
      const key = c.category ?? "No category";
      groups.set(key, [...(groups.get(key) ?? []), { label: `#${c.name}`, value: c.id }]);
    }
    const missing = [...new Set([...form.chatChannelIds, ...form.ignoredChannelIds])].filter((id) => !knownIds.includes(id));
    const opts = [...groups].map(([label, options]) => ({ label, options }));
    if (missing.length) opts.push({ label: "Deleted", options: missing.map((id) => ({ label: "#deleted-channel", value: id })) });
    return opts;
  }, [guild.channels, form.chatChannelIds, form.ignoredChannelIds, knownIds]);

  const save = () => {
    const candidate = { ...form, cooldownSeconds: cooldownText ?? -1 };
    const v = validateGuildSettings(candidate, knownIds); // same rules as the server
    if (!v.ok) return setError(v.error);
    startTransition(async () => {
      const res = await saveGuildSettingsAction(guild.id, v.value);
      if (!res.ok) return setError(res.error);
      setForm(v.value);
      message.success("Saved. The bot picks it up within 30 seconds.");
      router.refresh();
    });
  };

  const reset = () => {
    setForm(saved);
    setCooldownText(saved.cooldownSeconds);
    setError(null);
  };

  return (
    <>
      <Link href="/servers" className={styles.back}>
        <ArrowLeftOutlined /> Servers
      </Link>
      <PageHeader
        title={
          <span className={styles.title}>
            <ServerIcon id={guild.id} icon={guild.icon} name={guild.name} size={40} />
            {guild.name}
          </span>
        }
        meta={
          <span className={styles.meta}>
            <code>{guild.id}</code> · joined <Time value={guild.joinedAt} /> · synced <Time value={guild.syncedAt} />
          </span>
        }
      />
      {guild.leftAt && (
        <Alert
          type="warning"
          style={{ marginBottom: 20 }}
          title={
            <>
              Zero Two was removed from this server <Time value={guild.leftAt} />. Settings are kept in case she's added back.
            </>
          }
          action={<InviteButton url={rejoin.url} permissions={rejoin.permissions} label="Add her back" copy={false} />}
        />
      )}

      <dl className={styles.stats}>
        <div>
          <dt>
            Members
            <HelpTip label="Members" title="Everyone in the Discord server, as reported by Discord." />
          </dt>
          <dd>{guild.memberCount !== null ? int.format(guild.memberCount) : "—"}</dd>
        </div>
        <div>
          <dt>
            She knows
            <HelpTip label="She knows" title="Members who have talked to her in this server. Only they can come up when someone asks her about another member here." />
          </dt>
          <dd>{int.format(members.length)}</dd>
        </div>
        <div>
          <dt>
            Messages, 7 days
            <HelpTip label="Messages, 7 days" title="Messages people sent her in this server in the last 7 days (her replies aren't counted). Each one is one AI call." />
          </dt>
          <dd>{int.format(detail.messages7d)}</dd>
        </div>
        <div>
          <dt>Messages, all time</dt>
          <dd>{int.format(detail.messagesTotal)}</dd>
        </div>
      </dl>

      <div className={styles.grid}>
        <div className={styles.main}>
          <Section
            title={
              <>
                When she replies
                <HelpTip
                  label="When she replies"
                  title="Pick a mode, then fine-tune it with channels, her name and the cooldown. Changes reach the bot within 30 seconds after you save."
                />
              </>
            }
            extra={
              <span className={styles.actions}>
                {dirty && <span className={styles.unsaved}>Unsaved changes</span>}
                <Button size="small" onClick={reset} disabled={!dirty || pending}>
                  Reset
                </Button>
                <Button size="small" type="primary" onClick={save} disabled={!dirty} loading={pending}>
                  Save
                </Button>
              </span>
            }
          >
            {error && <Alert type="error" title={error} style={{ marginBottom: 16 }} />}

            <div className={styles.modesWrap}>
              <Radio.Group value={form.replyMode} onChange={(e) => set({ replyMode: e.target.value })} className={styles.modes} disabled={pending}>
                {REPLY_MODES.map((m) => (
                  <Radio key={m} value={m} className={`${styles.mode} ${form.replyMode === m ? styles.modeOn : ""}`}>
                    <span className={styles.modeLabel}>
                      {REPLY_MODE_INFO[m].label}
                      <HelpTip label={REPLY_MODE_INFO[m].label} title={REPLY_MODE_INFO[m].example} />
                    </span>
                    <span className={styles.modeDesc}>{REPLY_MODE_INFO[m].description}</span>
                  </Radio>
                ))}
              </Radio.Group>
            </div>

            <div className={styles.field}>
              <label htmlFor="chat-channels" className={styles.label}>
                Chat channels
                <HelpTip
                  label="Chat channels"
                  title="Channels where she answers every message, no @mention needed. Used by “Mentions + chat channels” and “Chat channels only”. The list is kept when you switch modes, so switching back restores it."
                />
                {!usesChannels && <span className={styles.hint}>Not used by “{REPLY_MODE_INFO[form.replyMode].label}”</span>}
              </label>
              <Select
                id="chat-channels"
                mode="multiple"
                allowClear
                placeholder="Pick channels where she answers every message"
                value={form.chatChannelIds}
                onChange={(v: string[]) => set({ chatChannelIds: v, ignoredChannelIds: form.ignoredChannelIds.filter((id) => !v.includes(id)) })}
                options={channelOptions}
                optionFilterProp="label"
                disabled={pending}
                className={usesChannels ? undefined : styles.dim}
                style={{ width: "100%" }}
              />
              <p className={styles.help}>Threads and forum posts follow their parent channel.</p>
            </div>

            <div className={styles.field}>
              <label htmlFor="ignored-channels" className={styles.label}>
                Ignored channels
                <HelpTip
                  label="Ignored channels"
                  title="She never replies here, even when someone @mentions her. Good for #rules, #announcements or serious channels. This wins over every mode."
                />
              </label>
              <Select
                id="ignored-channels"
                mode="multiple"
                allowClear
                placeholder="e.g. #rules, #announcements"
                value={form.ignoredChannelIds}
                onChange={(v: string[]) => set({ ignoredChannelIds: v, chatChannelIds: form.chatChannelIds.filter((id) => !v.includes(id)) })}
                options={channelOptions}
                optionFilterProp="label"
                disabled={pending}
                style={{ width: "100%" }}
              />
              <p className={styles.help}>She never replies here, even when mentioned.</p>
            </div>

            <div className={styles.row2}>
              <label className={styles.switchRow}>
                <Switch checked={form.respondToName} onChange={(v) => set({ respondToName: v })} disabled={pending} size="small" />
                <span>
                  <span className={styles.label}>
                    Respond to her name
                    <HelpTip
                      label="Respond to her name"
                      title="Writing “zero two”, “zerotwo”, “02” or “002” counts as a mention, so people don’t need to @ her. Times and numbers like “02:30” or “2.02” are ignored. Doesn’t apply in “Chat channels only” outside chat channels."
                    />
                  </span>
                  <span className={styles.help}>“zero two”, “02” or “002” counts as a mention. Times like “02:30” don’t.</span>
                </span>
              </label>

              <div className={styles.cooldown}>
                <label htmlFor="cooldown" className={styles.label}>
                  Cooldown
                  <HelpTip
                    label="Cooldown"
                    title="Minimum seconds between two replies to the same person. Messages sent during the cooldown are ignored, not queued. Raise it in busy servers to save API quota; 0 turns it off."
                  />
                </label>
                <InputNumber
                  id="cooldown"
                  min={COOLDOWN_MIN}
                  max={COOLDOWN_MAX}
                  precision={0}
                  value={cooldownText}
                  suffix="sec"
                  disabled={pending}
                  onChange={(v) => {
                    setError(null);
                    setCooldownText(typeof v === "number" ? v : null);
                    if (typeof v === "number") setForm((f) => ({ ...f, cooldownSeconds: v }));
                  }}
                  onKeyDown={(e) => {
                    if (!e.ctrlKey && !e.metaKey && !DIGIT_KEYS.test(e.key)) e.preventDefault();
                  }}
                  onPaste={(e) => {
                    if (!/^\d+$/.test(e.clipboardData.getData("text").trim())) e.preventDefault();
                  }}
                  style={{ width: 120 }}
                />
                <p className={styles.help}>Per person, {COOLDOWN_MIN}–{COOLDOWN_MAX}s.</p>
              </div>

              <div className={styles.limits}>
                <span className={styles.label}>
                  Hourly limits
                  <HelpTip
                    label="Hourly limits"
                    title="Protects the shared free AI quota: once someone (or the whole server) reaches the limit, she says so once, in character, then stays quiet until the hour frees up. Counts her replies in the last 60 minutes. Leave empty to use the default."
                  />
                </span>
                <div className={styles.limitRow}>
                  <label className={styles.limitField}>
                    <span className={styles.limitLabel}>Per member</span>
                    <InputNumber
                      aria-label="Replies per member per hour"
                      min={MEMBER_LIMIT_RANGE.min}
                      max={MEMBER_LIMIT_RANGE.max}
                      precision={0}
                      value={form.memberHourlyLimit}
                      placeholder={`${DEFAULT_MEMBER_HOURLY_LIMIT} (default)`}
                      suffix="/ hour"
                      disabled={pending}
                      onChange={(v) => set({ memberHourlyLimit: typeof v === "number" ? v : null })}
                      {...digitsUpTo(MEMBER_LIMIT_RANGE.max)}
                      style={{ width: 170 }}
                    />
                  </label>
                  <label className={styles.limitField}>
                    <span className={styles.limitLabel}>Whole server</span>
                    <InputNumber
                      aria-label="Replies per server per hour"
                      min={SERVER_LIMIT_RANGE.min}
                      max={SERVER_LIMIT_RANGE.max}
                      precision={0}
                      value={form.serverHourlyLimit}
                      placeholder={`${DEFAULT_SERVER_HOURLY_LIMIT} (default)`}
                      suffix="/ hour"
                      disabled={pending}
                      onChange={(v) => set({ serverHourlyLimit: typeof v === "number" ? v : null })}
                      {...digitsUpTo(SERVER_LIMIT_RANGE.max)}
                      style={{ width: 170 }}
                    />
                  </label>
                </div>
                <p className={styles.help}>
                  Member {MEMBER_LIMIT_RANGE.min}–{MEMBER_LIMIT_RANGE.max}, server {SERVER_LIMIT_RANGE.min}–{SERVER_LIMIT_RANGE.max}. DMs use the
                  default member limit.
                </p>
              </div>
            </div>
          </Section>
        </div>

        <div className={styles.side}>
          <AnnounceChannel guildId={guild.id} value={guild.announceChannelId} options={channelOptions} />

          <Section
            title={
              <>
                Would she reply?
                <HelpTip label="Would she reply?" title="A quick check using the bot’s own rule against the settings on the left, including unsaved changes. Nothing is sent to Discord." />
              </>
            }
          >
            <ReplyTester settings={form} channels={guild.channels} />
          </Section>

          <Section
            title={
              <>
                Members she knows here
                <HelpTip label="Members she knows here" title="People who have talked to her in this server, most recent first. Their relationship with her is the same in every server." />
              </>
            }
            flush
          >
            {members.length === 0 ? (
              <p className={styles.empty}>Nobody has talked to her in this server yet.</p>
            ) : (
              <ul className={styles.members}>
                {members.map((m) => (
                  <li key={m.id}>
                    <Link href={`/users/${m.id}`} className={styles.member}>
                      <MemberAvatar name={m.name} score={m.affection} size={28} />
                      <span className={styles.memberName}>{m.name}</span>
                      <StageTag score={m.affection} />
                      <span className={styles.seen}>
                        <Time value={m.lastSeenAt} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

/** Where announcements go in this server. Saves on change (one setting, nothing to review). */
function AnnounceChannel({
  guildId,
  value,
  options,
}: {
  guildId: string;
  value: string | null;
  options: { label: string; options: { label: string; value: string }[] }[];
}) {
  const { message } = App.useApp();
  const router = useRouter();
  const [current, setCurrent] = useState(value);
  const [pending, startTransition] = useTransition();
  return (
    <Section
      title={
        <>
          Announcements
          <HelpTip
            label="Announcements"
            title="Maintenance notices and update notes from the Announcements page are posted here. Leave it empty and this server gets none. She needs permission to send messages in that channel."
          />
        </>
      }
    >
      <Select
        aria-label="Announcements channel"
        allowClear
        showSearch
        optionFilterProp="label"
        placeholder="No announcements in this server"
        value={current ?? undefined}
        options={options}
        loading={pending}
        disabled={pending}
        onChange={(v: string | undefined) => {
          const next = v ?? null;
          startTransition(async () => {
            const res = await setAnnounceChannelAction(guildId, next);
            if (!res.ok) return void message.error(res.error);
            setCurrent(next);
            message.success(next ? "Announcements channel saved" : "This server won't get announcements");
            router.refresh();
          });
        }}
        style={{ width: "100%" }}
      />
      <p className={styles.help}>
        Send one from <Link href="/announcements">Announcements</Link>.
      </p>
    </Section>
  );
}

/** Runs the bot's own rule (shouldReply) against the current, unsaved settings. */
function ReplyTester({ settings, channels }: { settings: ReplySettings; channels: GuildDetail["guild"]["channels"] }) {
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "");
  const [mention, setMention] = useState(false);
  const [text, setText] = useState("hey what's up");
  const verdict = shouldReply(settings, { channelId, isMention: mention, isReplyToBot: false, text });
  return (
    <div className={styles.tester}>
      <p className={styles.testerIntro}>Pick a channel and type a message to see what she’d do.</p>
      <Select
        value={channelId || undefined}
        onChange={setChannelId}
        options={channels.map((c) => ({ value: c.id, label: `#${c.name}` }))}
        showSearch
        optionFilterProp="label"
        placeholder="Channel"
        aria-label="Channel"
        style={{ width: "100%" }}
      />
      <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} aria-label="Message" />
      <Checkbox checked={mention} onChange={(e) => setMention(e.target.checked)}>
        @mentions her
      </Checkbox>
      <p className={verdict ? styles.yes : styles.no} role="status">
        {verdict ? "She would reply." : "She would stay quiet."}
      </p>
    </div>
  );
}

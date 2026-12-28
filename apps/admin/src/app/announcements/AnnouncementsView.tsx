"use client";

import { CheckCircleFilled, CloseCircleFilled, ExportOutlined } from "@ant-design/icons";
import { Alert, App, Button, DatePicker, Input, Popconfirm, Radio, Segmented, Switch, Table, Tag, type TableColumnsType } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import type { AnnouncementListRow, DeliveryRow, ReleaseNotesMode } from "@zt/core";
import {
  ANNOUNCEMENT_KINDS,
  ANNOUNCEMENT_KIND_INFO,
  ANNOUNCEMENT_LIMITS,
  DEFAULT_BACK_MESSAGE,
  formatAnnouncement,
  formatBackOnline,
  validateAnnouncement,
  type AnnouncementKind,
} from "@zt/core/announcements";
import { HelpTip } from "@/components/HelpTip";
import { PageHeader, Section } from "@/components/Page";
import { Time } from "@/components/Time";
import {
  cancelAnnouncementAction,
  createAnnouncementAction,
  getDeliveriesAction,
  sendDraftAction,
  setReleaseNotesModeAction,
} from "@/server/announcementActions";
import { DiscordPreview } from "./DiscordPreview";
import styles from "./Announcements.module.css";

interface Draft {
  kind: AnnouncementKind;
  title: string;
  version: string;
  body: string;
  backOnline: boolean;
  backMessage: string;
  when: "now" | "later";
  sendAt: Dayjs | null;
}

const EMPTY: Draft = { kind: "maintenance", title: "", version: "", body: "", backOnline: true, backMessage: "", when: "now", sendAt: null };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function AnnouncementsView({
  rows,
  reach,
  releaseMode,
  error,
}: {
  rows: AnnouncementListRow[];
  reach: { withChannel: number; withoutChannel: number };
  releaseMode: ReleaseNotesMode;
  error: string | null;
}) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  /** Set while the form is editing a release-notes draft: posting replaces that draft. */
  const [editing, setEditing] = useState<{ id: number; version: string | null } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<Draft>) => {
    setFormError(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const raw = {
    kind: draft.kind,
    title: draft.title,
    version: draft.version,
    body: draft.body,
    backOnline: draft.backOnline,
    backMessage: draft.backMessage,
    sendAt: draft.when === "later" && draft.sendAt ? draft.sendAt.toISOString() : null,
  };
  const preview = formatAnnouncement({
    kind: draft.kind,
    title: draft.title.trim() || "Title",
    body: draft.body.trim() || "…",
    version: draft.version.trim() || "x.y.z",
    backOnline: draft.kind === "maintenance" && draft.backOnline,
  });
  const showBack = draft.kind === "maintenance" && draft.backOnline;

  const submit = () => {
    if (draft.when === "later" && !draft.sendAt) return setFormError("Pick when to send it.");
    const v = validateAnnouncement(raw); // the server checks again
    if (!v.ok) return setFormError(v.error);
    if (reach.withChannel === 0) return setFormError("No server has an announcements channel yet. Pick one on a server's page first.");
    const when = v.value.sendAt ? dayjs(v.value.sendAt).format("ddd D MMM, HH:mm") : null;
    modal.confirm({
      title: when ? `Schedule for ${when}?` : `Post to ${plural(reach.withChannel, "server")} now?`,
      content: (
        <>
          It goes to every server with an announcements channel ({plural(reach.withChannel, "server")}). Nobody gets pinged.
          {showBack && <> After the next deploy she'll also post “back online”.</>}
          {!when && <> Once sent, it can't be unsent from here.</>}
        </>
      ),
      okText: when ? "Schedule" : "Post now",
      onOk: () =>
        new Promise<void>((resolve) =>
          startTransition(async () => {
            const res = await createAnnouncementAction(raw, editing?.id ?? null);
            resolve();
            if (!res.ok) return setFormError(res.error);
            message.success(when ? `Scheduled for ${when}` : "Sending… the bot posts it within ~15 seconds.");
            setDraft(EMPTY);
            setEditing(null);
            router.refresh();
          }),
        ),
    });
  };

  // Keep statuses fresh while something is (about to be) sending.
  const active = rows.some((r) => r.status === "sending" || (r.status === "scheduled" && new Date(r.sendAt).getTime() - Date.now() < 90_000));
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [active, router]);

  return (
    <>
      <PageHeader
        title="Announcements"
        description="Tell every server about maintenance, new versions or anything else. She posts it in each server's announcements channel."
      />
      {error && <Alert type="error" title={error} style={{ marginBottom: 16 }} />}

      <div className={styles.grid}>
        <Section
          title={
            <>
              New announcement
              <HelpTip
                label="New announcement"
                title="The admin saves it and the bot posts it (usually within a few seconds). Servers without an announcements channel are skipped. @everyone and other mentions never ping."
              />
            </>
          }
        >
          {formError && <Alert type="error" title={formError} style={{ marginBottom: 16 }} />}
          {editing && (
            <Alert
              type="info"
              style={{ marginBottom: 16 }}
              title={`Editing the release notes draft${editing.version ? ` for v${editing.version.replace(/^v/, "")}` : ""}. Posting this replaces the draft.`}
              action={
                <Button
                  size="small"
                  onClick={() => {
                    setEditing(null);
                    setDraft(EMPTY);
                  }}
                >
                  Stop editing
                </Button>
              }
            />
          )}

          <div className={styles.field}>
            <span className={styles.label} id="kind-label">
              Type
            </span>
            <Segmented
              aria-labelledby="kind-label"
              block
              className={styles.kindSeg}
              value={draft.kind}
              onChange={(v) => set({ kind: v as AnnouncementKind })}
              options={ANNOUNCEMENT_KINDS.map((k) => ({
                value: k,
                label: (
                  <span className={styles.seg}>
                    <span aria-hidden="true" className={styles.segEmoji}>
                      {ANNOUNCEMENT_KIND_INFO[k].emoji}
                    </span>
                    {ANNOUNCEMENT_KIND_INFO[k].label}
                  </span>
                ),
              }))}
              disabled={pending}
            />
            <p className={styles.help}>{ANNOUNCEMENT_KIND_INFO[draft.kind].description}</p>
          </div>

          <div className={draft.kind === "update" ? styles.row2 : undefined}>
            <div className={styles.field}>
              <label htmlFor="an-title" className={styles.label}>
                Title
              </label>
              <Input
                id="an-title"
                value={draft.title}
                onChange={(e) => set({ title: e.target.value.replace(/\n/g, " ") })}
                maxLength={ANNOUNCEMENT_LIMITS.title}
                showCount
                placeholder={draft.kind === "maintenance" ? "Tonight 10 PM, about 10 minutes" : draft.kind === "update" ? "She can see images now" : "Title"}
                disabled={pending}
              />
            </div>
            {draft.kind === "update" && (
              <div className={styles.field}>
                <label htmlFor="an-version" className={styles.label}>
                  Version
                  <HelpTip label="Version" title="Shown as “Update v2.3.0”. Numbers with dots, optionally with a suffix like 2.3.0-beta.1." />
                </label>
                <Input
                  id="an-version"
                  value={draft.version}
                  onChange={(e) => set({ version: e.target.value.replace(/\s/g, "") })}
                  maxLength={ANNOUNCEMENT_LIMITS.version}
                  placeholder="2.3.0"
                  disabled={pending}
                />
              </div>
            )}
          </div>

          <div className={styles.field}>
            <label htmlFor="an-body" className={styles.label}>
              Message
              <HelpTip label="Message" title="Discord formatting works: **bold**, *italic*, `code`, and lines starting with “- ” for lists." />
            </label>
            <div className={styles.counted}>
            <Input.TextArea
              id="an-body"
              value={draft.body}
              onChange={(e) => set({ body: e.target.value })}
              maxLength={ANNOUNCEMENT_LIMITS.body}
              showCount
              autoSize={{ minRows: 4, maxRows: 14 }}
              placeholder={
                draft.kind === "update"
                  ? "- She can see images you send\n- /memories shows what she remembers about you"
                  : draft.kind === "maintenance"
                    ? "I'm getting an update. I'll be offline for a few minutes, Darling."
                    : "What do you want to tell everyone?"
              }
              disabled={pending}
            />
            </div>
          </div>

          {draft.kind === "maintenance" && (
            <div className={styles.back}>
              <label className={styles.switchRow}>
                <Switch size="small" checked={draft.backOnline} onChange={(v) => set({ backOnline: v })} disabled={pending} />
                <span>
                  <span className={styles.label}>
                    Post “back online” after the update
                    <HelpTip
                      label="Back online"
                      title="When the bot starts with a new version (a new deploy), she posts this in the same channels. A plain restart of the same version doesn't count. Expires after 7 days."
                    />
                  </span>
                </span>
              </label>
              {draft.backOnline && (
                <div className={styles.counted}>
                <Input.TextArea
                  aria-label="Back online message"
                  value={draft.backMessage}
                  onChange={(e) => set({ backMessage: e.target.value })}
                  maxLength={ANNOUNCEMENT_LIMITS.backMessage}
                  showCount
                  autoSize={{ minRows: 2, maxRows: 6 }}
                  placeholder={DEFAULT_BACK_MESSAGE}
                  disabled={pending}
                />
                </div>
              )}
            </div>
          )}

          <div className={styles.field}>
            <span className={styles.label} id="when-label">
              When
            </span>
            <div className={styles.when}>
              <Radio.Group value={draft.when} onChange={(e) => set({ when: e.target.value })} disabled={pending} aria-labelledby="when-label">
                <Radio value="now">Now</Radio>
                <Radio value="later">Later</Radio>
              </Radio.Group>
              {draft.when === "later" && (
                <DatePicker
                  showTime={{ format: "HH:mm", minuteStep: 5 }}
                  format={["ddd D MMM, HH:mm", "YYYY-MM-DD HH:mm", "D MMM YYYY HH:mm"]}
                  needConfirm={false}
                  value={draft.sendAt}
                  // AntD only fires onChange for picks from the panel; typed dates arrive via onCalendarChange.
                  onChange={(v) => set({ sendAt: v })}
                  onCalendarChange={(v) => {
                    if (!Array.isArray(v)) set({ sendAt: (v as Dayjs | null) ?? null });
                  }}
                  disabledDate={(d) => d.isBefore(dayjs().startOf("day")) || d.isAfter(dayjs().add(ANNOUNCEMENT_LIMITS.maxScheduleDays, "day"))}
                  placeholder="Pick date and time"
                  aria-label="Send at"
                  disabled={pending}
                />
              )}
            </div>
          </div>

          <div className={styles.footer}>
            <p className={styles.reach}>
              Posts to <strong>{plural(reach.withChannel, "server")}</strong>.
              {reach.withoutChannel > 0 && (
                <>
                  {" "}
                  {plural(reach.withoutChannel, "server")} {reach.withoutChannel === 1 ? "has" : "have"} no announcements channel:{" "}
                  <Link href="/servers">pick one on its page</Link>.
                </>
              )}
            </p>
            <Button type="primary" onClick={submit} loading={pending}>
              {draft.when === "later" ? "Schedule…" : "Post…"}
            </Button>
          </div>
        </Section>

        <div className={styles.side}>
          <Section title="Preview">
            <DiscordPreview content={preview} />
            {showBack && (
              <>
                <p className={styles.previewNote}>After the update:</p>
                <DiscordPreview content={formatBackOnline(draft.backMessage.trim() || null)} />
              </>
            )}
          </Section>
        </div>
      </div>

      <div className={styles.spaced}>
        <ReleaseNotes mode={releaseMode} />
      </div>

      <div className={styles.spaced}>
        <Section title="History" flush>
          <History
            rows={rows}
            reachCount={reach.withChannel}
            onEdit={(r) => {
              setEditing({ id: r.id, version: r.version });
              setFormError(null);
              setDraft({ ...EMPTY, kind: r.kind, title: r.title, version: r.version ?? "", body: r.body, backOnline: false });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </Section>
      </div>
    </>
  );
}

const RELEASE_MODES: { value: ReleaseNotesMode; label: string; help: string }[] = [
  { value: "draft", label: "Review first", help: "She saves the notes as a draft below. Nothing is posted until you press Send." },
  { value: "post", label: "Post automatically", help: "She posts the notes to every server as soon as the new version starts." },
  { value: "off", label: "Off", help: "CHANGELOG.md is ignored. Post updates by hand." },
];

/** What the bot does with CHANGELOG.md when a new version starts. */
function ReleaseNotes({ mode }: { mode: ReleaseNotesMode }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [current, setCurrent] = useState(mode);
  const [pending, startTransition] = useTransition();
  return (
    <Section
      title={
        <>
          Release notes
          <HelpTip
            label="Release notes"
            title="When the bot starts with a new version (the version in the root package.json), she turns that version's section of CHANGELOG.md into an Update announcement. Once per version: restarts and redeploys of the same version do nothing."
          />
        </>
      }
    >
      <div className={styles.releaseRow}>
        <Segmented
          aria-label="Release notes"
          value={current}
          disabled={pending}
          options={RELEASE_MODES.map((m) => ({ value: m.value, label: m.label }))}
          onChange={(v) => {
            const next = v as ReleaseNotesMode;
            const prev = current;
            setCurrent(next);
            startTransition(async () => {
              const res = await setReleaseNotesModeAction(next);
              if (!res.ok) {
                setCurrent(prev);
                return void message.error(res.error);
              }
              message.success("Saved. It applies from the next new version.");
              router.refresh();
            });
          }}
        />
        <p className={styles.help}>{RELEASE_MODES.find((m) => m.value === current)?.help}</p>
      </div>
    </Section>
  );
}

function StatusTag({ r }: { r: AnnouncementListRow }) {
  if (r.status === "draft") return <Tag color="gold">Draft{r.source === "release" ? " · from CHANGELOG" : ""}</Tag>;
  if (r.status === "scheduled")
    return (
      <Tag color="blue">
        Scheduled · <Time value={r.sendAt} relative={false} />
      </Tag>
    );
  if (r.status === "sending") return <Tag color="processing">Sending…</Tag>;
  if (r.status === "cancelled") return <Tag>Cancelled</Tag>;
  return <Tag color={r.failed ? "warning" : "success"}>Sent</Tag>;
}

function History({
  rows,
  reachCount,
  onEdit,
}: {
  rows: AnnouncementListRow[];
  reachCount: number;
  onEdit: (r: AnnouncementListRow) => void;
}) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [details, setDetails] = useState<Record<number, DeliveryRow[] | "loading">>({});

  const load = (id: number) => {
    setDetails((d) => ({ ...d, [id]: "loading" }));
    void getDeliveriesAction(id).then((res) => setDetails((d) => ({ ...d, [id]: res.ok ? res.rows : [] })));
  };

  const actions = (r: AnnouncementListRow) =>
          r.status === "draft" ? (
            <span className={styles.actions}>
              <Button
                size="small"
                type="primary"
                disabled={pending}
                onClick={() => {
                  if (reachCount === 0) return void message.error("No server has an announcements channel yet. Pick one on a server's page first.");
                  modal.confirm({
                    title: `Post to ${plural(reachCount, "server")} now?`,
                    width: 520,
                    content: (
                      <>
                        <p>It goes to every server with an announcements channel. Nobody gets pinged.</p>
                        <DiscordPreview content={formatAnnouncement(r)} />
                      </>
                    ),
                    okText: "Post now",
                    onOk: () =>
                      new Promise<void>((resolve) =>
                        startTransition(async () => {
                          const res = await sendDraftAction(r.id);
                          resolve();
                          if (res.ok) message.success("Sending… the bot posts it within ~15 seconds.");
                          else message.error(res.error);
                          router.refresh();
                        }),
                      ),
                  });
                }}
              >
                Send…
              </Button>
              <Button size="small" disabled={pending} onClick={() => onEdit(r)}>
                Edit
              </Button>
              <Popconfirm
                title="Discard this draft?"
                description="It won't be posted, and she won't make a new one for this version."
                okText="Discard"
                cancelText="Keep"
                onConfirm={() =>
                  startTransition(async () => {
                    const res = await cancelAnnouncementAction(r.id);
                    if (res.ok) message.success("Discarded");
                    else message.error(res.error);
                    router.refresh();
                  })
                }
              >
                <Button size="small" danger disabled={pending}>
                  Discard
                </Button>
              </Popconfirm>
            </span>
          ) : r.status === "scheduled" ? (
            <Popconfirm
              title="Cancel this announcement?"
              description="It won't be posted anywhere."
              okText="Cancel it"
              cancelText="Keep"
              onConfirm={() =>
                startTransition(async () => {
                  const res = await cancelAnnouncementAction(r.id);
                  if (res.ok) message.success("Cancelled");
                  else message.error(res.error);
                  router.refresh();
                })
              }
            >
              <Button size="small" danger disabled={pending}>
                Cancel
              </Button>
            </Popconfirm>
          ) : null;

  const columns: TableColumnsType<AnnouncementListRow> = useMemo(
    () => [
      {
        title: "Announcement",
        key: "title",
        render: (_, r) => (
          <span className={styles.titleCell}>
            <span className={styles.kind}>
              {ANNOUNCEMENT_KIND_INFO[r.kind].emoji} {ANNOUNCEMENT_KIND_INFO[r.kind].label}
              {r.version && <> · v{r.version.replace(/^v/, "")}</>}
            </span>
            <span className={styles.titleText}>{r.title}</span>
            {(r.status === "draft" || r.status === "scheduled") && <span className={styles.phoneActions}>{actions(r)}</span>}
          </span>
        ),
      },
      { title: "Status", key: "status", width: 200, className: styles.statusCol, render: (_, r) => <StatusTag r={r} /> },
      {
        title: "Delivered",
        key: "delivered",
        width: 200,
        responsive: ["sm"],
        render: (_, r) =>
          r.status === "sent" || r.status === "sending" ? (
            <span className={styles.counts}>
              {plural(r.sent, "server")}
              {r.failed > 0 && <span className={styles.failed}> · {r.failed} failed</span>}
              {r.backOnline && (
                <span className={styles.backState}>
                  {r.backPostedAt ? `Back online posted (${r.backSent})` : r.status === "sent" ? "Back online: waiting for the update" : ""}
                </span>
              )}
            </span>
          ) : (
            <span className={styles.muted}>—</span>
          ),
      },
      {
        title: "When",
        key: "when",
        width: 130,
        responsive: ["md"],
        render: (_, r) => <Time value={r.sentAt ?? r.createdAt} />,
      },
      {
        title: "",
        key: "actions",
        width: 230,
        align: "right",
        responsive: ["sm"],
        render: (_, r) => actions(r),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- actions() only reads the values listed here
    [message, modal, onEdit, pending, reachCount, router],
  );

  return (
    <Table
      rowKey="id"
      columns={columns}
      dataSource={rows}
      pagination={rows.length > 20 ? { pageSize: 20, showSizeChanger: false } : false}
      locale={{ emptyText: "Nothing sent yet." }}
      expandable={{
        rowExpandable: (r) => r.status === "sent" || r.status === "sending" || r.status === "draft",
        onExpand: (open, r) => {
          if (open && r.status !== "draft" && !details[r.id]) load(r.id);
        },
        expandedRowRender: (r) => {
          if (r.status === "draft")
            return (
              <div className={styles.draftPreview}>
                <DiscordPreview content={formatAnnouncement(r)} />
              </div>
            );
          const d = details[r.id];
          if (!d || d === "loading") return <p className={styles.muted}>Loading…</p>;
          if (!d.length) return <p className={styles.muted}>No servers had an announcements channel.</p>;
          return (
            <ul className={styles.deliveries}>
              {d.map((x) => (
                <li key={`${x.guildId}-${x.phase}`}>
                  {x.ok ? <CheckCircleFilled className={styles.ok} aria-label="Sent" /> : <CloseCircleFilled className={styles.bad} aria-label="Failed" />}
                  <span className={styles.dServer}>{x.guildName ?? x.guildId}</span>
                  {x.phase === "back" && <Tag>Back online</Tag>}
                  <span className={styles.dDetail}>
                    {x.ok && x.channelId && x.messageId ? (
                      <a href={`https://discord.com/channels/${x.guildId}/${x.channelId}/${x.messageId}`} target="_blank" rel="noopener noreferrer">
                        Open in Discord <ExportOutlined />
                      </a>
                    ) : (
                      x.error
                    )}
                  </span>
                  <span className={styles.dTime}>
                    <Time value={x.at} />
                  </span>
                </li>
              ))}
            </ul>
          );
        },
      }}
    />
  );
}

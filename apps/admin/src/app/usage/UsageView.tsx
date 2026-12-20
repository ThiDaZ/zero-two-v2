"use client";

import { Alert, Table, Tag, Tooltip, type TableColumnsType } from "antd";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { BudgetStatus, QuotaHitRow, ServerSpend, RecentAiCall, UsageModel, UsageSnapshot, UsageSummary } from "@zt/core";
import { BudgetPanel } from "./BudgetPanel";
import { HelpTip } from "@/components/HelpTip";
import { PageHeader, Section } from "@/components/Page";
import { Time } from "@/components/Time";
import { timeAgo } from "@/lib/format";
import { ErrorConsole } from "./ErrorConsole";
import { useLiveUsage, type LiveStatus } from "./useLiveUsage";
import styles from "./UsageView.module.css";

const PRICING_URL = "https://ai.google.dev/gemini-api/docs/pricing";

const ERROR_LABEL: Record<string, string> = {
  "503": "Model busy (503)",
  "429": "Rate limit hit (429)",
  "500": "Google server error (500)",
  "504": "Gateway timeout (504)",
  timeout: "Too slow, we gave up",
  empty: "Empty answer",
  "400": "Bad request (400)",
  "403": "Key not allowed (403)",
};

const int = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** "$0.00", "$0.0042", "$12.40": small amounts keep enough digits to be meaningful. */
export function usd(n: number): string {
  if (n === 0) return "$0.00";
  if (n < 0.01) return `$${n.toPrecision(2)}`;
  return `$${n.toFixed(2)}`;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const seconds = (ms: number) => (ms ? `${(ms / 1000).toFixed(1)}s` : "–");
const shortDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
};

export function UsageView({
  initial,
  error,
  pricesChecked,
  limitHits,
  budget,
}: {
  initial: UsageSnapshot | null;
  error: string | null;
  pricesChecked: string;
  limitHits: QuotaHitRow[] | null;
  budget: { status: BudgetStatus; byServer: ServerSpend[] } | null;
}) {
  const { snapshot, status } = useLiveUsage(initial);
  if (!snapshot) {
    return (
      <>
        <PageHeader title="Usage" />
        <Alert type="error" title={error ?? "No data"} />
      </>
    );
  }
  const { summary, recent } = snapshot;
  const { totals, days, models, errors } = summary;
  const last7 = days.slice(-7);
  const monthly = (last7.reduce((n, d) => n + d.cost, 0) / last7.length) * 30;
  const empty = totals.replies === 0 && totals.failed === 0;

  return (
    <>
      <PageHeader
        title="Usage"
        description={`Model calls over the last 30 days, by day in ${summary.timeZone}. Costs are estimates at paid-tier prices; on the free tier you pay nothing.`}
        actions={<LiveBadge status={status} at={snapshot.at} />}
      />

      <dl className={styles.stats}>
        <div>
          <dt>Replies today</dt>
          <dd className={styles.big}>
            <Flash value={totals.repliesToday}>{int.format(totals.repliesToday)}</Flash>
          </dd>
        </div>
        <div>
          <dt>Replies, 30 days</dt>
          <dd className={styles.big}>
            <Flash value={totals.replies}>{int.format(totals.replies)}</Flash>
          </dd>
          <dd className={styles.sub}>{int.format(totals.replies7d)} in the last 7</dd>
        </div>
        <div>
          <dt>Est. cost, 30 days</dt>
          <dd className={styles.big}>
            <Flash value={totals.cost}>{usd(totals.cost)}</Flash>
          </dd>
          <dd className={styles.sub} title="Average daily cost of the last 7 days × 30">
            ≈ {usd(monthly)} / month
          </dd>
        </div>
        <div>
          <dt>
            <Tooltip title="Replies answered by a fallback model because the main model was busy or slow. Only these cost money while the main model is Gemma.">
              <span className={styles.hint}>Fallback share</span>
            </Tooltip>
          </dt>
          <dd className={styles.big}>
            <Flash value={pct(totals.fallbackShare)}>{pct(totals.fallbackShare)}</Flash>
          </dd>
        </div>
        <div>
          <dt>Failed calls</dt>
          <dd className={`${styles.big} ${totals.failed ? styles.warn : ""}`}>
            <Flash value={totals.failed}>{int.format(totals.failed)}</Flash>
          </dd>
          <dd className={styles.sub}>retried on the next model</dd>
        </div>
        <div>
          <dt>Tokens per reply</dt>
          <dd className={styles.big}>{totals.avgTokensPerReply ? int.format(totals.avgTokensPerReply) : "–"}</dd>
          <dd className={styles.sub}>
            {compact.format(totals.inputTokens)} in · {compact.format(totals.outputTokens)} out
          </dd>
        </div>
        <div>
          <dt>
            <Tooltip title="Replies where she looked at images members sent. Images make the prompt bigger, so these cost more tokens than text replies.">
              <span className={styles.hint}>Image replies</span>
            </Tooltip>
          </dt>
          <dd className={styles.big}>
            <Flash value={totals.imageReplies}>{int.format(totals.imageReplies)}</Flash>
          </dd>
          <dd className={styles.sub}>
            {totals.imageReplies
              ? `${usd(totals.imageCost)} · ${int.format(totals.avgTokensPerImageReply)} tok each`
              : "none in 30 days"}
          </dd>
        </div>
      </dl>

      {totals.unpricedModels.length > 0 && (
        <Alert
          type="warning"
          style={{ marginBottom: 20 }}
          title={`No price known for ${totals.unpricedModels.join(", ")}, so the cost shown is too low. Add it to MODEL_PRICES in packages/core/src/usage.ts.`}
        />
      )}

      <Section title="Replies per day">
        {empty ? (
          <p className={styles.empty}>No model calls yet. They show up here as soon as she replies to someone.</p>
        ) : (
          <>
            <DayChart summary={summary} />
            <Legend />
          </>
        )}
      </Section>

      <div className={styles.spaced}>
        <Section
          title="Error log"
          extra={<span className={styles.liveHint}>Failed attempts and what happened to the reply · click a line for details</span>}
        >
          <ErrorConsole entries={snapshot.errorLog} timeZone={summary.timeZone} counts={errors} />
        </Section>
      </div>

      <div className={styles.spaced}>
        <Section
          title={
            <>
              Budget
              <HelpTip
                label="Budget"
                title="Caps on estimated spend. When one is reached she doesn't stop: she switches to free models (Gemma) until spending drops below it. Per-server caps are on each server's page."
              />
            </>
          }
        >
          {budget ? (
            <BudgetPanel status={budget.status} byServer={budget.byServer} />
          ) : (
            <p className={styles.empty}>Could not load the budget. Run pnpm db:migrate (migration 0013).</p>
          )}
        </Section>
      </div>

      <div className={styles.spaced}>
        <Section
          title={
            <>
              Hourly limits hit
              <HelpTip
                label="Hourly limits hit"
                title="Times someone reached a reply limit in the last 7 days. She told them once, in character, then stayed quiet until the hour freed up. Change the limits on each server's page."
              />
            </>
          }
          flush
        >
          <LimitHits rows={limitHits} />
        </Section>
      </div>

      <div className={styles.spaced}>
        <Section title="By model" flush>
          <ModelTable models={models} />
        </Section>
      </div>

      <div className={styles.spaced}>
        <Section title="Latest calls" extra={status === "live" ? <span className={styles.liveHint}>New calls appear as they happen</span> : undefined} flush>
          <RecentCalls calls={recent} />
        </Section>
      </div>

      <p className={styles.footnote}>
        Prices from{" "}
        <a href={PRICING_URL} target="_blank" rel="noreferrer">
          Google&apos;s pricing page
        </a>{" "}
        (checked {pricesChecked}). Gemma is free-tier only. Free-tier requests may be used by Google to improve its products; turning on
        billing stops that. Rows older than 180 days are deleted automatically.
      </p>
    </>
  );
}

function Legend() {
  return (
    <span className={styles.legend}>
      <span>
        <i className={styles.swPrimary} /> Main model
      </span>
      <span>
        <i className={styles.swFallback} /> Fallback
      </span>
      <span>
        <i className={styles.swFailed} /> Failed attempts (retried)
      </span>
    </span>
  );
}

function DayChart({ summary }: { summary: UsageSummary }) {
  const { days } = summary;
  const max = Math.max(1, ...days.map((d) => d.replies + d.failed));
  const labelEvery = Math.ceil(days.length / 6);
  return (
    <div className={styles.chart} role="img" aria-label={`Replies per day, last ${days.length} days`}>
      {days.map((d, i) => {
        const primary = d.replies - d.fallbackReplies;
        const isToday = i === days.length - 1;
        return (
          <Tooltip
            key={d.date}
            title={
              <div className={styles.tip}>
                <strong>{shortDay(d.date)}</strong>
                <span>
                  {int.format(d.replies)} replies{d.fallbackReplies ? ` (${int.format(d.fallbackReplies)} fallback)` : ""}
                </span>
                {d.failed > 0 && <span>{int.format(d.failed)} failed</span>}
                <span>
                  {compact.format(d.inputTokens + d.outputTokens)} tokens · {usd(d.cost)}
                </span>
              </div>
            }
          >
            <div className={styles.col}>
              <div className={styles.bar}>
                {d.failed > 0 && <span className={styles.failed} style={{ height: `${(d.failed / max) * 100}%` }} />}
                {d.fallbackReplies > 0 && <span className={styles.fallback} style={{ height: `${(d.fallbackReplies / max) * 100}%` }} />}
                {primary > 0 && <span className={styles.primary} style={{ height: `${(primary / max) * 100}%` }} />}
              </div>
              <span className={`${styles.xLabel} ${isToday ? styles.today : ""}`}>
                {isToday ? "Today" : (days.length - 1 - i) % labelEvery === 0 ? shortDay(d.date) : ""}
              </span>
            </div>
          </Tooltip>
        );
      })}
      <span className={styles.yMax}>{int.format(max)}</span>
    </div>
  );
}

function ModelTable({ models }: { models: UsageModel[] }) {
  const columns: TableColumnsType<UsageModel> = [
    {
      title: "Model",
      dataIndex: "model",
      render: (m: string, r) => (
        <span className={styles.model}>
          <code>{m}</code>
          {r.cost === 0 && <span className={styles.free}>Free</span>}
        </span>
      ),
    },
    { title: "Replies", dataIndex: "replies", align: "right", render: (n: number) => <span className={styles.num}>{int.format(n)}</span> },
    {
      title: "With images",
      dataIndex: "imageReplies",
      align: "right",
      render: (n: number) => <span className={`${styles.num} ${n ? "" : styles.muted}`}>{int.format(n)}</span>,
    },
    {
      title: "Failed",
      dataIndex: "failed",
      align: "right",
      render: (n: number) => <span className={`${styles.num} ${n ? styles.warn : styles.muted}`}>{int.format(n)}</span>,
    },
    {
      title: "Tokens",
      key: "tokens",
      align: "right",
      render: (_, r) => (
        <Tooltip title={`${int.format(r.inputTokens)} in · ${int.format(r.outputTokens)} out`}>
          <span className={styles.num}>{compact.format(r.inputTokens + r.outputTokens)}</span>
        </Tooltip>
      ),
    },
    { title: "Avg time", dataIndex: "avgLatencyMs", align: "right", render: (ms: number) => <span className={styles.num}>{seconds(ms)}</span> },
    {
      title: "Est. cost",
      dataIndex: "cost",
      align: "right",
      render: (c: number | null) => <span className={styles.num}>{c === null ? "unknown" : usd(c)}</span>,
    },
  ];
  return (
    <Table
      rowKey="model"
      size="middle"
      columns={columns}
      dataSource={models}
      pagination={false}
      scroll={{ x: 660 }}
      locale={{ emptyText: "No calls yet." }}
    />
  );
}

const STATUS_TEXT: Record<LiveStatus, string> = {
  connecting: "Connecting…",
  live: "Live",
  reconnecting: "Reconnecting…",
  paused: "Paused",
  offline: "Offline",
};

/** "● Live · updated 12s ago". Paused while the tab is hidden; offline = session expired. */
function LiveBadge({ status, at }: { status: LiveStatus; at: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className={styles.live} data-status={status} role="status" aria-live="polite">
      <i className={styles.liveDot} aria-hidden />
      <span className={styles.liveText}>{STATUS_TEXT[status]}</span>
      {status === "offline" ? (
        <Link href="/login?next=%2Fusage" className={styles.liveLink}>
          Log in again
        </Link>
      ) : (
        <span className={styles.liveMeta} suppressHydrationWarning>
          updated {timeAgo(at)}
        </span>
      )}
    </span>
  );
}

/** Briefly highlights its content when `value` changes (not on first render). */
function Flash({ value, children }: { value: unknown; children: React.ReactNode }) {
  const prev = useRef(value);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Object.is(prev.current, value)) return;
    prev.current = value;
    setOn(false);
    const start = requestAnimationFrame(() => setOn(true)); // restart the animation
    const stop = setTimeout(() => setOn(false), 1400);
    return () => {
      cancelAnimationFrame(start);
      clearTimeout(stop);
    };
  }, [value]);
  return <span className={on ? styles.flash : undefined}>{children}</span>;
}

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function RecentCalls({ calls }: { calls: RecentAiCall[] }) {
  // Rows newer than what was on screen first get a short highlight.
  const seen = useRef<number>(calls[0]?.id ?? 0);
  const newest = calls[0]?.id ?? 0;
  const before = seen.current;
  useEffect(() => {
    seen.current = Math.max(seen.current, newest);
  }, [newest]);

  if (!calls.length) return <p className={`${styles.empty} ${styles.padded}`}>No calls yet.</p>;
  return (
    <ul className={styles.recent}>
      {calls.map((c) => (
        <li key={c.id} className={c.id > before ? styles.fresh : undefined}>
          <span className={`${styles.num} ${styles.muted}`} suppressHydrationWarning>
            {clock.format(new Date(c.createdAt))}
          </span>
          <span className={styles.model}>
            <code>{c.model}</code>
            {c.fallback && c.ok && <span className={styles.tagFallback}>fallback</span>}
            {c.images > 0 && <span className={styles.tagFallback}>{c.images === 1 ? "1 image" : `${c.images} images`}</span>}
          </span>
          <span className={c.ok ? styles.okText : styles.warn}>{c.ok ? "Replied" : (ERROR_LABEL[c.error ?? ""] ?? c.error ?? "Failed")}</span>
          <span className={`${styles.num} ${styles.right}`}>{c.ok ? `${int.format(c.inputTokens + c.outputTokens)} tok` : "–"}</span>
          <span className={`${styles.num} ${styles.right} ${styles.muted}`}>{seconds(c.latencyMs)}</span>
        </li>
      ))}
    </ul>
  );
}

function LimitHits({ rows }: { rows: QuotaHitRow[] | null }) {
  if (!rows) return <p className={styles.empty}>Could not load limit hits. Run pnpm db:migrate (migration 0012).</p>;
  const columns: TableColumnsType<QuotaHitRow> = [
    {
      title: "Limit",
      key: "scope",
      width: 130,
      render: (_, r) => (r.scope === "member" ? <Tag color="gold">Per member</Tag> : <Tag color="volcano">Whole server</Tag>),
    },
    {
      title: "Where",
      key: "where",
      render: (_, r) =>
        r.guildId ? <Link href={`/servers/${r.guildId}`}>{r.guildName ?? r.guildId}</Link> : <span className={styles.muted}>DMs</span>,
    },
    {
      title: "Who",
      key: "who",
      responsive: ["sm"],
      render: (_, r) =>
        r.userId ? <Link href={`/users/${r.userId}`}>{r.userName ?? r.userId}</Link> : <span className={styles.muted}>Everyone</span>,
    },
    { title: "Times", dataIndex: "hits", key: "hits", width: 90, align: "right", render: (n: number) => int.format(n) },
    { title: "Last", key: "last", width: 120, responsive: ["md"], render: (_, r) => <Time value={r.lastAt} /> },
  ];
  return (
    <Table
      rowKey={(r) => `${r.scope}-${r.guildId ?? "dm"}-${r.userId ?? "all"}`}
      columns={columns}
      dataSource={rows}
      pagination={false}
      size="middle"
      locale={{ emptyText: "Nobody hit a limit in the last 7 days." }}
    />
  );
}

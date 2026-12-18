"use client";

import { CheckOutlined, CopyOutlined } from "@ant-design/icons";
import { App, Button, Tooltip } from "antd";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ErrorLogEntry } from "@zt/core";
import styles from "./ErrorConsole.module.css";

type Filter = "all" | "unresolved" | `code:${string}`;

const LEVEL: Record<ErrorLogEntry["outcome"], { label: string; className: string }> = {
  recovered: { label: "WARN ", className: styles.warn! },
  pending: { label: "WARN ", className: styles.warn! },
  failed: { label: "ERROR", className: styles.error! },
  unknown: { label: "WARN ", className: styles.muted! },
};

const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** What happened to the reply, in one short phrase. */
export function outcomeText(e: ErrorLogEntry): string {
  const attempt = e.attempts ? ` (attempt ${e.attempt}/${e.attempts})` : "";
  switch (e.outcome) {
    case "recovered":
      return `↳ recovered by ${e.recoveredBy!.model} in ${secs(e.recoveredBy!.latencyMs)}${attempt}`;
    case "failed":
      return `↳ no model answered, so she couldn't reply${attempt}`;
    case "pending":
      return `↳ trying the next model…${attempt}`;
    default:
      return "";
  }
}

function makeFormatters(timeZone: string) {
  const stamp = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const full = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "long",
    hour12: false,
  });
  return {
    /** "18-12 14:25:59" → shown as "12-18 14:25:59" (month first sorts nicely). */
    stamp: (iso: string) => {
      const parts = Object.fromEntries(stamp.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
      return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
    },
    full: (iso: string) => full.format(new Date(iso)),
  };
}

/** Plain-text line, used for Copy (same columns as the screen). */
export function plainLine(e: ErrorLogEntry, stamp: (iso: string) => string): string {
  return [stamp(e.at), LEVEL[e.outcome].label, e.code.padEnd(7), e.model, secs(e.latencyMs), e.message ?? "(no message)", outcomeText(e)]
    .filter(Boolean)
    .join("  ");
}

export function ErrorConsole({ entries, timeZone, counts }: { entries: ErrorLogEntry[]; timeZone: string; counts: { code: string; count: number }[] }) {
  const { message } = App.useApp();
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const fmt = useMemo(() => makeFormatters(timeZone), [timeZone]);

  // Console order: oldest at the top, newest at the bottom.
  const lines = useMemo(() => {
    const list = entries.filter((e) =>
      filter === "all" ? true : filter === "unresolved" ? e.outcome === "failed" || e.outcome === "pending" : e.code === filter.slice(5),
    );
    return [...list].reverse();
  }, [entries, filter]);

  const unresolved = entries.filter((e) => e.outcome === "failed").length;

  // Stick to the bottom like a terminal, unless the user scrolled up to read.
  const body = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const newest = lines.at(-1)?.id;
  useLayoutEffect(() => {
    const el = body.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [newest, filter]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.map((e) => plainLine(e, fmt.stamp)).join("\n") || "(no errors)");
      setCopied(true);
    } catch {
      message.error("Couldn't copy (clipboard blocked by the browser)");
    }
  };

  const chips: { key: Filter; label: string; count?: number }[] = [
    { key: "all", label: "All", count: entries.length },
    { key: "unresolved", label: "Gave up", count: unresolved },
    ...counts.map((c) => ({ key: `code:${c.code}` as Filter, label: c.code, count: c.count })),
  ];

  return (
    <div className={styles.console}>
      <div className={styles.toolbar}>
        <div className={styles.chips} role="tablist" aria-label="Filter errors">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={filter === c.key}
              className={`${styles.chip} ${filter === c.key ? styles.chipOn : ""}`}
              onClick={() => setFilter(c.key)}
            >
              {c.label}
              {c.count !== undefined && <span className={styles.chipCount}>{c.count}</span>}
            </button>
          ))}
        </div>
        <Tooltip title="Copy the visible lines">
          <Button
            size="small"
            type="text"
            className={styles.copy}
            icon={copied ? <CheckOutlined /> : <CopyOutlined />}
            onClick={copy}
            aria-label="Copy log"
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        </Tooltip>
      </div>

      <div
        ref={body}
        className={styles.body}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        role="log"
        aria-live="polite"
        aria-label="Error log"
      >
        {lines.length === 0 ? (
          <div className={styles.emptyLine}>
            <span className={styles.prompt}>$</span>{" "}
            {entries.length ? "no errors match this filter" : <span className={styles.ok}>no errors in the last 30 days ✓</span>}
          </div>
        ) : (
          lines.map((e) => {
            const lvl = LEVEL[e.outcome];
            const expanded = open === e.id;
            return (
              <div key={e.id} className={`${styles.entry} ${expanded ? styles.entryOpen : ""}`}>
                <button type="button" className={styles.line} onClick={() => setOpen(expanded ? null : e.id)} aria-expanded={expanded}>
                  <span className={styles.ts} suppressHydrationWarning>
                    {fmt.stamp(e.at)}
                  </span>
                  <span className={`${styles.level} ${lvl.className}`}>{lvl.label}</span>
                  <span className={styles.code}>{e.code}</span>
                  <span className={styles.model}>{e.model}</span>
                  <span className={styles.ms}>{secs(e.latencyMs)}</span>
                  <span className={styles.msg}>
                    {e.message ?? <span className={styles.muted}>(no message recorded)</span>}
                    {e.outcome !== "unknown" && (
                      <span className={e.outcome === "recovered" ? styles.ok : e.outcome === "failed" ? styles.error : styles.warn}>
                        {"  "}
                        {outcomeText(e)}
                      </span>
                    )}
                  </span>
                </button>
                {expanded && (
                  <dl className={styles.detail}>
                    <dt>time</dt>
                    <dd suppressHydrationWarning>{fmt.full(e.at)}</dd>
                    <dt>model</dt>
                    <dd>{e.model}</dd>
                    <dt>error</dt>
                    <dd>
                      {e.code} after {secs(e.latencyMs)}
                    </dd>
                    <dt>message</dt>
                    <dd className={styles.wrap}>{e.message ?? "(not recorded: this call was logged before messages were saved)"}</dd>
                    <dt>reply</dt>
                    <dd>
                      {e.outcome === "unknown"
                        ? "unknown (logged before request ids were saved)"
                        : outcomeText(e).replace(/^↳ /, "")}
                    </dd>
                    {e.requestId && (
                      <>
                        <dt>request</dt>
                        <dd>
                          <code>{e.requestId}</code>
                        </dd>
                      </>
                    )}
                  </dl>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

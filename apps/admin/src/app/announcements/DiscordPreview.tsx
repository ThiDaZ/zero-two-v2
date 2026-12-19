"use client";

import { Fragment } from "react";
import styles from "./DiscordPreview.module.css";

/**
 * A small, safe preview of how Discord shows the message: **bold**, *italic*,
 * `code`, and `-# ` subtext lines. Built from React elements (no HTML injection).
 */
function inline(text: string, key: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g);
  return parts.map((p, i) => {
    const k = `${key}-${i}`;
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={k}>{p.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(p)) return <code key={k}>{p.slice(1, -1)}</code>;
    if (/^\*[^*].*\*$/.test(p) || /^_[^_].*_$/.test(p)) return <em key={k}>{p.slice(1, -1)}</em>;
    return <Fragment key={k}>{p}</Fragment>;
  });
}

export function DiscordPreview({ content, empty = "Your message shows up here." }: { content: string; empty?: string }) {
  return (
    <div className={styles.frame} aria-label="Discord preview">
      <div className={styles.row}>
        {/* eslint-disable-next-line @next/next/no-img-element -- local avatar */}
        <img src="/zero-two.webp" alt="" width={40} height={40} className={styles.avatar} />
        <div className={styles.msg}>
          <div className={styles.meta}>
            <span className={styles.name}>Zero Two</span>
            <span className={styles.app}>APP</span>
            <span className={styles.time}>Today</span>
          </div>
          {content.trim() ? (
            <div className={styles.text}>
              {content.split("\n").map((line, i) =>
                line.startsWith("-# ") ? (
                  <div key={i} className={styles.sub}>
                    {inline(line.slice(3), `l${i}`)}
                  </div>
                ) : (
                  <div key={i}>{line ? inline(line, `l${i}`) : "\u00a0"}</div>
                ),
              )}
            </div>
          ) : (
            <div className={styles.placeholder}>{empty}</div>
          )}
        </div>
      </div>
    </div>
  );
}

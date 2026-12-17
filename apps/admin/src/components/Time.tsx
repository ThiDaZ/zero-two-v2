"use client";

import { Tooltip } from "antd";
import { formatDateTime, timeAgo } from "@/lib/format";

/** Relative time with the full date on hover. */
export function Time({ value, relative = true }: { value: Date | string | null; relative?: boolean }) {
  if (!value) return <span className="zt-muted">—</span>;
  const d = new Date(value);
  const full = formatDateTime(d);
  return (
    <Tooltip title={relative ? full : undefined}>
      <time dateTime={d.toISOString()} suppressHydrationWarning>
        {relative ? timeAgo(d) : full}
      </time>
    </Tooltip>
  );
}

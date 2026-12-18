"use client";

import { useEffect, useState } from "react";
import type { UsageSnapshot } from "@zt/core";

export type LiveStatus = "connecting" | "live" | "reconnecting" | "paused" | "offline";

export const USAGE_STREAM_URL = "/api/usage/stream";

/**
 * Keeps the Usage snapshot fresh over Server-Sent Events.
 * - Closes the stream while the tab is hidden (no DB polling for a tab nobody sees).
 * - EventSource reconnects by itself after network blips or the server's planned
 *   recycle (every ~5 min on Vercel, 30 min elsewhere). A "recycle" event comes
 *   first, so that reconnect doesn't show as "Reconnecting".
 * - A 401 (session expired) makes EventSource give up for good: that's "offline".
 */
export function useLiveUsage(initial: UsageSnapshot | null) {
  const [snapshot, setSnapshot] = useState(initial);
  const [status, setStatus] = useState<LiveStatus>("connecting");

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let es: EventSource | null = null;

    const open = () => {
      if (es) return;
      setStatus((s) => (s === "live" ? s : "connecting"));
      const source = new EventSource(USAGE_STREAM_URL);
      es = source;
      let recycling = false;
      source.onopen = () => {
        recycling = false;
        setStatus("live");
      };
      source.addEventListener("recycle", () => {
        recycling = true;
      });
      source.addEventListener("snapshot", (e) => {
        try {
          setSnapshot(JSON.parse((e as MessageEvent<string>).data) as UsageSnapshot);
          setStatus("live");
        } catch {
          /* ignore a malformed frame; the next one replaces it */
        }
      });
      source.addEventListener("problem", () => setStatus("reconnecting"));
      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) {
          es = null;
          setStatus("offline");
        } else if (!recycling) {
          setStatus("reconnecting");
        }
      };
    };

    const close = () => {
      es?.close();
      es = null;
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        close();
        setStatus((s) => (s === "offline" ? s : "paused"));
      } else {
        open();
      }
    };

    if (document.visibilityState === "hidden") setStatus("paused");
    else open();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      close();
    };
  }, []);

  return { snapshot, status };
}

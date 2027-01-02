import "server-only";
import { after } from "next/server";
import { wakeTargets } from "@zt/core";
import { getDb } from "@zt/db";

const TIMEOUT_MS = 5000;
const TRIES = 2;

/**
 * Tell the bot there's something new, after this response is sent. It doesn't poll, so the
 * database can sleep. If this fails, the bot finds it after the next chat, or within 3 hours.
 */
export function wakeBot(): void {
  after(async () => {
    try {
      await Promise.all((await wakeTargets(getDb())).map(ping));
    } catch (err) {
      console.warn("[wake] couldn't look up the bot:", err instanceof Error ? err.message : err);
    }
  });
}

async function ping({ url, token }: { url: string; token: string }): Promise<void> {
  if (!url.startsWith("https://")) return;
  let problem = "";
  for (let i = 0; i < TRIES; i++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return;
      problem = `HTTP ${res.status}`;
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
    }
  }
  console.warn("[wake] the bot didn't answer:", problem);
}

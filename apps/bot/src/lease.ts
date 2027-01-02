import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import {
  LEASE_POLL_MS,
  LEASE_RENEW_MS,
  LEASE_TTL_MS,
  SLEEPY_LEASE_RENEW_MS,
  SLEEPY_LEASE_TTL_MS,
  botIdFromToken,
  claimLease,
  getLease,
  mayTakeOver,
  releaseLease,
} from "@zt/core";
import { getDb } from "@zt/db";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface HeldLease {
  release: () => Promise<void>;
}

/**
 * Wait until this process holds the lease, then keep renewing it. Only the holder
 * connects to Discord, so two copies of the bot (Render's deploy overlap, or a
 * laptop using the production token) never both reply. `onLost` runs if another
 * process takes over (e.g. we couldn't renew for longer than the TTL).
 *
 * With `wake`, the lease is long and rarely renewed, so the database can sleep.
 */
export async function acquireBotLease(opts: {
  token: string;
  wake: { url: string; token: string } | null;
  onLost: () => void;
  isStopping: () => boolean;
}): Promise<HeldLease | null> {
  const key = botIdFromToken(opts.token);
  if (!key) {
    console.warn("[lease] couldn't read the bot id from DISCORD_TOKEN; running without the single-instance lock");
    return { release: async () => {} };
  }
  const db = getDb();
  const holder = randomUUID();
  const host = process.env.RENDER_SERVICE_NAME ? `render:${process.env.RENDER_INSTANCE_ID ?? process.env.RENDER_SERVICE_NAME}` : hostname();

  const ttlMs = opts.wake ? SLEEPY_LEASE_TTL_MS : LEASE_TTL_MS;
  const renewMs = opts.wake ? SLEEPY_LEASE_RENEW_MS : LEASE_RENEW_MS;
  const claim = (takeOverFrom?: string) => claimLease(db, { key, holder, host, ttlMs, wake: opts.wake, takeOverFrom });

  let waiting: { since: number; holder: string | undefined } | null = null;
  for (;;) {
    if (opts.isStopping()) return null;
    try {
      if (await claim()) break;
      const cur = await getLease(db, key);
      if (!waiting || waiting.holder !== cur?.holder) {
        waiting = { since: Date.now(), holder: cur?.holder };
        console.log(`[lease] another instance is running (${cur?.host ?? "unknown"}); waiting to take over…`);
      }
      const waitedMs = Date.now() - waiting.since;
      if (cur && mayTakeOver({ host, serviceId: process.env.RENDER_SERVICE_ID, holderHost: cur.host, waitedMs }) && (await claim(cur.holder))) {
        console.warn(`[lease] took over from ${cur.host}, which stopped without giving it back`);
        break;
      }
    } catch (err) {
      console.warn("[lease] claim failed, retrying:", msg(err));
    }
    await sleep(LEASE_POLL_MS);
  }
  console.log(`[lease] acquired (${host})`);

  let lastRenewed = Date.now();
  let lost = false;
  let timer: ReturnType<typeof setTimeout>;
  const renew = async () => {
    try {
      if (await claim()) {
        lastRenewed = Date.now();
        timer = setTimeout(renew, renewMs);
        return;
      }
    } catch (err) {
      console.warn("[lease] renew failed:", msg(err));
      // Can't reach the DB: once the lease may have expired, assume someone else took it.
      if (Date.now() - lastRenewed < ttlMs - LEASE_RENEW_MS) {
        timer = setTimeout(renew, opts.wake ? 60_000 : LEASE_RENEW_MS);
        return;
      }
    }
    lost = true;
    console.error("[lease] lost the lease to another instance; stopping");
    opts.onLost();
  };
  timer = setTimeout(renew, renewMs);

  return {
    release: async () => {
      clearTimeout(timer);
      if (lost) return;
      await releaseLease(db, key, holder).catch((err) => console.warn("[lease] release failed:", msg(err)));
    },
  };
}

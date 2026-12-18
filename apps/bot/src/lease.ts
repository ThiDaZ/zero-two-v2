import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { LEASE_POLL_MS, LEASE_RENEW_MS, LEASE_TTL_MS, botIdFromToken, claimLease, getLease, releaseLease } from "@zt/core";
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
 */
export async function acquireBotLease(opts: { token: string; onLost: () => void; isStopping: () => boolean }): Promise<HeldLease | null> {
  const key = botIdFromToken(opts.token);
  if (!key) {
    console.warn("[lease] couldn't read the bot id from DISCORD_TOKEN; running without the single-instance lock");
    return { release: async () => {} };
  }
  const db = getDb();
  const holder = randomUUID();
  const host = process.env.RENDER_SERVICE_NAME ? `render:${process.env.RENDER_INSTANCE_ID ?? process.env.RENDER_SERVICE_NAME}` : hostname();

  let waitingLogged = false;
  for (;;) {
    if (opts.isStopping()) return null;
    try {
      if (await claimLease(db, { key, holder, host })) break;
      if (!waitingLogged) {
        const cur = await getLease(db, key).catch(() => null);
        console.log(`[lease] another instance is running (${cur?.host ?? "unknown"}); waiting to take over…`);
        waitingLogged = true;
      }
    } catch (err) {
      console.warn("[lease] claim failed, retrying:", msg(err));
    }
    await sleep(LEASE_POLL_MS);
  }
  console.log(`[lease] acquired (${host})`);

  let lastRenewed = Date.now();
  let lost = false;
  const timer = setInterval(async () => {
    if (lost) return;
    try {
      if (await claimLease(db, { key, holder, host })) {
        lastRenewed = Date.now();
        return;
      }
      lost = true;
    } catch (err) {
      console.warn("[lease] renew failed:", msg(err));
      // Can't reach the DB: once the lease may have expired, assume someone else took it.
      if (Date.now() - lastRenewed < LEASE_TTL_MS - LEASE_RENEW_MS) return;
      lost = true;
    }
    clearInterval(timer);
    console.error("[lease] lost the lease to another instance; stopping");
    opts.onLost();
  }, LEASE_RENEW_MS);

  return {
    release: async () => {
      clearInterval(timer);
      if (lost) return;
      await releaseLease(db, key, holder).catch((err) => console.warn("[lease] release failed:", msg(err)));
    },
  };
}

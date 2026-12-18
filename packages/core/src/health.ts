/**
 * Health endpoints for hosting. Pure logic here (tested); the HTTP server is in the bot.
 *
 * - `/live`:   the process is up. Always 200, including while waiting for the lease.
 *              The host's health check uses this, so a deploy can go live (and the old
 *              instance can release the lease) even though the new one isn't connected yet.
 * - `/health`: she's actually connected to Discord. 200 only then, otherwise 503.
 *              Use it for uptime monitors (it also keeps Render's free tier awake).
 */

export type BotPhase = "starting" | "standby" | "connecting" | "connected" | "disconnected" | "stopping";

export interface HealthState {
  phase: BotPhase;
  /** Discord gateway ping in ms, when connected. */
  pingMs?: number | null;
  guilds?: number;
  startedAt: number;
}

export interface HealthResponse {
  status: number;
  body: Record<string, unknown>;
}

export function healthResponse(path: string, s: HealthState, now = Date.now()): HealthResponse {
  const uptimeSec = Math.round((now - s.startedAt) / 1000);
  const pathname = path.split("?")[0];
  if (pathname === "/live") return { status: 200, body: { ok: true, phase: s.phase, uptimeSec } };
  if (pathname === "/health" || pathname === "/") {
    const ok = s.phase === "connected";
    return {
      status: ok ? 200 : 503,
      body: {
        ok,
        phase: s.phase,
        uptimeSec,
        ...(ok ? { pingMs: s.pingMs ?? null, servers: s.guilds ?? null } : {}),
      },
    };
  }
  return { status: 404, body: { ok: false, error: "not found" } };
}

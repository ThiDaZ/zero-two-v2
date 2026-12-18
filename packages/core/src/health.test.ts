import { describe, expect, it } from "vitest";
import { healthResponse, type HealthState } from "./health";

const s = (over: Partial<HealthState> = {}): HealthState => ({ phase: "connected", pingMs: 42, guilds: 3, startedAt: 0, ...over });

describe("healthResponse", () => {
  it("/live is 200 in every phase (so a standby deploy can go live)", () => {
    for (const phase of ["starting", "standby", "connecting", "connected", "disconnected", "stopping"] as const) {
      expect(healthResponse("/live", s({ phase }), 5000)).toEqual({ status: 200, body: { ok: true, phase, uptimeSec: 5 } });
    }
  });

  it("/health is 200 only when connected to Discord", () => {
    expect(healthResponse("/health", s(), 61_000)).toEqual({
      status: 200,
      body: { ok: true, phase: "connected", uptimeSec: 61, pingMs: 42, servers: 3 },
    });
    for (const phase of ["starting", "standby", "connecting", "disconnected", "stopping"] as const) {
      const r = healthResponse("/health", s({ phase }), 0);
      expect(r.status).toBe(503);
      expect(r.body).toEqual({ ok: false, phase, uptimeSec: 0 }); // no details when not connected
    }
  });

  it("/ behaves like /health; query strings are ignored; other paths 404", () => {
    expect(healthResponse("/", s()).status).toBe(200);
    expect(healthResponse("/health?from=uptimerobot", s()).status).toBe(200);
    expect(healthResponse("/admin", s()).status).toBe(404);
    expect(healthResponse("/live/../health", s()).status).toBe(404);
  });
});

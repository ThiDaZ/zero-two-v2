import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { healthResponse, type HealthState } from "@zt/core";

/**
 * Starts the health server when the host provides PORT (Render web services do).
 * Locally PORT is usually unset, so nothing listens. GET and HEAD, tiny JSON, no secrets.
 * POST /wake (with this process's token) is how the admin says there's work in the database.
 */
export function startHealthServer(getState: () => HealthState, wake: { token: string; run: () => void }): Server | null {
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port <= 0) return null;

  const hash = (s: string) => createHash("sha256").update(s).digest();
  const expected = hash(`Bearer ${wake.token}`);

  const server = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/wake") {
      const ok = timingSafeEqual(hash(req.headers.authorization ?? ""), expected);
      res.writeHead(ok ? 204 : 401).end();
      if (ok) wake.run();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    const { status, body } = healthResponse(req.url ?? "/", getState());
    const json = JSON.stringify(body);
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "content-length": Buffer.byteLength(json) });
    res.end(req.method === "HEAD" ? undefined : json);
  });
  server.keepAliveTimeout = 5000;
  server.listen(port, "0.0.0.0", () => console.log(`[health] listening on :${port} (/live, /health)`));
  server.on("error", (err) => console.error("[health] server error:", err.message));
  return server;
}

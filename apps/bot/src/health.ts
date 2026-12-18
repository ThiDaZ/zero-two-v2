import { createServer, type Server } from "node:http";
import { healthResponse, type HealthState } from "@zt/core";

/**
 * Starts the health server when the host provides PORT (Render web services do).
 * Locally PORT is usually unset, so nothing listens. GET and HEAD only, tiny JSON, no secrets.
 */
export function startHealthServer(getState: () => HealthState): Server | null {
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port <= 0) return null;

  const server = createServer((req, res) => {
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

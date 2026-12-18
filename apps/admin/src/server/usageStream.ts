/**
 * Server-Sent Events for the Usage page.
 *
 * The bot writes to ai_calls from another process, so instead of LISTEN/NOTIFY
 * (not available on Neon's pooled connections) we poll a cheap change cursor and
 * push a full snapshot only when something changed. Framework-free so it can be
 * unit-tested; app/api/usage/stream/route.ts wires it to Next.
 */

export interface UsageStreamOptions<T> {
  /** Cheap "did anything change?" marker (e.g. max id + count, plus today's date). */
  getCursor: () => Promise<string>;
  /** The full payload sent to the browser. */
  getSnapshot: () => Promise<T>;
  /** Aborted when the browser disconnects. */
  signal: AbortSignal;
  pollMs?: number;
  heartbeatMs?: number;
  /** Close after this long; EventSource reconnects, which re-checks the session. */
  maxMs?: number;
  /** Browser reconnect delay sent as `retry:`. */
  retryMs?: number;
}

const enc = new TextEncoder();

export function sseEvent(event: string, data: unknown): Uint8Array {
  return enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no", // don't let a proxy (nginx) buffer the stream
} as const;

export function createUsageStream<T>(opts: UsageStreamOptions<T>): ReadableStream<Uint8Array> {
  const pollMs = opts.pollMs ?? 3000;
  const heartbeatMs = opts.heartbeatMs ?? 20_000;
  const maxMs = opts.maxMs ?? 30 * 60_000;
  const retryMs = opts.retryMs ?? 3000;
  const timers: ReturnType<typeof setTimeout>[] = [];
  let closed = false;
  let close = () => {};

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let last: string | null = null;
      let busy = false;

      const send = (chunk: Uint8Array) => {
        if (closed) return;
        try {
          controller.enqueue(chunk);
        } catch {
          close();
        }
      };

      close = () => {
        if (closed) return;
        closed = true;
        timers.forEach((t) => clearInterval(t));
        opts.signal.removeEventListener("abort", close);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      /** Push a snapshot when the cursor moved. Never overlaps itself. */
      const tick = async (force = false) => {
        if (busy || closed) return;
        busy = true;
        try {
          const cursor = await opts.getCursor();
          if (force || cursor !== last) {
            const snapshot = await opts.getSnapshot();
            last = cursor;
            send(sseEvent("snapshot", snapshot));
          }
        } catch (err) {
          console.error("[usage-stream]", err);
          send(sseEvent("problem", { message: "Couldn't read usage; retrying." }));
        } finally {
          busy = false;
        }
      };

      if (opts.signal.aborted) return close();
      opts.signal.addEventListener("abort", close);
      send(enc.encode(`retry: ${retryMs}\n\n`));
      void tick(true);
      timers.push(setInterval(() => void tick(), pollMs));
      timers.push(setInterval(() => send(enc.encode(": ping\n\n")), heartbeatMs));
      // Planned recycle: say so first, so the page reconnects quietly instead of showing "Reconnecting".
      timers.push(
        setTimeout(() => {
          send(sseEvent("recycle", {}));
          close();
        }, maxMs),
      );
    },
    cancel() {
      close();
    },
  });
}

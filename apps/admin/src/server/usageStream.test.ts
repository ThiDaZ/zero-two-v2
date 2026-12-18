import { describe, expect, it, vi } from "vitest";
import { createUsageStream, sseEvent } from "./usageStream";

const dec = new TextDecoder();

async function readFor(stream: ReadableStream<Uint8Array>, ms: number): Promise<string> {
  const reader = stream.getReader();
  let out = "";
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const r = await Promise.race([reader.read(), new Promise<null>((res) => setTimeout(() => res(null), deadline - Date.now()))]);
    if (!r) break;
    if (r.done) return out + "[closed]";
    out += dec.decode(r.value);
  }
  reader.releaseLock();
  return out;
}

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

describe("sseEvent", () => {
  it("formats a named event with JSON data", () => {
    expect(dec.decode(sseEvent("snapshot", { a: 1 }))).toBe('event: snapshot\ndata: {"a":1}\n\n');
  });
});

describe("createUsageStream", () => {
  it("sends retry + a first snapshot, then only when the cursor changes", async () => {
    let cursor = "1";
    let n = 0;
    const ac = new AbortController();
    const stream = createUsageStream({
      signal: ac.signal,
      pollMs: 10,
      heartbeatMs: 10_000,
      getCursor: async () => cursor,
      getSnapshot: async () => ({ n: ++n }),
    });
    setTimeout(() => (cursor = "2"), 45);
    const out = await readFor(stream, 120);
    ac.abort();
    expect(out.startsWith("retry: 3000\n\n")).toBe(true);
    expect(count(out, /event: snapshot/g)).toBe(2); // initial + one change, not one per poll
    expect(out).toContain('data: {"n":2}');
  });

  it("sends heartbeats and reports DB errors without dying", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    const ac = new AbortController();
    const stream = createUsageStream({
      signal: ac.signal,
      pollMs: 10,
      heartbeatMs: 15,
      getCursor: async () => {
        if (fail) {
          fail = false;
          throw new Error("db down");
        }
        return "x";
      },
      getSnapshot: async () => ({ ok: true }),
    });
    const out = await readFor(stream, 80);
    ac.abort();
    expect(out).toContain("event: problem");
    expect(out).toContain(": ping");
    expect(out).toContain('data: {"ok":true}'); // recovered on the next poll
  });

  it("closes after maxMs and when the client aborts", async () => {
    const s1 = createUsageStream({ signal: new AbortController().signal, maxMs: 30, getCursor: async () => "a", getSnapshot: async () => ({}) });
    expect(await readFor(s1, 200)).toMatch(/event: recycle\ndata: \{\}\n\n\[closed\]$/); // planned recycle is announced first

    const ac = new AbortController();
    const getCursor = vi.fn(async () => "a");
    const s2 = createUsageStream({ signal: ac.signal, pollMs: 5, getCursor, getSnapshot: async () => ({}) });
    setTimeout(() => ac.abort(), 20);
    const out2 = await readFor(s2, 200);
    expect(out2).toMatch(/\[closed\]$/);
    expect(out2).not.toContain("event: recycle"); // a client abort isn't a recycle
    const calls = getCursor.mock.calls.length;
    await new Promise((r) => setTimeout(r, 40));
    expect(getCursor.mock.calls.length).toBe(calls); // polling stopped
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ wakeUrl: null as string | null }));
vi.mock("./env", () => ({ env }));

const MINUTE = 60_000;
/** A fresh copy per test, because jobs are kept for the life of the process. */
const load = async (wakeUrl: string | null) => {
  env.wakeUrl = wakeUrl;
  vi.resetModules();
  return import("./background");
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("background jobs", () => {
  it("in production they leave the database alone for hours", async () => {
    const { addJob } = await load("https://bot.example/wake");
    const run = vi.fn(async () => {});
    addJob("test", run, 3000);
    await vi.advanceTimersByTimeAsync(170 * MINUTE);
    expect(run).toHaveBeenCalledTimes(1); // the start
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(run).toHaveBeenCalledTimes(2); // the 3-hour backstop
  });

  it("without a wake address they poll", async () => {
    const { addJob } = await load(null);
    const run = vi.fn(async () => {});
    addJob("test", run, 3000);
    await vi.advanceTimersByTimeAsync(9000);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it("run after a chat, at most once a minute", async () => {
    const { addJob, nudge } = await load("https://bot.example/wake");
    const run = vi.fn(async () => {});
    addJob("test", run, 3000);
    await vi.advanceTimersByTimeAsync(1);
    for (let i = 0; i < 5; i++) nudge();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(MINUTE);
    nudge();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("keep going after one fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { addJob, runJobs } = await load("https://bot.example/wake");
    const run = vi.fn(async () => {
      throw new Error("db asleep");
    });
    addJob("test", run, 3000);
    await vi.advanceTimersByTimeAsync(1);
    runJobs();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

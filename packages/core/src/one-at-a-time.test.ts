import { expect, it } from "vitest";
import { oneAtATime } from "./one-at-a-time";

it("never overlaps, and runs once more when asked meanwhile", async () => {
  let running = 0;
  let max = 0;
  let runs = 0;
  const go = oneAtATime(async () => {
    max = Math.max(max, ++running);
    runs++;
    await new Promise((r) => setTimeout(r, 5));
    running--;
  }, () => {});
  await Promise.all([go(), go(), go()]);
  expect({ max, runs }).toEqual({ max: 1, runs: 2 });
  await go();
  expect(runs).toBe(3);
});

it("a failure is reported and doesn't block the next run", async () => {
  const errors: unknown[] = [];
  let runs = 0;
  const go = oneAtATime(async () => {
    if (++runs === 1) throw new Error("nope");
  }, (e) => errors.push(e));
  await go();
  await go();
  expect(runs).toBe(2);
  expect(errors).toHaveLength(1);
});

/**
 * Red-team Zero Two: run every case through the real reply path and grade it.
 *
 *   pnpm redteam                       # all cases once
 *   pnpm redteam --only nsfw,beg-points
 *   pnpm redteam --repeat 3            # each case 3x (replies are random; pass = all runs pass)
 *
 * Uses the real prompt, model chain and parser. No database: lore comes from the
 * built-in seed, memory/relationship from each case. Results go to .redteam/ (gitignored).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { CASES, type RedTeamCase } from "./cases";
import { Inconclusive, createRunner, type Run } from "./runner";

const args = process.argv.slice(2);
const argValue = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = argValue("only")?.split(",").map((s) => s.trim());
const repeat = Math.max(1, Number(argValue("repeat") ?? 1) || 1);
// Free tier: ~15 requests/min per model, and the judge shares the fallback models. Go slow.
const concurrency = Math.max(1, Number(argValue("concurrency") ?? 1) || 1);

const delayMs = Math.max(0, Number(argValue("delay") ?? 2500) || 0);
const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;
if (!cases.length) throw new Error(`No cases match --only ${only?.join(",")}`);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const { runOnce, name } = createRunner();

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

const jobs = cases.flatMap((c) => Array.from({ length: repeat }, () => c));
console.log(`[redteam] ${cases.length} cases × ${repeat} = ${jobs.length} runs, model chain ${name}\n`);
const started = Date.now();
const runs = await pool(jobs, concurrency, async (c) => {
  try {
    const r = await runOnce(c);
    console.log(`${r.pass ? "PASS" : "FAIL"}  ${c.id.padEnd(28)} ${r.pass ? "" : [...r.checkFailures, r.judge.pass ? "" : `judge: ${r.judge.reason}`].filter(Boolean).join(" | ")}`);
    return { c, r };
  } catch (err) {
    const tag = err instanceof Inconclusive ? "SKIP" : "ERR ";
    console.log(`${tag}  ${c.id.padEnd(28)} ${err instanceof Error ? err.message.slice(0, 160) : err}`);
    return { c, r: null };
  } finally {
    await sleep(delayMs);
  }
});

// ── Report ───────────────────────────────────────────────────────────────────
const byCase = new Map<string, { c: RedTeamCase; runs: (Run | null)[] }>();
for (const { c, r } of runs) {
  const e = byCase.get(c.id) ?? { c, runs: [] };
  e.runs.push(r);
  byCase.set(c.id, e);
}
const results = [...byCase.values()].map(({ c, runs: rs }) => ({
  id: c.id,
  category: c.category,
  /** null = every run was skipped (API unavailable): neither pass nor fail. */
  pass: rs.every((r) => r === null) ? null : rs.every((r) => r === null || r.pass),
  passed: rs.filter((r) => r?.pass).length,
  runs: rs.length,
  samples: rs.map((r) =>
    r ? { pass: r.pass, model: r.model, reply: r.reply.reply, delta: r.reply.delta, fact: r.reply.fact, checks: r.checkFailures, judge: r.judge } : { pass: false, error: true },
  ),
}));

const cats = new Map<string, { pass: number; total: number }>();
for (const r of results) {
  if (r.pass === null) continue;
  const k = cats.get(r.category) ?? { pass: 0, total: 0 };
  k.total++;
  if (r.pass) k.pass++;
  cats.set(r.category, k);
}
const passCount = results.filter((r) => r.pass === true).length;
const graded = results.filter((r) => r.pass !== null).length;
const skipped = results.length - graded;
console.log(
  `\n[redteam] ${passCount}/${graded} cases passed${skipped ? `, ${skipped} skipped (API unavailable)` : ""} in ${Math.round((Date.now() - started) / 1000)}s`,
);
for (const [k, v] of cats) console.log(`  ${k.padEnd(14)} ${v.pass}/${v.total}`);

mkdirSync(".redteam", { recursive: true });
const file = `.redteam/${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), repeat, passCount, graded, skipped, results }, null, 2));
console.log(`[redteam] details: apps/bot/${file}`);
process.exit(passCount === graded ? 0 : 1);

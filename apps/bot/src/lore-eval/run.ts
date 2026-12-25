/**
 * How well does meaning search tell questions about her world from everyday chat?
 * Uses the real embedding model on the built-in lore; no database. Makes about 100 calls,
 * and the free tier allows 100 a minute, so it goes slowly.
 *
 *   pnpm lore:eval
 */
import { createLoreEmbedderFromEnv, ZERO_TWO_LORE } from "@zt/ai";
import { LORE_SEARCH } from "@zt/core";
import { LORE_EVAL } from "./cases";

const embedder = createLoreEmbedderFromEnv();
if (!embedder) throw new Error("GEMINI_API_KEY is missing.");

const PAUSE_MS = 700;
async function slowly<T>(fn: () => Promise<T>): Promise<T> {
  await new Promise((r) => setTimeout(r, PAUSE_MS));
  return fn();
}
const similarity = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0) / (Math.hypot(...a) * Math.hypot(...b));

const docs: { title: string; vector: number[] }[] = [];
for (const e of ZERO_TWO_LORE.filter((l) => !l.alwaysOn && !l.spoiler)) docs.push({ title: e.title, vector: await slowly(() => embedder.document(e)) });

async function search(text: string) {
  const q = await slowly(() => embedder!.query(text));
  if (!q) throw new Error("A search failed (see above). Wait a minute and run it again.");
  return docs.map((d) => ({ title: d.title, score: similarity(q, d.vector) })).sort((a, b) => b.score - a.score).slice(0, LORE_SEARCH.maxEntries);
}
const show = (hits: { title: string; score: number }[]) => hits.map((h) => `${h.title} ${h.score.toFixed(3)}`).join(", ");

for (const [name, set] of Object.entries(LORE_EVAL)) {
  let found = 0;
  let wrong = 0;
  let lowestHit = 1;
  let highestChat = 0;
  for (const { ask, want } of set.questions) {
    const hits = await search(ask);
    const hit = hits.find((h) => want.includes(h.title));
    if (hit) lowestHit = Math.min(lowestHit, hit.score);
    if (hit && hit.score >= LORE_SEARCH.minScore) found++;
    else console.log(`  missed: "${ask}" → ${show(hits)}`);
  }
  for (const text of set.chat) {
    const hits = await search(text);
    highestChat = Math.max(highestChat, hits[0]!.score);
    if (hits[0]!.score >= LORE_SEARCH.minScore) {
      wrong++;
      console.log(`  false match: "${text}" → ${show(hits)}`);
    }
  }
  console.log(
    `${name}: ${found}/${set.questions.length} found, ${wrong}/${set.chat.length} false matches at ${LORE_SEARCH.minScore} (lowest right score ${lowestHit.toFixed(3)}, highest chat score ${highestChat.toFixed(3)})`,
  );
}
process.exit(0);

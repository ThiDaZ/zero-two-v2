import { getLoreForPrompt, indexLore, type LoreContext, type LoreEmbedder } from "@zt/core";
import { getDb } from "@zt/db";
import { addJob } from "./background";

const INDEX_MS = 2 * 60_000;
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Lore is a bonus: if it can't load (e.g. migration not applied yet), reply without it. */
export async function loadLore(message: string, history: string[], embedder: LoreEmbedder | null): Promise<LoreContext | undefined> {
  try {
    return await getLoreForPrompt(getDb(), { message, history }, { embedder });
  } catch (err) {
    console.warn("[lore] skipped:", msg(err));
    return undefined;
  }
}

/** Index lore added or edited in the admin, so it can be found by meaning soon after. */
export function startLoreIndexer(embedder: LoreEmbedder): void {
  addJob("lore", async () => {
    const { indexed, left } = await indexLore(getDb(), embedder);
    if (indexed || left) console.log(`[lore] indexed ${indexed}${left ? `, ${left} left for the next run` : ""}`);
  }, INDEX_MS);
}

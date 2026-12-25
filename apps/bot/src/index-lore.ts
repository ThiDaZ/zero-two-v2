/**
 * Index lore for meaning search. The running bot already does this for new and edited
 * entries; use this to do it now, or with --all after changing the embedding model.
 *
 *   pnpm lore:index [--all]
 */
import { createLoreEmbedderFromEnv } from "@zt/ai";
import { indexLore } from "@zt/core";
import { getDb } from "@zt/db";

const embedder = createLoreEmbedderFromEnv();
if (!embedder) throw new Error("GEMINI_API_KEY is missing.");
const { indexed, left } = await indexLore(getDb(), embedder, { all: process.argv.includes("--all") });
console.log(`[lore] ${indexed} indexed, ${left} left${left ? " (run it again in a minute)" : ""}.`);
process.exit(left ? 1 : 0);

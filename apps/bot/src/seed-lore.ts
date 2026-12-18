/**
 * Insert the built-in Darling in the FranXX lore into lore_entries.
 * Safe to re-run: entries that already exist (same title) are left untouched,
 * so edits made in the admin are never overwritten.
 *
 *   pnpm lore:seed
 */
import { ZERO_TWO_LORE } from "@zt/ai";
import { seedLore } from "@zt/core";
import { getDb } from "@zt/db";

const db = getDb();
const { inserted, skipped } = await seedLore(db, ZERO_TWO_LORE);
console.log(`[lore] ${inserted} added, ${skipped} already there (left as-is). Total built-in: ${ZERO_TWO_LORE.length}.`);
process.exit(0);

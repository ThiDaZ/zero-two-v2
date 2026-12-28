/**
 * Paging and text for `/memories`. Pure functions only (no DB, no discord.js).
 */
import type { OwnMemories } from "./memory";

export type MemoryItem = OwnMemories["memories"][number];
export type NumberedMemory = MemoryItem & { n: number };

export const MEMORIES_PER_PAGE = 10;
/** Discord limits: embed description, select menu option label. */
const DESCRIPTION_MAX = 4096;
const OPTION_LABEL_MAX = 100;

const HEADINGS = { fact: "**What you told me**", impression: "**How I feel about you**" } as const;

export interface MemoryPage {
  items: NumberedMemory[];
  /** 0-based, clamped to an existing page (deleting the last item of a page moves back one). */
  page: number;
  pages: number;
}

export function pageMemories(memories: MemoryItem[], page: number): MemoryPage {
  const pages = Math.max(1, Math.ceil(memories.length / MEMORIES_PER_PAGE));
  const current = Math.min(Math.max(0, page), pages - 1);
  const start = current * MEMORIES_PER_PAGE;
  const items = memories.slice(start, start + MEMORIES_PER_PAGE).map((m, i) => ({ ...m, n: start + i + 1 }));
  return { items, page: current, pages };
}

/** Shorten to `max` characters without cutting an emoji in half. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

/** The numbered list, grouped under a heading per kind. `escape` neutralises Discord formatting. */
export function memoryListText(items: NumberedMemory[], escape: (text: string) => string = (t) => t): string {
  const groups = (["fact", "impression"] as const).flatMap((kind) => {
    const lines = items.filter((m) => m.kind === kind).map((m) => `${m.n}\\. ${escape(m.content)} · *${escape(m.place)}*`);
    return lines.length ? [[HEADINGS[kind], ...lines].join("\n")] : [];
  });
  return clip(groups.join("\n\n"), DESCRIPTION_MAX);
}

export function memoryOptionLabel(memory: NumberedMemory): string {
  return clip(`${memory.n}. ${memory.content}`, OPTION_LABEL_MAX);
}

import { describe, expect, it } from "vitest";
import { MEMORIES_PER_PAGE, memoryListText, memoryOptionLabel, pageMemories, type MemoryItem } from "./memories-view";

const make = (count: number, kind: MemoryItem["kind"] = "fact", content = "Likes tea"): MemoryItem[] =>
  Array.from({ length: count }, (_, i) => ({ id: 100 + i, kind, content, place: "DMs" }));

describe("pageMemories", () => {
  it("keeps numbering across pages", () => {
    const second = pageMemories(make(23), 1);
    expect(second.pages).toBe(3);
    expect(second.items).toHaveLength(MEMORIES_PER_PAGE);
    expect(second.items[0]).toMatchObject({ n: 11, id: 110 });
    expect(pageMemories(make(23), 2).items.map((m) => m.n)).toEqual([21, 22, 23]);
  });

  it("clamps the page, e.g. after deleting the last item of the last page", () => {
    expect(pageMemories(make(10), 1)).toMatchObject({ page: 0, pages: 1 });
    expect(pageMemories(make(10), -1).page).toBe(0);
    expect(pageMemories([], 3)).toEqual({ items: [], page: 0, pages: 1 });
  });
});

describe("memoryListText", () => {
  it("groups facts and feelings, and skips an empty group", () => {
    const { items } = pageMemories([...make(1), ...make(1, "impression", "Sweet. Brought me honey.")], 0);
    expect(memoryListText(items)).toBe(
      "**What you told me**\n1\\. Likes tea · *DMs*\n\n**How I feel about you**\n2\\. Sweet. Brought me honey. · *DMs*",
    );
    expect(memoryListText(items.slice(0, 1))).not.toContain("How I feel");
  });

  it("escapes the content and stays within Discord's embed limit in the worst case", () => {
    const { items } = pageMemories(make(10, "fact", "*".repeat(200)), 0);
    const text = memoryListText(items, (t) => t.replaceAll("*", "\\*"));
    expect(text).toContain("\\*\\*");
    expect(text.length).toBeLessThanOrEqual(4096);
  });
});

describe("memoryOptionLabel", () => {
  it("fits a select option and never splits an emoji", () => {
    const [long] = pageMemories(make(1, "fact", "🍯".repeat(100)), 0).items;
    const label = memoryOptionLabel(long!);
    expect(label.length).toBeLessThanOrEqual(100);
    expect(label).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(label.endsWith("…")).toBe(true);
  });
});

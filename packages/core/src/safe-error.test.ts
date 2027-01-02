import { describe, expect, it } from "vitest";
import { sql } from "@zt/db";
import { safeError } from "./safe-error";
import { createTestDb } from "./test-db";

describe("safeError", () => {
  it("keeps what went wrong in a failed query, but not its values", async () => {
    const db = await createTestDb();
    const err = await db.execute(sql`insert into nowhere values (${"between us, i got fired"})`).catch((e: unknown) => e);
    expect(String(err)).toContain("i got fired"); // what a plain log would show
    expect(safeError(err)).toBe('Database error: relation "nowhere" does not exist');
  });

  it("leaves out the message in a Discord error, and keeps the stack", () => {
    const err = Object.assign(new Error("Missing Permissions"), { code: 50013, requestBody: { json: { content: "her reply" } } });
    expect(safeError(err)).toContain("Missing Permissions");
    expect(safeError(err)).toContain("safe-error.test");
    expect(safeError(err)).not.toContain("her reply");
    expect(safeError("plain")).toBe("plain");
  });
});

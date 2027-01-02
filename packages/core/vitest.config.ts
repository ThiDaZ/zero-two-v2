import { defineConfig } from "vitest/config";

export default defineConfig({
  // Every DB test file builds its own in-memory Postgres, which is slow when all suites run at once.
  test: { hookTimeout: 60_000, testTimeout: 30_000 },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Never the real ones: these win over the root .env.
    env: { DISCORD_TOKEN: "test", DATABASE_URL: "postgres://test.invalid/none", GEMINI_API_KEY: "test" },
  },
});

import { defineConfig } from "vitest/config";

/**
 * Unit tests: no database, no network. This is what CI runs (`pnpm test`).
 * Route tests that need Postgres live in *.route.test.ts and run with
 * `pnpm test:routes` (vitest.routes.config.mts).
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: ["src/**/*.route.test.ts", "node_modules/**"],
  },
});

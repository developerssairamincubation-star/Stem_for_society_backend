import { defineConfig } from "vitest/config";

/**
 * Route tests: drive the real Express app through supertest against a LOCAL
 * Postgres database. Never point TEST_DB_URL at production - globalSetup
 * refuses any host that is not localhost / 127.0.0.1.
 *
 *   TEST_DB_URL=postgres://postgres@localhost:5432/sfs_test pnpm test:routes
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.route.test.ts"],
    setupFiles: ["src/test/setupEnv.ts"],
    globalSetup: ["src/test/globalSetup.ts"],
    // One shared database: run files one after another.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});

import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the sandbox only: a throwaway local Postgres
 * (tests/sandbox), never the real database. globalSetup re-seeds it.
 */
// SANDBOX_PORT + SANDBOX_DB give a second runner its own server and database.
const PORT = Number(process.env.SANDBOX_PORT ?? 3217);
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "off", ...devices["iPhone 13"], browserName: "chromium" },
  webServer: {
    command: `bash -c 'source tests/sandbox/env.sh && exec npx next dev -p ${PORT}'`,
    url: `http://localhost:${PORT}/deck-preview`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});

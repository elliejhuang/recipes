import { execSync } from "node:child_process";
import type { Page } from "@playwright/test";

/** Put the sandbox back to the seeded state (truncate + reseed). */
export function reseed() {
  execSync("bash -c 'source tests/sandbox/env.sh && npx tsx tests/sandbox/seed.mts'", { stdio: "ignore" });
}

/** Collects console errors and failed requests so a test can assert a clean page. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Download the React DevTools|favicon|images\.unsplash/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Hide dev-only overlays (Markbot) so they don't intercept clicks. */
export const DS = "ds-preview=1";

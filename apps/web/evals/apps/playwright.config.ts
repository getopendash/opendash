import { defineConfig, devices } from "@playwright/test";

/**
 * The App evals: Apps drawn in the frame people get (its document, its policy, its sandbox) in a real browser, with a
 * page around them that answers from fixed rows. No instance, no database, no model: `pnpm evals:apps`.
 */
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.eval.ts",
  outputDir: "../../test-results/apps",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  timeout: 40_000,
  expect: { timeout: 8_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
    // A Chrome already on this computer, in place of Playwright's own download.
    ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {}),
  },
});

/**
 * What a frame loads before it can show an App, read by a real browser from a running instance: the runtime arrives
 * compressed, and as the very script that was built.
 */
import { createHash } from "node:crypto";
import { RUNTIME_HASH, RUNTIME_JS } from "@opendash/apps/runtime-bundle";
import { expect, test } from "@playwright/test";

test("an App's frame gets its runtime compressed once, and reads it", async ({ page, baseURL }) => {
  // Frames are served from the machine's other name, never from the app's own.
  const frames = new URL(baseURL ?? "");
  frames.hostname = frames.hostname === "localhost" ? "127.0.0.1" : "localhost";
  const url = new URL(`/app-frame/r/${RUNTIME_HASH}/runtime.js`, frames).href;
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");

  const response = await page.goto(url);
  expect(response?.status()).toBe(200);
  expect(await response?.headerValue("content-encoding")).toMatch(/^(br|gzip|zstd)$/);
  expect(sha((await response?.text()) ?? "")).toBe(sha(RUNTIME_JS));
});

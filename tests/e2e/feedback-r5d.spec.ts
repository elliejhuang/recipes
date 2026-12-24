/**
 * Feedback round 5d (2026-12-22), from the grader's review of line 3 ("no microphone found"): brief microphone drops with
 * quiet, working stretches between them are separate events and must not add up to "Lost the microphone".
 */
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("R5d-1 drops separated by working, silent listening never end hands-free", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any;
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (X11; Linux x86_64) Chrome/120" });
    w.__starts = 0;
    w.SpeechRecognition = class {
      onresult: any = null; onerror: any = null; onend: any = null;
      start() {
        const n = ++w.__starts;
        // Even starts find no microphone. Odd ones open it, hear nothing and end, as browsers do.
        if (n % 2 === 0) setTimeout(() => { this.onerror?.({ error: "audio-capture" }); this.onend?.(); }, 10);
        else setTimeout(() => { this.onerror?.({ error: "no-speech" }); this.onend?.(); }, 300);
      }
      stop() { setTimeout(() => this.onend?.(), 0); }
      abort() {}
    };
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: () => Promise.reject(new Error("no")) } });
  });
  await page.goto(`/cook/preview?${DS}`);
  await page.getByRole("button", { name: /listening \(hold to talk\)/ }).click();
  // Past the sixth start: three separate drops.
  await expect.poll(() => page.evaluate(() => (window as any).__starts), { timeout: 15_000 }).toBeGreaterThanOrEqual(8);
  await expect(page.getByText(/Lost the microphone/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Stop listening (hold to talk)" })).toBeVisible();
});

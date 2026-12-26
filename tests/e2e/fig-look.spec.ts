/**
 * Ellie, 2026-12-26: "make the interior app color scheme a little more 'figg' coded and maybe incorporate the icon
 * somewhere like in voice mode". The voice button is the icon's fig, and its eyes follow what voice mode is doing.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock } from "./helpers";

const FIG = "rgb(93, 59, 102)";

/** Where the pupils sit from the middle of the eyes, in the drawing's own units (100 wide). */
const gaze = (page: Page) =>
  page.locator('[aria-label$="listening"] svg').evaluate((svg) => {
    const [l, r, pl, pr] = [...svg.querySelectorAll("circle")].map((c) => c.getBoundingClientRect()).map((b) => b.x + b.width / 2);
    return (((pl + pr - l - r) / 2) * 100) / svg.getBoundingClientRect().width;
  });

test("the tab bar and the voice button wear the icon's colours", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("[data-tab-bar] .bg-fig")).toHaveCSS("background-color", FIG);
  await page.goto("/cook/preview");
  await expect(page.locator('[aria-label="Start listening"] svg path').first()).toHaveCSS("fill", FIG);
});

test("Figg glances aside until tapped, then looks at you with the ring on", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = w.webkitSpeechRecognition = class { start() {} stop() {} abort() {} };
  });
  await page.goto("/cook/preview");
  await expect(page.getByText("Tap the fig to talk")).toBeVisible();
  await page.addStyleTag({ content: "#markbot-root { display: none }" }); // the development-only toolbar covers the fig
  expect(await gaze(page)).toBeLessThan(-2);
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByRole("button", { name: "Stop listening" })).toBeVisible();
  await expect.poll(async () => Math.abs(await gaze(page))).toBeLessThan(0.5);
});

/**
 * Ellie, 2026-12-26: "make the interior app color scheme a little more 'figg' coded and maybe incorporate the icon
 * somewhere like in voice mode". The voice button is the icon's fig, and its eyes follow what voice mode is doing.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, weekTab } from "./helpers";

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

test("the tab bar's highlight keeps its round ends while it slides", async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const clip = (frames as PropertyIndexedKeyframes | null)?.clipPath;
      if (clip) (window as unknown as { __clip: unknown }).__clip = clip;
      return animate.call(this, frames, options);
    };
  });
  await page.goto(`/?${DS}`);
  const bar = page.getByRole("navigation", { name: "Primary" });
  const pill = (await bar.locator('[data-pill="recipes"]').boundingBox())!;
  await bar.getByRole("link", { name: "Recipes" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __clip?: string[] }).__clip?.length)).toBe(2);
  // iPhones draw a radius of millions of pixels, which is how a fully round corner is reported, as a square.
  for (const c of await page.evaluate(() => (window as unknown as { __clip: string[] }).__clip)) expect(c).toMatch(new RegExp(`round ${pill.height / 2}px`));
});

test("breakfast and lunch are different colours", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const ground = (meal: string) => page.locator("article").filter({ hasText: meal }).first().locator(":scope > .overflow-hidden").evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await ground("Breakfast ·")).not.toBe(await ground("Lunch ·"));
});

test("the fig rolls from Make to History and back, and never takes the tap", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const fig = page.locator("[data-tab-fig]");
  const over = async (name: string) => {
    const tab = (await page.getByRole("tab", { name, exact: true }).boundingBox())!;
    await expect.poll(async () => { const f = (await fig.locator("svg").boundingBox())!; return f.x >= tab.x && f.x + f.width <= tab.x + tab.width; }).toBe(true);
  };
  await over("Make");
  await weekTab(page, "History");
  await expect(fig).toHaveAttribute("data-tab-fig", "eaten");
  await over("History");
  const f = (await fig.locator("svg").boundingBox())!;
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("#week-tab-history"), [f.x + 25, f.y + 32])).toBe(true);
  await weekTab(page, "Make");
  await over("Make");
});

test("a recipe with no photo shows the app icon's fig, not a letter", async ({ page }) => {
  reseed(); // other tests give every recipe a photo
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveText("");
  const fig = page.locator('[role="option"][aria-selected="true"] [data-fig="photo"]');
  await expect(fig).toBeVisible();
  // Faded, on the plate's own colour rather than a pink ground.
  await expect(fig.locator("g").first()).toHaveAttribute("opacity", "0.5");
  await expect(fig.locator("rect")).toHaveAttribute("fill", "#fdf6ee");
  await expect(page.locator('#wheel-add [data-fig="slice"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Spin" }).locator('[data-fig="slice"]')).toBeVisible();
});

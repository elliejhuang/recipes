/**
 * Feedback round 3 (2026-12-22): voice mode swipe pages, and the Your week "Add photos" box.
 *
 * Ellie, on voice mode: "in voice mode, I want 2 swipes. Like I want 2 dots at the bottom and you can swipe between
 * seeing the transcription of your voice plus what it's going to say in like big text kind of filling the screen
 * versus seeing the ingredients and instructions. Or you can make 3 pages if that makes more sense with ingredients
 * for 1 page and instructions for the ..." Decision (OVERNIGHT.md Q1): three pages, Talk, Ingredients, Steps, three dots.
 * Earlier: "I like tap anywhere for next step".
 *
 * ACCESSIBLE-NAME CONTRACT (voice, route /cook/preview):
 *  - Pager: role="region" aria-roledescription="carousel" aria-label "Voice pages" (CSS scroll-snap, overflow-x auto).
 *  - Pages, in order, each role="group": "Talk", "Ingredients", "Steps", each one pager-width wide.
 *  - Dots: buttons "Show Talk page", "Show Ingredients page", "Show Steps page"; aria-current="true" on the active one only.
 *    Each dot button holds one <span>, the visible dot (filled grape, or grape at 25%).
 *  - Talk: label "You said" + the transcript; the reply in big text; empty hint contains "Ask anything".
 *  - Ingredients: region "Ingredients" (existing markup) holding the list.
 *  - Steps: h2 "Step N of M", (round 6: no step buttons; tap or scroll the list), the step text in an aria-live="polite" element;
 *    a tap anywhere on the page (not a button) is next step.
 *  - Top bar (h1, "Close voice mode") and the orb stay put while swiping.
 *  Your week: the "Add photos" button is the dashed box (aria-label "Add photos"), helper text inside it.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS } from "./helpers";

const GRAPE = [75, 78, 109];
const STEPS = [
  "Cook the quinoa according to the package, then fluff it with a fork and set it aside.",
  "Season the chicken with salt, garlic and a squeeze of lemon. Heat the olive oil in a pan over medium-high heat.",
  "Sear the chicken for 6 minutes per side until golden and cooked through, then rest it for 5 minutes.",
  "Wilt the spinach in the same pan for 1 minute, then stir in the quinoa and half the feta.",
  "Slice the chicken, serve it over the quinoa, and top with the rest of the feta.",
];
const INGREDIENTS = ["Chicken thighs", "Quinoa", "Eggs", "Crumbled feta", "Baby spinach", "Olive oil", "Garlic", "Salt"];

/** Recognition, speech and wake-lock stand-ins (same shape as cook-voice.spec.ts), plus an interim emitter. */
async function mock(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (X11; Linux x86_64) Chrome/120" });
    w.__rec = { starts: 0, last: null as any };
    w.SpeechRecognition = class {
      lang = ""; continuous = false; interimResults = false;
      onresult: any = null; onerror: any = null; onend: any = null;
      start() { w.__rec.starts++; w.__rec.last = this; }
      stop() { setTimeout(() => this.onend?.(), 0); }
      abort() {}
    };
    w.__emit = (text: string) => w.__rec.last.onresult({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    w.__interim = (text: string) => w.__rec.last.onresult({ results: [Object.assign([{ transcript: text }], { isFinal: false })] });
    w.SpeechSynthesisUtterance = class { text: string; rate = 1; onend: any = null; onerror: any = null; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, "speechSynthesis", { value: { speak() {}, cancel() {} } });
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop() {} }] }) } });
    w.AudioContext = class {
      createAnalyser() { return { fftSize: 256, getByteTimeDomainData() {} }; }
      createMediaStreamSource() { return { connect() {} }; }
      close() { return Promise.resolve(); }
    };
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => ({ release: async () => {} }) } });
  });
}

async function open(page: Page) {
  await mock(page);
  await page.goto(`/cook/preview?${DS}`);
  await expect(page.getByRole("button", { name: /listening \(hold to talk\)/ })).toBeVisible();
}

const pager = (page: Page) => page.locator('[aria-roledescription="carousel"]');
const pageOf = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const dot = (page: Page, name: string) => page.getByRole("button", { name: `Show ${name} page`, exact: true });
const orb = (page: Page) => page.getByRole("button", { name: /listening \(hold to talk\)/ });
const NAMES = ["Talk", "Ingredients", "Steps"];

/** Put the pager on page i (0, 1, 2) instantly, the way a finished swipe leaves it. */
async function goTo(page: Page, i: number) {
  await pager(page).evaluate((el, n) => el.scrollTo({ left: n * el.clientWidth, behavior: "instant" }), i);
  await expect.poll(() => pager(page).evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(i);
}

/** Start listening, then say something; resolves once the reply is on the Talk page's log. */
async function say(page: Page, text: string) {
  if (await orb(page).getAttribute("aria-label").then((l) => /^Start/.test(l ?? ""))) await orb(page).click();
  await expect.poll(() => page.evaluate(() => (window as any).__rec.last !== null)).toBe(true);
  await page.evaluate((t) => (window as any).__emit(t), text);
}

const step = (page: Page, n: number) => pageOf(page, "Steps").getByRole("heading", { name: new RegExp(`^Step ${n} of 5`) });

/** Resolve any CSS colour (oklab, color-mix...) to [r, g, b, a]. */
const rgba = (el: Locator, prop: "backgroundColor" | "color") =>
  el.evaluate((node, p) => {
    const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = getComputedStyle(node)[p as "color"]; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], Math.round((d[3] / 255) * 100) / 100];
  }, prop);

test("R3-1 Three pages in a swipe carousel, in order: Talk, Ingredients, Steps", async ({ page }) => {
  // "you can swipe between seeing the transcription ... versus seeing the ingredients and instructions" / "3 pages ... ingredients for 1 page and instructions"
  await open(page);
  const p = pager(page);
  await expect(p).toHaveCount(1);
  expect(await p.getAttribute("role")).toBe("region");
  expect(await p.getAttribute("aria-label")).toBe("Voice pages");
  const css = await p.evaluate((el) => { const s = getComputedStyle(el); return { ox: s.overflowX, snap: s.scrollSnapType }; });
  expect(["auto", "scroll"]).toContain(css.ox);
  expect(css.snap, "scroll-snap on x").toMatch(/x/);
  const box = (await p.boundingBox())!;
  const xs: number[] = [];
  for (const n of NAMES) {
    const g = pageOf(page, n);
    await expect(g).toHaveCount(1);
    const b = (await g.boundingBox())!;
    expect(Math.abs(b.width - box.width), `${n} page is one pager wide`).toBeLessThanOrEqual(1);
    xs.push(b.x);
  }
  expect(xs[0]).toBeLessThan(xs[1]);
  expect(xs[1]).toBeLessThan(xs[2]);
  await expect(pageOf(page, "Talk")).toBeInViewport(); // Talk is the default page
  expect(await p.evaluate((el) => el.scrollLeft)).toBe(0);
});

test("R3-2 Three dots at the bottom track the swipe, and tapping a dot goes to that page", async ({ page }) => {
  // "I want 2 dots at the bottom" (three pages, three dots)
  await open(page);
  const dots = page.getByRole("button", { name: /^Show (Talk|Ingredients|Steps) page$/ });
  await expect(dots).toHaveCount(3);
  const pb = (await pager(page).boundingBox())!;
  for (const n of NAMES) expect((await dot(page, n).boundingBox())!.y, `${n} dot is below the pager`).toBeGreaterThanOrEqual(pb.y + pb.height - 1);
  const active = async () => Promise.all(NAMES.map((n) => dot(page, n).getAttribute("aria-current")));
  expect(await active()).toEqual(["true", null, null]);
  await goTo(page, 1);
  await expect.poll(active).toEqual([null, "true", null]);
  await goTo(page, 2);
  await expect.poll(active).toEqual([null, null, "true"]);
  await dot(page, "Talk").click();
  await expect.poll(() => pager(page).evaluate((el) => el.scrollLeft)).toBe(0);
  await expect.poll(active).toEqual(["true", null, null]);
  await dot(page, "Steps").click();
  await expect.poll(() => pager(page).evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(2);
  await expect.poll(active).toEqual([null, null, "true"]);
});

test("R3-3 Dots: Dusty Grape for the current page, Dusty Grape at 25% for the others", async ({ page }) => {
  // brief: "grape for current, grape/25 for others"
  await open(page);
  const cur = await rgba(dot(page, "Talk").locator("span").first(), "backgroundColor");
  expect(cur.slice(0, 3)).toEqual(GRAPE);
  expect(cur[3]).toBe(1);
  for (const n of ["Ingredients", "Steps"]) {
    const o = await rgba(dot(page, n).locator("span").first(), "backgroundColor");
    // canvas un-premultiplies a 25% fill, so allow rounding
    o.slice(0, 3).forEach((v, k) => expect(Math.abs(v - GRAPE[k]), `${n} dot colour`).toBeLessThanOrEqual(6));
    expect(o[3], `${n} dot alpha`).toBeGreaterThan(0.2);
    expect(o[3]).toBeLessThan(0.3);
  }
  const size = (await dot(page, "Talk").locator("span").first().boundingBox())!;
  expect(size.width).toBeLessThanOrEqual(10); // small
  expect((await dot(page, "Talk").boundingBox())!.width, "tap target").toBeGreaterThanOrEqual(24);
});

test("R3-4 Talk page, before anything is said, shows a calm hint", async ({ page }) => {
  // "Before anything is said: a calm hint like 'Ask anything. Try ...'"
  await open(page);
  await expect(pageOf(page, "Talk").getByText(/Ask anything/)).toBeVisible();
  await expect(pageOf(page, "Talk").getByText("You said")).toHaveCount(0);
});

test("R3-5 Talk page: your words in small grape type under a 'You said' label, the reply in big ink text", async ({ page }) => {
  // "the transcription of your voice plus what it's going to say in like big text kind of filling the screen"
  await open(page);
  await say(page, "next step");
  const talk = pageOf(page, "Talk");
  await expect(talk.getByText("You said")).toBeVisible();
  const heard = talk.getByText("next step", { exact: true });
  await expect(heard).toBeVisible();
  const reply = talk.getByText(/Season the chicken with salt/);
  await expect(reply).toBeVisible();
  const hs = await heard.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const rs = await reply.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(rs, "reply font-size px").toBeGreaterThanOrEqual(26);
  expect(hs, "transcript is smaller than the reply").toBeLessThan(rs);
  expect((await rgba(heard, "color")).slice(0, 3)).toEqual(GRAPE);
  expect((await rgba(reply, "color")).slice(0, 3)).toEqual([34, 34, 34]);
  const rb = (await reply.boundingBox())!;
  const pb = (await talk.boundingBox())!;
  expect(rb.width, "reply fills the page width").toBeGreaterThan(pb.width * 0.75);
  expect(rb.height, "reply is a block of big text, not a caption").toBeGreaterThan(120);
});

test("R3-6 Talk page shows the live transcript while listening", async ({ page }) => {
  // "Live transcript updates while listening."
  await open(page);
  await orb(page).click();
  await expect.poll(() => page.evaluate(() => (window as any).__rec.last !== null)).toBe(true);
  await page.evaluate(() => (window as any).__interim("how much fe"));
  await expect(pageOf(page, "Talk").getByText("how much fe", { exact: true })).toBeVisible();
  await page.evaluate(() => (window as any).__interim("how much feta"));
  await expect(pageOf(page, "Talk").getByText("how much feta", { exact: true })).toBeVisible();
});

test("R3-7 Ingredients page lists the ingredients in the Ingredients region", async ({ page }) => {
  // "seeing the ingredients" / reuse "the existing ingredient list (reuse current markup/region aria-label 'Ingredients')"
  await open(page);
  await goTo(page, 1);
  const ing = pageOf(page, "Ingredients");
  await expect(ing).toBeInViewport();
  const region = ing.getByRole("region", { name: "Ingredients" });
  await expect(region).toBeVisible();
  await expect(region.getByRole("heading", { name: "Ingredients" })).toBeVisible();
  const items = region.getByRole("listitem");
  await expect(items).toHaveCount(INGREDIENTS.length);
  for (const n of INGREDIENTS) await expect(region.getByText(n, { exact: true })).toBeVisible();
});

test("R3-8 Steps page: the current step large with 'Step N of M'; tapping anywhere goes to the next step", async ({ page }) => {
  // "TAP ANYWHERE on the step area = next step" / "I like tap anywhere for next step"
  await open(page);
  await goTo(page, 2);
  const steps = pageOf(page, "Steps");
  await expect(step(page, 1)).toBeVisible();
  const text = steps.getByText(STEPS[0], { exact: true });
  await expect(text).toBeVisible();
  expect(await text.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), "step text px").toBeGreaterThanOrEqual(24);
  await text.click(); // a tap on the step text
  await expect(step(page, 2)).toBeVisible();
  await expect(steps.getByText(STEPS[1], { exact: true })).toBeVisible();
  // a tap on empty page area, low on the page, away from the buttons
  const b = (await steps.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.55);
  await expect(step(page, 3)).toBeVisible();
});

test("R3-9 Steps page: a swipe or a long press is not a tap; a tap advances exactly one step", async ({ page }) => {
  // "a tap, not a drag/swipe: <10px movement, <300ms" / "ignore taps on buttons"
  await open(page);
  await goTo(page, 2);
  const steps = pageOf(page, "Steps");
  const b = (await steps.getByText(STEPS[0], { exact: true }).boundingBox())!;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(cx - i * 10, cy);
  await page.mouse.up(); // an 80px horizontal drag
  await expect(step(page, 1)).toBeVisible();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(450);
  await page.mouse.up(); // a long press
  await expect(step(page, 1)).toBeVisible();
  await page.waitForTimeout(200);
  await expect(step(page, 1)).toBeVisible();
  // Round 6 removed the Next step button ("Let's get rid of that"): a plain tap is what advances now.
  await steps.locator('[aria-current="step"]').click();
  await expect(step(page, 2)).toBeVisible(); // not 3: one tap, one step
  await page.waitForTimeout(200);
  await expect(step(page, 2)).toBeVisible();
});

test("R3-10 You can go forward and back, round again after the last step, and the last step offers Made it", async ({ page }) => {
  // Round 6: "get rid of ... the next step button ... and the like back button ... tapping the screen goes to the next one.
  // But then you can cycle through at the end in case you want to go back."
  await open(page);
  await goTo(page, 2);
  const steps = pageOf(page, "Steps");
  const current = steps.locator('[aria-current="step"]');
  await expect(steps.getByRole("button")).toHaveCount(0);
  await current.click();
  await current.click();
  await expect(step(page, 3)).toBeVisible();
  await steps.getByText(STEPS[1], { exact: true }).click(); // back: tap the step before
  await expect(step(page, 2)).toBeVisible();
  for (let n = 3; n <= 5; n++) {
    await current.click();
    await expect(step(page, n)).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Made it" })).toBeVisible();
  await current.click();
  await expect(step(page, 1)).toBeVisible();
});

test("R3-11 Step changes are announced (aria-live polite on the step text)", async ({ page }) => {
  // "Announce changes via aria-live."
  await open(page);
  await goTo(page, 2);
  const live = pageOf(page, "Steps").locator('[aria-live="polite"]');
  await expect(live).toHaveCount(1);
  await expect(live).toContainText(STEPS[0]);
  await pageOf(page, "Steps").locator('[aria-current="step"]').click(); // was the Next step button, removed in round 6
  await expect(live).toContainText(STEPS[1]);
});

test("R3-12 Top bar and orb stay fixed while swiping between pages", async ({ page }) => {
  // "Keep the top bar (recipe name, timer, close X) and the bottom row (orb, Made-it prompt) fixed; only the middle swipes."
  await open(page);
  const parts = [page.getByRole("heading", { level: 1 }), page.getByRole("link", { name: "Close voice mode" }), orb(page)];
  const at = async () => Promise.all(parts.map(async (l) => { const b = (await l.boundingBox())!; return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2) / 2); }));
  const home = await at();
  for (const i of [1, 2, 0]) {
    await goTo(page, i);
    expect(await at(), `top bar and orb with page ${i} showing`).toEqual(home);
  }
});

test("R3-13 No sideways page overflow at 390px on any page", async ({ page }) => {
  // brief: "no horizontal page overflow at 390px"
  await open(page);
  expect(await page.evaluate(() => innerWidth)).toBe(390);
  await say(page, "next step");
  for (const i of [0, 1, 2]) {
    await goTo(page, i);
    const over = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - innerWidth, body: document.body.scrollWidth - innerWidth }));
    expect(over.doc, `document overflow, page ${i}`).toBeLessThanOrEqual(0);
    expect(over.body, `body overflow, page ${i}`).toBeLessThanOrEqual(0);
  }
});

test("R3-14 A reply arriving on another page does not yank you: Talk updates, you stay put", async ({ page }) => {
  // "keep the user on whatever page they're on; ... when a reply arrives while on Ingredients/Steps, do not yank pages (just update Talk)."
  await open(page);
  await goTo(page, 2);
  await say(page, "next step"); // voice moves the step too
  await expect(step(page, 2)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await pager(page).evaluate((el) => Math.round(el.scrollLeft / el.clientWidth)), "still on Steps").toBe(2);
  await expect(dot(page, "Steps")).toHaveAttribute("aria-current", "true");
  await goTo(page, 1);
  await say(page, "how many eggs");
  await page.waitForTimeout(500);
  expect(await pager(page).evaluate((el) => Math.round(el.scrollLeft / el.clientWidth)), "still on Ingredients").toBe(1);
  await dot(page, "Talk").click();
  await expect(pageOf(page, "Talk").getByText("how many eggs", { exact: true })).toBeVisible();
});

test("R3-15 prefers-reduced-motion: the pager snaps instantly; otherwise it glides", async ({ page }) => {
  // "Respect prefers-reduced-motion (instant snap)."
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  expect(await pager(page).evaluate((el) => getComputedStyle(el).scrollBehavior)).toBe("auto");
  await dot(page, "Ingredients").click();
  await expect.poll(() => pager(page).evaluate((el) => el.scrollLeft), { timeout: 400 }).toBeGreaterThan(300);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await pager(page).evaluate((el) => getComputedStyle(el).scrollBehavior)).toBe("smooth");
});

test("R3-16 The bottom row (orb, Made-it prompt) is unchanged by the pages", async ({ page }) => {
  // "Keep ... the bottom row (orb, Made-it prompt) fixed"
  await open(page);
  await expect(orb(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Made it" })).toHaveCount(0); // not the last step yet
  await say(page, "finish");
  await expect(page.getByRole("alertdialog", { name: "Mark as made?" })).toBeVisible();
  const d = (await page.getByRole("alertdialog").boundingBox())!;
  const o = (await orb(page).boundingBox())!;
  expect(d.y + d.height).toBeLessThanOrEqual(o.y + 1); // the prompt sits above the orb row
});

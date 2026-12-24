/**
 * Round 6c (overnight 2026-12-23). Ellie: "trying to run through the voice stuff as best as you can ... the voice is just
 * like not ideal"; earlier: "my voice mode picked up my talking, but then the response it couldn't say out loud" and
 * "it started saying no microphone found". Also "Claude will take all of that information to generate the next meal plan".
 * The fixes themselves are Claude's idea, from overnight/voice-sweep.md. Phone speech is replaced with recorders.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery as sql } from "./helpers";

type Opts = { silent?: boolean; ask?: "hang" | number | "offline" };
const asked: string[] = [];

async function open(page: Page, o: Opts = {}) {
  asked.length = 0;
  await page.addInitScript((o) => {
    const w = window as any;
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (X11; Linux x86_64) Chrome/120" });
    w.__rec = { starts: 0, last: null };
    w.SpeechRecognition = class {
      onresult: any = null; onerror: any = null; onend: any = null;
      start() { w.__rec.starts++; w.__rec.last = this; }
      stop() { setTimeout(() => this.onend?.(), 0); }
      abort() {}
    };
    w.__emit = (t: string, isFinal = true) => w.__rec.last.onresult({ results: [Object.assign([{ transcript: t }], { isFinal })] });
    w.__spoken = [];
    w.__cur = null;
    w.SpeechSynthesisUtterance = class { text: string; onstart: any = null; onend: any = null; onerror: any = null; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [],
        speak(u: any) { if (!u.text.trim()) return; w.__cur = u; w.__spoken.push(u.text); if (!o.silent) setTimeout(() => u.onstart?.({}), 20); },
        cancel() { const c = w.__cur; w.__cur = null; if (c) setTimeout(() => c.onerror?.({ error: "interrupted" }), 0); },
      },
    });
    w.__tones = 0;
    const node = () => ({ connect() { return node(); }, start() { w.__tones++; }, stop() {}, type: "", frequency: { value: 0, setValueAtTime() {} }, gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } });
    w.AudioContext = class {
      currentTime = 0; state = "running"; destination = {};
      createAnalyser() { return { fftSize: 256, getByteTimeDomainData() {} }; }
      createMediaStreamSource() { return { connect() {} }; }
      createOscillator() { return node(); }
      createGain() { return node(); }
      resume() { return Promise.resolve(); }
      close() { return Promise.resolve(); }
    };
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: () => Promise.reject(new Error("no")) } });
  }, o);
  await page.route("**/api/cook/ask", async (r) => {
    asked.push(r.request().postDataJSON().question);
    if (o.ask === "hang") return; // never answers
    if (o.ask === "offline") return r.abort("internetdisconnected");
    if (typeof o.ask === "number") return r.fulfill({ status: o.ask, json: { error: "x" } });
    await r.fulfill({ json: { reply: "Yes, a little brown is fine." } });
  });
  await page.goto(`/cook/preview?${DS}`);
  await expect(orb(page)).toBeVisible();
}
const orb = (p: Page) => p.getByRole("button", { name: /listening \(hold to talk\)/ });
const on = (p: Page) => p.getByRole("button", { name: /^Stop listening/ });
const off = (p: Page) => p.getByRole("button", { name: /^Start listening/ });
const starts = (p: Page) => p.evaluate(() => (window as any).__rec.starts as number);
const spoken = (p: Page) => p.evaluate(() => (window as any).__spoken as string[]);
const say = async (p: Page, t: string, isFinal = true) => p.evaluate(([t, f]) => (window as any).__emit(t, f), [t, isFinal] as const);
const listenNow = async (p: Page) => { await orb(p).click(); await expect.poll(() => starts(p)).toBe(1); };
const caption = (p: Page) => p.locator("[data-voice-caption]");

test("V1 the reply can be read on every page, large enough to see while cooking", async ({ page }) => {
  await open(page);
  await listenNow(page);
  for (const name of ["Ingredients", "Steps"]) {
    await page.getByRole("button", { name: `Show ${name} page` }).click();
    await page.waitForTimeout(600);
    await page.evaluate(() => (window as any).__cur?.onend?.());
    await page.waitForTimeout(350);
    await say(page, "are browned onions okay");
    await expect(caption(page)).toContainText("Yes, a little brown is fine.");
    await expect(caption(page)).toBeInViewport();
    expect(parseFloat(await caption(page).locator("p").first().evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(17);
  }
  // Talk already shows the reply in big text, so it isn't said twice there.
  await page.getByRole("button", { name: "Show Talk page" }).click();
  await page.waitForTimeout(600);
  await expect(caption(page)).toHaveCount(0);
});

test("V2 'the response it couldn't say out loud': if the phone makes no sound, the screen says so", async ({ page }) => {
  await open(page, { silent: true });
  await listenNow(page);
  await say(page, "next step");
  await expect(page.getByText(/No sound\?/)).toBeVisible({ timeout: 5000 });
});

test("V2b no false alarm when the reply does play", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "next step");
  await page.waitForTimeout(3500);
  await expect(page.getByText(/No sound\?/)).toHaveCount(0);
});

test("V3 a microphone that goes deaf stops claiming to listen, and one tap starts a new one", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await expect(page.getByText("Tap to talk")).toHaveCount(0);
  await expect(page.getByText("Tap to talk")).toBeVisible({ timeout: 15000 });
  expect(parseFloat(await page.getByText("Tap to talk").evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(17);
  await orb(page).click();
  await expect.poll(() => starts(page)).toBe(2);
  await expect(on(page)).toBeVisible();
  await expect(page.getByText("Tap to talk")).toHaveCount(0);
});

test("V4 tapping while it thinks drops the answer: nothing is spoken later", async ({ page }) => {
  await open(page);
  let release = () => {};
  await page.unroute("**/api/cook/ask");
  await page.route("**/api/cook/ask", async (r) => { await new Promise<void>((f) => (release = f)); await r.fulfill({ json: { reply: "Too late." } }).catch(() => {}); });
  await listenNow(page);
  await say(page, "are browned onions okay");
  await page.waitForTimeout(300);
  await orb(page).click();
  await expect(off(page)).toBeVisible();
  release();
  await page.waitForTimeout(900);
  expect(await spoken(page)).toEqual([]);
  await expect(page.getByText("Too late.")).toHaveCount(0);
});

test("V5 tapping while it talks only stops the talking; it goes back to listening", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "next step");
  await expect.poll(async () => (await spoken(page)).length).toBe(1);
  await orb(page).click();
  await expect(on(page)).toBeVisible();
  await expect.poll(() => starts(page)).toBe(2);
});

test("V6 kitchen chatter isn't sent to Claude; real questions are", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "did you see that show last night");
  await expect.poll(() => starts(page)).toBe(2);
  expect(asked).toEqual([]);
  await say(page, "why is my rice sticking to the pan");
  await expect.poll(() => asked.length).toBe(1);
});

test("V7 the timer rings by itself, even with the mic off, and survives leaving the page", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "set a timer for 6 seconds");
  await expect(page.getByRole("button", { name: /Timer, tap for options/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /Timer, tap for options/ })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__tones)).toBe(0);
  await expect(page.getByRole("button", { name: "Dismiss timer" })).toBeVisible({ timeout: 9000 });
  expect(await page.evaluate(() => (window as any).__tones)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Dismiss timer" }).click();
  await page.reload();
  await expect(orb(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /timer/i })).toHaveCount(0);
});

test("V8 leaving and coming back keeps your place in the recipe", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "step 3");
  await expect(page.locator('[aria-current="step"]')).toHaveAttribute("data-step", "2");
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('[aria-current="step"]')).toHaveAttribute("data-step", "2");
});

for (const [name, ask, want] of [["offline", "offline", /offline|connection/i], ["not set up", 503, /isn't set up/i], ["a server problem", 502, /try (that )?again/i]] as const)
  test(`V9 a failed answer says why: ${name}`, async ({ page }) => {
    await open(page, { ask });
    await listenNow(page);
    await say(page, "why is my rice sticking to the pan");
    await expect.poll(async () => (await spoken(page)).join(" ")).toMatch(want);
  });

test("V10 a slow answer shows it is working on it", async ({ page }) => {
  await open(page, { ask: "hang" });
  await listenNow(page);
  await page.getByRole("button", { name: "Show Steps page" }).click();
  await say(page, "why is my rice sticking to the pan");
  await expect(caption(page)).toContainText("One sec", { timeout: 4000 });
});

test("V11 words the phone never marked as final are still used", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "next step", false);
  await page.evaluate(() => (window as any).__rec.last.onend());
  await expect(page.locator('[aria-current="step"]')).toHaveAttribute("data-step", "1");
});

test("V12 a recognition failure is explained in plain words", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await page.evaluate(() => (window as any).__rec.last.onerror({ error: "network" }));
  await expect(page.getByText(/needs (the|an) internet/i)).toBeVisible();
  await expect(page.getByText("network", { exact: true })).toHaveCount(0);
});

test("V13 'stop listening' by voice turns the mic off", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "stop listening");
  await expect(off(page)).toBeVisible();
  await page.waitForTimeout(700);
  expect(await starts(page)).toBe(1);
  expect(asked).toEqual([]);
});

/* ------------------------------------------------------- Copy for Claude --- */
const watchCopy = (page: Page, fail = false) =>
  page.addInitScript((fail) => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { if (fail) throw new Error("no"); (window as any).__copied = t; } } });
    document.execCommand = () => false;
  }, fail);
const copy = async (page: Page) => {
  await page.getByRole("button", { name: "Copy for Claude" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied ?? "")).not.toBe("");
  return page.evaluate(() => (window as any).__copied as string);
};
const weekPage = async (page: Page) => {
  await pinClock(page);
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plan next week" })).toBeVisible();
};
test.describe("Copy for Claude", () => {
  test.beforeEach(() => reseed());
  test.afterAll(() => reseed());

  test("C1 her notes on a meal, what she skipped and what she swapped all reach Claude", async ({ page }) => {
    sql(`update plan_meals set status='done', rating=4, note='too salty, less soy next time' where plan_key='mon-dinner'`);
    sql(`update plan_meals set status='skipped' where plan_key='tue-dinner'`);
    sql(`update plan_meals set status='swapped', swapped_to=(select id from plan_meals where plan_key='thu-lunch') where plan_key='wed-lunch'`);
    const t = (k: string) => sql(`select title from plan_meals where plan_key='${k}'`);
    await watchCopy(page);
    await weekPage(page);
    await expect(page.getByText(/1 skipped/)).toBeVisible(); // nothing is sent that she can't see
    const text = await copy(page);
    expect(text).toMatch(/Monday dinner:.*rated 4\/5.*too salty, less soy next time/);
    expect(text).toContain(`${t("tue-dinner")} — skipped`);
    expect(text).toMatch(new RegExp(`${t("wed-lunch")}.*swapped for ${t("thu-lunch")}`));
  });

  test("C2 the copy has no blanks left to fill in, and promises nothing it doesn't include", async ({ page }) => {
    await watchCopy(page);
    await weekPage(page);
    const text = await copy(page);
    const before = text.split("### Format")[0];
    expect(before).not.toMatch(/\[[^\]]*\]/);
    expect(before).not.toMatch(/edit me|my real macros|saved to my Rotation/i);
    expect(text).toContain('"format": "recipe-box/week@1"');
  });

  test("C3 if copying fails, it says so", async ({ page }) => {
    await watchCopy(page, true);
    await weekPage(page);
    await page.getByRole("button", { name: "Copy for Claude" }).click();
    await expect(page.getByText(/Couldn't copy/)).toBeVisible();
  });
});

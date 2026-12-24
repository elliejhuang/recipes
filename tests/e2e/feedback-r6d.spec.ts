/**
 * Round 6d: what the separate grader found in round 6 (overnight/grade-r6.md), one test per finding. The fake phone speech
 * is the one from round 6c.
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
const starts = (p: Page) => p.evaluate(() => (window as any).__rec.starts as number);
const say = async (p: Page, t: string, isFinal = true) => p.evaluate(([t, f]) => (window as any).__emit(t, f), [t, isFinal] as const);
const listenNow = async (p: Page) => { await orb(p).click(); await expect.poll(() => starts(p)).toBe(1); };

test("bug 1 (screen): a problem said plainly reaches Claude", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "the middle is still pink");
  await expect.poll(() => asked).toEqual(["the middle is still pink"]);
});

test("bug 3: a mic that goes deaf after half a word still ends in 'Tap to talk'", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "um", false);
  await expect(page.getByText("Tap to talk")).toBeVisible({ timeout: 15000 });
});

const saved = (timerEnd: number) => ({ at: Date.now(), step: 1, timerEnd, title: "Lemon chicken", ingredients: [] });
const keep = (page: Page, inMs: number) =>
  page.evaluate(([m]) => localStorage.setItem("recipe-box:cook@1:0", JSON.stringify(m)), [saved(Date.now() + inMs)] as const);

test("bug 6: a timer that ran out while she was away rings as soon as she is back", async ({ page }) => {
  await open(page);
  await keep(page, -3000);
  await page.reload();
  await expect(page.getByRole("button", { name: "Dismiss timer" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__tones as number), { timeout: 3000 }).toBeGreaterThan(0);
});

test("bug 8: the timer also rings on the other screens, says which dish, and can be dismissed", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "set a timer for 7 seconds");
  await expect(page.getByRole("button", { name: /Timer, tap for options/ })).toBeVisible();
  await page.goto(`/groceries?${DS}`);
  const done = page.getByRole("alert").filter({ hasText: "Time's up" });
  await expect(done).toBeVisible({ timeout: 15000 });
  await expect(done).toContainText("Lemon chicken with feta quinoa");
  expect(await page.evaluate(() => (window as any).__tones)).toBeGreaterThan(0);
  await done.getByRole("button", { name: "Dismiss timer" }).click();
  await expect(done).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(2500);
  await expect(done).toHaveCount(0);
});

test("bug 9: every step can be reached and chosen with a screen reader", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Show Steps page" }).click();
  const region = page.getByRole("region", { name: "All steps" });
  // Rewritten: list items, not buttons (R3-10 and R6-1 forbid buttons here).
  const steps = region.getByRole("listitem");
  await expect(steps).toHaveCount(5);
  await expect(region.getByRole("button")).toHaveCount(0);
  await expect(page.locator('[aria-current="step"]')).toHaveAttribute("data-step", "0");
  // A screen reader activates without a pointer: a bare click event.
  await steps.nth(2).evaluate((e) => (e as HTMLElement).click());
  await expect(page.locator('[aria-current="step"]')).toHaveAttribute("data-step", "2");
});

test.describe("with the sandbox database", () => {
  test.beforeEach(() => reseed());
  test.afterAll(() => reseed());
  const DISH = "Lemon herb roast chicken";
  const id = () => sql(`select id from recipes where title='${DISH}'`);
  const sheet = async (page: Page) => {
    sql(`update recipes set meal_periods='{}' where title <> '${DISH}'`);
    sql(`update recipes set meal_periods='{main}' where title = '${DISH}'`);
    await pinClock(page);
    await page.goto(`/?view=recipes&${DS}`);
    await page.getByRole("option", { name: new RegExp(DISH) }).first().waitFor();
    const picked = page.locator('[role="option"][aria-selected="true"]');
    if (!(await picked.getAttribute("aria-label"))?.includes(DISH)) await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(700);
    await picked.click();
    const d = page.getByRole("dialog");
    await expect(d.getByRole("tab", { name: "Ingredients" })).toBeVisible();
    await expect(d.getByRole("tabpanel").getByRole("listitem").first()).toBeVisible();
    return d;
  };

  test("bug 2: two choices chosen together both show, with their own amounts, and one can be turned off alone", async ({ page }) => {
    const r = id();
    sql(`insert into ingredients (recipe_id, raw, name, slot, selected, position) values (${r},'1 cup rice','rice','grain',true,20),(${r},'200 g quinoa','quinoa','grain',true,21),(${r},'1 cup orzo','orzo','grain',false,22)`);
    const chosen = () => sql(`select string_agg(name, ',' order by position) from ingredients where recipe_id=${r} and slot='grain' and selected`);
    const d = await sheet(page);
    // Round 8: the choice is one row; opened, each option is its own line.
    await d.getByRole("button", { name: /rice \+/, expanded: false }).click();
    const g = d.getByRole("group", { name: "Choose any" });
    await expect(g.getByRole("button", { name: "1 cup rice" })).toHaveAttribute("aria-pressed", "true");
    await expect(g.getByRole("button", { name: "200 g quinoa" })).toHaveAttribute("aria-pressed", "true");
    await g.getByRole("button", { name: /orzo/ }).click();
    await expect.poll(chosen).toBe("rice,quinoa,orzo");
    await g.getByRole("button", { name: /rice/ }).click();
    await expect.poll(chosen).toBe("quinoa,orzo");
  });

  test("bug 2b: the same ingredient listed twice isn't offered as a choice", async ({ page }) => {
    sql(`insert into ingredients (recipe_id, raw, name, slot, selected, position) values (${id()},'1 tbsp sesame oil','sesame oil',null,true,20),(${id()},'2 tbsp sesame oil','sesame oil',null,true,21)`);
    const d = await sheet(page);
    await expect(d.getByRole("tabpanel").getByText("sesame oil")).toHaveCount(2);
    await expect(d.getByRole("group", { name: /Choose/ })).toHaveCount(0);
  });

  test("bug 10: nothing is copied before last week has loaded", async ({ page }) => {
    sql(`update plan_meals set status='done', rating=4 where plan_key='mon-dinner'`);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void ((window as any).__copied = t) } });
    });
    await pinClock(page);
    await page.route("**/*", async (r) => {
      if (r.request().method() === "POST") await new Promise((f) => setTimeout(f, 2500));
      await r.continue();
    });
    await page.goto(`/plan/import?${DS}`);
    await page.getByRole("button", { name: "Copy for Claude" }).click({ force: true });
    await page.waitForTimeout(300);
    const early = await page.evaluate(() => (window as any).__copied as string | undefined);
    expect(early ?? "rated 4/5").toContain("rated 4/5");
    await expect(page.getByRole("article").first()).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Copy for Claude" }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__copied as string)).toContain("rated 4/5");
  });

  test("bug 10b: if last week can't load, the page says so and can try again", async ({ page }) => {
    await pinClock(page);
    let fail = true;
    await page.route("**/*", (r) => (r.request().method() === "POST" && fail ? r.abort() : r.continue()));
    await page.goto(`/plan/import?${DS}`);
    await expect(page.getByText(/Couldn't load last week/)).toBeVisible();
    await expect(page.getByText("No meals marked made yet.")).toHaveCount(0);
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText(/Couldn't load last week/)).toHaveCount(0);
  });
});

/** Round 6h, on the screen: what the second separate grader left open (overnight/grade-r6-2.md). Fake phone speech from round 6c. */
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

const amount = (p: Page, name: string) => p.getByRole("region", { name: "Ingredients" }).getByRole("listitem").filter({ hasText: name });
const saidLast = (p: Page) => p.evaluate(() => ((window as any).__spoken as string[]).at(-1) ?? "");

test("an amount changed after resizing a recipe and back is still there after leaving voice mode", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "double the recipe");
  await expect.poll(() => saidLast(page)).toMatch(/4 servings/);
  await say(page, "halve the recipe");
  await expect.poll(() => saidLast(page)).toMatch(/2 servings/);
  await expect(page.getByText(/· was |^was /)).toHaveCount(0);
  await say(page, "make the feta half a cup");
  await expect(amount(page, "feta")).toContainText("½ cup");
  await page.goto(`/groceries?${DS}`);
  await page.goto(`/cook/preview?${DS}`);
  await expect(orb(page)).toBeVisible();
  await expect(amount(page, "feta")).toContainText("½ cup");
});
test("'can I double the chicken' is a question for Claude, not a change", async ({ page }) => {
  await open(page);
  await listenNow(page);
  await say(page, "can i double the chicken");
  await expect.poll(() => asked).toEqual(["can i double the chicken"]);
  await expect(amount(page, "Chicken")).toContainText("200 g");
});

test.describe("with the sandbox database", () => {
  test.beforeEach(() => reseed());
  test.afterAll(() => reseed());

  test("groceries keep what comes after the comma, on the list and in the database", async ({ page }) => {
    await pinClock(page);
    const id = sql("select grocery_list_id from plan_weeks order by id desc limit 1");
    await page.goto(`/groceries?list=${id}&${DS}`);
    const add = page.getByLabel("Add to list");
    for (const [typed, saved] of [["quail eggs, 1 dozen", "quail eggs, 1 dozen||"], ["oat milk, 2%", "oat milk, 2%||"], ["turkey, 2 lb, boneless", "turkey, boneless|2|lb"]]) {
      await add.fill(typed);
      await add.press("Enter");
      const name = saved.split("|")[0];
      await expect.poll(() => sql(`select name || '|' || coalesce(quantity::text, '') || '|' || coalesce(unit, '') from grocery_items where name = '${name}'`)).toBe(saved);
    }
    await page.reload();
    await expect(page.getByLabel("quail eggs, 1 dozen", { exact: true }).first()).toBeVisible();
  });

  test("Copy for Claude looks and says it is waiting while last week loads, and never waits forever", async ({ page }) => {
    test.setTimeout(60_000);
    await pinClock(page);
    await page.route("**/plan/import**", (r) => (r.request().method() === "POST" ? undefined : r.continue())); // last week never arrives
    await page.goto(`/plan/import?${DS}`);
    const copy = page.getByRole("button", { name: "Copy for Claude" });
    await expect(copy).toBeDisabled();
    await expect(page.getByText("Loading last week")).toBeVisible();
    expect(await copy.evaluate((e) => parseFloat(getComputedStyle(e).opacity))).toBeLessThanOrEqual(0.6);
    await expect(copy).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByText("Loading last week")).toHaveCount(0);
    expect(await copy.evaluate((e) => parseFloat(getComputedStyle(e).opacity))).toBe(1);
  });
});

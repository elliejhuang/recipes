import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { DS } from "./helpers";

/**
 * Feedback r12, in the iPhone app: replies came late, and it was hard to tell when it was listening. The app's real
 * bridge.js runs here against a fake native side that, like the phone, waits 900ms of silence before it ends a phrase.
 */
const NATIVE_GAP = 900;

async function open(page: Page) {
  await page.addInitScript((gap) => {
    const w = window as any;
    w.__msgs = [];
    let listen = 0;
    let text = "";
    let quiet: any;
    const send = (e: any) => setTimeout(() => w.__myTableNative.receive(e), 5);
    const finish = (final: boolean) => {
      clearTimeout(quiet);
      if (!listen) return;
      if (final && text) send({ type: "result", id: listen, text, isFinal: true });
      send({ type: "end", id: listen });
      listen = 0;
    };
    w.__hear = (t: string) => {
      text = t;
      w.__heardAt = performance.now();
      send({ type: "result", id: listen, text, isFinal: false });
      clearTimeout(quiet);
      quiet = setTimeout(() => finish(true), gap);
    };
    w.webkit = {
      messageHandlers: {
        myTable: {
          postMessage(m: any) {
            w.__msgs.push({ ...m, at: performance.now() });
            if (m.type === "listen.start") [listen, text] = [m.id, ""];
            if (m.type === "listen.stop" && m.id === listen) finish(true);
            if (m.type === "listen.abort" && m.id === listen) finish(false);
            if (m.type === "speak") {
              if (!m.text.trim()) return send({ type: "speak.end", id: m.id });
              send({ type: "speak.start", id: m.id, muted: false });
              if (!w.__hold) setTimeout(() => send({ type: "speak.end", id: m.id }), 200);
            }
          },
        },
      },
    };
  }, NATIVE_GAP);
  await page.addInitScript({ content: readFileSync("ios/MyTable/bridge.js", "utf8") });
  await page.goto(`/cook/preview?${DS}`);
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect.poll(() => listens(page)).toBe(1);
}
const listens = (page: Page) => page.evaluate(() => (window as any).__msgs.filter((m: any) => m.type === "listen.start").length);
const hear = (page: Page, t: string) => page.evaluate((x) => (window as any).__hear(x), t);
/** The replies spoken, and how long after the last heard word each began. */
const spoken = (page: Page): Promise<{ text: string; after: number }[]> =>
  page.evaluate(() => (window as any).__msgs.filter((m: any) => m.type === "speak" && m.text.trim()).map((m: any) => ({ text: m.text as string, after: m.at - (window as any).__heardAt })));

test("a whole question is answered after a short pause, then it listens again", async ({ page }) => {
  await open(page);
  await hear(page, "what's");
  await hear(page, "what's next");
  await expect.poll(async () => (await spoken(page)).length).toBe(1);
  const [reply] = await spoken(page);
  expect(reply.text).toMatch(/^Step 2/);
  expect(reply.after).toBeLessThan(NATIVE_GAP - 50);
  await expect.poll(() => listens(page)).toBe(2);
});

test("half a question waits for the rest", async ({ page }) => {
  await open(page);
  await hear(page, "how many grams of");
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as any).__msgs.some((m: any) => m.type === "listen.stop"))).toBe(false);
});

test("a question for Claude is asked during the pause, and only once", async ({ page }) => {
  const asked: number[] = [];
  await page.route("**/api/cook/ask", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ status: 204 });
    asked.push(Date.now());
    await new Promise((f) => setTimeout(f, 400));
    await r.fulfill({ json: { reply: "Yes, a little browning is good." } });
  });
  await open(page);
  await hear(page, "is it okay if it browns a bit");
  await expect.poll(async () => (await spoken(page)).length).toBe(1);
  const [reply] = await spoken(page);
  expect(reply.text).toBe("Yes, a little browning is good.");
  // One after the other would be the phone's 900ms and then Claude's 400ms.
  expect(reply.after).toBeLessThan(NATIVE_GAP + 350);
  expect(asked).toHaveLength(1);
});

test("going on after a pause drops the early question", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/api/cook/ask", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ status: 204 });
    const q = r.request().postDataJSON().question as string;
    asked.push(q);
    await r.fulfill({ json: { reply: `About ${q}` } }).catch(() => {});
  });
  await open(page);
  await hear(page, "is it okay if it browns");
  await expect.poll(() => asked.length).toBe(1);
  await hear(page, "is it okay if it browns on the bottom");
  await expect.poll(async () => (await spoken(page)).map((s) => s.text)).toEqual(["About is it okay if it browns on the bottom"]);
});

test("the ring is there only while it listens, with the word beside it", async ({ page }) => {
  await open(page);
  const ring = page.locator('[class*="ring"]:not([class*="focus"])').filter({ visible: true });
  await expect(page.getByText("Listening", { exact: true })).toBeVisible();
  await expect(ring).toHaveCount(1);
  await page.evaluate(() => ((window as any).__hold = true));
  await hear(page, "what's next");
  await expect(page.getByText("Speaking", { exact: true })).toBeVisible();
  await expect(ring).toHaveCount(0);
});

/** Dec 25: "It may be acting on half a sentence or getting cut off." */
const listenEnded = (page: Page, n: number) => expect.poll(() => listens(page)).toBe(n);

test("half a question the phone ended is joined to the rest and answered once", async ({ page }) => {
  await open(page);
  await hear(page, "how much chicken in");
  // The phone gave up waiting; the app opens the microphone again without a word.
  await listenEnded(page, 2);
  expect(await spoken(page)).toHaveLength(0);
  await hear(page, "grams");
  await expect.poll(async () => (await spoken(page)).length).toBe(1);
  expect((await spoken(page))[0].text).toMatch(/^\d+ grams of .*chicken/i);
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem("recipe-box:voice-log@1")!));
  expect(log).toHaveLength(1);
  expect(log[0]).toMatchObject({ heard: ["how much chicken in", "grams"], by: "app", ended: "short pause", sound: "started" });
  expect(log[0].said).toMatch(/^\d+ grams/);
});

test("half a question with nothing after it is still answered", async ({ page }) => {
  await open(page);
  await hear(page, "how much chicken in");
  await expect.poll(async () => (await spoken(page)).length, { timeout: 8_000 }).toBe(1);
  await listenEnded(page, 3);
});

test("a pause before 'in grams' doesn't get the short-pause answer", async ({ page }) => {
  await open(page);
  await hear(page, "how much chicken");
  await page.waitForTimeout(700);
  expect(await spoken(page)).toHaveLength(0);
  await hear(page, "how much chicken in grams");
  await expect.poll(async () => (await spoken(page)).length).toBe(1);
  expect((await spoken(page))[0].text).toMatch(/^\d+ grams/);
});

test("Ellie's three: two go to Claude and are spoken once, the conversion is built in", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/api/cook/ask", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ status: 204 });
    asked.push(r.request().postDataJSON().question);
    await r.fulfill({ json: { reply: `Claude on: ${asked.at(-1)}` } });
  });
  await open(page);
  const questions = ["What seasonings should I add to this?", "Do I really need oil?", "Convert the chicken to grams."];
  for (const [i, q] of questions.entries()) {
    await hear(page, q);
    await expect.poll(async () => (await spoken(page)).length).toBe(i + 1);
    await listenEnded(page, i + 2);
  }
  expect(asked).toEqual(questions.slice(0, 2));
  const said = (await spoken(page)).map((s) => s.text);
  expect(said.slice(0, 2)).toEqual(asked.map((q) => `Claude on: ${q}`));
  expect(said[2]).toMatch(/^\d+ grams/);
  await page.getByRole("link", { name: "What it heard" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("Answered by Claude", { exact: false })).toHaveCount(2);
});

test("with Claude out of reach, a likely amount is said instead of an apology", async ({ page }) => {
  await page.route("**/api/cook/ask", (r) => r.fulfill({ status: r.request().method() === "GET" ? 204 : 502, body: "" }));
  await open(page);
  await hear(page, "how much chicken goes inside the wrap");
  await expect.poll(async () => (await spoken(page)).length).toBe(1);
  expect((await spoken(page))[0].text).toMatch(/chicken/i);
});

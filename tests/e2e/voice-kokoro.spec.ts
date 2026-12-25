import { expect, test, type Page } from "@playwright/test";
import { DS } from "./helpers";

/**
 * Replies in the Kokoro voice (Ellie, Dec 25), with the phone's own voice as the backup. The server's audio is a short
 * real sound here, so the browser really plays it.
 */
function wav(seconds: number): Buffer {
  const n = Math.round(8000 * seconds);
  const b = Buffer.alloc(44 + n, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}

type Server = { on?: boolean; status?: number; delay?: number; seconds?: number };

async function open(page: Page, server: Server = {}) {
  const asked: string[] = [];
  await page.addInitScript(() => {
    const w = window as any;
    w.__starts = 0;
    w.__apple = [];
    w.SpeechRecognition = class {
      onresult: any; onend: any;
      start() { w.__starts++; w.__rec = this; }
      stop() {}
      abort() {}
    };
    w.webkitSpeechRecognition = w.SpeechRecognition;
    w.__hear = (t: string) => w.__rec.onresult({ results: [Object.assign([{ transcript: t }], { isFinal: true })] });
    w.SpeechSynthesisUtterance = class { onstart: any; onend: any; constructor(public text: string) {} };
    Object.defineProperty(window, "speechSynthesis", {
      value: { getVoices: () => [], cancel() {}, speak(u: any) { if (!u.text.trim()) return; w.__apple.push(u.text); setTimeout(() => { u.onstart?.({}); u.onend?.(); }, 30); } },
    });
    Object.defineProperty(navigator, "mediaDevices", { value: undefined });
    // What really began to play, silence aside.
    w.__played = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      this.addEventListener("playing", () => this.duration > 0.15 && w.__played++, { once: true });
      return play.call(this);
    };
  });
  await page.route("**/api/cook/speak", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { on: server.on ?? true } });
    asked.push(r.request().postDataJSON().text);
    if (server.delay) await new Promise((f) => setTimeout(f, server.delay));
    if (server.status) return r.fulfill({ status: server.status, json: {} }).catch(() => {});
    await r.fulfill({ contentType: "audio/wav", body: wav(server.seconds ?? 0.4) }).catch(() => {});
  });
  const checked = page.waitForResponse("**/api/cook/speak");
  await page.goto(`/cook/preview?${DS}`);
  await checked;
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect.poll(() => count(page, "__starts")).toBe(1);
  return asked;
}
const count = (page: Page, key: string) => page.evaluate((k) => (window as any)[k] as number, key);
const apple = (page: Page) => page.evaluate(() => (window as any).__apple as string[]);
const hear = (page: Page, t: string) => page.evaluate((x) => (window as any).__hear(x), t);
const lastTurn = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("recipe-box:voice-log@1") ?? "[]").at(-1));

test("a reply is played in the Kokoro voice, then it listens again", async ({ page }) => {
  const asked = await open(page);
  await hear(page, "how many grams of chicken");
  await expect(page.getByText("Speaking", { exact: true })).toBeVisible();
  await expect.poll(() => count(page, "__played")).toBe(1);
  await expect.poll(() => count(page, "__starts")).toBe(2);
  expect(asked.some((t) => /^\d+ grams of .*chicken/i.test(t))).toBe(true);
  expect(await apple(page)).toEqual([]);
  expect(await lastTurn(page)).toMatchObject({ sound: "started", voice: "Kokoro" });
});

test("the next step's audio is ready before it's asked for, and asked for once", async ({ page }) => {
  const asked = await open(page);
  await expect.poll(() => asked.filter((t) => t.startsWith("Step 2")).length).toBe(1);
  await hear(page, "next");
  await expect.poll(() => count(page, "__played")).toBe(1);
  expect(asked.filter((t) => t.startsWith("Step 2"))).toHaveLength(1);
});

test("not set up: the phone's voice, with nothing asked of the server", async ({ page }) => {
  const asked = await open(page, { on: false });
  await hear(page, "how many grams of chicken");
  await expect.poll(async () => (await apple(page)).length).toBe(1);
  expect(asked).toEqual([]);
});

for (const [name, server] of [["failing", { status: 502 }], ["too slow", { delay: 6_000 }]] as const) {
  test(`${name}: the phone's voice says the whole reply, once, and the next one doesn't wait`, async ({ page }) => {
    await open(page, server);
    await hear(page, "how many grams of chicken");
    await expect.poll(async () => (await apple(page)).length, { timeout: 5_000 }).toBe(1);
    expect((await apple(page))[0]).toMatch(/^\d+ grams/);
    await expect.poll(() => count(page, "__starts")).toBe(2);
    expect((await lastTurn(page)).voice).toMatch(/^Apple, because/);
    const from = Date.now();
    await hear(page, "how many grams of chicken");
    await expect.poll(async () => (await apple(page)).length).toBe(2);
    expect(Date.now() - from).toBeLessThan(1_500);
    expect(await count(page, "__played")).toBe(0);
  });
}

test("offline: straight to the phone's voice", async ({ page, context }) => {
  await open(page);
  await context.setOffline(true);
  await hear(page, "how many grams of chicken");
  await expect.poll(async () => (await apple(page)).length).toBe(1);
  await context.setOffline(false);
});

test("a tap on the orb cuts the reply off and listens", async ({ page }) => {
  await open(page, { seconds: 8 });
  await hear(page, "how many grams of chicken");
  await expect.poll(async () => (await lastTurn(page))?.voice).toBe("Kokoro");
  await page.getByRole("button", { name: "Stop listening" }).click();
  await expect.poll(() => count(page, "__starts")).toBe(2);
  // Long before the 8 seconds of audio would have ended.
  await expect(page.getByText("Listening", { exact: true })).toBeVisible();
  expect(await apple(page)).toEqual([]);
});

test("a long reply is played piece by piece", async ({ page }) => {
  const asked = await open(page);
  await hear(page, "read all the steps");
  await expect.poll(() => count(page, "__played"), { timeout: 15_000 }).toBe(3);
  await expect.poll(() => count(page, "__starts"), { timeout: 15_000 }).toBe(2);
  expect(asked.filter((t) => t.startsWith("Step 1.")).length).toBe(1);
  expect(await apple(page)).toEqual([]);
});

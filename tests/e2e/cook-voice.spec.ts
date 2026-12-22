import { expect, test, type Page } from "@playwright/test";
import { DS } from "./helpers";

/**
 * Voice cook mode against /cook/preview (no database). The browser's speech,
 * mic and wake-lock APIs are replaced with recorders on window so each test can
 * see exactly what the page asked of them.
 */
type Opts = { recError?: string; gumHold?: boolean; lockDelay?: number };

async function mock(page: Page, opts: Opts = {}) {
  await page.addInitScript((o) => {
    const w = window as any;
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (X11; Linux x86_64) Chrome/120" });
    // Recognition
    w.__rec = { starts: 0, aborts: 0, last: null as any };
    w.SpeechRecognition = class {
      lang = ""; continuous = false; interimResults = false;
      onresult: any = null; onerror: any = null; onend: any = null;
      start() {
        w.__rec.starts++;
        w.__rec.last = this;
        if (o.recError) setTimeout(() => { this.onerror?.({ error: o.recError }); this.onend?.(); }, 10);
      }
      stop() { setTimeout(() => this.onend?.(), 0); }
      abort() { w.__rec.aborts++; }
    };
    w.__emit = (text: string) => w.__rec.last.onresult({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    // Synthesis
    w.__synth = { spoken: [] as string[], current: null as any };
    w.SpeechSynthesisUtterance = class { text: string; rate = 1; onend: any = null; onerror: any = null; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak(u: any) { w.__synth.current = u; if (u.text) w.__synth.spoken.push(u.text); },
        cancel() { const c = w.__synth.current; w.__synth.current = null; if (c) setTimeout(() => c.onerror?.({ error: "interrupted" }), 0); },
      },
    });
    // Mic stream
    w.__mic = { opened: 0, stopped: 0, pending: [] as Array<() => void> };
    const open = () => { w.__mic.opened++; return { getTracks: () => [{ stop: () => w.__mic.stopped++ }] }; };
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => (o.gumHold ? new Promise((res) => w.__mic.pending.push(() => res(open()))) : Promise.resolve(open())) },
    });
    w.AudioContext = class {
      createAnalyser() { return { fftSize: 256, getByteTimeDomainData() {} }; }
      createMediaStreamSource() { return { connect() {} }; }
      close() { return Promise.resolve(); }
    };
    // Wake lock
    w.__lock = { acquired: 0, released: 0 };
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: () => new Promise((res) => setTimeout(() => { w.__lock.acquired++; res({ release: async () => { w.__lock.released++; } }); }, o.lockDelay ?? 0)),
      },
    });
    // Lets a test make the handler throw: normalize() lowercases the transcript.
    const lower = String.prototype.toLowerCase;
    String.prototype.toLowerCase = function (this: string) {
      if (String(this).includes("kaboom")) throw new Error("kaboom");
      return lower.call(this);
    };
  }, opts);
}

const orb = (page: Page) => page.getByRole("button", { name: /listening \(hold to talk\)/ });
const starts = (page: Page) => page.evaluate(() => (window as any).__rec.starts as number);

async function open(page: Page, opts?: Opts) {
  await mock(page, opts);
  await page.goto(`/cook/preview?${DS}`);
  await expect(orb(page)).toBeVisible();
}

test("C13: hands-free keeps listening after the handler throws", async ({ page }) => {
  await open(page);
  await orb(page).click();
  await expect.poll(() => starts(page)).toBe(1);
  await page.evaluate(() => (window as any).__emit("kaboom"));
  await expect.poll(() => starts(page), { timeout: 3000 }).toBeGreaterThan(1);
});

test("C10: a persistent mic error stops instead of restarting forever", async ({ page }) => {
  await open(page, { recError: "audio-capture" });
  await orb(page).click();
  await page.waitForTimeout(2500);
  expect(await starts(page), "recognition restarts").toBeLessThanOrEqual(3);
  await expect(page.getByRole("button", { name: /Start listening/ })).toBeVisible();
});

test("C14: a wake lock acquired after unmount is released", async ({ page }) => {
  await open(page, { lockDelay: 800 });
  await page.getByRole("link", { name: "Close voice mode" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.waitForTimeout(1500);
  const lock = await page.evaluate(() => (window as any).__lock);
  expect(lock.acquired).toBeGreaterThan(0);
  expect(lock.released).toBe(lock.acquired);
});

test("C12: an interrupted reply does not restart listening over the next one", async ({ page }) => {
  await open(page);
  await orb(page).click();
  await expect.poll(() => starts(page)).toBe(1);
  await page.evaluate(() => (window as any).__emit("next step"));
  await expect.poll(() => page.evaluate(() => (window as any).__synth.spoken.length)).toBe(1);
  // Browsers report a cancelled utterance asynchronously. Keep the first reply's "interrupted" event back
  // (so the mock's cancel() can't fire it straight away) and deliver it once the second reply is speaking.
  await page.evaluate(() => {
    const w = window as any;
    w.__first = w.__synth.current;
    w.__synth.current = null;
  });
  // A second reply, asked for by holding the orb, interrupts the first mid-sentence.
  const box = (await orb(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => starts(page)).toBe(2); // the hold-to-talk recognizer
  await page.evaluate(() => (window as any).__emit("next step"));
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as any).__synth.spoken.length)).toBe(2);
  await page.evaluate(() => (window as any).__first.onerror({ error: "interrupted" }));
  await page.waitForTimeout(900);
  // The second reply is still playing (never ended): the mic must stay off.
  // Two starts so far: the hands-free one and the hold-to-talk one.
  expect(await starts(page)).toBe(2);
});

test("C11: a mic stream opened after pause is closed", async ({ page }) => {
  await open(page, { gumHold: true });
  await orb(page).click();
  await expect(page.getByRole("button", { name: /Stop listening/ })).toBeVisible();
  await page.getByRole("button", { name: /Stop listening/ }).click();
  await page.evaluate(() => (window as any).__mic.pending.forEach((f: () => void) => f()));
  await page.waitForTimeout(300);
  const mic = await page.evaluate(() => (window as any).__mic);
  expect(mic.opened).toBeGreaterThan(0);
  expect(mic.stopped).toBe(mic.opened);
});

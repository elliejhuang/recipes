/* eslint-disable @typescript-eslint/no-explicit-any -- a fake browser window */
/**
 * The iPhone app injects ios/MyTable/bridge.js in place of the browser's speech
 * and wake-lock APIs. These check it keeps the shapes use-voice.ts and
 * cook-screen.tsx rely on, with a fake native side. Its objects come from a
 * separate vm context, so they are compared by value, not deepEqual.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

type Msg = { type: string; id?: number; on?: boolean; continuous?: boolean };

function load() {
  const sent: Msg[] = [];
  const window: Record<string, any> = { webkit: { messageHandlers: { myTable: { postMessage: (m: Msg) => sent.push(m) } } } };
  const navigator: Record<string, any> = {};
  vm.runInContext(readFileSync("ios/MyTable/bridge.js", "utf8"), vm.createContext({ window, navigator, setTimeout }));
  return { sent, window, navigator, receive: (e: object) => window.__myTableNative.receive(e) };
}

test("recognition: Web Speech result shape, one start, late events dropped", () => {
  const { sent, window, receive } = load();
  assert.equal(window.webkitSpeechRecognition, window.SpeechRecognition);
  const r = new window.webkitSpeechRecognition();
  const got: [string, boolean][] = [];
  let ended = 0;
  r.onresult = (e: any) => got.push([e.results[0][0].transcript, e.results[0].isFinal]);
  r.onend = () => ended++;
  r.start();
  r.start();
  assert.equal(sent.filter((m) => m.type === "listen.start").length, 1);
  const id = sent[0].id;
  receive({ type: "result", id, text: "next", isFinal: false });
  receive({ type: "result", id, text: "next step", isFinal: true });
  receive({ type: "end", id });
  receive({ type: "result", id, text: "late", isFinal: true });
  assert.deepEqual(got, [["next", false], ["next step", true]]);
  assert.equal(ended, 1);
});

test("recognition: errors pass through; abort and stop post to the app", () => {
  const { sent, window, receive } = load();
  const r = new window.SpeechRecognition();
  let error = "";
  r.onerror = (e: any) => (error = e.error);
  r.start();
  receive({ type: "error", id: sent.at(-1)!.id, error: "no-speech" });
  assert.equal(error, "no-speech");
  r.stop();
  assert.equal(sent.at(-1)!.type, "listen.stop");
  r.abort();
  assert.equal(sent.at(-1)!.type, "listen.abort");
});

test("speech: onend fires from the app and speaking clears; cancel posts", () => {
  const { sent, window, receive } = load();
  const u = new window.SpeechSynthesisUtterance("Hi there");
  let done = 0;
  u.onend = () => done++;
  window.speechSynthesis.speak(u);
  assert.equal(window.speechSynthesis.speaking, true);
  receive({ type: "speak.end", id: sent.at(-1)!.id });
  assert.equal(done, 1);
  assert.equal(window.speechSynthesis.speaking, false);
  window.speechSynthesis.cancel();
  assert.equal(sent.at(-1)!.type, "speak.cancel");
  assert.equal(window.speechSynthesis.getVoices().length, 0);
});

test("speech: a reply the phone couldn't say reports an error, and the next one isn't blocked", () => {
  const { sent, window, receive } = load();
  const u = new window.SpeechSynthesisUtterance("Hi there");
  let ended = 0;
  let error: any = null;
  let muted = false;
  u.onend = () => ended++;
  u.onstart = (e: any) => (muted = e.muted);
  u.onerror = (e: any) => (error = e);
  window.speechSynthesis.speak(u);
  const id = sent.at(-1)!.id;
  receive({ type: "speak.start", id, muted: true });
  assert.equal(muted, true);
  receive({ type: "speak.error", id, detail: "never started, Speaker" });
  assert.equal(error.error, "synthesis-failed");
  assert.equal(error.detail, "never started, Speaker");
  assert.equal(ended, 0);
  assert.equal(window.speechSynthesis.speaking, false);
});

test("recognition: the app's sign of life reaches the page", () => {
  const { sent, window, receive } = load();
  const r = new window.SpeechRecognition();
  let alive = 0;
  r.onalive = () => alive++;
  r.start();
  receive({ type: "alive", id: sent.at(-1)!.id });
  assert.equal(alive, 1);
});

test("wake lock: request keeps the screen on, release turns it off once", async () => {
  const { sent, navigator } = load();
  const lock = await navigator.wakeLock.request("screen");
  assert.equal(JSON.stringify(sent.at(-1)), JSON.stringify({ type: "awake", on: true }));
  await lock.release();
  await lock.release();
  assert.equal(sent.filter((m) => m.type === "awake" && m.on === false).length, 1);
});

test("recognition: how loud the microphone is reaches the page", () => {
  const { sent, window, receive } = load();
  const r = new window.SpeechRecognition();
  const heard: number[] = [];
  r.onlevel = (l: number) => heard.push(l);
  r.start();
  const id = sent.at(-1)!.id;
  receive({ type: "level", id, level: 0.4 });
  receive({ type: "level", id: 999, level: 0.9 });
  assert.deepEqual(heard, [0.4]);
});

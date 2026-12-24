/** Round 7f (2026-12-23): the saved copy of a recipe is only replaced once the new one has fully arrived. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function worker() {
  const store = new Map<string, string>([["/cook/1", "old copy"]]);
  const cache = {
    delete: async (k: string) => store.delete(k),
    put: async (k: string, r: Response) => void store.set(k, await r.text()),
    keys: async () => [...store.keys()],
  };
  const ctx = vm.createContext({ self: { addEventListener() {} }, caches: { open: async () => cache }, Set, Promise, URL, setTimeout, Response });
  vm.runInContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8") + "\n;globalThis.keep = keep;", ctx);
  return { store, keep: ctx.keep as (name: string, max: number, k: string, r: Response) => Promise<void> };
}

test("R7-f1 wifi that drops halfway through a page leaves the old copy in place", async () => {
  const { store, keep } = worker();
  let sent = false;
  const body = new ReadableStream({ pull(c) { if (sent) c.error(new Error("wifi dropped")); else { sent = true; c.enqueue(new TextEncoder().encode("half")); } } });
  await keep("pages-1", 30, "/cook/1", new Response(body)).catch(() => {});
  assert.equal(store.get("/cook/1"), "old copy");
});
test("R7-f2 while a slow page is still arriving, the old copy is there to use", async () => {
  const { store, keep } = worker();
  let finish = () => {};
  const body = new ReadableStream({ start(c) { finish = () => { c.enqueue(new TextEncoder().encode("new copy")); c.close(); }; } });
  const done = keep("pages-1", 30, "/cook/1", new Response(body));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(store.get("/cook/1"), "old copy");
  finish();
  await done;
  assert.equal(store.get("/cook/1"), "new copy");
});

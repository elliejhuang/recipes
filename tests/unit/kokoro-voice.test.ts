import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GET, POST } from "@/app/api/cook/speak/route";
import { sayAloud } from "@/lib/voice/say-aloud";

const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.KOKORO_VOICE;
});
const post = (body: unknown) => POST(new Request("http://x/api/cook/speak", { method: "POST", body: JSON.stringify(body) }));

test("recipe shorthand is written out for the voice", () => {
  const cases: [string, string][] = [
    ["Bake at 375°F for 20-25 min.", "Bake at 375 degrees Fahrenheit for 20 to 25 minutes."],
    ["Add 1/2 cup oats, 1½ tbsp oil and 200 g chicken.", "Add half a cup oats, 1 and a half tablespoons oil and 200 grams chicken."],
    ["1/4 tsp salt, 1 lb rice, 60ml milk", "a quarter of a teaspoon salt, 1 pound rice, 60 milliliters milk"],
    ["Bake 20 min. Then rest.", "Bake 20 minutes. Then rest."],
    ["Simmer 5 min. more", "Simmer 5 minutes more"],
    ["a 14-oz can", "a 14 ounce can"],
    ["245 grams of plain greek yogurt, or 1 cup.", "245 grams of plain greek yogurt, or 1 cup."],
    ["Step 2 of 5. Add the oats.", "Step 2 of 5. Add the oats."],
  ];
  for (const [from, to] of cases) assert.equal(sayAloud(from), to);
});

test("without a key it says so, and asks nobody", async () => {
  globalThis.fetch = () => assert.fail("no request expected");
  assert.deepEqual(await GET(new Request("http://x")).json(), { on: false });
  assert.equal((await post({ text: "Hi" })).status, 503);
});

test("audio comes back, and the key goes only to the voice service", async () => {
  process.env.OPENROUTER_API_KEY = "test-key";
  let sent: { url: string; auth: string | null; body: Record<string, string> } | null = null;
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) };
    return new Response("mp3!", { headers: { "content-type": "audio/mpeg" } });
  };
  const status = await GET(new Request("http://x")).text();
  assert.equal(status, '{"on":true}');
  const res = await post({ text: "Bake 20 min." });
  assert.equal(res.headers.get("content-type"), "audio/mpeg");
  assert.equal(await res.text(), "mp3!");
  assert.equal(sent!.url, "https://openrouter.ai/api/v1/audio/speech");
  assert.equal(sent!.auth, "Bearer test-key");
  assert.deepEqual(sent!.body, { model: "hexgrad/kokoro-82m", input: "Bake 20 minutes.", voice: "af_heart", response_format: "mp3" });
  process.env.KOKORO_VOICE = "bf_emma";
  await post({ text: "Hi" });
  assert.equal(sent!.body.voice, "bf_emma");
});

test("no credit left turns the voice off; a passing problem doesn't", async () => {
  process.env.OPENROUTER_API_KEY = "test-key";
  console.error = () => {};
  for (const [theirs, ours] of [[402, 503], [401, 503], [500, 502], [429, 502]]) {
    globalThis.fetch = async () => Response.json({ error: "x" }, { status: theirs });
    assert.equal((await post({ text: "Hi" })).status, ours);
  }
  assert.equal((await post({ text: "" })).status, 400);
  assert.equal((await post({ text: "x".repeat(1201) })).status, 400);
});

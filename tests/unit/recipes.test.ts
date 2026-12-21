import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRecipeId } from "@/lib/recipe-id";
import { passcodeMatches, safeNextPath, unlockSearch } from "@/lib/passcode";
import { isPrivateHost, readCapped } from "@/lib/safe-fetch";
import { importRecipeFromUrl, recipeFromHtml } from "@/lib/import-recipe";
import { checkPhotoBatch, sniffImageType } from "@/lib/photo-validate";
import { escapeLike } from "@/lib/like";
import { leaveAfterSave, uploadCoverPhoto } from "@/lib/photo-upload";
import { singleFlight } from "@/lib/once";

const page = (json: object) =>
  `<html><script type="application/ld+json">${JSON.stringify(json)}</script></html>`;
const recipe = (extra: object) =>
  recipeFromHtml(
    page({ "@type": "Recipe", name: "T", recipeIngredient: ["1 cup rice"], ...extra }),
    "https://example.com/r",
  );

test("D1: only plain positive integers are recipe ids", () => {
  assert.equal(parseRecipeId("12"), 12);
  for (const bad of ["abc", "1.5", "99999999999", "1e0", "0x10", "0", "-3", "", " 4", "007"]) {
    assert.equal(parseRecipeId(bad), null, bad);
  }
});

test("D2: //evil.com and /\\evil.com are not safe next paths", () => {
  assert.equal(safeNextPath("//evil.com"), "/");
  assert.equal(safeNextPath("/\\evil.com"), "/");
  assert.equal(safeNextPath("https://evil.com"), "/");
  assert.equal(safeNextPath("/\t/evil.com"), "/");
  assert.equal(safeNextPath("/recipes/3"), "/recipes/3");
  assert.equal(safeNextPath("/?view=week"), "/?view=week");
  assert.equal(safeNextPath(undefined), "/");
});

test("D3: the lock screen keeps the query string; compare is exact", () => {
  assert.equal(unlockSearch("/", ""), "");
  assert.equal(
    unlockSearch("/groceries", "?view=list"),
    `?next=${encodeURIComponent("/groceries?view=list")}`,
  );
  assert.equal(unlockSearch("/", "?view=week"), `?next=${encodeURIComponent("/?view=week")}`);
  assert.equal(passcodeMatches("hunter2", "hunter2"), true);
  assert.equal(passcodeMatches("hunter", "hunter2"), false);
  assert.equal(passcodeMatches("", "hunter2"), false);
});

test("D4: private and loopback hosts are refused", () => {
  for (const h of [
    "127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254", "0.0.0.0",
    "100.64.0.1", "[::1]", "::1", "localhost", "foo.localhost", "[fe80::1]", "[fd00::1]",
    "[::ffff:127.0.0.1]", "printer.local",
  ]) {
    assert.equal(isPrivateHost(h), true, h);
  }
  for (const h of ["93.184.216.34", "example.com", "172.32.0.1", "[2606:4700::1111]"]) {
    assert.equal(isPrivateHost(h), false, h);
  }
});

test("D4: importing from a loopback or metadata address throws before any request", async () => {
  for (const url of [
    "http://127.0.0.1:9/x",
    "http://localhost:9/x",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]:9/",
    "http://2130706433/",
  ]) {
    await assert.rejects(importRecipeFromUrl(url), /public|private|can't|only/i, url);
  }
});

test("D4: a response bigger than the cap is refused", async () => {
  const big = new Response("x".repeat(5000));
  await assert.rejects(readCapped(big, 1000), /too large|too big/i);
  assert.equal(await readCapped(new Response("hello"), 1000), "hello");
});

test("D5: plain-string instructions split on newlines", () => {
  const r = recipe({ recipeInstructions: "Step one.\nStep two." });
  assert.deepEqual(r.stepLines, ["Step one.", "Step two."]);
});

test("D6: thousands separators in nutrition values", () => {
  const r = recipe({
    nutrition: { calories: "1,250 calories", sodiumContent: "1,200 mg", proteinContent: "24 g" },
    recipeYield: "1",
  });
  assert.equal(r.nutrition?.calories, 1250);
  assert.equal(r.nutrition?.sodiumMg, 1200);
  assert.equal(r.nutrition?.proteinG, 24);
});

test("D7: a zero or seconds-only cookTime does not borrow totalTime", () => {
  const r = recipe({ prepTime: "PT10M", cookTime: "PT0S", totalTime: "P1DT2H" });
  assert.equal(r.cookMinutes, null);
  assert.equal(recipe({ cookTime: "PT45S", totalTime: "PT40M" }).cookMinutes, 1);
});

test("D7: with no cookTime, cook is total minus prep", () => {
  const r = recipe({ prepTime: "PT10M", totalTime: "PT40M" });
  assert.equal(r.prepMinutes, 10);
  assert.equal(r.cookMinutes, 30);
  assert.equal(recipe({ totalTime: "PT20M" }).cookMinutes, 20);
});

test("D8: HTML entities decode once", () => {
  const r = recipe({ name: "B &amp; C &lt;3 &frac12; cup &amp;quot;x", recipeIngredient: ["1 cup x &lt;b&gt;"] });
  assert.equal(r.title, "B & C <3 \u00bd cup &quot;x");
  assert.deepEqual(r.ingredientLines, ["1 cup x <b>"]);
});

test("D9: upload type comes from the bytes, not the client", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
  const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
  const heic = new TextEncoder().encode("\0\0\0\x18ftypheic\0\0\0\0");
  const html = new TextEncoder().encode("<html><script>alert(1)</script>");
  assert.equal(sniffImageType(png), "image/png");
  assert.equal(sniffImageType(jpg), "image/jpeg");
  assert.equal(sniffImageType(webp), "image/webp");
  assert.equal(sniffImageType(heic), "image/heic");
  assert.equal(sniffImageType(html), null);
});

test("D9: too many or too big a batch is refused", () => {
  const f = (n: number, size = 1000) =>
    Array.from({ length: n }, (_, i) => ({ name: `p${i}.jpg`, type: "image/jpeg", size }));
  assert.equal(checkPhotoBatch(f(3), 0), null);
  assert.equal(checkPhotoBatch(f(11), 0)?.status, 413);
  assert.equal(checkPhotoBatch(f(5, 9 * 1024 * 1024), 0)?.status, 413);
  assert.equal(checkPhotoBatch(f(5), 48)?.status, 413);
});

test("D19: % and _ in a search are literal", () => {
  assert.equal(escapeLike("100%"), "100\\%");
  assert.equal(escapeLike("a_b"), "a\\_b");
  assert.equal(escapeLike("a\\b"), "a\\\\b");
  assert.equal(escapeLike("plain"), "plain");
});

test("D17: a failed cover upload is reported and keeps the editor open", async () => {
  const file = new File([new Uint8Array(4)], "p.jpg", { type: "image/jpeg" });
  const bad = (async () => Response.json({ error: "Storage is full." }, { status: 502 })) as typeof fetch;
  const down = (async () => { throw new Error("offline"); }) as typeof fetch;
  const ok = (async () => Response.json({ photos: [] })) as typeof fetch;
  assert.equal(await uploadCoverPhoto(1, file, bad), "Storage is full.");
  assert.match((await uploadCoverPhoto(1, file, down)) ?? "", /photo didn't upload/);
  assert.equal(await uploadCoverPhoto(1, file, ok), null);
  assert.equal(leaveAfterSave("Storage is full."), false);
  assert.equal(leaveAfterSave(null), true);
});

test("D18: a second submit while the first is in flight is ignored", async () => {
  const run = singleFlight();
  let calls = 0;
  const slow = async () => { calls++; await new Promise((r) => setTimeout(r, 10)); };
  await Promise.all([run(slow), run(slow)]); // Enter, then the blur it causes
  assert.equal(calls, 1);
  await run(slow); // and it works again afterwards
  assert.equal(calls, 2);
});

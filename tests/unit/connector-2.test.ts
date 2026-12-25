/** Claude connector, second pass: the gaps the separate grader found (2026-12-24). No database. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cautiousToday, easternToday, replaceProblem, type WeekNow } from "@/lib/mcp/guard";
import { handleMessage, handleBatch } from "@/lib/mcp/server";

const meal = (date: string, status = "queued") => ({ date, status, rating: null });
const week = (over: Partial<WeekNow> = {}): WeekNow => ({ weekOf: "2026-12-28", meals: [meal("2026-12-28"), meal("2027-01-03")], ...over });

test("a week has begun as soon as it's Monday in the East, not at 7am", () => {
  const early = new Date("2026-12-28T06:30Z"); // Monday 1:30am Eastern
  assert.equal(easternToday(early), "2026-12-28");
  assert.equal(easternToday(new Date("2026-12-28T04:30Z")), "2026-12-27", "still Sunday night");
  assert.equal(easternToday(new Date("2026-07-06T04:30Z")), "2026-07-06", "summer time too");
  assert.ok(replaceProblem(week(), "2026-12-28", cautiousToday(early), easternToday(early)));
  assert.ok(replaceProblem(week(), "2027-01-04", cautiousToday(early), easternToday(early)));
});

test("a week already shopped for isn't replaced without asking", () => {
  assert.match(replaceProblem(week({ shopped: true }), "2026-12-28", "2026-12-26") ?? "", /ticked/);
  assert.equal(replaceProblem(week(), "2026-12-28", "2026-12-26"), null, "not shopped: revising is fine");
  assert.equal(replaceProblem(week({ shopped: true }), "2027-01-04", "2027-01-04"), null, "over: ticks don't matter");
});

test("a later plan doesn't quietly hide a week that's still to come", () => {
  assert.ok(replaceProblem(week(), "2027-01-04", "2026-12-26"));
});

test("odd requests get an answer, and a batch runs in order", async () => {
  const odd = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: { toString: 1 } } });
  assert.ok(odd && "error" in odd && odd.error.code === -32602);
  const empty = await handleBatch([]);
  assert.equal((empty as { error?: { code: number } }).error?.code, -32600);
  const both = await handleBatch([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/x" }, { jsonrpc: "2.0", id: 2, method: "ping" }]);
  assert.deepEqual((both as { id: number }[]).map((r) => r.id), [1, 2]);
});

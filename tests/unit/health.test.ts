import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { NO_LINK, activityOf, applyHealth, reviveLink, workoutMinutes, type HealthData } from "../../src/lib/plan/health";

const HOUR = 3_600_000;
const data = (d: Partial<HealthData> = {}): HealthData => ({ days: 28, exerciseMinutes: 0, steps: 0, workouts: [], ...d });

test("the same workout saved by two apps counts once", () => {
  assert.equal(workoutMinutes([[HOUR, 2 * HOUR], [0, HOUR], [0.5 * HOUR, HOUR]]), 120);
  assert.equal(workoutMinutes([[0, 3 * HOUR], [HOUR, 2 * HOUR]]), 180);
});

test("activity comes from the average week", () => {
  const weekly = (m: number) => activityOf(data({ exerciseMinutes: m * 4, steps: 1000 }));
  assert.deepEqual([0, 89, 90, 209, 210, 419, 420].map(weekly), ["Light", "Light", "Moderate", "Moderate", "Active", "Active", "Intense"]);
  assert.equal(activityOf(data({ steps: 8000 * 28 })), "Moderate");
  assert.equal(activityOf(data({ workouts: Array.from({ length: 16 }, (_, i): [number, number] => [i * 24 * HOUR, i * 24 * HOUR + HOUR]) })), "Active");
  assert.equal(activityOf(data()), null);
});

test("fills in weight and activity, then leaves her own edits until Health has something newer", () => {
  const first = applyHealth(data({ weightLb: 138.249, weightAt: 1000, exerciseMinutes: 400 }), NO_LINK);
  assert.deepEqual(first.patch, { weight: "138.2", activity: "Moderate" });
  const again = applyHealth(data({ weightLb: 138.249, weightAt: 1000, exerciseMinutes: 400 }), first.link);
  assert.deepEqual(again.patch, {});
  assert.equal(again.found, true);
  assert.deepEqual(applyHealth(data({ weightLb: 137, weightAt: 2000, exerciseMinutes: 400 }), first.link).patch, { weight: "137" });
});

test("nothing in Health changes nothing", () => {
  const r = applyHealth(data(), NO_LINK);
  assert.deepEqual(r.patch, {});
  assert.equal(r.found, false);
  assert.deepEqual(reviveLink("{oops"), NO_LINK);
  assert.deepEqual(reviveLink(null), NO_LINK);
});

test("bridge: a read posts to the app and resolves with its answer", async () => {
  const sent: { type: string; id: number }[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a fake browser window
  const window: Record<string, any> = { webkit: { messageHandlers: { myTable: { postMessage: (m: { type: string; id: number }) => sent.push(m) } } } };
  vm.runInContext(readFileSync("ios/MyTable/bridge.js", "utf8"), vm.createContext({ window, navigator: {}, setTimeout }));
  const [a, b] = [window.__myTableNative.readHealth(), window.__myTableNative.readHealth()];
  assert.deepEqual(sent.map((m) => m.type), ["health.read", "health.read"]);
  window.__myTableNative.receive({ type: "health.result", id: sent[1].id, error: "locked" });
  window.__myTableNative.receive({ type: "health.result", id: sent[0].id, data: { steps: 5 } });
  assert.equal((await a).data.steps, 5);
  assert.equal((await b).error, "locked");
});

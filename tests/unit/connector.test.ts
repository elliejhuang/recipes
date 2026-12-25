/** Claude connector: who gets in, and when saving a plan has to ask first. No database. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { connectorAllowed } from "@/lib/mcp/auth";
import { replaceProblem, type WeekNow } from "@/lib/mcp/guard";
import { proxy } from "@/proxy";

const KEY = "k".repeat(32);
const ask = (query = "", headers: Record<string, string> = {}) => new Request(`https://x.test/api/mcp${query}`, { method: "POST", headers });

test("only the right key gets in, by address or header", () => {
  assert.equal(connectorAllowed(ask(`?token=${KEY}`), KEY), true);
  assert.equal(connectorAllowed(ask("", { authorization: `Bearer ${KEY}` }), KEY), true);
  assert.equal(connectorAllowed(ask(), KEY), false);
  assert.equal(connectorAllowed(ask("?token=nope"), KEY), false);
  assert.equal(connectorAllowed(ask(`?token=${KEY}`, { authorization: "Bearer nope" }), KEY), false);
});

test("with no key set, or a short one, nobody gets in", () => {
  assert.equal(connectorAllowed(ask(), undefined), false);
  assert.equal(connectorAllowed(ask("?token="), ""), false);
  assert.equal(connectorAllowed(ask("?token=short"), "short"), false);
});

test("the passcode still covers everything but the connector's own address", () => {
  const before = process.env.APP_PASSCODE;
  process.env.APP_PASSCODE = "p";
  try {
    const status = (path: string) => proxy(new NextRequest(`https://x.test${path}`))?.status;
    assert.equal(status("/api/mcp"), undefined);
    assert.equal(status("/.well-known/oauth-protected-resource"), undefined);
    for (const p of ["/", "/api/mcp/x", "/api/mcpx", "/api/photos", "/groceries", "/plan/import"]) assert.equal(status(p), 307, p);
  } finally {
    if (before === undefined) delete process.env.APP_PASSCODE;
    else process.env.APP_PASSCODE = before;
  }
});

const week = (over: Partial<WeekNow> = {}): WeekNow => ({
  weekOf: "2026-12-21",
  meals: [
    { date: "2026-12-22", status: "queued", rating: null },
    { date: "2026-12-27", status: "queued", rating: null },
    { date: "2026-12-27", status: "alternate", rating: null },
  ],
  ...over,
});
const done = { date: "2026-12-22", status: "done", rating: null };

test("saving is fine when nothing would be lost", () => {
  assert.equal(replaceProblem(null, "2026-12-28", "2026-12-24"), null, "no week yet");
  assert.equal(replaceProblem(week(), "2026-12-21", "2026-12-19"), null, "revising a week that hasn't begun");
  assert.equal(replaceProblem(week({ meals: [done] }), "2026-12-28", "2026-12-27"), null, "every meal dealt with");
  assert.equal(replaceProblem(week(), "2026-12-28", "2026-12-28"), null, "the old week is over, unmarked meals and all");
});

test("saving asks first when it would wipe or hide something", () => {
  assert.match(replaceProblem(week({ meals: [done] }), "2026-12-21", "2026-12-28") ?? "", /marked/, "same week, already marked");
  for (const status of ["skipped", "swapped"]) assert.ok(replaceProblem(week({ meals: [{ ...done, status }] }), "2026-12-21", "2026-12-28"), status);
  assert.ok(replaceProblem(week({ meals: [{ ...done, status: "queued", rating: 4 }] }), "2026-12-21", "2026-12-28"), "rated only");
  assert.match(replaceProblem(week(), "2026-12-28", "2026-12-24") ?? "", /1 meal /, "the week is under way");
  assert.ok(replaceProblem(week({ meals: [done, week().meals[1]] }), "2026-12-28", "2026-12-20"), "marked early, meals still to come");
  assert.ok(replaceProblem(week(), "2026-12-14", "2026-12-28"), "an older week would cover the newer one");
});

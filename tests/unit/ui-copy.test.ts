// U7: one energy unit everywhere — "kcal" after a number, never "cal".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function tsx(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return tsx(p);
    return p.endsWith(".tsx") ? [p] : [];
  });
}

test("U7 numbers are labelled kcal, never bare cal", () => {
  const bad: string[] = [];
  for (const file of [...tsx("src/components"), ...tsx("src/app")]) {
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (/\}\s*cal\b/.test(line)) bad.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});

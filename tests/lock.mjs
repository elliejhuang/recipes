#!/usr/bin/env node
// Locked tests: once the grader accepts a test, its hash goes in tests/LOCK.json.
//   node tests/lock.mjs check          fail if any locked file changed or vanished
//   node tests/lock.mjs add <files...> (grader only) record current hashes
import fs from "node:fs";
import crypto from "node:crypto";
const LOCK = new URL("./LOCK.json", import.meta.url);
const lock = fs.existsSync(LOCK) ? JSON.parse(fs.readFileSync(LOCK, "utf8")) : {};
const hash = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const [cmd, ...files] = process.argv.slice(2);
if (cmd === "add") {
  for (const f of files) lock[f] = hash(f);
  fs.writeFileSync(LOCK, JSON.stringify(Object.fromEntries(Object.entries(lock).sort()), null, 2) + "\n");
  console.log(`locked ${files.length} file(s); ${Object.keys(lock).length} total`);
} else {
  const bad = Object.entries(lock).filter(([f, h]) => !fs.existsSync(f) || hash(f) !== h).map(([f]) => f);
  if (bad.length) { console.error("Locked tests changed:\n  " + bad.join("\n  ")); process.exit(1); }
  console.log(`lock ok: ${Object.keys(lock).length} locked test file(s) unchanged`);
}

import { execSync } from "node:child_process";
export default function globalSetup() {
  // SKIP_SEED=1 for specs that only use fixture pages (no database).
  if (process.env.SKIP_SEED === "1") return;
  execSync("bash tests/sandbox/up.sh", { stdio: "ignore" });
}

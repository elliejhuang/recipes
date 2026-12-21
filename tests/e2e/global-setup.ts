import { execSync } from "node:child_process";
export default function globalSetup() {
  execSync("bash tests/sandbox/up.sh", { stdio: "ignore" });
}

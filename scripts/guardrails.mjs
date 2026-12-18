/** CLI runner for deterministic repository guardrails (`npm run guardrails`). */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatGuardrailsReport, runAllGuardrails } from "./guardrails-checks.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

try {
  const result = runAllGuardrails(ROOT_DIR);
  console.log(formatGuardrailsReport(result));
  process.exitCode = result.ok ? 0 : 1;
} catch (err) {
  console.error("[guardrails] Unexpected error:", err);
  process.exitCode = 1;
}

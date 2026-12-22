/** CLI & API verifying `TASK_PLAN.md` frozen Acceptance Cases coverage (`npm run ac:check`). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkFrozenAcceptance, parseTaskPlanAcIds } from "./guardrails-frozen.mjs";

/**
 * Checks both frozen-AC integrity and that every `AC-n` in `TASK_PLAN.md` was frozen in `test(ac):`.
 * @param {string} rootDir
 * @param {{ baseRef?: string, planPath?: string }} [options]
 */
export function runAcCheck(rootDir, options = {}) {
  const frozen = checkFrozenAcceptance(rootDir, options);
  if (!frozen.ok) {
    return {
      ok: false,
      skipped: frozen.skipped,
      missingFromFrozen: /** @type {string[]} */ ([]),
      violations: [...frozen.violations],
      status: "frozen-violation"
    };
  }
  const planFile = path.resolve(rootDir, options.planPath || ".agents/handoff/TASK_PLAN.md");
  if (!fs.existsSync(planFile)) {
    return {
      ok: true,
      skipped: frozen.skipped,
      missingFromFrozen: /** @type {string[]} */ ([]),
      violations: /** @type {string[]} */ ([]),
      status: "no plan table"
    };
  }
  const planIds = parseTaskPlanAcIds(fs.readFileSync(planFile, "utf8"));
  if (planIds.length === 0) {
    return {
      ok: true,
      skipped: frozen.skipped,
      missingFromFrozen: /** @type {string[]} */ ([]),
      violations: /** @type {string[]} */ ([]),
      status: "no plan table"
    };
  }
  const frozenSet = new Set(frozen.frozenIds);
  const missingFromFrozen = planIds.filter((id) => !frozenSet.has(id));
  if (missingFromFrozen.length > 0) {
    return {
      ok: false,
      skipped: frozen.skipped,
      missingFromFrozen,
      violations: [`Unfrozen Acceptance Cases from TASK_PLAN.md: ${missingFromFrozen.join(", ")}`],
      status: "missing-freeze"
    };
  }
  return {
    ok: true,
    skipped: false,
    missingFromFrozen: /** @type {string[]} */ ([]),
    violations: /** @type {string[]} */ ([]),
    status: `ok (${planIds.length} frozen)`
  };
}

/** @param {string} p */
const normPath = (p) =>
  process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p);

if (process.argv[1] && normPath(process.argv[1]) === normPath(fileURLToPath(import.meta.url))) {
  const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const res = runAcCheck(ROOT_DIR);
  if (res.ok) {
    console.log(`[ac:check] PASS (${res.status})`);
  } else {
    console.error(`[ac:check] FAIL (${res.status})`);
    for (const v of res.violations) console.error(`  - ${v}`);
    process.exitCode = 1;
  }
}

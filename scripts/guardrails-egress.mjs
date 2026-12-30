/** Detector 5: Static AST guard blocking network calls and non-allowlisted URLs in `src/`. */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { toRel, walkFiles } from "./guardrails-ast.mjs";

/** @typedef {{ protocol: string, host: string, pathPrefix?: string, exactPath?: string }} EgressRule */

const [SK, ES2022, JS] = [ts.SyntaxKind, ts.ScriptTarget.ES2022, ts.ScriptKind.JS];
const NETWORK_CALLS = new Set(["fetch", "sendBeacon"]);
const NETWORK_CTORS = new Set(["XMLHttpRequest", "WebSocket", "EventSource"]);
const URL_TEXT_RE = /https?:\/\/[^\s"'`<>]+/gi;
const URL_TEMPLATE_RE = /https?:\/\/[^\s"'`<>]*/gi;
const BARE_SCHEME_RE = /^https?:\/\/$/i;

/** @type {readonly EgressRule[]} */
export const EGRESS_ALLOWLIST = Object.freeze([
  {
    protocol: "https:",
    host: "cdn.jsdelivr.net",
    pathPrefix: "/npm/@mediapipe/tasks-vision@0.10.14/"
  },
  {
    protocol: "https:",
    host: "storage.googleapis.com",
    pathPrefix: "/mediapipe-models/"
  },
  {
    protocol: "https:",
    host: "github.com",
    exactPath: "/darkmiso2-png/Posematch/issues/new"
  },
  {
    protocol: "https:",
    host: "t.me",
    exactPath: "/kaskadiad"
  },
  {
    protocol: "https:",
    host: "darkmiso2-png.github.io",
    exactPath: "/Posematch/"
  },
  { protocol: "https:", host: "pozy.app", exactPath: "/" },
  { protocol: "https:", host: "pozy.local", exactPath: "/" },
  { protocol: "http:", host: "www.w3.org", exactPath: "/2000/svg" }
]);

/** @param {ts.SourceFile} sf @param {ts.Node} node */
const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

/** @param {ts.Expression} expr */
function readTargetName(expr) {
  let e = expr;
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  if (ts.isElementAccessExpression(e)) {
    const arg = e.argumentExpression;
    if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return arg.text;
  }
  return null;
}

/** @param {URL} urlObj @returns {EgressRule | null} */
function matchAllowlist(urlObj) {
  if (urlObj.username !== "" || urlObj.password !== "") return null;
  for (const rule of EGRESS_ALLOWLIST) {
    if (urlObj.protocol !== rule.protocol || urlObj.host !== rule.host) continue;
    if (rule.exactPath !== undefined) {
      if (urlObj.pathname === rule.exactPath) return rule;
    } else if (rule.pathPrefix !== undefined && urlObj.pathname.startsWith(rule.pathPrefix)) {
      return rule;
    }
  }
  return null;
}

/**
 * Validates one extracted URL candidate against `EGRESS_ALLOWLIST`.
 * @param {string} raw
 * @param {boolean} abutsExpr
 * @param {ts.SourceFile} sf
 * @param {ts.Node} node
 * @param {string} rel
 * @param {string[]} violations
 */
function checkUrlCandidate(raw, abutsExpr, sf, node, rel, violations) {
  /** @type {URL} */
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    violations.push(`${rel}:${lineOf(sf, node)} external URL ${raw}`);
    return;
  }
  const rule = matchAllowlist(parsed);
  if (!rule) {
    violations.push(`${rel}:${lineOf(sf, node)} external URL ${raw}`);
    return;
  }
  if (abutsExpr && rule.exactPath !== undefined && !raw.includes("?") && !raw.includes("#")) {
    violations.push(`${rel}:${lineOf(sf, node)} external URL ${raw}`);
  }
}

/**
 * Verifies `src/` contains no network call APIs and no external URLs outside `EGRESS_ALLOWLIST`.
 * @param {string} root
 */
export function checkNetworkEgress(root) {
  const files = walkFiles(path.join(root, "src"), ".js").sort();
  /** @type {string[]} */
  const violations = [];
  for (const file of files) {
    const rel = toRel(root, file);
    const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ES2022, true, JS);
    /** @param {ts.Node} node */
    const visit = (node) => {
      if (node.kind >= SK.FirstJSDocNode && node.kind <= SK.LastJSDocNode) return;
      if (ts.isCallExpression(node)) {
        const name = readTargetName(node.expression);
        if (name && NETWORK_CALLS.has(name)) {
          violations.push(`${rel}:${lineOf(sf, node)} network call ${name}()`);
        }
      } else if (ts.isNewExpression(node)) {
        const name = readTargetName(node.expression);
        if (name && NETWORK_CTORS.has(name)) {
          violations.push(`${rel}:${lineOf(sf, node)} network constructor new ${name}()`);
        }
      } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) {
        URL_TEMPLATE_RE.lastIndex = 0;
        for (const m of node.text.matchAll(URL_TEMPLATE_RE)) {
          const raw = m[0];
          const abutsExpr = (m.index ?? 0) + raw.length === node.text.length;
          if (!abutsExpr && BARE_SCHEME_RE.test(raw)) continue;
          checkUrlCandidate(raw, abutsExpr, sf, node, rel, violations);
        }
      } else if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateTail(node)
      ) {
        URL_TEXT_RE.lastIndex = 0;
        for (const m of node.text.matchAll(URL_TEXT_RE)) {
          checkUrlCandidate(m[0], false, sf, node, rel, violations);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { ok: violations.length === 0, checkedFiles: files.length, violations };
}

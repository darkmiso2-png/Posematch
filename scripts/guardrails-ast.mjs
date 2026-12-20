/** AST-based guardrail checks using bundled TypeScript compiler API (0 extra deps). */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/** @typedef {{ name?: ts.Node, parameters?: ts.NodeArray<ts.ParameterDeclaration>, statements?: ts.NodeArray<ts.Statement>, initializer?: ts.Node }} ScopeNode */
const [SK, ES2022, JS] = [ts.SyntaxKind, ts.ScriptTarget.ES2022, ts.ScriptKind.JS];
/** @param {string} csv */
const kindSet = (csv) =>
  new Set(csv.split(",").map((k) => SK[/** @type {keyof typeof ts.SyntaxKind} */ (k)]));
const wordSet = (/** @type {string} */ csv) => new Set(csv.split(","));
const FORBIDDEN_GLOBALS = wordSet(
  "window,document,navigator,localStorage,sessionStorage,indexedDB,HTMLElement,Element,Node,OffscreenCanvas,HTMLCanvasElement,Image,AudioContext,webkitAudioContext,speechSynthesis,SpeechSynthesisUtterance,requestAnimationFrame,cancelAnimationFrame,fetch,location,history,CustomEvent,MutationObserver,ResizeObserver,PerformanceObserver,alert"
);
const URL_BAD = wordSet("createObjectURL,revokeObjectURL");
const [TEST_ROOTS, TEST_MODS] = [wordSet("describe,it,test"), wordSet("only,skip")];
const SCOPE_KINDS = kindSet(
  "SourceFile,Block,FunctionDeclaration,FunctionExpression,ArrowFunction,MethodDeclaration,Constructor,GetAccessor,SetAccessor,CatchClause,ForStatement,ForOfStatement,ForInStatement,CaseClause,DefaultClause"
);
const NAMED_IGNORES = kindSet(
  "PropertyAccessExpression,PropertyAssignment,MethodDeclaration,GetAccessor,SetAccessor,PropertyDeclaration,VariableDeclaration,Parameter,FunctionDeclaration,FunctionExpression,ClassDeclaration,ClassExpression,ImportClause,NamespaceImport"
);
const LABEL_KINDS = kindSet("LabeledStatement,BreakStatement,ContinueStatement");
const CHAIN_KINDS = kindSet(
  "ParenthesizedExpression,PropertyAccessExpression,ElementAccessExpression,CallExpression"
);
/** Recursively lists files in `dir` optionally filtered by suffix. @param {string} dir @param {string} [ext] @param {string[]} [out] @returns {string[]} */
export function walkFiles(dir, ext = "", out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, ext, out);
    else if (!ext || e.name.endsWith(ext)) out.push(p);
  }
  return out;
}
/** @param {string} r @param {string} f */
export const toRel = (r, f) => path.relative(r, f).replace(/\\/g, "/");
const lineOf = (/** @type {ts.SourceFile} */ sf, /** @type {ts.Node} */ n) =>
  sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
const parseJs = (/** @type {string} */ f) =>
  ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ES2022, true, JS);
const readStr = (/** @type {ts.Expression} */ e) =>
  ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) ? e.text : null;
/** @param {ts.Node} n */
function readMember(n) {
  if (ts.isPropertyAccessExpression(n)) return n.name.text;
  return ts.isElementAccessExpression(n) ? readStr(n.argumentExpression) : null;
}
const memberOn = (/** @type {ts.Node | undefined} */ p, /** @type {ts.Node} */ ex) =>
  p && /** @type {{ expression?: ts.Node }} */ (p).expression === ex ? readMember(p) : null;
/** @param {string} file @param {string} name @param {boolean} [allowSpread] */
function parsePrecacheFile(file, name, allowSpread = false) {
  const sf = parseJs(file);
  /** @type {Map<string, [string, string]>} */
  const imps = new Map();
  /** @type {[string, string] | null} */
  let hop = null;
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const nb = st.importClause?.namedBindings;
      const sp = st.moduleSpecifier.text;
      if (nb && ts.isNamedImports(nb))
        for (const e of nb.elements)
          imps.set(e.name.text, [sp, e.propertyName?.text || e.name.text]);
    }
  }
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
      const d = st.declarationList.declarations.find(
        (x) => ts.isIdentifier(x.name) && x.name.text === name && x.initializer
      );
      if (!d?.initializer) continue;
      let cur = d.initializer;
      while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur)) cur = cur.expression;
      if (ts.isCallExpression(cur) && readMember(cur.expression) === "freeze")
        cur = cur.arguments[0];
      if (!cur || !ts.isArrayLiteralExpression(cur))
        return { found: true, urls: [], errors: [`${name} not array`], hop };
      /** @type {[string[], string[]]} */
      const [urls, errors] = [[], []];
      cur.elements.forEach((el) => {
        if (ts.isSpreadElement(el)) {
          if (!allowSpread || !ts.isIdentifier(el.expression)) {
            errors.push(`Non-literal spread in ${name} at line ${lineOf(sf, el)}`);
            return;
          }
          const imp = imps.get(el.expression.text);
          if (!imp || !imp[0].startsWith(".")) {
            errors.push(
              `Unresolved spread ${el.expression.text} in ${name} at line ${lineOf(sf, el)}`
            );
            return;
          }
          const target = path.resolve(path.dirname(file), imp[0]);
          if (!fs.existsSync(target)) {
            errors.push(`Spread module not found: ${imp[0]} at line ${lineOf(sf, el)}`);
            return;
          }
          const sub = parsePrecacheFile(target, imp[1], false);
          if (!sub.found) {
            errors.push(`${imp[1]} not in ${imp[0]} at line ${lineOf(sf, el)}`);
            return;
          }
          urls.push(...sub.urls);
          errors.push(...sub.errors);
          return;
        }
        const v = readStr(el);
        if (v === null) errors.push(`Non-literal in ${name} at line ${lineOf(sf, el)}`);
        else urls.push(v);
      });
      return { found: true, urls, errors, hop: null };
    }
    const ec = ts.isExportDeclaration(st) ? st.exportClause : null;
    if (ec && ts.isNamedExports(ec)) {
      const el = ec.elements.find((e) => e.name.text === name);
      if (el) {
        const loc = el.propertyName?.text || el.name.text;
        const m = /** @type {ts.ExportDeclaration} */ (st).moduleSpecifier;
        hop = m && ts.isStringLiteral(m) ? [m.text, loc] : imps.get(loc) || null;
      }
    }
  }
  return { found: false, urls: [], errors: [], hop };
}
/** Extracts `PRECACHE_URLS` via AST from `src/core/pwaLogic.js` (1-hop re-export). @param {string} root */
export function extractPrecacheUrlsAst(root) {
  const entry = path.join(root, "src", "core", "pwaLogic.js");
  /** @param {string[]} urls @param {string} f @param {string[]} errors */
  const res = (urls, f, errors) => ({ urls, sourceFile: toRel(root, f), errors });
  if (!fs.existsSync(entry)) return res([], entry, ["Missing src/core/pwaLogic.js"]);
  const first = parsePrecacheFile(entry, "PRECACHE_URLS", true);
  if (first.found) return res(first.urls, entry, first.errors);
  if (!first.hop?.[0].startsWith("."))
    return res([], entry, ["PRECACHE_URLS export not found in src/core/pwaLogic.js"]);
  const hp = path.resolve(path.dirname(entry), first.hop[0]);
  if (!fs.existsSync(hp)) return res([], hp, [`Re-exported module not found: ${first.hop[0]}`]);
  const h = parsePrecacheFile(hp, first.hop[1], true);
  if (h.found) return res(h.urls, hp, h.errors);
  return res([], hp, [`${first.hop[1]} not in ${toRel(root, hp)}`]);
}

/** @param {ts.BindingName | undefined} node @param {Set<string>} scope */
function collectBindings(node, scope) {
  if (!node) return;
  if (ts.isIdentifier(node)) scope.add(node.text);
  else if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node))
    node.elements.forEach((el) => ts.isBindingElement(el) && collectBindings(el.name, scope));
}
/** @param {ts.Identifier} node */
function isIgnoredIdent(node) {
  const p = node.parent;
  if (!p) return false;
  if (NAMED_IGNORES.has(p.kind) && /** @type {{ name?: ts.Node }} */ (p).name === node) return true;
  if (ts.isBindingElement(p) && (p.name === node || p.propertyName === node)) return true;
  if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return true;
  return LABEL_KINDS.has(p.kind) && /** @type {{ label?: ts.Node }} */ (p).label === node;
}
/** @param {ts.Node} node @param {Set<string>} parentScope @returns {Set<string>} */
function enterScope(node, parentScope) {
  if (!SCOPE_KINDS.has(node.kind)) return parentScope;
  const [s, n] = [new Set(parentScope), /** @type {ScopeNode} */ (node)];
  /** @param {ts.VariableDeclarationList} dl */
  const addDecls = (dl) => dl.declarations.forEach((d) => collectBindings(d.name, s));
  if (n.name && ts.isIdentifier(n.name)) s.add(n.name.text);
  for (const p of n.parameters || []) collectBindings(p.name, s);
  if (ts.isCatchClause(node)) collectBindings(node.variableDeclaration?.name, s);
  if (n.initializer && ts.isVariableDeclarationList(n.initializer)) addDecls(n.initializer);
  for (const st of n.statements || []) {
    if (ts.isVariableStatement(st)) addDecls(st.declarationList);
    else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name)
      s.add(st.name.text);
    else if (ts.isImportDeclaration(st) && st.importClause) {
      if (st.importClause.name) s.add(st.importClause.name.text);
      const nb = st.importClause.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) s.add(nb.name.text);
      else if (nb && ts.isNamedImports(nb)) nb.elements.forEach((e) => s.add(e.name.text));
    }
  }
  return s;
}
/** @param {ts.Identifier} node @param {ts.SourceFile} sf @param {string} rel @param {string[]} out */
function checkUnboundIdent(node, sf, rel, out) {
  const [name, p] = [node.text, node.parent];
  const fail = (/** @type {ts.Node} */ at, /** @type {string} */ g) =>
    out.push(`${rel}:${lineOf(sf, at)} forbidden global "${g}"`);
  if (FORBIDDEN_GLOBALS.has(name)) return fail(node, name);
  const m = memberOn(p, node);
  if (name === "URL" && m && URL_BAD.has(m)) return fail(/** @type {ts.Node} */ (p), `URL.${m}`);
  if (name !== "globalThis" || !p) return;
  if (m && FORBIDDEN_GLOBALS.has(m)) return fail(p, `globalThis.${m}`);
  const um = m === "URL" ? memberOn(p.parent, p) : null;
  if (um && URL_BAD.has(um)) return fail(/** @type {ts.Node} */ (p.parent), `globalThis.URL.${um}`);
  if (ts.isVariableDeclaration(p) && p.initializer === node && ts.isObjectBindingPattern(p.name))
    for (const el of p.name.elements) {
      const k = el.propertyName || el.name;
      if (ts.isIdentifier(k) && FORBIDDEN_GLOBALS.has(k.text)) fail(el, `globalThis.${k.text}`);
    }
}

/** Verifies `src/core/` has zero forbidden imports and zero browser/DOM/storage globals. @param {string} root */
export function checkCorePurity(root) {
  const coreFiles = walkFiles(path.join(root, "src", "core"), ".js").sort();
  /** @type {string[]} */
  const violations = [];
  for (const file of coreFiles) {
    const [rel, sf] = [toRel(root, file), parseJs(file)];
    /** @param {string | null} spec @param {ts.Node} at @param {string} kind */
    const checkSpec = (spec, at, kind) => {
      const r = spec?.startsWith(".") ? toRel(root, path.resolve(path.dirname(file), spec)) : "";
      if (!spec || !spec.startsWith(".") || !r.startsWith("src/core/"))
        violations.push(`${rel}:${lineOf(sf, at)} forbidden ${kind} "${spec || "<dynamic>"}"`);
    };
    /** @param {ts.Node} node @param {Set<string>} scope */
    const walk = (node, scope) => {
      if (node.kind >= SK.FirstJSDocNode && node.kind <= SK.LastJSDocNode) return;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        if (ts.isStringLiteral(node.moduleSpecifier))
          checkSpec(node.moduleSpecifier.text, node, "import");
      } else if (ts.isCallExpression(node) && node.expression.kind === SK.ImportKeyword)
        checkSpec(node.arguments[0] ? readStr(node.arguments[0]) : null, node, "dynamic import");
      const next = enterScope(node, scope);
      if (ts.isIdentifier(node) && !isIgnoredIdent(node) && !next.has(node.text))
        checkUnboundIdent(node, sf, rel, violations);
      ts.forEachChild(node, (c) => walk(c, next));
    };
    walk(sf, new Set());
  }
  return { ok: violations.length === 0, checkedFiles: coreFiles.length, violations };
}

/** Finds direct and chained `.only`/`.skip` modifiers in `tests/` and `e2e/`. @param {string} root */
export function checkTestOnlySkipAst(root) {
  const dirs = ["tests", "e2e"].flatMap((d) => walkFiles(path.join(root, d), ".js")).sort();
  /** @type {string[]} */
  const violations = [];
  for (const file of dirs) {
    const [rel, sf] = [toRel(root, file), parseJs(file)];
    /** @param {ts.Node} node */
    const visit = (node) => {
      if (TEST_MODS.has(readMember(node) || "")) {
        let cur = /** @type {ts.PropertyAccessExpression} */ (node).expression;
        while (cur && (CHAIN_KINDS.has(cur.kind) || ts.isTaggedTemplateExpression(cur)))
          cur = ts.isTaggedTemplateExpression(cur)
            ? cur.tag
            : /** @type {ts.CallExpression} */ (cur).expression;
        if (ts.isIdentifier(cur) && TEST_ROOTS.has(cur.text))
          violations.push(`${rel}:${lineOf(sf, node)} forbidden modifier "${node.getText(sf)}"`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { ok: violations.length === 0, checkedFiles: dirs.length, violations };
}

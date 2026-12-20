/** Pure CLI parsing, DOM-telemetry analyzers, and Markdown packet builder for Visual QA. */
import { classifyColdSheetMounts } from "./visual-qa-dynamics.mjs";

export const VALID_SCREENS = /** @type {const} */ ([
  "poses",
  "ideas",
  "settings",
  "gallery",
  "calibration",
  "camera"
]);

/** @typedef {(typeof VALID_SCREENS)[number]} ScreenName */
/** @typedef {{ screen: ScreenName | "all", screens: ScreenName[], burst: boolean, strict: boolean }} VisualQaCliOptions */
/** @typedef {{ selector: string, text: string, scrollWidth: number, clientWidth: number, isBtnPearl?: boolean, lineCount?: number }} TextNodeSnapshot */
/** @typedef {{ selector: string, label: string, containerKey: string, insideRepeatingItem?: boolean }} ActionNodeSnapshot */
/** @typedef {{ selector: string, zone: string, styles: Record<string, string | undefined> }} StyleNodeSnapshot */
/** @typedef {{ selector: string, left: number, right: number, insideHorizontalScroller?: boolean }} OverflowNodeSnapshot */
/** @typedef {{ kind: "added" | "removed" | "attr", src: string, selector: string, ts: number, complete?: boolean, naturalWidth?: number, insideSheet?: boolean }} ImageMutationEvent */
/** @typedef {{ selector: string, src: string, complete: boolean, naturalWidth: number }} BrokenImageSnapshot */
/** @typedef {{ screen: string, viewportWidth: number, docScrollWidth: number, sheetOpen?: boolean, sheetHasHandle?: boolean, textNodes: TextNodeSnapshot[], actionNodes: ActionNodeSnapshot[], styleNodes: StyleNodeSnapshot[], overflowNodes: OverflowNodeSnapshot[], imgMutations: ImageMutationEvent[], brokenImages: BrokenImageSnapshot[] }} DomTelemetrySnapshot */
/** @typedef {{ textTruncation: Array<{ kind: string, selector: string, text: string, scrollWidth: number, clientWidth: number, lineCount: number }>, duplicateActions: Array<{ containerKey: string, label: string, count: number, selectors: string[] }>, sacredEmeraldLeak: Array<{ selector: string, zone: string, property: string, value: string }>, imageRemounts: { removedCount: number, addedCount: number, srcChangeCount: number, resetToEmptyCount: number, sameSrcRemounts: Array<{ src: string, removed: number, added: number }>, brokenImages: BrokenImageSnapshot[], coldSheetMount?: boolean, coldMountCount?: number, hasIssues: boolean }, horizontalOverflow: { documentOverflow: boolean, docScrollWidth: number, viewportWidth: number, overflowingElements: Array<{ selector: string, left: number, right: number }> }, runtimeErrors: string[], sheetHandleMissing: boolean, totalIssues: number }} StepTelemetrySummary */
/** @typedef {{ id: string, label: string, filePath: string | null, targetDtMs: number | null, actualDtMs: number | null, skipped?: boolean, note?: string, telemetry: StepTelemetrySummary | null, dynamics?: import("./visual-qa-dynamics.mjs").StepDynamicsSummary | null, refCompare?: import("./visual-qa-dynamics.mjs").StepRefComparison | null }} CapturedStepRecord */
/** @typedef {{ screen: ScreenName, steps: CapturedStepRecord[], runtimeErrors: string[] }} ScreenRunReport */
/** @typedef {{ generatedAt: string, viewport: string, options: VisualQaCliOptions, screens: ScreenRunReport[] }} VisualQaRunReport */

const FORBIDDEN_ZONES = new Set(["poses", "ideas", "calibration", "settings", "tabBar", "sheet"]);
const STYLE_PROPS =
  "color,backgroundColor,borderTopColor,borderColor,outlineColor,boxShadow,backgroundImage,fill,stroke".split(
    ","
  );
const HEX_EMERALD_RE = /#34d399\b/i;
const RGB_EMERALD_RE = /rgba?\(\s*52\s*[,\s]\s*211\s*[,\s]\s*153(?:\s*[,/]\s*([0-9.]+%?))?\s*\)/gi;
const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;

/** @param {readonly string[]} argv @returns {VisualQaCliOptions} */
export function parseVisualQaArgs(argv) {
  /** @type {ScreenName | "all"} */
  let screen = "poses";
  let [burst, strict] = [true, false];
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === "--no-burst") burst = false;
    else if (t === "--strict") strict = true;
    else if (t === "--screen" || t.startsWith("--screen=")) {
      const raw = t === "--screen" ? argv[++i] || "" : t.slice(9);
      const val = raw.trim().toLowerCase();
      if (val === "all") screen = "all";
      else if (VALID_SCREENS.includes(/** @type {ScreenName} */ (val))) {
        screen = /** @type {ScreenName} */ (val);
      } else throw new Error(`Unknown --screen "${raw}". Expected: ${VALID_SCREENS.join("|")}|all`);
    } else if (t.startsWith("--")) {
      throw new Error(`Unknown CLI flag "${t}". Supported: --screen, --no-burst, --strict`);
    }
  }
  return { screen, screens: screen === "all" ? [...VALID_SCREENS] : [screen], burst, strict };
}

/** @param {string | undefined} rawValue @returns {boolean} */
export function hasSacredEmeraldColor(rawValue) {
  if (typeof rawValue !== "string" || !rawValue) return false;
  if (HEX_EMERALD_RE.test(rawValue)) return true;
  RGB_EMERALD_RE.lastIndex = 0;
  for (let m = RGB_EMERALD_RE.exec(rawValue); m; m = RGB_EMERALD_RE.exec(rawValue)) {
    if (!m[1]) return true;
    const alpha = m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
    if (Number.isFinite(alpha) && alpha > 0) return true;
  }
  return false;
}

/** @param {readonly TextNodeSnapshot[]} textNodes @returns {StepTelemetrySummary["textTruncation"]} */
export function analyzeTextTruncation(textNodes) {
  /** @type {StepTelemetrySummary["textTruncation"]} */
  const out = [];
  for (const n of textNodes) {
    const text = (n.text || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const lineCount = Number.isFinite(n.lineCount) ? Number(n.lineCount) : 1;
    const kind =
      n.scrollWidth > n.clientWidth + 1
        ? "horizontal-truncation"
        : n.isBtnPearl && lineCount > 1
          ? "btn-pearl-wrap"
          : "";
    if (!kind) continue;
    const [scrollWidth, clientWidth] = [r1(n.scrollWidth), r1(n.clientWidth)];
    out.push({ kind, selector: n.selector, text, scrollWidth, clientWidth, lineCount });
  }
  return out;
}

/** @param {readonly ActionNodeSnapshot[]} actionNodes @returns {StepTelemetrySummary["duplicateActions"]} */
export function analyzeDuplicateActions(actionNodes) {
  /** @type {Map<string, { containerKey: string, label: string, selectors: string[] }>} */
  const groups = new Map();
  for (const n of actionNodes) {
    if (n.insideRepeatingItem) continue;
    const label = (n.label || "").replace(/\s+/g, " ").trim();
    if (!label) continue;
    const containerKey = n.containerKey || "root";
    const key = `${containerKey}::${label.toLowerCase()}`;
    const entry = groups.get(key) || { containerKey, label, selectors: [] };
    entry.selectors.push(n.selector);
    groups.set(key, entry);
  }
  return [...groups.values()]
    .filter((g) => g.selectors.length >= 2)
    .map((g) => ({ ...g, count: g.selectors.length }));
}

/** @param {readonly StyleNodeSnapshot[]} styleNodes @param {string} [fallbackZone] @returns {StepTelemetrySummary["sacredEmeraldLeak"]} */
export function analyzeSacredEmeraldLeak(styleNodes, fallbackZone = "poses") {
  /** @type {StepTelemetrySummary["sacredEmeraldLeak"]} */
  const leaks = [];
  for (const n of styleNodes) {
    const zone = n.zone || fallbackZone;
    if (!FORBIDDEN_ZONES.has(zone)) continue;
    for (const property of STYLE_PROPS) {
      const value = n.styles?.[property];
      if (value && hasSacredEmeraldColor(value)) {
        leaks.push({ selector: n.selector, zone, property, value });
      }
    }
  }
  return leaks;
}

/** @param {readonly ImageMutationEvent[]} imgMutations @param {readonly BrokenImageSnapshot[]} brokenImages @returns {StepTelemetrySummary["imageRemounts"]} */
export function summarizeImageRemounts(imgMutations, brokenImages) {
  let [removedCount, addedCount, srcChangeCount, resetToEmptyCount] = [0, 0, 0, 0];
  /** @type {Map<string, { removed: number, added: number }>} */
  const bySrc = new Map();
  for (const ev of imgMutations) {
    const src = (ev.src || "").trim();
    if (ev.kind === "removed" || ev.kind === "added") {
      if (ev.kind === "removed") removedCount += 1;
      else addedCount += 1;
      if (src) {
        const s = bySrc.get(src) || { removed: 0, added: 0 };
        s[ev.kind] += 1;
        bySrc.set(src, s);
      }
    } else if (ev.kind === "attr") srcChangeCount += 1;
    if (ev.kind !== "removed" && (ev.complete === false || ev.naturalWidth === 0)) {
      resetToEmptyCount += 1;
    }
  }
  const sameSrcRemounts = [...bySrc.entries()]
    .filter(([, s]) => s.removed > 0 && s.added > 0)
    .map(([src, s]) => ({ src, ...s }));
  const brokenList = brokenImages.filter((i) => !i.complete || i.naturalWidth === 0);
  const hasIssues = sameSrcRemounts.length > 0 || brokenList.length > 0 || resetToEmptyCount > 0;
  return {
    removedCount,
    addedCount,
    srcChangeCount,
    resetToEmptyCount,
    sameSrcRemounts,
    brokenImages: brokenList,
    hasIssues
  };
}

/** @param {number} docScrollWidth @param {number} viewportWidth @param {readonly OverflowNodeSnapshot[]} overflowNodes @returns {StepTelemetrySummary["horizontalOverflow"]} */
export function analyzeHorizontalOverflow(docScrollWidth, viewportWidth, overflowNodes) {
  const overflowingElements = overflowNodes
    .filter((n) => !n.insideHorizontalScroller && (n.left < -1 || n.right > viewportWidth + 1))
    .map((n) => ({ selector: n.selector, left: r1(n.left), right: r1(n.right) }));
  return {
    documentOverflow: docScrollWidth > viewportWidth + 1,
    docScrollWidth: r1(docScrollWidth),
    viewportWidth,
    overflowingElements
  };
}

/** @param {DomTelemetrySnapshot} snapshot @param {readonly string[]} [runtimeErrors] @returns {StepTelemetrySummary} */
export function evaluateStepTelemetry(snapshot, runtimeErrors = []) {
  const textTruncation = analyzeTextTruncation(snapshot.textNodes);
  const duplicateActions = analyzeDuplicateActions(snapshot.actionNodes);
  const sacredEmeraldLeak = analyzeSacredEmeraldLeak(snapshot.styleNodes, snapshot.screen);
  const rawImg = summarizeImageRemounts(snapshot.imgMutations, snapshot.brokenImages);
  const cold = classifyColdSheetMounts(
    snapshot.imgMutations,
    snapshot.brokenImages,
    Boolean(snapshot.sheetOpen)
  );
  const imageRemounts = cold.isColdSheetMount
    ? { ...rawImg, coldSheetMount: true, coldMountCount: cold.coldMountCount, hasIssues: false }
    : rawImg;
  const horizontalOverflow = analyzeHorizontalOverflow(
    snapshot.docScrollWidth,
    snapshot.viewportWidth,
    snapshot.overflowNodes
  );
  const sheetHandleMissing = Boolean(snapshot.sheetOpen && !snapshot.sheetHasHandle);
  const ov = +horizontalOverflow.documentOverflow + horizontalOverflow.overflowingElements.length;
  const { sameSrcRemounts, brokenImages, resetToEmptyCount, coldSheetMount } = imageRemounts;
  const img = coldSheetMount ? 0 : sameSrcRemounts.length + brokenImages.length + resetToEmptyCount;
  const totalIssues =
    textTruncation.length +
    duplicateActions.length +
    sacredEmeraldLeak.length +
    img +
    ov +
    runtimeErrors.length +
    +sheetHandleMissing;
  return {
    textTruncation,
    duplicateActions,
    sacredEmeraldLeak,
    imageRemounts,
    horizontalOverflow,
    runtimeErrors: [...runtimeErrors],
    sheetHandleMissing,
    totalIssues
  };
}

/** @param {VisualQaRunReport} report @returns {number} */
export function countReportIssues(report) {
  let total = 0;
  for (const scr of report.screens) {
    total += scr.runtimeErrors.length;
    for (const s of scr.steps) {
      if (s.telemetry) total += s.telemetry.totalIssues - s.telemetry.runtimeErrors.length;
    }
  }
  return total;
}

/** @param {ScreenRunReport} scr @returns {string[]} */
function formatScreenDetails(scr) {
  /** @type {string[]} */
  const out = [];
  for (const s of scr.steps) {
    const t = s.telemetry;
    if (!t || t.totalIssues === 0) continue;
    const p = `- **[${s.id}]`;
    const im = t.imageRemounts;
    const h = t.horizontalOverflow;
    out.push(
      ...t.textTruncation.map(
        (f) =>
          `${p} textTruncation (${f.kind}):** \`${f.selector}\` «${f.text}» (${f.scrollWidth}/${f.clientWidth}px, L=${f.lineCount})`
      ),
      ...t.duplicateActions.map(
        (d) =>
          `${p} duplicateActions:** \`${d.containerKey}\` «${d.label}» ×${d.count} (${d.selectors.join(", ")})`
      ),
      ...t.sacredEmeraldLeak.map(
        (l) =>
          `${p} sacredEmeraldLeak:** [${l.zone}] \`${l.selector}\` → \`${l.property}: ${l.value}\``
      ),
      ...im.sameSrcRemounts.map(
        (r) => `${p} imageRemounts (sameSrc):** \`${r.src}\` (-${r.removed}/+${r.added})`
      ),
      ...im.brokenImages.map(
        (b) =>
          `${p} imageRemounts (broken):** \`${b.selector}\` src=\`${b.src}\` (w=${b.naturalWidth})`
      ),
      ...h.overflowingElements.map(
        (o) => `${p} horizontalOverflow (el):** \`${o.selector}\` [${o.left}..${o.right}px]`
      )
    );
    if (im.resetToEmptyCount > 0 && !im.coldSheetMount)
      out.push(`${p} imageRemounts (reset):** ${im.resetToEmptyCount}`);
    if (h.documentOverflow)
      out.push(`${p} horizontalOverflow (doc):** ${h.docScrollWidth}px > ${h.viewportWidth}px`);
    if (t.sheetHandleMissing) out.push(`${p} sheetHandle:** отсутствует \`.sheet-handle\``);
  }
  scr.runtimeErrors.forEach((e) => out.push(`- **[${scr.screen}] runtimeError:** ${e}`));
  return out.length ? out : ["- `0 issues` — автоматические DOM-проверки чистые."];
}

/** @param {CapturedStepRecord} s @returns {string} */
function formatTelemetryRow(s) {
  const t = s.telemetry;
  if (!t)
    return `| ${s.label} | skipped | skipped | skipped | skipped | skipped | skipped | skipped |`;
  const c = (/** @type {number} */ n) => (n ? `WARN (${n})` : "0 issues");
  const ov =
    +t.horizontalOverflow.documentOverflow + t.horizontalOverflow.overflowingElements.length;
  const im = t.imageRemounts;
  const img = im.hasIssues
    ? `WARN (same=${im.sameSrcRemounts.length}, broken=${im.brokenImages.length}, rst=${im.resetToEmptyCount})`
    : im.coldSheetMount
      ? `INFO (coldSheetMount=${im.coldMountCount})`
      : `0 issues (rem=${im.removedCount}/add=${im.addedCount})`;
  const err = t.runtimeErrors.length ? `ERR (${t.runtimeErrors.length})` : "0 issues";
  return `| ${s.label} | ${c(t.textTruncation.length)} | ${c(t.duplicateActions.length)} | ${c(t.sacredEmeraldLeak.length)} | ${img} | ${c(ov)} | ${err} | ${t.sheetHandleMissing ? "MISSING" : "ok"} |`;
}

const AUDITOR_CHECKLIST = [
  "## Чек-лист визуального судьи (стерильный `/review`)",
  "Эталон: `.agents/qa-auditor-prompt.md` (судья читает ТОЛЬКО промпт, этот пакет и PNG без `TASK_PLAN.md`/`STATE.md`).",
  "1. **Lens Coating Liquid Glass:** опаловая кромка `.opal::before`, свечение активной карточки, отсутствие бандинга.",
  "2. **Burst-раскадровка (`t0 / +60ms / +250ms`):** 0 чёрных квадратов, пустых обложек и мерцания «Мои подборки».",
  "3. **Нижние шторки:** видимая `.sheet-handle` (`38×4px`), плотный фон без просвечивания таб-бара.",
  "4. **Чипы и CTA:** мягкий `mask-image` фейд лент, нет обрезки текста и переноса `.btn-pearl` на 2 строки.",
  "5. **Священный `#34D399`:** 0 утечек на `poses`, `ideas`, `calibration`, `settings`, таб-баре и шторках.",
  "6. **Вердикт:** строго `P0 / P1 / P2 / Косметика` → `.agents/handoff/VISUAL_QA_REPORT.md`.",
  ""
];

/** @param {VisualQaRunReport} report @returns {string} */
export function buildVisualQaPacket(report) {
  const issues = countReportIssues(report);
  const screensStr = report.screens.map((s) => `\`${s.screen}\``).join(", ");
  const lines = [
    "# VISUAL_QA_PACKET — Локальный пакет визуального и DOM-аудита Pozy",
    "",
    "## Метаданные прогона",
    `- **Дата (UTC):** ${report.generatedAt} | **Вьюпорт:** ${report.viewport}`,
    `- **Экраны:** ${screensStr} | **Burst:** ${report.options.burst ? "on" : "off (--no-burst)"} | **Strict:** ${report.options.strict ? "on" : "off"}`,
    `- **Итого аномалий телеметрии:** ${issues === 0 ? "0 issues" : String(issues)}`,
    ""
  ];
  for (const scr of report.screens) {
    lines.push(
      `## Экран \`${scr.screen}\``,
      "",
      "| Шаг | PNG | Тайминг (`target` / `actualDtMs`) | Статус |",
      "| --- | --- | --- | --- |"
    );
    for (const s of scr.steps) {
      const f = s.filePath ? `\`${s.filePath}\`` : "— (пропущен)";
      const tag = s.targetDtMs !== null ? `+${s.targetDtMs}ms` : "t0";
      const dt = s.actualDtMs !== null ? `${tag} / ${Math.round(s.actualDtMs)}ms` : "—";
      lines.push(`| ${s.label} | ${f} | ${dt} | ${s.note || "ok"} |`);
    }
    lines.push(
      "",
      "| Шаг | textTruncation | duplicateActions | sacredEmeraldLeak | imageRemounts | horizontalOverflow | runtimeErrors | sheetHandle |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
      ...scr.steps.map(formatTelemetryRow),
      "",
      "### Детализация предупреждений",
      ...formatScreenDetails(scr),
      ""
    );
  }
  lines.push(...AUDITOR_CHECKLIST);
  return lines.join("\n");
}

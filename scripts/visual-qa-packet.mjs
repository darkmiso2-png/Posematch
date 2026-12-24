/** Markdown packet formatter for Visual QA reports (pre-extracted from `visual-qa-checks.mjs`). */

/** @typedef {import("./visual-qa-checks.mjs").CapturedStepRecord} CapturedStepRecord */
/** @typedef {import("./visual-qa-checks.mjs").ScreenRunReport} ScreenRunReport */
/** @typedef {import("./visual-qa-checks.mjs").VisualQaRunReport} VisualQaRunReport */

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

/** Pure DOM-free Level-2 dynamics/audio/toast/CLS analyzers, coldSheetMount classifier, and packet builder. */

/** @typedef {{ kind: "osc" | "noise", dtMs: number, wave: string, freqStartHz: number, freqEndHz: number, gainPeak: number, durationMs: number }} AudioEventRecord */
/** @typedef {{ kind: "tts", dtMs: number, text: string, lang: string, rate: number }} TtsEventRecord */
/** @typedef {{ kind: "animation" | "transition", name: string, selector: string, durationMs: number, easing: string, dtMs: number }} MotionEventRecord */
/** @typedef {{ dtMs: number, text: string, selector: string }} ToastEventRecord */
/** @typedef {{ audioEvents: AudioEventRecord[], ttsEvents: TtsEventRecord[], motionEvents: MotionEventRecord[], toastEvents: ToastEventRecord[], tabBarHeightBeforePx: number | null, tabBarHeightAfterPx: number | null, clsScore: number, rawLayoutShift: number }} RawDynamicsSnapshot */
/** @typedef {{ audioScore: { count: number, oscCount: number, noiseCount: number, ttsCount: number, summary: string, events: AudioEventRecord[], ttsEvents: TtsEventRecord[] }, motionInventory: { count: number, names: string[], summary: string, events: MotionEventRecord[] }, tabBarDeltaPx: number | null, tabBarIssue: boolean, clsScore: number, rawLayoutShift: number, clsIssue: boolean, toastHygiene: { allowToast: boolean, count: number, texts: string[], violated: boolean }, burstIntermediate?: boolean, issues: string[], totalIssues: number }} StepDynamicsSummary */
/** @typedef {{ status: "compared" | "compared-preview" | "missing" | "v1.3-only" | "burst", comparePath: string | null, refPath: string | null, diffSummary: string }} StepRefComparison */

const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;
const r3 = (/** @type {number} */ v) => Math.round(v * 1000) / 1000;
const r4 = (/** @type {number} */ v) => Math.round(v * 10000) / 10000;

/**
 * Classifies first-time cold <img> inserts inside an opened BottomSheet as benign INFO.
 * @param {readonly (import("./visual-qa-checks.mjs").ImageMutationEvent & { insideSheet?: boolean })[]} imgMutations
 * @param {readonly import("./visual-qa-checks.mjs").BrokenImageSnapshot[]} brokenImages
 * @param {boolean} sheetOpen
 * @returns {{ isColdSheetMount: boolean, coldMountCount: number }}
 */
export function classifyColdSheetMounts(imgMutations, brokenImages, sheetOpen) {
  if (!sheetOpen) return { isColdSheetMount: false, coldMountCount: 0 };
  if (brokenImages.some((i) => !i.complete || i.naturalWidth === 0)) {
    return { isColdSheetMount: false, coldMountCount: 0 };
  }
  /** @type {Map<string, { removed: number, added: number }>} */
  const bySrc = new Map();
  let coldMountCount = 0;
  for (const ev of imgMutations) {
    if (ev.kind === "attr") return { isColdSheetMount: false, coldMountCount: 0 };
    const src = (ev.src || "").trim();
    if (src) {
      const s = bySrc.get(src) || { removed: 0, added: 0 };
      s[ev.kind] += 1;
      bySrc.set(src, s);
    }
    if (ev.kind === "added" && (ev.complete === false || ev.naturalWidth === 0)) {
      if (ev.insideSheet === false) {
        return { isColdSheetMount: false, coldMountCount: 0 };
      }
      coldMountCount += 1;
    }
  }
  for (const s of bySrc.values()) {
    if (s.removed > 0 && s.added > 0) return { isColdSheetMount: false, coldMountCount: 0 };
  }
  return { isColdSheetMount: coldMountCount > 0, coldMountCount };
}

/**
 * Pure DOM-free analyzer for Level-2 step dynamics, Web Audio, TTS, toast hygiene, and CLS.
 * @param {RawDynamicsSnapshot} snap
 * @param {{ allowToast?: boolean, maxCls?: number, maxTabBarDeltaPx?: number, burstIntermediate?: boolean }} [opts]
 * @returns {StepDynamicsSummary}
 */
export function evaluateStepDynamics(snap, opts = {}) {
  const allowToast = Boolean(opts.allowToast);
  const maxCls = opts.maxCls ?? 0.1;
  const maxTabBarDeltaPx = opts.maxTabBarDeltaPx ?? 0.5;
  const burstIntermediate = Boolean(opts.burstIntermediate);
  const audioEvents = snap.audioEvents || [];
  const ttsEvents = snap.ttsEvents || [];
  const motionEvents = snap.motionEvents || [];
  const toastEvents = snap.toastEvents || [];

  const oscCount = audioEvents.filter((e) => e.kind === "osc").length;
  const noiseCount = audioEvents.filter((e) => e.kind === "noise").length;
  const ttsCount = ttsEvents.length;
  const audioParts = audioEvents.slice(0, 3).map((e) => {
    if (e.kind === "noise") return `noise g=${r3(e.gainPeak)} ${r1(e.durationMs)}ms`;
    const f =
      Math.abs(e.freqEndHz - e.freqStartHz) > 0.5
        ? `${Math.round(e.freqStartHz)}→${Math.round(e.freqEndHz)}Hz`
        : `${Math.round(e.freqStartHz)}Hz`;
    return `${e.wave} ${f} g=${r3(e.gainPeak)} ${r1(e.durationMs)}ms`;
  });
  if (ttsCount > 0) audioParts.push(`tts×${ttsCount}`);
  const audioSummary =
    audioParts.length > 0
      ? `${audioEvents.length + ttsCount} (${audioParts.join("; ")}${audioEvents.length > 3 ? "; …" : ""})`
      : "silent";

  const motionNames = [...new Set(motionEvents.map((m) => m.name).filter(Boolean))];
  const motionSummary =
    motionNames.length > 0
      ? `${motionEvents.length} (${motionNames.slice(0, 4).join(", ")}${motionNames.length > 4 ? ", …" : ""})`
      : "0";

  const tabBarDeltaPx =
    typeof snap.tabBarHeightBeforePx === "number" && typeof snap.tabBarHeightAfterPx === "number"
      ? r1(snap.tabBarHeightAfterPx - snap.tabBarHeightBeforePx)
      : null;
  const tabBarIssue = tabBarDeltaPx !== null && Math.abs(tabBarDeltaPx) > maxTabBarDeltaPx;
  const clsScore = r4(Math.max(0, Number(snap.clsScore) || 0));
  const rawLayoutShift = r4(Math.max(0, Number(snap.rawLayoutShift) || 0));
  const clsIssue = clsScore > maxCls;
  const toastTexts = toastEvents.map((t) => t.text || t.selector);
  const toastViolated = !allowToast && toastEvents.length > 0;

  /** @type {string[]} */
  const issues = [];
  if (tabBarIssue) issues.push(`tabBarDeltaPx=${tabBarDeltaPx}px (> ±${maxTabBarDeltaPx}px)`);
  if (clsIssue) issues.push(`clsScore=${clsScore} (> ${maxCls})`);
  if (toastViolated)
    issues.push(`unexpectedToast×${toastEvents.length} (${toastTexts.join(", ")})`);

  return {
    audioScore: {
      count: audioEvents.length + ttsCount,
      oscCount,
      noiseCount,
      ttsCount,
      summary: audioSummary,
      events: audioEvents,
      ttsEvents
    },
    motionInventory: {
      count: motionEvents.length,
      names: motionNames,
      summary: motionSummary,
      events: motionEvents
    },
    tabBarDeltaPx,
    tabBarIssue,
    clsScore,
    rawLayoutShift,
    clsIssue,
    toastHygiene: {
      allowToast,
      count: toastEvents.length,
      texts: toastTexts,
      violated: toastViolated
    },
    burstIntermediate,
    issues,
    totalIssues: issues.length
  };
}

/**
 * Counts Level-2 dynamics violations across screens (skips intermediate burst frames to avoid double-counting).
 * @param {ReadonlyArray<{ steps: ReadonlyArray<{ dynamics?: StepDynamicsSummary | null }> }>} screens
 * @returns {number}
 */
export function countDynamicsIssues(screens) {
  let total = 0;
  for (const scr of screens) {
    for (const st of scr.steps) {
      if (st.dynamics && !st.dynamics.burstIntermediate) total += st.dynamics.totalIssues;
    }
  }
  return total;
}

/**
 * Injects Level-2 Dynamics, Reference Comparison, and Judge Media tables into VISUAL_QA_PACKET.md.
 * @param {string} basePacketMd
 * @param {ReadonlyArray<{ screen: string, steps: ReadonlyArray<{ id: string, label: string, filePath: string | null, dynamics?: StepDynamicsSummary | null, refCompare?: StepRefComparison | null }> }>} screens
 * @returns {string}
 */
export function appendLevel2PacketSections(basePacketMd, screens) {
  /** @type {string[]} */
  const block = ["## Телеметрия динамики, Web Audio, Toast & CLS (Уровень 2)", ""];
  for (const scr of screens) {
    block.push(
      `### Экран \`${scr.screen}\` — Динамика и эталон (\`REF | ACTUAL\`)`,
      "",
      "| Шаг | audioScore | motionInventory | tabBarDeltaPx | clsScore (raw) | toastHygiene |",
      "| --- | --- | --- | --- | --- | --- |"
    );
    for (const st of scr.steps) {
      const d = st.dynamics;
      if (!d) {
        block.push(`| ${st.label} | — | — | — | — | — |`);
        continue;
      }
      const tb =
        d.tabBarDeltaPx === null
          ? "n/a"
          : d.tabBarIssue
            ? `WARN (${d.tabBarDeltaPx}px)`
            : `${d.tabBarDeltaPx}px`;
      const cls = `${d.clsIssue ? "WARN " : ""}${d.clsScore} (raw ${d.rawLayoutShift})`;
      const toast = d.toastHygiene.violated
        ? `WARN (${d.toastHygiene.texts.join(", ")})`
        : d.toastHygiene.count > 0
          ? `ok (${d.toastHygiene.count}, allowed)`
          : "0 toasts";
      block.push(
        `| ${st.label} | ${d.audioScore.summary} | ${d.motionInventory.summary} | ${tb} | ${cls} | ${toast} |`
      );
    }
    block.push(
      "",
      "| Шаг | Коллаж (`REF \\| ACTUAL`) | Статус эталона | Дифф динамики (`REF` vs `ACTUAL`) |",
      "| --- | --- | --- | --- |"
    );
    /** @type {string[]} */
    const judgeFiles = [];
    for (const st of scr.steps) {
      const rc = st.refCompare;
      const col = rc?.comparePath ? `\`${rc.comparePath}\`` : "—";
      const status = rc?.status || "missing";
      const diff = rc?.diffSummary || "—";
      block.push(`| ${st.label} | ${col} | ${status} | ${diff} |`);
      if (rc?.comparePath) judgeFiles.push(`- \`${rc.comparePath}\` *(коллаж REF | ACTUAL)*`);
      else if (st.filePath) judgeFiles.push(`- \`${st.filePath}\` *(одиночный кадр: ${status})*`);
    }
    block.push(
      "",
      "**Медиа для стерильного судьи (без дублирования одиночных PNG при наличии коллажа):**",
      ...(judgeFiles.length ? judgeFiles : ["- нет медиа"]),
      ""
    );
  }
  const anchor = "## Чек-лист визуального судьи";
  const idx = basePacketMd.indexOf(anchor);
  if (idx === -1) return `${basePacketMd.trimEnd()}\n\n${block.join("\n")}`;
  return `${basePacketMd.slice(0, idx)}${block.join("\n")}\n${basePacketMd.slice(idx)}`;
}

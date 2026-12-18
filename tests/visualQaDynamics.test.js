import { describe, expect, it } from "vitest";
import {
  buildVisualQaPacket,
  evaluateStepTelemetry,
  parseVisualQaArgs
} from "../scripts/visual-qa-checks.mjs";
import {
  appendLevel2PacketSections,
  classifyColdSheetMounts,
  countDynamicsIssues,
  evaluateStepDynamics
} from "../scripts/visual-qa-dynamics.mjs";

/** @returns {import("../scripts/visual-qa-dynamics.mjs").RawDynamicsSnapshot} */
function baseDynamics(overrides = {}) {
  return {
    audioEvents: [],
    ttsEvents: [],
    motionEvents: [],
    toastEvents: [],
    tabBarHeightBeforePx: 60.5,
    tabBarHeightAfterPx: 60.5,
    clsScore: 0,
    rawLayoutShift: 0,
    ...overrides
  };
}

describe("visual-qa-dynamics: Web Audio, TTS, motion, tab-bar, CLS and toast hygiene", () => {
  it("formats oscillator ramps, gainPeak, noise bursts and TTS in audioScore", () => {
    const res = evaluateStepDynamics(
      baseDynamics({
        audioEvents: [
          {
            kind: "osc",
            dtMs: 4.2,
            wave: "sine",
            freqStartHz: 523.25,
            freqEndHz: 659.25,
            gainPeak: 0.155,
            durationMs: 72
          },
          {
            kind: "noise",
            dtMs: 8.1,
            wave: "noise",
            freqStartHz: 0,
            freqEndHz: 0,
            gainPeak: 0.36,
            durationMs: 22
          }
        ],
        ttsEvents: [{ kind: "tts", dtMs: 12, text: "Чуть левее", lang: "ru-RU", rate: 1.05 }]
      })
    );

    expect(res.audioScore.count).toBe(3);
    expect(res.audioScore.oscCount).toBe(1);
    expect(res.audioScore.noiseCount).toBe(1);
    expect(res.audioScore.ttsCount).toBe(1);
    expect(res.audioScore.summary).toContain("sine 523→659Hz g=0.155 72ms");
    expect(res.audioScore.summary).toContain("noise g=0.36 22ms");
    expect(res.audioScore.summary).toContain("tts×1");
    expect(res.totalIssues).toBe(0);
  });

  it("enforces tabBarDeltaPx invariant and distinguishes clean CLS from hadRecentInput rawLayoutShift", () => {
    const stableWithClickShift = evaluateStepDynamics(
      baseDynamics({
        tabBarHeightBeforePx: 60.5,
        tabBarHeightAfterPx: 60.8,
        clsScore: 0.02,
        rawLayoutShift: 0.38
      })
    );
    expect(stableWithClickShift.tabBarDeltaPx).toBe(0.3);
    expect(stableWithClickShift.tabBarIssue).toBe(false);
    expect(stableWithClickShift.clsScore).toBe(0.02);
    expect(stableWithClickShift.rawLayoutShift).toBe(0.38);
    expect(stableWithClickShift.clsIssue).toBe(false);
    expect(stableWithClickShift.totalIssues).toBe(0);

    const broken = evaluateStepDynamics(
      baseDynamics({
        tabBarHeightBeforePx: 60.5,
        tabBarHeightAfterPx: 67.2,
        clsScore: 0.145,
        rawLayoutShift: 0.21
      })
    );
    expect(broken.tabBarDeltaPx).toBe(6.7);
    expect(broken.tabBarIssue).toBe(true);
    expect(broken.clsIssue).toBe(true);
    expect(broken.totalIssues).toBe(2);
    expect(broken.issues.join(" ")).toContain("tabBarDeltaPx=6.7px");
    expect(broken.issues.join(" ")).toContain("clsScore=0.145");
  });

  it("flags transient toast when allowToast=false and allows it when allowToast=true", () => {
    const snap = baseDynamics({
      toastEvents: [
        { dtMs: 14, text: "Добавлено в избранное", selector: "div#app-toast.app-toast" }
      ]
    });
    const forbidden = evaluateStepDynamics(snap, { allowToast: false });
    expect(forbidden.toastHygiene.violated).toBe(true);
    expect(forbidden.totalIssues).toBe(1);

    const allowed = evaluateStepDynamics(snap, { allowToast: true });
    expect(allowed.toastHygiene.violated).toBe(false);
    expect(allowed.totalIssues).toBe(0);
  });

  it("skips burstIntermediate steps when summing dynamics issues across screens", () => {
    const bad = evaluateStepDynamics(
      baseDynamics({ toastEvents: [{ dtMs: 5, text: "Noise", selector: "#app-toast" }] }),
      { allowToast: false, burstIntermediate: true }
    );
    const finalBad = evaluateStepDynamics(
      baseDynamics({ toastEvents: [{ dtMs: 5, text: "Noise", selector: "#app-toast" }] }),
      { allowToast: false, burstIntermediate: false }
    );
    expect(countDynamicsIssues([{ steps: [{ dynamics: bad }, { dynamics: finalBad }] }])).toBe(1);
  });
});

describe("visual-qa-dynamics: coldSheetMount vs real image flicker", () => {
  it("classifies first-time cold <img> inserts inside an open BottomSheet as INFO (0 issues)", () => {
    const mutations = /** @type {const} */ ([
      {
        kind: "added",
        src: "http://127.0.0.1/assets/images/pose-a.webp",
        selector: "img.pack-img",
        ts: 100,
        complete: false,
        naturalWidth: 0,
        insideSheet: true
      },
      {
        kind: "added",
        src: "http://127.0.0.1/assets/images/pose-b.webp",
        selector: "img.pack-img",
        ts: 101,
        complete: false,
        naturalWidth: 0,
        insideSheet: true
      }
    ]);
    expect(classifyColdSheetMounts(mutations, [], true)).toEqual({
      isColdSheetMount: true,
      coldMountCount: 2
    });

    const summary = evaluateStepTelemetry({
      screen: "poses",
      viewportWidth: 390,
      docScrollWidth: 390,
      sheetOpen: true,
      sheetHasHandle: true,
      textNodes: [],
      actionNodes: [],
      styleNodes: [],
      overflowNodes: [],
      imgMutations: [...mutations],
      brokenImages: []
    });
    expect(summary.imageRemounts.coldSheetMount).toBe(true);
    expect(summary.imageRemounts.coldMountCount).toBe(2);
    expect(summary.imageRemounts.hasIssues).toBe(false);
    expect(summary.totalIssues).toBe(0);
  });

  it("keeps WARN for sameSrcRemount, outside-sheet inserts, attr resets, or broken images", () => {
    const outside = classifyColdSheetMounts(
      [
        {
          kind: "added",
          src: "a.webp",
          selector: "img.pose-img",
          ts: 10,
          complete: false,
          naturalWidth: 0,
          insideSheet: false
        }
      ],
      [],
      true
    );
    expect(outside.isColdSheetMount).toBe(false);

    const sameSrc = classifyColdSheetMounts(
      [
        { kind: "removed", src: "a.webp", selector: "img", ts: 10 },
        {
          kind: "added",
          src: "a.webp",
          selector: "img",
          ts: 12,
          complete: false,
          naturalWidth: 0,
          insideSheet: true
        }
      ],
      [],
      true
    );
    expect(sameSrc.isColdSheetMount).toBe(false);

    const broken = classifyColdSheetMounts(
      [
        {
          kind: "added",
          src: "a.webp",
          selector: "img",
          ts: 12,
          complete: false,
          naturalWidth: 0,
          insideSheet: true
        }
      ],
      [{ selector: "img", src: "a.webp", complete: false, naturalWidth: 0 }],
      true
    );
    expect(broken.isColdSheetMount).toBe(false);
  });
});

describe("visual-qa-dynamics: Level-2 packet builder and vision-context saving list", () => {
  it("emits dynamics table, REF compare table and deduplicated judge media list before checklist", () => {
    const base = buildVisualQaPacket({
      generatedAt: "2026-12-18T00:00:00.000Z",
      viewport: "390x844 @2x",
      options: parseVisualQaArgs(["--screen=poses"]),
      screens: [{ screen: "poses", runtimeErrors: [], steps: [] }]
    });
    const dyn = evaluateStepDynamics(baseDynamics());
    const out = appendLevel2PacketSections(base, [
      {
        screen: "poses",
        steps: [
          {
            id: "01-initial",
            label: "01 Initial",
            filePath: ".agents/handoff/qa-media/poses/01-initial.png",
            dynamics: dyn,
            refCompare: {
              status: "compared",
              comparePath: ".agents/handoff/qa-media/poses/01-initial-compare.png",
              refPath: "C:\\Antigravity-ref\\pozy-moc-baseline\\poses\\01-initial.png",
              diffSummary: "audio=0; motion=0; tabBar:0→0px"
            }
          },
          {
            id: "02-tap-t0",
            label: "02 Tap t0",
            filePath: ".agents/handoff/qa-media/poses/02-tap-t0.png",
            dynamics: { ...dyn, burstIntermediate: true },
            refCompare: {
              status: "burst",
              comparePath: null,
              refPath: null,
              diffSummary: "промежуточный burst-кадр (одиночный PNG)"
            }
          }
        ]
      }
    ]);

    expect(out).toContain("## Телеметрия динамики, Web Audio, Toast & CLS (Уровень 2)");
    expect(out).toContain("01-initial-compare.png");
    expect(out).toContain("02-tap-t0.png");
    const mediaSection = out.split("**Медиа для стерильного судьи")[1] || "";
    expect(mediaSection).toContain("01-initial-compare.png");
    expect(mediaSection).not.toContain("01-initial.png");
    expect(mediaSection).toContain("02-tap-t0.png");
    expect(out.indexOf("Телеметрия динамики")).toBeLessThan(
      out.indexOf("## Чек-лист визуального судьи")
    );
  });
});

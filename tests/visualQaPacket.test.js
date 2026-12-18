import { describe, expect, it } from "vitest";
import {
  buildVisualQaPacket,
  countReportIssues,
  evaluateStepTelemetry,
  parseVisualQaArgs
} from "../scripts/visual-qa-checks.mjs";

describe("visual-qa-checks: telemetry aggregation and VISUAL_QA_PACKET.md builder", () => {
  it("generates complete Markdown packet with metadata, actualDtMs timings, telemetry table and checklist", () => {
    const cleanStep = evaluateStepTelemetry({
      screen: "poses",
      viewportWidth: 390,
      docScrollWidth: 390,
      sheetOpen: false,
      sheetHasHandle: false,
      textNodes: [],
      actionNodes: [],
      styleNodes: [],
      overflowNodes: [],
      imgMutations: [],
      brokenImages: []
    });

    const warnStep = evaluateStepTelemetry(
      {
        screen: "poses",
        viewportWidth: 390,
        docScrollWidth: 390,
        sheetOpen: true,
        sheetHasHandle: false,
        textNodes: [
          {
            selector: "span.pose-sub",
            text: "Длинный подзаголовок",
            scrollWidth: 160,
            clientWidth: 120
          }
        ],
        actionNodes: [],
        styleNodes: [
          { selector: "div.sheet", zone: "sheet", styles: { color: "rgb(52, 211, 153)" } }
        ],
        overflowNodes: [],
        imgMutations: [],
        brokenImages: []
      },
      ["console.error: boom"]
    );

    const report = {
      generatedAt: "2026-12-16T00:00:00.000Z",
      viewport: "390x844 @2x (mobile Chromium)",
      options: parseVisualQaArgs(["--screen=poses", "--strict"]),
      screens: [
        {
          screen: /** @type {const} */ ("poses"),
          runtimeErrors: ["console.error: boom"],
          steps: [
            {
              id: "01-initial",
              label: "01 Initial",
              filePath: ".agents/handoff/qa-media/poses/01-initial.png",
              targetDtMs: null,
              actualDtMs: null,
              telemetry: cleanStep
            },
            {
              id: "03-tap-t60ms",
              label: "03 Tap +60ms",
              filePath: ".agents/handoff/qa-media/poses/03-tap-t60ms.png",
              targetDtMs: 60,
              actualDtMs: 84.3,
              telemetry: warnStep
            },
            {
              id: "07-user-pack-sheet",
              label: "07 User pack sheet",
              filePath: null,
              targetDtMs: null,
              actualDtMs: null,
              skipped: true,
              note: "Не найдено",
              telemetry: null
            }
          ]
        }
      ]
    };

    expect(countReportIssues(report)).toBe(4);
    const md = buildVisualQaPacket(report);
    expect(md).toContain("# VISUAL_QA_PACKET");
    expect(md).toContain("390x844 @2x");
    expect(md).toContain("+60ms / 84ms");
    expect(md).toContain("01-initial.png");
    expect(md).toContain("textTruncation (horizontal-truncation)");
    expect(md).toContain("sacredEmeraldLeak");
    expect(md).toContain("sheetHandle:** отсутствует `.sheet-handle`");
    expect(md).toContain("console.error: boom");
    expect(md).toContain(".agents/qa-auditor-prompt.md");
    expect(md).toContain("P0 / P1 / P2 / Косметика");
  });
});

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

/** @param {string} rel */
function readCss(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

describe("Mobile layout regressions for compact viewports (Vivo X100 Pro ~327x727)", () => {
  it("AC-701: prevents Pose Detail subtitle flex-shrink clipping and keeps icons non-shrinking", () => {
    const css = readCss("styles/ideasPoseDetail.css");
    expect(css).toMatch(/\.pose-detail-wrap\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0;/s);
    expect(css).toMatch(/\.pose-detail-set-btn\s+svg\s*\{[^}]*flex-shrink:\s*0;/s);
    expect(css).toMatch(
      /@media\s*\(max-width:\s*380px\),\s*\(max-height:\s*700px\)\s*\{[\s\S]*?--pose-detail-h:\s*clamp\(/
    );
    expect(css).not.toMatch(/#34d399|52,\s*211,\s*153/i);
  });

  it("AC-702: aligns Ideas Hero Shoot/+Save CTAs without photo overlap or dangling meta pipe", () => {
    const heroCss = readCss("styles/ideasHeroShelves.css");
    const touchCss = readCss("styles/touchTargets.css");

    expect(heroCss).not.toMatch(/\.ideas-hero-cta\s*\{[^}]*min-width:\s*146px/s);
    expect(heroCss).toMatch(
      /\.ideas-hero-shoot-cta\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*4;[^}]*height:\s*36px;[^}]*min-height:\s*36px;[^}]*max-width:\s*100%;/s
    );
    expect(heroCss).toMatch(
      /\.ideas-hero-cta\s*\{[^}]*height:\s*36px;[^}]*min-height:\s*36px;[^}]*max-width:\s*100%;/s
    );
    expect(heroCss).toMatch(/\.ideas-hero-actions\s*\{[^}]*gap:\s*8px\s+6px;/s);
    expect(heroCss).toMatch(/\.ideas-hero-meta\s*\{[^}]*gap:\s*3px\s+9px;/s);
    expect(heroCss).toMatch(
      /@media\s*\(max-width:\s*380px\),\s*\(max-height:\s*700px\)\s*\{[\s\S]*?--hero-media-w:\s*116px;[\s\S]*?\.ideas-hero-cond::before\s*\{[^}]*display:\s*none;/s
    );
    expect(touchCss).not.toMatch(/\.ideas-hero-cta\s*,\s*[\s\S]*?min-height:\s*44px/s);
    expect(touchCss).toMatch(
      /\.ideas-hero-shoot-cta::after,\s*\.ideas-hero-cta::after\s*\{[^}]*inset:\s*-4px\s+0;/s
    );
  });

  it("AC-703: centers Camera Style track labels, sizes eye hit-area via ::after, and clears PiP below hint", () => {
    const ovCss = readCss("styles/cameraStyleOverlay.css");
    const dockCtlCss = readCss("styles/cameraDockControls.css");
    const headerRailCss = readCss("styles/cameraHeaderRail.css");
    const touchCss = readCss("styles/touchTargets.css");

    expect(ovCss).toMatch(/\.ov-style-track\s*\{[^}]*height:\s*44px;[^}]*min-height:\s*44px;/s);
    expect(ovCss).toMatch(
      /\.ov-style-track\s+\.seg-item\s*\{[^}]*height:\s*34px;[^}]*min-height:\s*34px;/s
    );
    expect(ovCss).toMatch(/\.dock-slider-inline\s*\{[^}]*height:\s*36px;[^}]*min-height:\s*36px;/s);
    expect(ovCss).toMatch(/\.adj-chip\s+svg\s*\{[^}]*flex-shrink:\s*0;/s);
    expect(ovCss).toMatch(
      /@media\s*\(max-width:\s*380px\)\s*\{[\s\S]*?\.adj-chip\s*\{[^}]*flex:\s*1\s+1\s+auto;/s
    );
    expect(dockCtlCss).toMatch(/\.cam-eye-btn\s*\{[^}]*width:\s*32px;[^}]*height:\s*32px;/s);
    expect(touchCss).not.toMatch(/#btn-cam-eye[\s\S]*?min-width:\s*44px/s);
    expect(touchCss).toMatch(/#btn-cam-eye::after\s*\{[^}]*inset:\s*-6px;/s);
    expect(touchCss).toMatch(/\.ov-style-track\s+\.seg-item::after[\s\S]*?inset:\s*-5px\s+0;/s);
    expect(headerRailCss).toMatch(
      /\.cam-pip-card\s*\{[^}]*top:\s*calc\(92px\s*\+\s*var\(--safe-top\)\);/s
    );
  });

  it("AC-704: lifts Camera Spot Anchor whisper cleanly above View|Auto dock with child-span ellipsis", () => {
    const css = readCss("styles/cameraSpotAnchor.css");
    expect(css).toMatch(
      /\.cam-spot-whisper\s*\{[^}]*bottom:\s*calc\(166px\s*\+\s*var\(--safe-bottom\)\);/s
    );
    expect(css).toMatch(
      /\.cam-spot-whisper\s*>\s*span:last-child\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/s
    );
    expect(css).not.toMatch(/#34d399|52,\s*211,\s*153/i);
  });

  it("AC-705: protects Gallery Download/Retake SVG icons from shrinking and prevents width:100% flex crush", () => {
    const glassCss = readCss("styles/glass.css");
    const stageCss = readCss("styles/galleryStage.css");
    const galCss = readCss("styles/gallery.css");

    expect(glassCss).toMatch(/\.btn-pearl\s+svg\s*\{[^}]*flex-shrink:\s*0;/s);
    expect(stageCss).toMatch(
      /\.gal-retake-btn,\s*\.gal-dl-btn\s*\{[^}]*width:\s*auto;[^}]*flex:\s*1\s+1\s+auto;/s
    );
    expect(stageCss).toMatch(
      /\.gal-retake-btn\s+svg,\s*\.gal-dl-btn\s+svg\s*\{[^}]*flex-shrink:\s*0;/s
    );
    expect(stageCss).toMatch(
      /@media\s*\(max-width:\s*380px\)\s*\{[\s\S]*?\.gal-actions-bar\s*\{[^}]*gap:\s*6px;[\s\S]*?\.gal-retake-btn,\s*\.gal-dl-btn\s*\{[^}]*padding:\s*0\s+8px;/s
    );
    expect(galCss).toMatch(
      /@media\s*\(max-width:\s*380px\)\s*\{[\s\S]*?\.gal-shell\s*\{[^}]*padding-inline:\s*14px;/s
    );
  });

  it("AC-706: fixes Calibration mode track, Angle pill, nav pills, and Poses upload pill touchTargets collisions", () => {
    const calibModeCss = readCss("styles/calibrationMode.css");
    const calibCss = readCss("styles/calibration.css");
    const touchCss = readCss("styles/touchTargets.css");

    expect(calibModeCss).toMatch(
      /\.calib-mode-track\.seg-track\.seg-track--2,[\s\S]*?height:\s*44px;[^}]*min-height:\s*44px;/s
    );
    expect(calibModeCss).toMatch(
      /\.calib-mode-track\s+\.seg-item,\s*\.calib-face-style\s+\.seg-item\s*\{[^}]*height:\s*34px;[^}]*min-height:\s*34px;/s
    );
    expect(calibModeCss).toMatch(/\.calib-sil-opacity-bar\s*\{[^}]*height:\s*38px;/s);
    expect(calibCss).toMatch(/\.calib-pill-nav\s*\{[^}]*position:\s*relative;/s);
    expect(touchCss).toMatch(/\.calib-pitch-btn::after\s*\{[^}]*inset:\s*-6px\s+0;/s);
    expect(touchCss).toMatch(/\.calib-pill-nav::after\s*\{[^}]*inset:\s*-4px\s+0;/s);
    expect(touchCss).toMatch(/\.calib-mode-track\s+\.seg-item::after[\s\S]*?inset:\s*-5px\s+0;/s);
    expect(touchCss).toMatch(/\.btn-pearl:not\(\.upload-pill-btn\)\s*\{[^}]*min-height:\s*44px;/s);
    expect(touchCss).not.toMatch(/#34d399|52,\s*211,\s*153/i);
  });
});

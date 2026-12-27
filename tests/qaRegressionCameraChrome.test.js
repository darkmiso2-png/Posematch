import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createToastController } from "../src/ui/toastController.js";

const ROOT = process.cwd();

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function listCodeFiles(dirRel, exts) {
  const out = [];
  const walk = (absDir) => {
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      const full = path.join(absDir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
    }
  };
  walk(path.join(ROOT, dirRel));
  return out;
}

describe("P03 Regression: Camera chrome, dock & tabBar CSS", () => {
  it("cameraHeader.css enforces 40px right capsule parity, readable cap-btn and centered hints", () => {
    const css = readRel("styles/cameraHeader.css") + "\n" + readRel("styles/cameraHeaderRail.css");
    expect(css).toMatch(/\.cap-btn\s*\{[^}]*height:\s*34px;/s);
    expect(css).toMatch(/\.cap-btn\s*\{[^}]*min-width:\s*32px;/s);
    expect(css).toMatch(/\.cap-btn\s*\{[^}]*color:\s*rgba\(248,\s*250,\s*252,\s*0\.84\);/s);
    expect(css).toMatch(/\.cam-hint\s*\{[^}]*text-align:\s*center;/s);
    expect(css).toMatch(/\.cam-hint\s*\{[^}]*max-width:\s*92%;/s);
    expect(css).toMatch(/\.cam-park-muted\s*\{[^}]*text-align:\s*center;/s);
  });

  it("camera.css uses var(--ink-2) on denied subtitle and active feedback on secondary CTA", () => {
    const css = readRel("styles/camera.css");
    expect(css).toMatch(/\.cam-denied-sub\s*\{[^}]*color:\s*var\(--ink-2\);/s);
    expect(css).toMatch(/\.cam-denied-secondary:active\s*\{[^}]*transform:\s*scale\(0\.96\);/s);
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.cam-denied-secondary/s
    );
  });

  it("cameraDock.css & cameraStyleOverlay.css use var(--ink-2), high-contrast clear button and chip feedback", () => {
    const dockCss = readRel("styles/cameraDock.css");
    expect(dockCss).toMatch(/\.mode-desc\s*\{[^}]*color:\s*var\(--ink-2\);/s);
    expect(dockCss).toMatch(/\.morph-close:hover\s*\{/s);
    expect(dockCss).toMatch(/\.morph-close:active\s*\{[^}]*transform:\s*scale\(0\.92\);/s);
    expect(dockCss).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.morph-close/s
    );

    const styleCss = readRel("styles/cameraStyleOverlay.css");
    expect(styleCss).toMatch(
      /\.ov-clear-pose-btn\s*\{[^}]*color:\s*rgba\(248,\s*250,\s*252,\s*0\.9\);/s
    );
    expect(styleCss).toMatch(/\.adj-chip:hover:not\(:disabled\)\s*\{/s);
    expect(styleCss).toMatch(
      /\.adj-chip:active:not\(:disabled\)\s*\{[^}]*transform:\s*scale\(0\.96\);/s
    );
    expect(styleCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.adj-chip/s);
  });

  it("tabBar.css ensures >= 46px tap height and bold active tab label", () => {
    const css = readRel("styles/tabBar.css");
    expect(css).toMatch(/\.tab-btn\s*\{[^}]*min-height:\s*46px;/s);
    expect(css).toMatch(/\.tab-btn\.is-active\s+span\s*\{[^}]*font-weight:\s*600;/s);
  });
});

describe("P03 Regression: Toast hygiene, sacred #34D399 & terminology", () => {
  it("toastController blocks toasts when BottomSheet or MistLoader is active", () => {
    let blocked = true;
    const clsSet = new Set();
    const fakeEl = /** @type {any} */ ({
      className: "",
      classList: {
        add: (...cls) => cls.forEach((c) => clsSet.add(c)),
        remove: (...cls) => cls.forEach((c) => clsSet.delete(c)),
        toggle: (c, force) => (force ? clsSet.add(c) : clsSet.delete(c)),
        contains: (c) => clsSet.has(c)
      },
      setAttribute() {},
      replaceChildren() {}
    });

    const origCreate = globalThis.document;
    globalThis.document = /** @type {any} */ ({
      createElement: () => ({
        className: "",
        hidden: false,
        textContent: "",
        setAttribute() {}
      })
    });
    try {
      const ctrl = createToastController(fakeEl, { isBlocked: () => blocked });
      expect(ctrl.show("Не должно показаться")).toBe(false);
      expect(ctrl.isVisible()).toBe(false);
      blocked = false;
      expect(ctrl.show("Теперь можно")).toBe(true);
      expect(ctrl.isVisible()).toBe(true);
      ctrl.destroy();
    } finally {
      globalThis.document = origCreate;
    }
  });

  it("settings toggles, camera dock, calibration, mistLoader & poses favorite do not emit toasts", () => {
    const silentModules = [
      "src/ui/screens/settingsViewHelpers.js",
      "src/ui/screens/settingsExtraSections.js",
      "src/ui/screens/cameraDock.js",
      "src/ui/screens/cameraViewDock.js",
      "src/ui/screens/cameraAdjustDock.js",
      "src/ui/screens/cameraHudMentor.js",
      "src/ui/screens/cameraDockMentor.js",
      "src/ui/screens/calibrationScreen.js",
      "src/ui/mistLoader.js"
    ];
    for (const rel of silentModules) {
      const code = readRel(rel);
      expect(code, `${rel} must not invoke onToast/toast.show`).not.toMatch(
        /onToast\s*\(|toast\??\.show\(/
      );
    }

    const galleryCode = readRel("src/ui/screens/galleryScreen.js");
    const shareCode = readRel("src/ui/screens/galleryShareAction.js");
    expect((galleryCode.match(/onToast\?\.\(/g) || []).length).toBe(1); // delete undo
    expect((shareCode.match(/onToast\?\.\(/g) || []).length).toBe(5); // download ok/err, share pass-through + fallback ok/err
  });

  it("restricts #34D399 strictly to Camera locked/level and Gallery >=85%/X-Ray", () => {
    const allowedEmeraldFiles = new Set([
      "src/core/galleryV2Logic.js",
      "src/ui/screens/cameraCaptureFx.js",
      "src/ui/screens/cameraGuidesOverlay.js",
      "src/ui/screens/cameraViewHelpers.js",
      "src/ui/screens/galleryViewHelpers.js",
      "src/ui/overlayStyleRenderer.js",
      "styles/camera.css",
      "styles/cameraFx.css",
      "styles/cameraGuides.css",
      "styles/cameraHeader.css",
      "styles/cameraPitchGauge.css",
      "styles/gallery.css",
      "styles/galleryXray.css",
      "styles/welcomeTrainers.css"
    ]);

    for (const absPath of [
      ...listCodeFiles("src", [".js"]),
      ...listCodeFiles("styles", [".css"])
    ]) {
      const rel = path.relative(ROOT, absPath).replace(/\\/g, "/");
      const lines = fs.readFileSync(absPath, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (!/#34d399|52,\s*211,\s*153/i.test(line)) return;
        if (/без\s+#34d399|no\s+#34d399/i.test(line)) return;
        expect(allowedEmeraldFiles.has(rel), `Unexpected #34D399 in ${rel}:${idx + 1}`).toBe(true);
      });
    }
  });

  it("forbids 'Фронт' and 'Тыл' in UI copy and index.html", () => {
    const uiFiles = [
      ...listCodeFiles("src/ui", [".js"]),
      "src/core/cameraSwitchLogic.js",
      "index.html"
    ].map((f) => (path.isAbsolute(f) ? f : path.join(ROOT, f)));

    for (const absPath of uiFiles) {
      const rel = path.relative(ROOT, absPath).replace(/\\/g, "/");
      const lines = fs.readFileSync(absPath, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/без\s+«?фронт/i.test(line)) return;
        expect(line, `Forbidden camera label in ${rel}:${idx + 1}`).not.toMatch(/фронт|тыл/i);
      });
    }
  });
});

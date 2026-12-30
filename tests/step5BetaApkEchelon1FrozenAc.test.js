/* global document */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import {
  APP_VERSION,
  SUPPORT_ISSUE_URL,
  formatDiagnosticsReport
} from "../src/core/diagnosticsLogic.js";
import { t } from "../src/core/i18n.js";
import { setActiveCameraAdapter } from "../src/services/cameraSessionAdapter.js";
import { getCapacitorGlobal, setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import * as clipboardService from "../src/services/clipboardService.js";
import {
  collectDiagnosticsSnapshot,
  recordDiagnosticError
} from "../src/services/diagnosticsService.js";
import { createNativeCameraSessionAdapter } from "../src/services/nativeCameraSessionAdapter.js";
import { clearShots, getState, updateSettings } from "../src/state/store.js";
import { createDiagnosticsSection } from "../src/ui/screens/settingsDiagnosticsSection.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { installNativeCameraBridgeMock } from "./helpers/nativeCameraBridgeMock.js";
import { clickEl, makeSettingsActions, qEl, setupWave2Dom } from "./wave2AuditTestHelpers.js";

const ROOT = resolve(process.cwd());
const CYRILLIC_RE = /[А-Яа-яЁё]/;
const flushMicro = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

/** @param {string} dir @param {string} targetName @param {string[]} out */
function findFilesByName(dir, targetName, out = []) {
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) findFilesByName(full, targetName, out);
    else if (ent.isFile() && ent.name.toLowerCase() === targetName.toLowerCase()) out.push(full);
  }
  return out;
}

afterEach(() => {
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  updateSettings({ ...DEFAULT_SETTINGS });
  clearShots();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Pozy Beta v1.5 — Echelon 1 Frozen Acceptance Cases (AC-907..AC-912)", () => {
  it("AC-907: records native initPoseEngine, cameraTrackEnded, mlStatusChanged & captureShot failures without consecutive duplicates", async () => {
    const mock = installNativeCameraBridgeMock({ mlDelegate: "gpu" });
    mock.cameraPlugin.initPoseEngine.mockResolvedValueOnce({
      status: "error",
      delegate: "error",
      fallbackReason: "gpu_init_error",
      message: "init_failed"
    });
    const adapter = createNativeCameraSessionAdapter({
      cameraPlugin: /** @type {any} */ (mock.cameraPlugin)
    });

    await adapter.initPoseEngine(() => {});
    let snap = await collectDiagnosticsSnapshot();
    expect(snap.errors.some((e) => e.message.includes("gpu_init_error"))).toBe(true);

    const started = await adapter.start({ preferredFacingMode: "environment", connectGen: 11 });
    expect(started.ok).toBe(true);

    mock.emitMlStatus({
      status: "error",
      fallbackReason: "gpu_runtime_error",
      message: "gpu_runtime_error"
    });
    mock.emitMlStatus({
      status: "error",
      fallbackReason: "gpu_runtime_error",
      message: "gpu_runtime_error"
    });
    snap = await collectDiagnosticsSnapshot();
    const runtimeErrs = snap.errors.filter((e) => e.message.includes("gpu_runtime_error"));
    expect(runtimeErrs).toHaveLength(1);

    mock.cameraPlugin.captureShot.mockResolvedValueOnce(
      /** @type {any} */ ({ ok: false, error: "capture_busy" })
    );
    await adapter.captureShot({ mirrorCamera: false, facingMode: "environment" });
    mock.cameraPlugin.captureShot.mockRejectedValueOnce(new Error("capture_io_fail"));
    await adapter.captureShot({ mirrorCamera: false, facingMode: "environment" });

    mock.emitTrackEnded({
      sessionId: 1,
      connectGen: 11,
      reason: "camera_busy"
    });

    snap = await collectDiagnosticsSnapshot();
    expect(snap.errors.some((e) => e.message.includes("capture_busy"))).toBe(true);
    expect(snap.errors.some((e) => e.message.includes("capture_io_fail"))).toBe(true);
    expect(snap.errors.some((e) => e.message.includes("camera_busy"))).toBe(true);
    adapter.dispose();
  });

  it("AC-908: formats idle native device/Android/GPU/lenses diagnostics, sanitizes nested/path/URI/URL errors & keeps web report intact", async () => {
    const mock = installNativeCameraBridgeMock({ mlDelegate: "gpu", torchSupported: true });
    mock.cameraPlugin.getDiagnostics.mockResolvedValueOnce(
      /** @type {any} */ ({
        permission: "granted",
        cameraStack: "camerax",
        mlDelegate: "gpu",
        gpuFallbackReason: null,
        torchSupported: true,
        deviceModel: "vivo V2324A",
        androidVersion: "Android 17 (API 37)",
        appVersionName: "1.5.0-beta.1",
        appVersionCode: 3,
        glRenderer: "Immortalis-G720",
        availableLenses: ["0.5x", "1x", "2x"],
        zoomRange: "0.5x-10.0x",
        cameraCount: { rear: 2, front: 1 }
      })
    );
    setActiveCameraAdapter(null);

    recordDiagnosticError("camera", {
      code: "E_CAM_HAL",
      message: "Open failed at /data/user/0/app.pozy.posematch/cache/pozy_shots/a.jpg",
      nested: {
        secret: "NEVER_LEAK_NESTED_JSON",
        uri: "content://media/external/images/media/99"
      }
    });
    recordDiagnosticError(
      "share",
      "Bad C:\\Users\\deniz\\key.jks file:///storage/emulated/0/DCIM/p.jpg data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD https://example.com/p?token=SECRET123#pose=v1.SECRETPOSE"
    );

    const snap = await collectDiagnosticsSnapshot();
    const ru = formatDiagnosticsReport(snap, "RU");
    const en = formatDiagnosticsReport(snap, "EN");

    for (const report of [ru, en]) {
      expect(report).toContain("1.5.0-beta.1");
      expect(report).toContain("vivo V2324A");
      expect(report).toContain("Android 17 (API 37)");
      expect(report).toContain("Immortalis-G720");
      expect(report).toContain("0.5x");
      expect(report).toContain("2x");
      expect(report).toContain("0.5x-10.0x");
      expect(report).not.toContain("NEVER_LEAK_NESTED_JSON");
      expect(report).not.toContain("content://");
      expect(report).not.toContain("/data/user/");
      expect(report).not.toContain("C:\\Users\\");
      expect(report).not.toContain("file:///");
      expect(report).not.toContain("data:image/");
      expect(report).not.toContain("SECRET123");
      expect(report).not.toContain("SECRETPOSE");
    }
    expect(en).not.toMatch(CYRILLIC_RE);

    const webReport = formatDiagnosticsReport(
      {
        appVersion: APP_VERSION,
        cacheName: "posematch-shell-v7",
        userAgent: "Mozilla/5.0",
        platform: "Win32",
        webgl: "webgl2",
        camera: "available (permission: granted)",
        backend: "web",
        nativeEngine: null,
        flash: null,
        serviceWorker: "active",
        errors: []
      },
      "RU"
    );
    expect(APP_VERSION).toBe("Pozy v1.3");
    expect(webReport).toContain("Pozy v1.3 (posematch-shell-v7)");
    expect(webReport).not.toContain("Immortalis");
  });

  it("AC-909: shows Diagnostics immediately in native APK (unhidable by 5 taps) with native beta label while preserving web 5-tap gate", () => {
    setupWave2Dom();
    const webRoot = document.createElement("section");
    const webScreen = createSettingsScreen(webRoot, makeSettingsActions());
    webScreen.render(getState());
    const webDiagWrap = qEl(webRoot, ".set-diagnostics-wrap");
    expect(webDiagWrap?.hidden).toBe(true);
    expect(webDiagWrap?.getAttribute("aria-hidden")).toBe("true");
    expect(qEl(webRoot, ".pozy-settings-title")?.textContent).toBe("Pozy v1.3");
    webScreen.destroy();

    installNativeCameraBridgeMock();
    setupWave2Dom();
    const nativeRoot = document.createElement("section");
    const nativeScreen = createSettingsScreen(nativeRoot, makeSettingsActions());
    nativeScreen.render(getState());
    const nativeDiagWrap = qEl(nativeRoot, ".set-diagnostics-wrap");
    expect(nativeDiagWrap?.hidden).toBe(false);
    expect(nativeDiagWrap?.getAttribute("aria-hidden")).toBe("false");
    expect(qEl(nativeRoot, ".pozy-settings-title")?.textContent).toContain("1.5");

    for (let i = 0; i < 5; i += 1) clickEl(nativeRoot, ".pozy-settings-card");
    expect(nativeDiagWrap?.hidden).toBe(false);
    expect(nativeDiagWrap?.getAttribute("aria-hidden")).toBe("false");
    nativeScreen.destroy();
  });

  it("AC-910: routes report-issue to Telegram @kaskadiad (RU/EN) and uses Share fallback with cancel/missing/destroy guards", async () => {
    expect(SUPPORT_ISSUE_URL).toBe("https://t.me/kaskadiad");
    expect(t("set.diagIssueSub", "RU")).toContain("@kaskadiad");
    expect(t("set.diagIssueSub", "RU")).not.toContain("GitHub");
    expect(t("set.diagIssueSub", "EN")).toContain("@kaskadiad");
    expect(t("set.diagIssueSub", "EN")).not.toContain("GitHub");
    expect(t("set.diagIssueSub", "EN")).not.toMatch(CYRILLIC_RE);

    installNativeCameraBridgeMock();
    const shareMock = vi.fn(async () => ({ activityType: "org.telegram.messenger" }));
    const cap = getCapacitorGlobal();
    setCapacitorGlobalForTest({
      ...cap,
      Plugins: { ...(cap?.Plugins || {}), Share: { share: shareMock } }
    });
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(false);

    setupWave2Dom();
    const onToast = vi.fn();
    const sec = createDiagnosticsSection({ onToast });
    const issueLink = /** @type {HTMLAnchorElement} */ (
      qEl(sec.el, '[data-action="report-issue"]')
    );
    expect(issueLink.href).toBe("https://t.me/kaskadiad");

    clickEl(sec.el, '[data-action="copy-diagnostics"]');
    await flushMicro();
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ star: true })
    );

    onToast.mockClear();
    shareMock.mockRejectedValueOnce(
      Object.assign(new Error("Share canceled"), { name: "AbortError" })
    );
    clickEl(sec.el, '[data-action="copy-diagnostics"]');
    await flushMicro();
    expect(onToast).not.toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ star: true })
    );

    onToast.mockClear();
    setCapacitorGlobalForTest({
      ...cap,
      Plugins: { ...(cap?.Plugins || {}), Share: undefined }
    });
    clickEl(sec.el, '[data-action="copy-diagnostics"]');
    await flushMicro();
    expect(onToast).toHaveBeenCalledWith(
      t("set.diagCopyErr", "RU"),
      expect.objectContaining({ tone: "error" })
    );

    onToast.mockClear();
    const lateShare = vi.fn(async () => ({}));
    setCapacitorGlobalForTest({
      ...cap,
      Plugins: { ...(cap?.Plugins || {}), Share: { share: lateShare } }
    });
    /** @type {(v: boolean) => void} */
    let resolveCopy = () => {};
    vi.spyOn(clipboardService, "copyTextSafe").mockImplementationOnce(
      () => new Promise((res) => void (resolveCopy = res))
    );
    clickEl(sec.el, '[data-action="copy-diagnostics"]');
    sec.destroy();
    resolveCopy(false);
    await flushMicro();
    expect(lateShare).not.toHaveBeenCalled();
    expect(onToast).not.toHaveBeenCalled();
  });

  it("AC-911: replaces all Capacitor splash/icon stubs with Variant B Pozy adaptive/monochrome icons and dark splash without white flash", () => {
    const resDir = join(ROOT, "android", "app", "src", "main", "res");
    expect(findFilesByName(resDir, "splash.png")).toEqual([]);
    expect(existsSync(join(resDir, "drawable", "splash.xml"))).toBe(true);
    expect(existsSync(join(resDir, "drawable", "ic_launcher_background.xml"))).toBe(true);
    expect(existsSync(join(resDir, "drawable", "ic_launcher_monochrome.xml"))).toBe(true);
    expect(existsSync(join(resDir, "values", "colors.xml"))).toBe(true);
    expect(existsSync(join(resDir, "values-v31", "styles.xml"))).toBe(true);

    for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
      const xml = readFileSync(join(resDir, "mipmap-anydpi-v26", name), "utf8");
      expect(xml).toContain('android:drawable="@drawable/ic_launcher_monochrome"');
    }

    const bgColorXml = readFileSync(join(resDir, "values", "ic_launcher_background.xml"), "utf8");
    expect(bgColorXml.toUpperCase()).not.toContain("#FFFFFF");
    expect(bgColorXml.toUpperCase()).toContain("#0E1014");

    const stylesXml = readFileSync(join(resDir, "values", "styles.xml"), "utf8");
    const stylesV31Xml = readFileSync(join(resDir, "values-v31", "styles.xml"), "utf8");
    expect(stylesXml).not.toContain("DayNight");
    expect(stylesXml).toContain("Theme.AppCompat.NoActionBar");
    expect(stylesXml).toContain("android:windowBackground");
    expect(stylesXml).toContain("windowSplashScreenBackground");
    expect(stylesXml).toContain("postSplashScreenTheme");
    expect(stylesV31Xml).toContain("android:windowSplashScreenBackground");

    const mainKt = readFileSync(
      join(
        ROOT,
        "android",
        "app",
        "src",
        "main",
        "java",
        "app",
        "pozy",
        "posematch",
        "MainActivity.kt"
      ),
      "utf8"
    );
    const idxSplash = mainKt.indexOf("installSplashScreen()");
    const idxSuper = mainKt.indexOf("super.onCreate(savedInstanceState)");
    expect(idxSplash).toBeGreaterThan(-1);
    expect(idxSplash).toBeLessThan(idxSuper);
    expect(mainKt).toContain("SystemBarStyle.dark");
    expect(mainKt).toContain("0xFF0E1014.toInt()");

    const genScript = readFileSync(join(ROOT, "scripts", "generate-android-icons.mjs"), "utf8");
    expect(genScript).toContain("0.93");
    expect(genScript).toContain("33");
  });

  it("AC-912: enforces release signing config outside Git, R8 minify+shrinkResources, 16KB ELF/7-DEX verifier & Telegram egress allowlist", () => {
    const gradle = readFileSync(join(ROOT, "android", "app", "build.gradle"), "utf8");
    expect(gradle).toMatch(/versionCode\s+3\b/);
    expect(gradle).toContain('versionName "1.5.0-beta.1"');
    expect(gradle).toContain("minifyEnabled true");
    expect(gradle).toContain("shrinkResources true");
    expect(gradle).toContain("signingConfigs");
    expect(gradle).toContain("keystore.properties");
    expect(gradle).toContain("POZY_KEYSTORE_PATH");
    expect(gradle).toContain("GradleException");

    const gitignore = readFileSync(join(ROOT, ".gitignore"), "utf8");
    for (const pat of ["android/keystore.properties", "*.jks", "*.keystore", "_releases/"]) {
      expect(gitignore).toContain(pat);
    }

    const verifier = readFileSync(join(ROOT, "scripts", "verify-apk-release.mjs"), "utf8");
    expect(verifier).toContain("16384");
    expect(verifier).toContain("45");
    for (const cls of [
      "PozyNativeCameraPlugin",
      "PozyNativeVisionPlugin",
      "PozyNativeMediaPlugin",
      "PozyShareIntentPlugin",
      "AppPlugin",
      "HapticsPlugin",
      "SharePlugin"
    ]) {
      expect(verifier).toContain(cls);
    }

    const egress = readFileSync(join(ROOT, "scripts", "guardrails-egress.mjs"), "utf8");
    expect(egress).toContain('"t.me"');
    expect(egress).toContain('"/kaskadiad"');
  });
});

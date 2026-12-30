import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageCapacitorWww } from "../scripts/build-capacitor-www.mjs";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { collectDiagnosticsSnapshot } from "../src/services/diagnosticsService.js";
import { registerPwaServiceWorker } from "../src/services/pwaService.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const STAGE_SCRIPT = join(ROOT, "scripts", "build-capacitor-www.mjs");

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 3 Capacitor Shell: build-capacitor-www.mjs", () => {
  it("stages strictly runtime assets into os.tmpdir() and passes --check audit", () => {
    const tmpOut = mkdtempSync(join(tmpdir(), "pozy-shell-www-"));
    try {
      const staged = stageCapacitorWww({ rootDir: ROOT, outDir: tmpOut });
      expect(staged.ok).toBe(true);
      expect(staged.violations).toEqual([]);
      expect(staged.copiedCount).toBeGreaterThan(50);

      for (const rel of [
        "index.html",
        "manifest.webmanifest",
        "icons/icon-192.png",
        "styles/tokens.css",
        "src/main.js",
        "assets/images/pose-stand-straight.webp",
        "assets/packs",
        "assets/voice/ru/hold.mp3"
      ]) {
        expect(existsSync(join(tmpOut, rel)), rel).toBe(true);
      }
      for (const banned of [
        "tests",
        "scripts",
        "e2e",
        ".agents",
        "android",
        "node_modules",
        "sw.js",
        "package.json",
        "package-lock.json",
        "GEMINI.md",
        ".gitignore"
      ]) {
        expect(existsSync(join(tmpOut, banned)), banned).toBe(false);
      }

      const checked = stageCapacitorWww({ rootDir: ROOT, outDir: tmpOut, checkOnly: true });
      expect(checked).toEqual({ ok: true, copiedCount: 0, violations: [] });

      // Inject dev/temp artifacts and verify checkOnly catches every violation
      writeFileSync(join(tmpOut, "sw.js"), "// banned", "utf8");
      writeFileSync(join(tmpOut, "README.md"), "# banned", "utf8");
      writeFileSync(join(tmpOut, "notes.tmp"), "tmp", "utf8");
      writeFileSync(join(tmpOut, "src", "old.bak.js"), "bak", "utf8");
      mkdirSync(join(tmpOut, "tests"), { recursive: true });
      writeFileSync(join(tmpOut, "tests", "a.test.js"), "", "utf8");

      const dirty = stageCapacitorWww({ rootDir: ROOT, outDir: tmpOut, checkOnly: true });
      expect(dirty.ok).toBe(false);
      expect(dirty.violations.some((v) => v.includes("sw.js"))).toBe(true);
      expect(dirty.violations.some((v) => v.includes("README.md"))).toBe(true);
      expect(dirty.violations.some((v) => v.includes("notes.tmp"))).toBe(true);
      expect(dirty.violations.some((v) => v.includes("old.bak.js"))).toBe(true);
      expect(dirty.violations.some((v) => v.includes("tests"))).toBe(true);
    } finally {
      rmSync(tmpOut, { recursive: true, force: true });
    }
  });

  it("supports CLI --out-dir and --check and refuses unsafe rootDir target", () => {
    const unsafe = stageCapacitorWww({ rootDir: ROOT, outDir: ROOT });
    expect(unsafe.ok).toBe(false);
    expect(unsafe.violations.length).toBeGreaterThan(0);

    const tmpOut = mkdtempSync(join(tmpdir(), "pozy-shell-cli-"));
    try {
      const stageOut = execFileSync(process.execPath, [STAGE_SCRIPT, `--out-dir=${tmpOut}`], {
        cwd: ROOT,
        encoding: "utf8"
      });
      expect(stageOut).toContain("STAGED");

      const checkOut = execFileSync(
        process.execPath,
        [STAGE_SCRIPT, `--out-dir=${tmpOut}`, "--check"],
        { cwd: ROOT, encoding: "utf8" }
      );
      expect(checkOut).toContain("CHECK PASS");

      writeFileSync(join(tmpOut, "sw.js"), "// stray", "utf8");
      expect(() =>
        execFileSync(process.execPath, [STAGE_SCRIPT, `--out-dir=${tmpOut}`, "--check"], {
          cwd: ROOT,
          encoding: "utf8",
          stdio: "pipe"
        })
      ).toThrow();
    } finally {
      rmSync(tmpOut, { recursive: true, force: true });
    }
  });
});

describe("Step 3 Capacitor Shell: pwaService.js native gate & web parity", () => {
  it("unregisters stale SWs in native Capacitor and survives getRegistrations / unregister errors", async () => {
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {}
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const register = vi.fn(async () => ({}));
    const unregFail = vi.fn(async () => {
      throw new Error("unregister boom");
    });
    const unregOk = vi.fn(async () => true);

    vi.stubGlobal("window", {
      isSecureContext: true,
      location: { protocol: "https:", hostname: "localhost" },
      addEventListener: vi.fn()
    });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        register,
        getRegistrations: vi.fn(async () => [{ unregister: unregFail }, { unregister: unregOk }])
      }
    });
    vi.stubGlobal("document", { readyState: "complete" });

    expect(await registerPwaServiceWorker()).toBe(false);
    expect(register).not.toHaveBeenCalled();
    expect(unregFail).toHaveBeenCalledTimes(1);
    expect(unregOk).toHaveBeenCalledTimes(1);

    // Rejecting getRegistrations is caught cleanly
    vi.stubGlobal("navigator", {
      serviceWorker: {
        register,
        getRegistrations: vi.fn(async () => {
          throw new Error("sw unavailable");
        })
      }
    });
    expect(await registerPwaServiceWorker()).toBe(false);
    expect(register).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
  });

  it("preserves web PWA registration behavior outside native Capacitor", async () => {
    setCapacitorGlobalForTest(null);
    const register = vi.fn(async () => ({}));
    vi.stubGlobal("window", {
      isSecureContext: true,
      location: { protocol: "https:", hostname: "darkmiso2-png.github.io" },
      addEventListener: vi.fn()
    });
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    vi.stubGlobal("document", { readyState: "complete" });

    expect(await registerPwaServiceWorker()).toBe(true);
    expect(register).toHaveBeenCalledWith("./sw.js", { scope: "./", type: "module" });

    register.mockClear();
    vi.stubGlobal("window", {
      isSecureContext: false,
      location: { protocol: "http:", hostname: "192.168.1.2" },
      addEventListener: vi.fn()
    });
    expect(await registerPwaServiceWorker()).toBe(false);
    expect(register).not.toHaveBeenCalled();
  });
});

describe("Step 3 Capacitor Shell: diagnosticsService.js native status & web parity", () => {
  it("reports disabled (native) and capacitor-<platform> in native Capacitor runtime", async () => {
    vi.stubGlobal("navigator", {
      userAgent: "PozyAndroidWebView/1.0",
      platform: "Linux armv8l",
      serviceWorker: { controller: {} }
    });
    vi.stubGlobal("document", { createElement: vi.fn(() => null) });

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {}
    });
    const androidSnap = await collectDiagnosticsSnapshot();
    expect(androidSnap.serviceWorker).toBe("disabled (native)");
    expect(androidSnap.platform).toBe("capacitor-android");

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "ios",
      Plugins: {}
    });
    const iosSnap = await collectDiagnosticsSnapshot();
    expect(iosSnap.serviceWorker).toBe("disabled (native)");
    expect(iosSnap.platform).toBe("capacitor-ios");
  });

  it("preserves web platform and Service Worker status when not running in native Capacitor", async () => {
    setCapacitorGlobalForTest(null);
    vi.stubGlobal("navigator", {
      userAgent: "WebBrowser/1.0",
      platform: "Win32",
      userAgentData: { platform: "Windows" },
      serviceWorker: { controller: {} }
    });
    vi.stubGlobal("document", { createElement: vi.fn(() => null) });

    const webSnap = await collectDiagnosticsSnapshot();
    expect(webSnap.platform).toBe("Windows");
    expect(webSnap.serviceWorker).toBe("active");
  });
});

describe("Step 3 Capacitor Shell: Android static config invariants", () => {
  it("AndroidManifest.xml enforces back callback off, deep links, share intents, CAMERA, and 0 storage perms", () => {
    const manifest = readFileSync(
      join(ROOT, "android", "app", "src", "main", "AndroidManifest.xml"),
      "utf8"
    );

    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:enableOnBackInvokedCallback="false"');
    expect(manifest).toContain('android:name=".MainActivity"');

    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(pkg.dependencies?.["@capacitor/filesystem"]).toBeUndefined();

    expect(
      stageCapacitorWww({ rootDir: ROOT, outDir: join(ROOT, "src"), checkOnly: true }).ok
    ).toBe(false);
    expect(manifest).toContain('android:launchMode="singleTask"');
    expect(manifest).toContain('android:exported="true"');
    expect(manifest).toContain('android:name="android.intent.action.MAIN"');
    expect(manifest).toContain('android:name="android.intent.category.LAUNCHER"');

    // Separate ACTION_VIEW filters (no cross-match of pathPrefix onto pozy://open, no autoVerify)
    const intentFilters = manifest.match(/<intent-filter>[\s\S]*?<\/intent-filter>/g) || [];
    const customView = intentFilters.find(
      (f) => f.includes("android.intent.action.VIEW") && f.includes('scheme="pozy"')
    );
    const httpsView = intentFilters.find(
      (f) =>
        f.includes("android.intent.action.VIEW") && f.includes('host="darkmiso2-png.github.io"')
    );
    expect(customView).toContain('android:name="android.intent.category.DEFAULT"');
    expect(customView).toContain('android:name="android.intent.category.BROWSABLE"');
    expect(customView).toContain('android:host="open"');
    expect(customView).not.toContain("pathPrefix");

    expect(httpsView).toContain('android:name="android.intent.category.DEFAULT"');
    expect(httpsView).toContain('android:name="android.intent.category.BROWSABLE"');
    expect(httpsView).toContain('android:scheme="https"');
    expect(httpsView).toContain('android:pathPrefix="/Posematch"');
    expect(manifest).not.toContain("autoVerify");

    // Share intent filters
    expect(manifest).toContain('android:name="android.intent.action.SEND"');
    expect(manifest).toContain('android:name="android.intent.action.SEND_MULTIPLE"');
    expect(manifest).toContain('android:mimeType="image/*"');

    // Permissions & hardware features
    expect(manifest).toContain('android:name="android.permission.INTERNET"');
    expect(manifest).toContain('android:name="android.permission.CAMERA"');
    expect(manifest).toMatch(
      /uses-feature[^>]+android:name="android\.hardware\.camera"[^>]+android:required="false"/
    );
    expect(manifest).toMatch(
      /uses-feature[^>]+android:name="android\.hardware\.camera\.front"[^>]+android:required="false"/
    );

    // Strictly zero storage permissions
    for (const forbidden of [
      "READ_MEDIA_IMAGES",
      "READ_MEDIA_VIDEO",
      "READ_MEDIA_VISUAL_USER_SELECTED",
      "WRITE_EXTERNAL_STORAGE",
      "READ_EXTERNAL_STORAGE",
      "MANAGE_EXTERNAL_STORAGE"
    ]) {
      expect(manifest, forbidden).not.toContain(forbidden);
    }
  });

  it("file_paths.xml exposes only pozy_shots/ and pozy_share_out/ under cache-path", () => {
    const filePaths = readFileSync(
      join(ROOT, "android", "app", "src", "main", "res", "xml", "file_paths.xml"),
      "utf8"
    );
    expect(filePaths).toContain('<cache-path name="pozy_shots" path="pozy_shots/" />');
    expect(filePaths).toContain('<cache-path name="pozy_share_out" path="pozy_share_out/" />');
    expect(filePaths).not.toContain('path="."');
    expect(filePaths).not.toContain("external-path");
    expect(filePaths).not.toContain("pozy_share_inbox");
    const entryMatches = filePaths.match(/<[a-z-]+-path\b/g) || [];
    expect(entryMatches).toHaveLength(2);
  });

  it("MainActivity.kt registers custom plugins before super.onCreate, keeps EdgeToEdge, and removes MainActivity.java", () => {
    const javaDir = join(ROOT, "android", "app", "src", "main", "java", "app", "pozy", "posematch");
    expect(existsSync(join(javaDir, "MainActivity.java"))).toBe(false);

    const kt = readFileSync(join(javaDir, "MainActivity.kt"), "utf8");
    expect(kt).toContain("package app.pozy.posematch");
    expect(kt).toContain("class MainActivity : BridgeActivity()");

    const idxMedia = kt.indexOf("registerPlugin(PozyNativeMediaPlugin::class.java)");
    const idxShare = kt.indexOf("registerPlugin(PozyShareIntentPlugin::class.java)");
    const idxSuperCreate = kt.indexOf("super.onCreate(savedInstanceState)");
    const idxEdgeToEdge = kt.indexOf("enableEdgeToEdge()");

    expect(idxMedia).toBeGreaterThan(-1);
    expect(idxShare).toBeGreaterThan(-1);
    expect(idxSuperCreate).toBeGreaterThan(-1);
    expect(idxEdgeToEdge).toBeGreaterThan(-1);
    expect(idxMedia).toBeLessThan(idxSuperCreate);
    expect(idxShare).toBeLessThan(idxSuperCreate);
    expect(idxEdgeToEdge).toBeGreaterThan(idxSuperCreate);

    expect(kt).toContain("override fun onNewIntent(intent: Intent)");
    expect(kt).toContain("super.onNewIntent(intent)");
    expect(kt).toContain("setIntent(intent)");
  });

  it("android/app/build.gradle configures arm64-v8a split, exifinterface, optimize proguard, and 0 kotlin-android plugin", () => {
    const gradle = readFileSync(join(ROOT, "android", "app", "build.gradle"), "utf8");
    expect(gradle).toContain("compileSdk = rootProject.ext.compileSdkVersion");
    expect(gradle).toContain("minSdkVersion rootProject.ext.minSdkVersion");
    expect(gradle).toContain('applicationId "app.pozy.posematch"');
    expect(gradle).toContain("include 'arm64-v8a'");
    expect(gradle).toContain("universalApk false");
    expect(gradle).toContain('implementation "androidx.exifinterface:exifinterface:1.4.0"');
    expect(gradle).toContain("proguard-android-optimize.txt");
    expect(gradle).not.toContain("kotlin-android");
    expect(gradle).not.toContain("org.jetbrains.kotlin.android");
  });
});

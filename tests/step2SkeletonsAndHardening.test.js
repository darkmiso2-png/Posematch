import { afterEach, describe, expect, it, vi } from "vitest";
import { getLocalizedPackFramingSummary, getLocalizedPoseName } from "../src/core/i18nCatalogEn.js";
import { createCustomUserPack } from "../src/core/myPacksLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  createCameraSessionAdapter,
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { collectDiagnosticsSnapshot } from "../src/services/diagnosticsService.js";
import { createWebCameraSessionAdapter } from "../src/services/webCameraSessionAdapter.js";

afterEach(() => {
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  vi.restoreAllMocks();
});

describe("Step 2 follow-up hardening (stream race, custom pose/pack i18n, backend fallback)", () => {
  it("B2: superseded legacy DI start restores active video.srcObject, stops stale tracks, mutes stale onTrackEnded, and cleans late start after stop()", async () => {
    /** @type {Array<{ resolve: (val: any) => void, onEnded?: () => void }>} */
    const calls = [];
    const video = /** @type {any} */ ({ videoWidth: 720, videoHeight: 1280, srcObject: null });
    const makeStream = () => {
      const stop = vi.fn();
      return { stop, stream: { getTracks: () => [{ stop }] } };
    };
    const [sA, sB, sC] = [makeStream(), makeStream(), makeStream()];
    const customStartStream = vi.fn(
      (_v, _id, onEnded) =>
        new Promise((resolve) => {
          calls.push({ resolve, onEnded });
        })
    );
    const customStopStream = vi.fn();
    const onTrackEnded = vi.fn();
    const adapter = createWebCameraSessionAdapter({
      video,
      startStream: customStartStream,
      stopStream: customStopStream
    });

    const okRes = (id, facing, label) => ({
      ok: true,
      deviceId: id,
      facingMode: facing,
      deviceLabel: label,
      error: null,
      errorInfo: null
    });

    const pA = adapter.start({ deviceId: "cam-a", preferredFacingMode: "user", onTrackEnded });
    const pB = adapter.start({
      deviceId: "cam-b",
      preferredFacingMode: "environment",
      onTrackEnded
    });

    video.srcObject = sB.stream;
    calls[1].resolve(okRes("cam-b", "environment", "Back"));
    await pB;

    video.srcObject = sA.stream;
    calls[0].resolve(okRes("cam-a", "user", "Front"));
    const rA = await pA;

    expect(rA).toMatchObject({ ok: false, aborted: true });
    expect(video.srcObject).toBe(sB.stream);
    expect(sA.stop).toHaveBeenCalledTimes(1);
    expect(sB.stop).not.toHaveBeenCalled();
    expect(adapter.getFacingMode()).toBe("environment");
    expect(customStopStream).not.toHaveBeenCalled();

    calls[0].onEnded?.();
    expect(onTrackEnded).not.toHaveBeenCalled();
    calls[1].onEnded?.();
    expect(onTrackEnded).toHaveBeenCalledTimes(1);

    const pC = adapter.start({ deviceId: "cam-c", preferredFacingMode: "user" });
    adapter.stop();
    video.srcObject = sC.stream;
    calls[2].resolve(okRes("cam-c", "user", "Front"));
    expect(await pC).toMatchObject({ ok: false, aborted: true });
    expect(customStopStream).toHaveBeenCalledTimes(2);
  });

  it("B5 + P2-4: preserves renamed preset IDs in EN and localizes framingSummary bidirectionally including legacy casing", () => {
    expect(
      getLocalizedPoseName(
        { id: "stand-straight", name: "My Stand", source: "preset", isCustom: false },
        "EN"
      )
    ).toBe("My Stand");
    expect(
      getLocalizedPoseName(
        { id: "stand-straight", name: "Стоя прямо", source: "preset", isCustom: false },
        "EN"
      )
    ).toBe("Standing Straight");
    expect(
      getLocalizedPoseName(
        { id: "demo-window", name: "My choreography", source: "upload", isCustom: true },
        "EN"
      )
    ).toBe("My choreography");

    const lm = createDefaultSkeleton();
    const pack = createCustomUserPack(
      "My Set",
      [
        /** @type {import("../src/core/types.js").PoseReference} */ ({
          id: "p1",
          name: "Pose 1",
          source: "upload",
          category: "fullbody",
          framing: "full",
          framingLabel: "Полный рост",
          aspect: 0.75,
          landmarks: lm,
          autoLandmarks: lm,
          autoDetected: true,
          trackingMode: "skeleton",
          imageDataUrl: "",
          createdAt: 1700000000000
        })
      ],
      1700000000000,
      "EN"
    );
    expect(getLocalizedPackFramingSummary(pack, "EN")).toBe("Full body");
    expect(getLocalizedPackFramingSummary(pack, "RU")).toBe("Полный рост");
    expect(getLocalizedPackFramingSummary("Full Body", "RU")).toBe("Полный рост");
    expect(getLocalizedPackFramingSummary("Waist Up", "RU")).toBe("По пояс");
  });

  it("P2-5: reports configured native backend after deactivate and reverts to web when native factory returns null", async () => {
    registerNativeCameraBackend(() => /** @type {any} */ ({ kind: "native" }));
    setActiveCameraAdapter(null);
    expect((await collectDiagnosticsSnapshot()).backend).toBe("native");

    registerNativeCameraBackend(() => null);
    createCameraSessionAdapter({});
    expect((await collectDiagnosticsSnapshot()).backend).toBe("web");
  });
});

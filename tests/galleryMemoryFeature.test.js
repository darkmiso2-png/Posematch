/* global document, window */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GALLERY_MAX_SHOTS } from "../src/core/constants.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  captureVideoFrameBlob,
  createShotDownloadUrl,
  revokeShotObjectUrl
} from "../src/services/shotMediaService.js";
import {
  addCapturedShot,
  clearShots,
  deleteShot,
  getState,
  navigateTo
} from "../src/state/store.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/**
 * @param {string} id
 * @param {Partial<import("../src/core/types.js").CapturedShot>} [patch]
 * @returns {import("../src/core/types.js").CapturedShot}
 */
function makeBlobShot(id, patch = {}) {
  return {
    id,
    referenceId: "preset-1",
    referenceName: "Портрет у окна",
    referenceImageDataUrl: "data:image/png;base64,REF",
    refMirrored: false,
    imageBlob: new Blob([id], { type: "image/jpeg" }),
    imageUrl: `blob:https://posematch.local/${id}`,
    score: 90,
    userLandmarks: createDefaultSkeleton(),
    refLandmarks: createDefaultSkeleton(),
    createdAt: 1700000000000,
    ...patch
  };
}

describe("shotMediaService Blob capture, download URL and ObjectURL cleanup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("captures canvas frame to Blob and creates ObjectURL", async () => {
    const mockBlob = new Blob(["jpeg-bytes"], { type: "image/jpeg" });
    const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:captured-1");
    const scaleSpy = vi.fn();

    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ translate: vi.fn(), scale: scaleSpy, drawImage: vi.fn() }),
        toBlob: (/** @type {(b: Blob) => void} */ cb) => cb(mockBlob)
      })
    });

    const video = /** @type {HTMLVideoElement} */ ({ videoWidth: 720, videoHeight: 1280 });
    const res = await captureVideoFrameBlob(video, true, "image/jpeg", 0.92);

    expect(scaleSpy).toHaveBeenCalledWith(-1, 1);
    expect(createSpy).toHaveBeenCalledWith(mockBlob);
    expect(res).toEqual({ imageBlob: mockBlob, imageUrl: "blob:captured-1" });
  });

  it("revokes only blob: ObjectURLs and creates isolated download URLs", () => {
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:download-copy");

    const shot = makeBlobShot("d1");
    const dl = createShotDownloadUrl(shot);
    expect(dl).toEqual({ href: "blob:download-copy", isObjectUrl: true });
    expect(createSpy).toHaveBeenCalledWith(shot.imageBlob);

    revokeShotObjectUrl(shot);
    expect(revokeSpy).toHaveBeenCalledWith("blob:https://posematch.local/d1");

    revokeShotObjectUrl({
      ...shot,
      imageUrl: "data:image/jpeg;base64,LEGACY"
    });
    expect(revokeSpy).toHaveBeenCalledTimes(1);
  });
});

describe("store LRU eviction, deleteShot and clearShots revoke ObjectURL", () => {
  /** @type {ReturnType<typeof vi.spyOn>} */
  let revokeSpy;

  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    });
    clearShots();
    revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  afterEach(() => {
    clearShots();
    navigateTo("camera");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("evicts oldest shots above GALLERY_MAX_SHOTS and revokes their ObjectURLs", () => {
    for (let i = 1; i <= GALLERY_MAX_SHOTS; i += 1) {
      addCapturedShot(makeBlobShot(`shot-${i}`));
    }
    expect(getState().shots).toHaveLength(GALLERY_MAX_SHOTS);
    expect(revokeSpy).not.toHaveBeenCalled();

    addCapturedShot(makeBlobShot("shot-31"));
    expect(getState().shots).toHaveLength(GALLERY_MAX_SHOTS);
    expect(getState().shots[0].id).toBe("shot-31");
    expect(getState().shots.at(-1)?.id).toBe("shot-2");
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith("blob:https://posematch.local/shot-1");
  });

  it("revokes ObjectURL on deleteShot and revokes all URLs on clearShots", () => {
    addCapturedShot(makeBlobShot("s1"));
    addCapturedShot(makeBlobShot("s2"));
    addCapturedShot(makeBlobShot("s3"));

    expect(deleteShot("s2")).toBe(true);
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith("blob:https://posematch.local/s2");

    revokeSpy.mockClear();
    expect(clearShots()).toBe(2);
    expect(getState().shots).toEqual([]);
    expect(getState().selectedShotId).toBeNull();
    expect(revokeSpy).toHaveBeenCalledTimes(2);
    expect(revokeSpy).toHaveBeenCalledWith("blob:https://posematch.local/s3");
    expect(revokeSpy).toHaveBeenCalledWith("blob:https://posematch.local/s1");
  });
});

describe("galleryScreen rendering and downloading from Blob / ObjectURL", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders preview/filmstrip from ObjectURL and downloads isolated Blob URL", () => {
    installPosesMinimalDom();
    /** @type {any} */ (window).addEventListener = vi.fn();
    /** @type {any[]} */
    const createdLinks = [];
    const baseCreateEl = document.createElement.bind(document);
    /** @type {any} */ (document).body = baseCreateEl("body");
    /** @type {any} */ (document).createElement = (/** @type {string} */ tag) => {
      const node = baseCreateEl(tag);
      if (tag === "a") {
        /** @type {any} */ (node).remove = vi.fn();
        /** @type {any} */ (node).click = vi.fn();
        createdLinks.push(node);
      }
      return node;
    };

    const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:isolated-download");
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const root = document.createElement("section");
    const screen = createGalleryScreen(root);
    const shot = makeBlobShot("ui-1");
    const state = {
      ...getState(),
      shots: [shot],
      selectedShotId: shot.id
    };

    screen.render(state);

    const thumbImg = /** @type {HTMLImageElement | null} */ (root.querySelector(".gal-thumb img"));
    expect(thumbImg?.src).toBe("blob:https://posematch.local/ui-1");
    expect(root.querySelector("#gal-counter")?.textContent).toBe("1 / 1");

    const dlBtn = /** @type {HTMLButtonElement | null} */ (root.querySelector("#gal-btn-download"));
    dlBtn?.click();

    expect(createSpy).toHaveBeenCalledWith(shot.imageBlob);
    expect(createdLinks[0].href).toBe("blob:isolated-download");
    expect(createdLinks[0].download).toMatch(/^posematch-.*-90pct-\d+\.jpg$/);
    expect(createdLinks[0].click).toHaveBeenCalledTimes(1);
    expect(revokeSpy).not.toHaveBeenCalledWith(shot.imageUrl);
    screen.cleanup();
  });
});

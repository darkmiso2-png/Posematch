/* global Blob */
import { describe, expect, it, vi } from "vitest";
import { FRAMING_LABELS } from "../src/core/constants.js";
import { IDEA_FILTERS, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { getIdeaPoseMetaEntry } from "../src/core/ideaPacksMeta.js";
import {
  buildIdeaPoseShareUrl,
  extractIdeaPoseIdFromUrl,
  stripIdeaParamFromUrl
} from "../src/core/poseQrCodec.js";
import { PHOTO_FILE_INPUT_ACCEPT } from "../src/core/trackingModeLogic.js";
import { resolveShotBlob } from "../src/services/shotMediaService.js";
import { hasStartupDeepLink } from "../src/services/welcomeStorageService.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { handleStartupIdeaPoseOpen } from "../src/ui/poseQrSheetView.js";

describe("Wave 3 Core & Catalog Boundary Tests", () => {
  it("builds, extracts, and strips #idea=<poseId> deep-links cleanly across URL shapes", () => {
    const built = buildIdeaPoseShareUrl(
      "sig-runway-walk",
      "https://pozy.app/index.html?foo=1#pose=old"
    );
    expect(built).toBe("https://pozy.app/index.html#idea=sig-runway-walk");
    expect(extractIdeaPoseIdFromUrl(built)).toBe("sig-runway-walk");
    expect(extractIdeaPoseIdFromUrl("https://pozy.app/?idea=sig-runway-walk")).toBe(
      "sig-runway-walk"
    );
    expect(extractIdeaPoseIdFromUrl("https://pozy.app/#idea=%20%20")).toBeNull();
    expect(extractIdeaPoseIdFromUrl("https://pozy.app/#other=1")).toBeNull();
    expect(extractIdeaPoseIdFromUrl("")).toBeNull();

    expect(stripIdeaParamFromUrl("https://pozy.app/app/?foo=1#idea=sig-runway-walk")).toBe(
      "https://pozy.app/app/?foo=1"
    );
    expect(stripIdeaParamFromUrl("https://pozy.app/?foo=1&idea=sig-runway-walk")).toBe(
      "https://pozy.app/?foo=1"
    );
    // Percent-encoded param key (#%69dea=...) must also be stripped cleanly
    expect(extractIdeaPoseIdFromUrl("https://pozy.app/#%69dea=edit-sil-coat")).toBe(
      "edit-sil-coat"
    );
    expect(stripIdeaParamFromUrl("https://pozy.app/#%69dea=edit-sil-coat")).toBe(
      "https://pozy.app/"
    );
  });

  it("recognizes #idea= in hasStartupDeepLink while ignoring unrelated hashes", () => {
    expect(
      hasStartupDeepLink({
        href: "https://pozy.app/#idea=sig-runway-walk",
        search: "",
        hash: "#idea=sig-runway-walk"
      })
    ).toBe(true);
    expect(
      hasStartupDeepLink({
        href: "https://pozy.app/?idea=sig-runway-walk",
        search: "?idea=sig-runway-walk",
        hash: ""
      })
    ).toBe(true);
    expect(
      hasStartupDeepLink({
        href: "https://pozy.app/#section-top",
        search: "",
        hash: "#section-top"
      })
    ).toBe(false);
  });

  it("opens skeleton, silhouette, and face catalog poses via #idea= and handles unknown pose safely", () => {
    const allPoses = IDEA_PACKS.flatMap((pack) => pack.poses.map((pose) => ({ pack, pose })));
    const sampleByMode = /** @type {const} */ (["skeleton", "silhouette", "face"]).map((mode) =>
      allPoses.find((entry) => entry.pose.trackingMode === mode)
    );
    for (const entry of sampleByMode) {
      expect(entry).toBeTruthy();
      if (!entry) continue;
      const replaceUrl = vi.fn();
      const navigateToIdeas = vi.fn();
      const openIdeaPoseDetail = vi.fn();
      const onToast = vi.fn();
      const res = handleStartupIdeaPoseOpen({
        locationHref: `https://pozy.app/#idea=${entry.pose.id}`,
        replaceUrl,
        navigateToIdeas,
        openIdeaPoseDetail,
        onToast
      });
      expect(res).toEqual({
        handled: true,
        ok: true,
        packId: entry.pack.id,
        poseId: entry.pose.id
      });
      expect(replaceUrl).toHaveBeenCalledWith("https://pozy.app/");
      expect(navigateToIdeas).toHaveBeenCalledTimes(1);
      expect(openIdeaPoseDetail).toHaveBeenCalledWith(entry.pack.id, entry.pose.id);
      expect(onToast).not.toHaveBeenCalled();
    }

    const replaceBad = vi.fn();
    const navBad = vi.fn();
    const openBad = vi.fn();
    const toastBad = vi.fn();
    const resBad = handleStartupIdeaPoseOpen({
      locationHref: "https://pozy.app/#idea=unknown-pose-999",
      replaceUrl: replaceBad,
      navigateToIdeas: navBad,
      openIdeaPoseDetail: openBad,
      onToast: toastBad
    });
    expect(resBad).toEqual({ handled: true, ok: false, error: "not_found" });
    expect(replaceBad).toHaveBeenCalledWith("https://pozy.app/");
    expect(navBad).not.toHaveBeenCalled();
    expect(openBad).not.toHaveBeenCalled();
    expect(toastBad).toHaveBeenCalledWith("Эту позу не удалось найти", { tone: "error" });

    expect(
      handleStartupIdeaPoseOpen({
        locationHref: "https://pozy.app/",
        replaceUrl: vi.fn(),
        openIdeaPoseDetail: vi.fn()
      })
    ).toEqual({ handled: false });
  });

  it("resolves shot blobs offline without fetch() across imageBlob, dataUrl, and empty inputs", async () => {
    const directBlob = new Blob(["jpg"], { type: "image/jpeg" });
    expect(
      await resolveShotBlob(/** @type {any} */ ({ id: "1", imageBlob: directBlob, imageUrl: "" }))
    ).toBe(directBlob);

    const dataShot = /** @type {any} */ ({
      id: "2",
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      imageUrl: ""
    });
    const decoded = await resolveShotBlob(dataShot);
    expect(decoded).toBeInstanceOf(Blob);
    expect(decoded?.type).toBe("image/png");

    expect(await resolveShotBlob(null)).toBeNull();
    expect(await resolveShotBlob(/** @type {any} */ ({ id: "3", imageUrl: "blob:x" }))).toBeNull();
  });

  it("enforces Wave 3 presets photoPosition, Портрет framing, Выбор Pozy filter, accept=image/*, and clean catalog copy", () => {
    const presets = createInitialState().presets;
    expect(presets).toHaveLength(6);
    for (const preset of presets) {
      expect(preset.photoPosition, preset.id).toMatch(/^\d+%\s+\d+%$/);
      if (preset.framing === "closeup") {
        expect(preset.framingLabel).toBe("Портрет");
      }
    }
    expect(FRAMING_LABELS.closeup).toBe("Портрет");
    expect(IDEA_FILTERS[1]).toEqual(["signature", "Выбор Pozy"]);
    expect(PHOTO_FILE_INPUT_ACCEPT).toBe("image/*");

    const cyrillicHyphenRe = /(?:^|[^\p{L}\p{N}])(?:70|90)-х(?=$|[^\p{L}\p{N}])/iu;
    for (const pack of IDEA_PACKS) {
      expect(pack.title).not.toMatch(cyrillicHyphenRe);
      expect(pack.description).not.toMatch(cyrillicHyphenRe);
      for (const pose of pack.poses) {
        expect(pose.name, pose.id).not.toMatch(/\([+-]?\d+°\)/);
        expect(pose.name, pose.id).not.toMatch(cyrillicHyphenRe);
        const conds = getIdeaPoseMetaEntry(pose.id)?.conditions || pack.conditions || [];
        expect(conds.length, pose.id).toBeLessThanOrEqual(4);
      }
    }
  });
});

import { renderPoseOptionsSheet } from "./posesOptionsSheetView.js";
import { renderUploadPhotoSheet } from "./posesUploadSheetView.js";

/**
 * @typedef {Object} PosesSheetDeps
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(ref: import("../core/types.js").PoseReference) => void} openCalibrationDraft
 * @property {(id: string, title: string) => { ok: boolean, error?: string }} renameCustomPose
 * @property {(id: string) => { ok: boolean, error?: string }} deleteCustomPose
 * @property {(poseId: string) => void} [onOpenShareQr]
 * @property {(fileOrLoaded: File | Blob | import("../services/imageFileService.js").LoadedImageResult) => Promise<void> | void} [openPreCrop]
 * @property {() => void} [onOpenMyPoses]
 * @property {(text: string) => void} [onToast]
 * @property {import("../core/types.js").MistLoaderController | null} [mistLoader]
 */

/**
 * Регистрирует шторки экрана «Позы» («uploadPhoto» и «poseOptions») в BottomSheet.
 * @param {{ registerView: (kind: string, renderer: import("./bottomSheet.js").SheetViewRenderer) => void }} bottomSheet
 * @param {PosesSheetDeps} deps
 */
export function registerPosesSheetViews(bottomSheet, deps) {
  bottomSheet.registerView("uploadPhoto", (panel, payload, ctx) =>
    renderUploadPhotoSheet(panel, ctx, deps, payload)
  );
  bottomSheet.registerView("poseOptions", (panel, payload, ctx) =>
    renderPoseOptionsSheet(
      panel,
      typeof payload?.poseId === "string" ? payload.poseId : "",
      ctx,
      deps
    )
  );
}

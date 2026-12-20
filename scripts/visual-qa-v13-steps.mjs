/** Steps exclusive to Pozy PWA v1.3+ that have no direct 1:1 counterpart in pozy-moc (pre-extract from visual-qa-ref.mjs). */
export const V13_ONLY_STEPS = new Set([
  "settings:v13-engine-profile",
  "poses:v13-upload-sheet-import",
  "poses:v13-upload-sheet-quota-error",
  "poses:v13-share-target-receive",
  "poses:v13-precrop-crop",
  "calibration:v13-calib-mode-skeleton",
  "calibration:v13-calib-mode-silhouette",
  "calibration:v13-calib-ghost-raster",
  "calibration:v13-calib-unclump-swap",
  "calibration:v13-calib-mode-portrait",
  "calibration:v13-calib-no-human-gate",
  "camera:v13-cam-portrait-guide",
  "camera:v13-cam-target-pitch",
  "camera:v13-cam-smart-burst",
  "camera:v13-cam-playlist-anchor",
  "camera:v13-camera-dock-clean",
  "camera:v13-camera-portrait-dock",
  "camera:v13-camera-nopose-ideas",
  "gallery:v13-gal-burst-best",
  "gallery:v13-gal-xray-breakdown",
  "gallery:v13-gallery-split-aligned"
]);

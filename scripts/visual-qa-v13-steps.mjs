/** Steps exclusive to Pozy PWA v1.3+ that have no direct 1:1 counterpart in pozy-moc (pre-extract from visual-qa-ref.mjs). */
export const V13_ONLY_STEPS = new Set([
  "settings:v13-engine-profile",
  "poses:v13-upload-sheet-import",
  "poses:v13-upload-sheet-quota-error",
  "poses:v13-share-target-receive",
  "poses:v13-precrop-crop",
  "poses:v13-precrop-splitter",
  "calibration:v13-calib-mode-skeleton",
  "calibration:v13-calib-mode-silhouette",
  "calibration:v13-calib-ghost-raster",
  "calibration:v13-calib-unclump-swap",
  "calibration:v13-calib-mode-portrait",
  "camera:v13-cam-portrait-guide",
  "camera:v13-cam-target-pitch",
  "camera:v13-cam-smart-burst",
  "camera:v13-cam-playlist-anchor",
  "gallery:v13-gal-burst-best",
  "gallery:v13-gal-xray-breakdown"
]);

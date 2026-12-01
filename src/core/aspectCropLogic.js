/**
 * Чистый DOM-free модуль расчёта центрального кропа видеокадра под выбранный формат.
 */

/**
 * Разрешает целевое соотношение сторон width / height с учётом ориентации видеопотока.
 * Явные портретные форматы ("3:4", "9:16") сохраняют портретную ориентацию,
 * а настройки "4:3" и "16:9" адаптируются к портретному/ландшафтному <video>.
 * @param {import("./types.js").CropAspectRatio | string | null | undefined} aspectRatio
 * @param {number} videoWidth
 * @param {number} videoHeight
 * @returns {number | null}
 */
function resolveTargetAspectRatio(aspectRatio, videoWidth, videoHeight) {
  if (!aspectRatio || aspectRatio === "full") return null;
  if (aspectRatio === "1:1") return 1;
  if (aspectRatio === "3:4") return 3 / 4;
  if (aspectRatio === "9:16") return 9 / 16;

  const isPortraitVideo = videoHeight > videoWidth;
  if (aspectRatio === "4:3") return isPortraitVideo ? 3 / 4 : 4 / 3;
  if (aspectRatio === "16:9") return isPortraitVideo ? 9 / 16 : 16 / 9;
  return null;
}

/**
 * Вычисляет центральный прямоугольник кропа (sx, sy, sw, sh) и целевые размеры кадра
 * без искажения пропорций и без жёсткого даунскейла (сохраняет HD-разрешение).
 * @param {number} videoWidth
 * @param {number} videoHeight
 * @param {import("./types.js").CropAspectRatio | string | null | undefined} [aspectRatio]
 * @returns {import("./types.js").AspectCropRect | null}
 */
export function computeAspectCrop(videoWidth, videoHeight, aspectRatio = "full") {
  if (
    typeof videoWidth !== "number" ||
    typeof videoHeight !== "number" ||
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0
  ) {
    return null;
  }

  const targetRatio = resolveTargetAspectRatio(aspectRatio, videoWidth, videoHeight);
  if (!targetRatio) {
    return {
      sx: 0,
      sy: 0,
      sw: videoWidth,
      sh: videoHeight,
      targetWidth: Math.max(1, Math.round(videoWidth)),
      targetHeight: Math.max(1, Math.round(videoHeight))
    };
  }

  const sourceRatio = videoWidth / videoHeight;
  let sx = 0;
  let sy = 0;
  let sw = videoWidth;
  let sh = videoHeight;

  if (Math.abs(sourceRatio - targetRatio) > 1e-6) {
    if (sourceRatio > targetRatio) {
      sh = videoHeight;
      sw = videoHeight * targetRatio;
      sx = (videoWidth - sw) / 2;
      sy = 0;
    } else {
      sw = videoWidth;
      sh = videoWidth / targetRatio;
      sx = 0;
      sy = (videoHeight - sh) / 2;
    }
  }

  return {
    sx,
    sy,
    sw,
    sh,
    targetWidth: Math.max(1, Math.round(sw)),
    targetHeight: Math.max(1, Math.round(sh))
  };
}

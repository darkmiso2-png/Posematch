import { formatCount, t } from "./i18n.js";
import { getLocalizedFramingLabel } from "./i18nCatalogEn.js";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "./ideaPacksData.js";
import {
  generateNextCustomPoseName,
  normalizePoseTitleText,
  resolveUploadedPoseName
} from "./poseNamingLogic.js";

/**
 * Определяет крупность плана позы с обратной совместимостью по category.
 * @param {Pick<import("./types.js").PoseReference, "framing" | "category"> | null | undefined} pose
 * @returns {import("./types.js").PoseFraming}
 */
export function resolvePoseFraming(pose) {
  if (pose?.framing === "full" || pose?.framing === "waist" || pose?.framing === "closeup") {
    return pose.framing;
  }
  if (pose?.category === "portrait") return "waist";
  return "full";
}

/**
 * Возвращает человекочитаемую подпись крупности плана (`RU | EN`).
 * @param {import("./types.js").PoseFraming} framing
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getFramingLabel(framing, lang = "RU") {
  return getLocalizedFramingLabel(framing, lang);
}

/**
 * Фильтрация каталога поз по вкладке и тумблеру «Избранное».
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @param {import("./types.js").HubFilter} filter
 * @param {boolean} favOnly
 * @returns {import("./types.js").PoseReference[]}
 */
export function filterPoses(poses, filter, favOnly) {
  return poses.filter((p) => {
    if (favOnly && !p.favorite) return false;
    if (filter === "all") return true;
    if (filter === "mine") return Boolean(p.isCustom);
    return resolvePoseFraming(p) === filter;
  });
}

/**
 * Переключает выбор позы в режиме серии (с сохранением порядка выбора).
 * @param {readonly string[]} currentIds
 * @param {string} poseId
 * @returns {string[]}
 */
export function toggleSeriesSelection(currentIds, poseId) {
  if (currentIds.includes(poseId)) {
    return currentIds.filter((id) => id !== poseId);
  }
  return [...currentIds, poseId];
}

/**
 * Возвращает 1-based порядковый номер позы в серии или null.
 * @param {readonly string[]} seriesIds
 * @param {string} poseId
 * @returns {number | null}
 */
export function getSeriesOrderNumber(seriesIds, poseId) {
  const idx = seriesIds.indexOf(poseId);
  return idx >= 0 ? idx + 1 : null;
}

/**
 * Склонение количества поз («1 поза», «2 позы», «5 поз» / «1 pose», «5 poses»).
 * @param {number} n
 * @param {unknown} [lang]
 * @returns {string}
 */
export function pluralPoses(n, lang = "RU") {
  return formatCount(n, "поза", "позы", "поз", "pose", "poses", lang);
}

/**
 * Очищает очередь съёмки от удалённых/отсутствующих поз и нормализует индекс.
 * @param {readonly string[]} queue
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @param {number} currentIndex
 * @returns {{ poseQueue: string[], poseQueueIndex: number }}
 */
export function sanitizePoseQueue(queue, poses, currentIndex) {
  const validIds = new Set(poses.map((p) => p.id));
  const poseQueue = [];
  const seen = new Set();
  for (const id of queue) {
    if (typeof id === "string" && validIds.has(id) && !seen.has(id)) {
      seen.add(id);
      poseQueue.push(id);
    }
  }
  if (poseQueue.length === 0) {
    return { poseQueue: [], poseQueueIndex: 0 };
  }
  const safeIdx = Number.isFinite(currentIndex) ? Math.trunc(currentIndex) : 0;
  const poseQueueIndex = Math.max(0, Math.min(poseQueue.length - 1, safeIdx));
  return { poseQueue, poseQueueIndex };
}

/**
 * Пересчитывает активную позу, серию и очередь после удаления позы из каталога.
 * @param {{
 *   poses: readonly import("./types.js").PoseReference[],
 *   deletedId: string,
 *   activeReferenceId: string | null,
 *   seriesIds: readonly string[],
 *   poseQueue: readonly string[],
 *   poseQueueIndex: number
 * }} input
 * @returns {{
 *   nextActiveId: string | null,
 *   seriesIds: string[],
 *   poseQueue: string[],
 *   poseQueueIndex: number
 * }}
 */
export function resolvePoseDeletionState(input) {
  const remaining = input.poses.filter((p) => p.id !== input.deletedId);
  const seriesIds = input.seriesIds.filter((id) => id !== input.deletedId);
  const { poseQueue, poseQueueIndex } = sanitizePoseQueue(
    input.poseQueue,
    remaining,
    input.poseQueueIndex
  );

  let nextActiveId = input.activeReferenceId;
  if (nextActiveId === input.deletedId || !remaining.some((p) => p.id === nextActiveId)) {
    nextActiveId = remaining[0]?.id ?? null;
  }

  return { nextActiveId, seriesIds, poseQueue, poseQueueIndex };
}

/**
 * Генерирует уникальное название «Моя поза N» / «My Pose N» без коллизий при удалении предыдущих.
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @param {unknown} [lang]
 * @returns {string}
 */
export function buildNextCustomPoseTitle(poses, lang = "RU") {
  return generateNextCustomPoseName(poses, lang);
}

/**
 * Валидация и нормализация названия пользовательской позы (лимит 32 символа).
 * @param {string} rawTitle
 * @param {unknown} [lang]
 * @returns {{ ok: true, title: string } | { ok: false, title: string, error: string }}
 */
export function normalizeCustomPoseTitle(rawTitle, lang = "RU") {
  const normalized = normalizePoseTitleText(rawTitle);

  if (!normalized) {
    return {
      ok: false,
      title: "",
      error: t("poses.optEnterName", lang)
    };
  }

  return { ok: true, title: normalized };
}

/**
 * Разрешает имя импортируемой позы: при пустом значении или сыром имени файла
 * возвращает инкрементальное `Моя поза N` / `My Pose N`.
 * @param {string | null | undefined} rawName
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolveImportedPoseTitle(rawName, poses, lang = "RU") {
  return resolveUploadedPoseName(rawName, poses, lang);
}

/**
 * Применяет сохранённые переопределения избранного к встроенным пресетам.
 * @param {readonly import("./types.js").PoseReference[]} presets
 * @param {Readonly<Record<string, boolean>>} overrides
 * @returns {import("./types.js").PoseReference[]}
 */
export function applyFavoriteOverrides(presets, overrides) {
  return presets.map((preset) => {
    if (Object.prototype.hasOwnProperty.call(overrides, preset.id)) {
      return { ...preset, favorite: Boolean(overrides[preset.id]) };
    }
    return preset;
  });
}

/**
 * Единая цепочка поиска позы по ID:
 * `poses` (или `savedCalibrations` + `presets`) → `myPacks[].poses` → `IDEA_PACKS[].poses` → `customPhotoPose` → `DEMO_REFERENCE_POSES`.
 * @param {string | null | undefined} id
 * @param {import("./ideasTypes.js").FindPoseByIdSources} [sources]
 * @returns {import("./types.js").PoseReference | null}
 */
export function findPoseById(id, sources = {}) {
  const targetId = typeof id === "string" ? id.trim() : "";
  if (!targetId) return null;

  const catalogPoses = Array.isArray(sources.poses)
    ? sources.poses
    : [...(sources.savedCalibrations || []), ...(sources.presets || [])];
  const inCatalog = catalogPoses.find((p) => p.id === targetId);
  if (inCatalog) return inCatalog;

  for (const pack of sources.myPacks || []) {
    const inPack = pack.poses.find((p) => p.id === targetId);
    if (inPack) return inPack;
  }

  const ideaPacks = sources.ideaPacks || IDEA_PACKS;
  for (const pack of ideaPacks) {
    const inIdea = pack.poses.find((p) => p.id === targetId);
    if (inIdea) return inIdea;
  }

  if (sources.customPhotoPose && sources.customPhotoPose.id === targetId) {
    return sources.customPhotoPose;
  }

  const demoPoses = sources.demoReferencePoses || DEMO_REFERENCE_POSES;
  const demo = demoPoses.find((p) => p.id === targetId);
  if (demo) return demo;

  return null;
}

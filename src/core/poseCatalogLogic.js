import {
  CUSTOM_POSE_DEFAULT_PREFIX,
  CUSTOM_POSE_TITLE_MAX_LENGTH,
  FRAMING_LABELS
} from "./constants.js";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "./ideaPacksData.js";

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
 * Возвращает человекочитаемую подпись крупности плана.
 * @param {import("./types.js").PoseFraming} framing
 * @returns {string}
 */
export function getFramingLabel(framing) {
  return FRAMING_LABELS[framing] || FRAMING_LABELS.full;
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
 * Склонение количества поз («1 поза», «2 позы», «5 поз»).
 * @param {number} n
 * @returns {string}
 */
export function pluralPoses(n) {
  const safe = Math.trunc(n);
  const abs = Math.abs(safe);
  const m10 = abs % 10;
  const m100 = abs % 100;
  if (m10 === 1 && m100 !== 11) return `${safe} поза`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${safe} позы`;
  return `${safe} поз`;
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
 * Генерирует уникальное название «Моя поза N» без коллизий при удалении предыдущих.
 * Если «Моя поза 1» удалена, а «Моя поза 2» есть — вернёт «Моя поза 3».
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @returns {string}
 */
export function buildNextCustomPoseTitle(poses) {
  let maxNum = 0;
  const rx = new RegExp(`^${CUSTOM_POSE_DEFAULT_PREFIX}\\s+(\\d+)$`, "i");
  for (const pose of poses) {
    const match = (pose.name || "").trim().match(rx);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `${CUSTOM_POSE_DEFAULT_PREFIX} ${maxNum + 1}`;
}

/**
 * Валидация и нормализация названия пользовательской позы (лимит 32 символа).
 * @param {string} rawTitle
 * @returns {{ ok: true, title: string } | { ok: false, title: string, error: string }}
 */
export function normalizeCustomPoseTitle(rawTitle) {
  const normalized = (typeof rawTitle === "string" ? rawTitle : "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, CUSTOM_POSE_TITLE_MAX_LENGTH)
    .trim();

  if (!normalized) {
    return {
      ok: false,
      title: "",
      error: "Введите название позы."
    };
  }

  return { ok: true, title: normalized };
}

/**
 * Разрешает имя импортируемой позы: при пустом значении или имени только из цифр
 * (например MediaStore ID `1000022405` / `1000022405.jpg`) возвращает инкрементальное `Моя поза N`.
 * @param {string | null | undefined} rawName
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @returns {string}
 */
export function resolveImportedPoseTitle(rawName, poses) {
  const raw = typeof rawName === "string" ? rawName.trim() : "";
  const stem = raw.replace(/\.[a-z0-9]{1,8}$/i, "").trim();
  if (!stem || /^\d+$/.test(stem)) {
    return buildNextCustomPoseTitle(poses);
  }
  const normalized = normalizeCustomPoseTitle(stem);
  return normalized.ok ? normalized.title : buildNextCustomPoseTitle(poses);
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

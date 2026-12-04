/**
 * @typedef {"full" | "waist" | "closeup" | "partial" | "none"} VisibilityZone
 *
 * @typedef {Object} VisibilityMaskOptions
 * @property {import("./types.js").PoseFraming | null} [framing] - Крупность плана эталона (опционально)
 * @property {number} [visibilityThreshold] - Порог видимости сустава [0..1] (по умолчанию 0.35)
 * @property {number} [boundsMargin] - Допуск выхода x/y за [0..1] (0..0.25, по умолчанию 0)
 * @property {number} [minActiveSegments] - Минимум активных сегментов для валидной маски (по умолчанию 2)
 *
 * @typedef {Object} VisibilityMask
 * @property {ReadonlySet<number>} activeJoints - Индексы видимых суставов эталона
 * @property {ReadonlySet<string>} activeSegments - ID активных сегментов (кости + `head_neck`, `torso_spine`)
 * @property {Readonly<Record<string, number>>} segmentWeights - Нормированные веса (сумма 1 при isValid, иначе пусто)
 * @property {Readonly<Record<import("./types.js").SegmentGroup, boolean>>} activeGroups - Активность групп сегментов
 * @property {VisibilityZone} detectedZone - Автоопределённая видимая зона
 * @property {import("./types.js").PoseFraming} effectiveFraming - Крупность плана для подсказок и 3D-анализа
 * @property {number} activeJointCount - Число активных суставов
 * @property {number} activeSegmentCount - Число активных сегментов
 * @property {boolean} isValid - true, если активных сегментов >= minActiveSegments
 */

export {};

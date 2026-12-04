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
 *
 * @typedef {"hips" | "shoulders" | "none"} RetargetAnchor
 *
 * @typedef {Object} BodySegmentRatios
 * @property {number} shoulders - Коэффициент ширины плеч
 * @property {number} hips - Коэффициент ширины таза
 * @property {number} torso - Коэффициент длины торса
 * @property {number} headNeck - Коэффициент отрезка шея-голова
 * @property {number} upperArm - Коэффициент длины плечевой кости
 * @property {number} forearm - Коэффициент длины предплечья
 * @property {number} thigh - Коэффициент длины бедра
 * @property {number} shin - Коэффициент длины голени
 *
 * @typedef {Object} RetargetOptions
 * @property {number} [emaAlpha] - Коэффициент EMA-сглаживания (0.01..1, по умолчанию 0.2)
 * @property {number} [minRatio] - Нижний предел масштабирования сегмента (по умолчанию 0.65)
 * @property {number} [maxRatio] - Верхний предел масштабирования сегмента (по умолчанию 1.55)
 * @property {number} [minBoneLength] - Минимальная изотропная длина кости (по умолчанию 1e-4)
 * @property {number} [visibilityThreshold] - Порог видимости сустава пользователя (по умолчанию 0.35)
 * @property {number} [boundsMargin] - Допуск выхода координат пользователя за [0..1] (по умолчанию 0.05)
 *
 * @typedef {Object} BodyRatioState
 * @property {boolean} initialized - Инициализирован ли EMA-буфер пропорций
 * @property {string | null} refId - Идентификатор текущего эталона для автосброса при смене позы
 * @property {RetargetAnchor} anchor - Текущий корневой якорь кинематической цепи
 * @property {BodySegmentRatios} ratios - Сглаженные коэффициенты длин сегментов
 *
 * @typedef {Object} RetargetInput
 * @property {import("./types.js").JointPoint[] | null | undefined} refLandmarks - Эталонный скелет (после зеркалирования)
 * @property {import("./types.js").JointPoint[] | null | undefined} userLandmarks - Скелет пользователя в кадре
 * @property {VisibilityMask | null} [visibilityMask] - Предвычисленная маска видимости эталона
 * @property {number} refAspect - Соотношение сторон эталона (width / height)
 * @property {number} videoAspect - Соотношение сторон кадра камеры (width / height)
 * @property {string | null} [refId] - ID эталонной позы для сброса EMA при переключении
 * @property {import("./types.js").PoseFraming | null} [framing] - Крупность плана эталона (если маска не передана)
 *
 * @typedef {Object} RetargetResult
 * @property {import("./types.js").JointPoint[]} landmarks - Ретаргетированный (или исходный при fallback) скелет
 * @property {boolean} applied - Применён ли ретаргетинг пропорций на этом кадре
 * @property {RetargetAnchor} anchor - Выбранный корневой якорь ("hips" | "shoulders" | "none")
 * @property {Readonly<BodySegmentRatios>} ratios - Актуальные сглаженные коэффициенты сегментов
 *
 * @typedef {0 | 90 | 180 | 270} SweepAngleDeg
 *
 * @typedef {Object} ShadowBoostOptions
 * @property {number} [gamma] - Гамма-коррекция теней (0.35..1.5, по умолчанию 0.72)
 * @property {number} [shadowLift] - Мягкий подъём чёрной точки (0..0.35, по умолчанию 0.08)
 * @property {number} [highlightGuard] - Порог защиты светов от пересвета (0.5..0.98, по умолчанию 0.78)
 *
 * @typedef {Object} SweepCandidateInput
 * @property {SweepAngleDeg} angleDeg - Угол поворота холста по часовой стрелке, на котором выполнен detect
 * @property {boolean} shadowBoosted - Применялся ли Shadow Boost к холсту кандидата
 * @property {import("./types.js").JointPoint[] | null | undefined} landmarks - Сырые 2D-точки в координатах повернутого холста
 * @property {import("./types.js").JointPoint[] | null} [worldLandmarks] - Сырые 3D-точки в координатах повернутого холста
 *
 * @typedef {Object} ScoredSweepCandidate
 * @property {SweepAngleDeg} angleDeg - Угол поворота исходного холста
 * @property {boolean} shadowBoosted - Применялся ли Shadow Boost
 * @property {import("./types.js").JointPoint[]} landmarks - Точки в исходной системе координат [0..1]
 * @property {import("./types.js").JointPoint[] | null} worldLandmarks - 3D-точки в исходной системе координат
 * @property {boolean} anatomyValid - Прошёл ли кандидат анатомический валидатор
 * @property {number} activeJoints - Число активных ключевых суставов (из EDITABLE_JOINTS)
 * @property {number} meanVisibility - Средняя достоверность ключевых суставов [0..1]
 * @property {number} score - Итоговый ранг кандидата для выбора лучшего
 */

export {};

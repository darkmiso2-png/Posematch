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
 *
 * @typedef {Object} BorderCropOptions
 * @property {number} [darkThreshold] - Порог яркости тёмного/чёрного поля [1..120] (по умолчанию 28)
 * @property {number} [maxChannelDiff] - Макс. разброс RGB в однотонной рамке [1..80] (по умолчанию 18)
 * @property {number} [maxOutlierRatio] - Допустимая доля нечёрных пикселей в строке/столбце рамки (0.03)
 * @property {number} [maxBorderVariance] - Макс. перепад яркости внутри рамки (по умолчанию 18)
 * @property {number} [minBorderRatio] - Мин. ширина/высота полосы рамки (по умолчанию 0.04)
 * @property {number} [minContentRatio] - Мин. доля полезного контента (по умолчанию 0.25)
 *
 * @typedef {Object} BorderCropRect
 * @property {boolean} hasBorders - Найдены ли значимые чёрные поля для обрезки
 * @property {number} sx - Левый отступ полезного кадра (px)
 * @property {number} sy - Верхний отступ полезного кадра (px)
 * @property {number} sw - Ширина полезного кадра (px)
 * @property {number} sh - Высота полезного кадра (px)
 * @property {number} normX - Нормализованное смещение X [0..1]
 * @property {number} normY - Нормализованное смещение Y [0..1]
 * @property {number} normW - Нормализованная ширина полезной области (0..1]
 * @property {number} normH - Нормализованная высота полезной области (0..1]
 *
 * @typedef {"full" | "waist" | "portrait"} PoseFramingTag
 * @typedef {"standing" | "sitting" | "unknown"} PoseStanceTag
 * @typedef {"front" | "profile" | "back" | "unknown"} PoseViewAngleTag
 *
 * @typedef {Object} PoseAutoTagOptions
 * @property {number} [width] - Ширина исходного кадра в пикселях
 * @property {number} [height] - Высота исходного кадра в пикселях
 * @property {number} [aspect] - Соотношение сторон width / height (если не заданы width/height)
 * @property {import("./types.js").JointPoint[] | null} [worldLandmarks] - 3D-точки MediaPipe (опционально)
 *
 * @typedef {Object} PoseAutoTagResult
 * @property {import("./types.js").PoseFraming} framing - Крупность плана для каталога ("full" | "waist" | "closeup")
 * @property {PoseFramingTag} framingTag - Мета-тег крупности ("full" | "waist" | "portrait")
 * @property {string} framingLabel - Локализованная подпись крупности плана
 * @property {PoseStanceTag} stance - Тег стойки ("standing" | "sitting" | "unknown")
 * @property {PoseViewAngleTag} viewAngle - Тег ракурса ("front" | "profile" | "back" | "unknown")
 * @property {string[]} tags - Нормализованный список мета-тегов позы
 * @property {number} activeJointCount - Число видимых ключевых суставов
 * @property {number} verticalSpan - Вертикальный размах видимых суставов [0..1]
 * @property {boolean} isValid - true, если найдено >= 2 видимых ключевых суставов
 *
 * @typedef {Object} AspectFramingOptions
 * @property {number} [safePadding] - Безопасный отступ по краям целевого кадра (по умолчанию 0.06)
 * @property {number} [minScale] - Нижний предел масштаба (по умолчанию OVERLAY_SCALE_MIN = 0.6)
 * @property {number} [maxScale] - Верхний предел масштаба (по умолчанию OVERLAY_SCALE_MAX = 1.5)
 * @property {number} [aspectTolerance] - Допуск разницы aspect для пропуска (по умолчанию 0.15)
 *
 * @typedef {Object} AspectFramingAdaptation
 * @property {boolean} applied - Была ли выполнена адаптация нестандартного aspect ratio
 * @property {number} refAspect - Исходное соотношение сторон референса (width / height)
 * @property {number} targetAspect - Целевое соотношение сторон экрана (по умолчанию 9/16)
 * @property {number} effectiveAspect - Соотношение сторон возвращённых landmarks
 * @property {number} fitScale - Изотропный коэффициент масштабирования позы
 * @property {number} anchorX - Центр тяжести позы по X в исходном кадре [0..1]
 * @property {number} anchorY - Центр тяжести позы по Y в исходном кадре [0..1]
 * @property {string} photoPosition - CSS object-position для фокусировки фото-превью
 * @property {import("./types.js").OverlayTransform} recommendedTransform - Безопасная подгонка оверлея
 * @property {number[]} clippedJoints - Индексы активных суставов, вышедших за [0..1] целевой рамки
 * @property {import("./types.js").JointPoint[]} landmarks - Скелет в целевом (или исходном) кадре
 *
 * @typedef {Object} VideoPreRotateOptions
 * @property {number} [hysteresisDeg] - Запас гистерезиса на границах 45°/135° (0..30, по умолчанию 10°)
 * @property {boolean} [invertRoll] - Инвертировать знак угла крена (для передней камеры)
 *
 * @typedef {Object} VideoPreRotateFrameOptions
 * @property {number | null} [rollDeg] - Явный угол крена в градусах (для тестов/переопределения)
 * @property {"user" | "environment" | ""} [facingMode] - Направление активной камеры
 * @property {boolean} [invertRoll] - Принудительная инверсия угла крена
 *
 * @typedef {Object} PreparedVideoFrame
 * @property {HTMLVideoElement | HTMLCanvasElement} source - Видео или переиспользуемый повёрнутый canvas
 * @property {SweepAngleDeg} angleDeg - Применённый угол пре-ротации (0 | 90 | 180 | 270)
 * @property {boolean} rotated - true, если кадр повёрнут на offscreen canvas
 *
 * @typedef {Object} UnrotatedVideoPosesResult
 * @property {import("./types.js").JointPoint[][]} poses - Массив поз в системе координат [0..1] исходного видео
 * @property {(import("./types.js").JointPoint[] | null)[]} worldLandmarksList - Соответствующие 3D-точки
 * @property {(pose: import("./types.js").JointPoint[] | null) => import("./types.js").JointPoint[] | null} resolveWorldLandmarks - Резолвер 3D-точек по ссылке позы
 *
 * @typedef {Object} VideoPreRotateService
 * @property {() => void} start - Активирует подписку на датчик ориентации
 * @property {(rollDeg: number | null | undefined) => void} setRollDeg - Обновляет угол крена вручную
 * @property {() => SweepAngleDeg} getAngleDeg - Текущий угол пре-ротации
 * @property {(video: HTMLVideoElement, frameOptions?: VideoPreRotateFrameOptions) => PreparedVideoFrame} prepareFrame - Подготавливает кадр для MediaPipe VIDEO
 * @property {() => void} reset - Сбрасывает гистерезис угла в 0°
 * @property {() => void} dispose - Останавливает сенсор и освобождает offscreen canvas
 * @property {() => boolean} hasAllocatedCanvas - true, если offscreen canvas сейчас выделен
 */

export {};

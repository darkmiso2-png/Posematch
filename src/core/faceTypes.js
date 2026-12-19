/**
 * DOM-free JSDoc-контракты модуля лица: мимика (`2.3 + AI-11`),
 * сервис `FaceLandmarker` и портретный режим Face-Only (`[AI-40]`).
 */

/**
 * @typedef {"ok" | "tense_brows" | "tense_jaw" | "closed_eyes" | "missing_smile"} FaceExpressionStatus
 * @typedef {"neutral" | "serious" | "dramatic" | "smile"} FaceReferenceMood
 * @typedef {{ categoryName: string, score: number }} FaceBlendshapeCategory
 * @typedef {readonly FaceBlendshapeCategory[] | Readonly<Record<string, number>>} FaceBlendshapesInput
 *
 * @typedef {Object} FaceExpressionOptions
 * @property {number} [readyScoreThreshold] - Порог готовности позы для запуска Face Landmarker (85)
 * @property {number} [inferenceIntervalMs] - Окно троттлинга инференса в мс (по умолчанию 180)
 * @property {number} [frownThreshold] - Порог напряжения бровей/переносицы [0..1]
 * @property {number} [tensionThreshold] - Порог сжатия челюсти/губ [0..1]
 * @property {number} [blinkThreshold] - Порог закрытых глаз [0..1]
 * @property {number} [refSeriousThreshold] - Порог серьёзной/драматичной мимики референса [0..1]
 * @property {number} [refSmileThreshold] - Порог улыбки в референсе [0..1]
 * @property {number} [userSmileMin] - Минимальная улыбка при улыбающемся референсе [0..1]
 * @property {number} [enterSamples] - Число сэмплов для включения подсказки мимики
 * @property {number} [exitSamples] - Число сэмплов для снятия подсказки мимики
 * @property {number} [maxTemporalGapMs] - Пауза сброса гистерезиса анализатора (мс)
 *
 * @typedef {Object} FaceExpressionMetrics
 * @property {number} frown - Оценка хмурости [0..1]
 * @property {number} tension - Оценка зажатости губ/челюсти [0..1]
 * @property {number} smile - Оценка улыбки [0..1]
 * @property {number} eyesClosed - Минимальная оценка закрытия обоих глаз [0..1]
 * @property {boolean} refIsSerious - Закладывает ли референс серьёзную/драматичную мимику
 * @property {boolean} refExpectsSmile - Закладывает ли референс улыбку
 *
 * @typedef {Object} FaceExpressionResult
 * @property {FaceExpressionStatus} status - Стабильный статус мимики (с гистерезисом)
 * @property {FaceExpressionStatus} rawStatus - Мгновенный статус сэмпла
 * @property {import("./engineTypes.js").FaceHintId | null} hintId - Ключ подсказки мимики или null
 * @property {string} hint - Текст подсказки или ""
 * @property {boolean} valid - Валидность входных blendshapes
 * @property {FaceExpressionMetrics} metrics - Вычисленные метрики мимики
 *
 * @typedef {{ score: number, now: number, isBlocked?: boolean }} FaceExpressionGateInput
 *
 * @typedef {Object} FaceExpressionAnalyzeInput
 * @property {FaceBlendshapesInput | null | undefined} blendshapes - 52 blendshapes пользователя
 * @property {FaceBlendshapesInput | null} [refBlendshapes] - Эталонные blendshapes (опционально)
 * @property {FaceReferenceMood | null} [refMood] - Настроение референса (опционально)
 * @property {number} [now] - Временная метка кадра в мс
 *
 * @typedef {import("./types.js").PoseReference & {
 *   faceBlendshapes?: FaceBlendshapesInput | null,
 *   expressionMood?: FaceReferenceMood | null
 * }} PoseReferenceWithFace
 *
 * @typedef {"idle" | "loading" | "gpu" | "cpu" | "error" | "disposed"} FaceLandmarkerStatus
 *
 * @typedef {Object} FaceLandmarkerDetectResult
 * @property {FaceBlendshapeCategory[] | null} blendshapes - 52 blendshapes или null
 * @property {import("./types.js").JointPoint[] | null} [faceLandmarks] - 478 точек лица (вкл. iris 468..477) или null
 * @property {ArrayLike<number> | null} [transformationMatrix] - Матрица 4×4 `facialTransformationMatrixes[0]` или null
 * @property {boolean} attempted - Был ли реально вызван инференс на кадре
 * @property {FaceLandmarkerStatus} status - Текущее состояние сервиса
 *
 * @typedef {Object} FaceLandmarkerService
 * @property {(video: HTMLVideoElement | HTMLCanvasElement, timestampMs: number) => FaceLandmarkerDetectResult} detectForVideo
 * @property {() => FaceLandmarkerStatus} getStatus
 * @property {() => boolean} isInitialized
 * @property {() => void} dispose
 *
 * @typedef {"oval" | "axes"} FaceGuideStyle
 *
 * @typedef {Object} FaceReferencePose
 * @property {number} yawDeg - Поворот головы влево/вправо [-90..90]
 * @property {number} pitchDeg - Наклон подбородка вверх/вниз [-60..60]
 * @property {number} rollDeg - Наклон головы к плечу [-60..60]
 * @property {number} centerX - Центр овала лица X [0..1]
 * @property {number} centerY - Центр овала лица Y [0..1]
 * @property {number} radiusX - Горизонтальный полурадиус овала [0.04..0.55]
 * @property {number} radiusY - Вертикальный полурадиус овала [0.04..0.55]
 * @property {number} eyeLineY - Смещение линии глаз относительно центра [-0.5..0.5]
 * @property {number} noseOffsetX - Относительное смещение носа [-1..1]
 * @property {boolean} [isProfile] - Профильный ракурс (|yawDeg| >= 45)
 * @property {boolean} [autoDetected] - true, если лицо найдено FaceLandmarker
 *
 * @typedef {{
 *   reasonId: import("./runtimeTypes.js").ShotBreakdownReasonId,
 *   lossWeight: number
 * }} FaceBreakdownFactor
 *
 * @typedef {Object} FacePoseEvaluation
 * @property {boolean} detected - Найдено ли лицо в кадре
 * @property {number} score - Портретная точность 0..100
 * @property {string} hint - Текст подсказки на русском
 * @property {string} hintId - Ключ подсказки из каталога
 * @property {number} yawDiffDeg - Отклонение поворота головы
 * @property {number} pitchDiffDeg - Отклонение наклона подбородка
 * @property {number} rollDiffDeg - Отклонение наклона головы к плечу
 * @property {number} scaleDiffRatio - Относительное отличие дистанции/масштаба
 * @property {"left" | "right" | "none"} turnDirection - Направление дуги докрута головы
 * @property {FaceReferencePose | null} liveFace - Текущее сглаженное положение лица
 * @property {FaceBreakdownFactor[]} breakdownFactors - Детерминированные причины потерь для [2.10]
 */

export {};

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
 *
 * @typedef {"ok" | "too_dark" | "too_bright" | "backlight" | "face_clipping" | "low_contrast"} FrameLightStatus
 *
 * @typedef {"light_too_dark" | "light_too_bright" | "light_backlight" | "light_face_clipping" | "light_low_contrast"} LightHintId
 *
 * @typedef {"photobomber_wait"} PhotobomberHintId
 *
 * @typedef {"face_relax_brows" | "face_relax_jaw" | "face_soft_smile" | "face_open_eyes"} FaceHintId
 *
 * @typedef {import("./types.js").VoiceHintId | LightHintId | PhotobomberHintId | FaceHintId} ExtendedVoiceHintId
 *
 * @typedef {Object} FrameLightAnalysisOptions
 * @property {number} [tooDarkLuma] - Порог средней яркости для слишком тёмного кадра [0..255] (по умолчанию 46)
 * @property {number} [tooBrightLuma] - Порог средней яркости для общего пересвета [0..255] (по умолчанию 222)
 * @property {number} [backlightBgLuma] - Мин. яркость фона для детекции контрового света (по умолчанию 165)
 * @property {number} [backlightMaxSubjectLuma] - Макс. яркость лица/торса для контрового света (по умолчанию 105)
 * @property {number} [backlightDiff] - Мин. перепад фон − субъект для контрового света (по умолчанию 65)
 * @property {number} [faceClipPixelThreshold] - Порог яркости выбитого пикселя кожи лица [0..255] (по умолчанию 245)
 * @property {number} [faceClipRatioThreshold] - Доля выбитых пикселей в bbox лица для клиппинга (по умолчанию 0.22)
 * @property {number} [lowContrastDiff] - Макс. разница яркости торс—фон для низкого контраста (по умолчанию 16)
 * @property {number} [enterSamples] - Число последовательных сэмплов для включения предупреждения (по умолчанию 2)
 * @property {number} [exitSamples] - Число последовательных сэмплов нормы для снятия предупреждения (по умолчанию 2)
 * @property {number} [maxTemporalGapMs] - Пауза для сброса гистерезиса анализатора (мс, по умолчанию 3000)
 *
 * @typedef {Object} FrameLightMetrics
 * @property {number} globalLuma - Средняя яркость кадра [0..255]
 * @property {number | null} faceLuma - Средняя яркость bbox лица [0..255] или null
 * @property {number | null} torsoLuma - Средняя яркость bbox торса [0..255] или null
 * @property {number | null} backgroundLuma - Средняя яркость фона вокруг субъекта [0..255] или null
 * @property {number} faceClipRatio - Доля пикселей лица с яркостью >= faceClipPixelThreshold [0..1]
 * @property {number | null} figureBgContrast - Модуль разности яркости торса и фона или null
 * @property {boolean} hasFace - Доступен ли bbox лица по видимым ориентирам
 * @property {boolean} hasTorso - Доступен ли bbox торса по видимым ориентирам
 *
 * @typedef {Object} FrameLightAnalysisResult
 * @property {FrameLightStatus} status - Стабильный статус освещённости (с гистерезисом)
 * @property {FrameLightStatus} rawStatus - Мгновенный статус текущего сэмпла без гистерезиса
 * @property {LightHintId | null} hintId - Ключ световой подсказки или null при норме
 * @property {boolean} valid - false для вырожденного буфера или ошибки сэмплирования
 * @property {FrameLightMetrics} metrics - Вычисленные метрики яркости и контраста
 *
 * @typedef {Object} FrameLightAnalyzeInput
 * @property {Uint8ClampedArray | Uint8Array | null | undefined} rgba - Плоский буфер RGBA мини-кадра
 * @property {number} width - Ширина мини-кадра в пикселях
 * @property {number} height - Высота мини-кадра в пикселях
 * @property {import("./types.js").JointPoint[] | null} [userLandmarks] - Нормализованные 33 точки пользователя
 * @property {number} [now] - Временная метка сэмпла в мс
 *
 * @typedef {Object} EffectiveFrameHintInput
 * @property {string} hint - Текст подсказки по позе
 * @property {import("./types.js").PoseHintId | ""} hintId - Идентификатор подсказки по позе
 * @property {import("./types.js").CameraTrackingState} trackingState - Состояние трекинга кадра
 * @property {number} cooldownMs - Остаток кулдауна после снимка в мс
 *
 * @typedef {Object} EffectiveFrameHintResult
 * @property {string} hint - Итоговый текст подсказки для HUD/озвучки
 * @property {ExtendedVoiceHintId | ""} hintId - Итоговый ключ подсказки
 * @property {boolean} isLightHint - true, если выбрана световая подсказка 2.1 / AI-08
 *
 * @typedef {Object} FrameLightSampleResult
 * @property {FrameLightAnalysisResult} analysis - Актуальный или кэшированный результат анализа света
 * @property {boolean} sampled - true, если кадр реально пересчитан через mini-canvas
 * @property {number} sampledAt - Время последнего реального сэмпла (мс)
 *
 * @typedef {Object} FrameLightSamplerService
 * @property {(video: HTMLVideoElement, userLandmarks: import("./types.js").JointPoint[] | null | undefined, now: number) => FrameLightSampleResult} sample - Сэмплирует кадр с жёстким троттлингом
 * @property {() => FrameLightAnalysisResult | null} getLastAnalysis - Последний результат анализа света
 * @property {() => void} reset - Сбрасывает кэш троттлинга и гистерезис анализатора
 * @property {() => void} dispose - Сбрасывает состояние и освобождает мини-canvas (`width = 0; height = 0`)
 * @property {() => boolean} hasAllocatedCanvas - true, если мини-canvas сейчас выделен
 *
 * @typedef {Object} PhotobomberGateOptions
 * @property {number} [minVisibleJoints] - Мин. число видимых суставов посторонней фигуры (по умолчанию 5)
 * @property {number} [minMeanVisibility] - Мин. средняя видимость суставов [0..1] (по умолчанию 0.45)
 * @property {number} [minBoxArea] - Мин. нормализованная площадь bbox [0..1] (по умолчанию 0.012)
 * @property {number} [minBoxHeight] - Мин. нормализованная высота bbox [0..1] (по умолчанию 0.12)
 * @property {number} [exitGraceMs] - Гистерезис удержания паузы при кратком пропадании прохожего (по умолчанию 200 мс)
 * @property {number} [yieldTimeoutMs] - Жёсткий таймаут уступки при затянувшейся блокировке (по умолчанию 2800 мс)
 *
 * @typedef {Object} PhotobomberGateInput
 * @property {import("./types.js").JointPoint[][] | null | undefined} candidates - Все найденные позы кадра
 * @property {import("./types.js").JointPoint[] | null | undefined} primaryLandmarks - Основной залоченный субъект
 * @property {number} score - Текущий процент совпадения позы (0..100)
 * @property {number} threshold - Порог готовности автозатвора (60..95)
 * @property {boolean} autoEnabled - Активен ли автоматический спуск (`captureMode !== "manual"`)
 * @property {boolean} isBlockedByState - Идёт ли запись позы, таймер или кулдаун
 * @property {number} dtMs - Длительность шага в мс
 *
 * @typedef {Object} PhotobomberGateResult
 * @property {boolean} blocked - true, если автозатвор должен быть временно задержан
 * @property {boolean} hasPhotobomber - true, если в текущем кадре найден посторонний человек
 * @property {boolean} yielded - true, если гейт уступил по таймауту и больше не блокирует
 * @property {PhotobomberHintId | null} hintId - Стабильный ключ подсказки или null
 * @property {string} hint - Текст подсказки для HUD/озвучки или пустая строка
 * @property {number} otherPeopleCount - Число отфильтрованных посторонних фигур в кадре
 *
 * @typedef {Object} PhotobomberGate
 * @property {(input: PhotobomberGateInput) => PhotobomberGateResult} evaluate - Оценивает необходимость паузы автозатвора
 * @property {() => void} reset - Сбрасывает таймеры и гистерезис гейта
 *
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
 * @property {FaceHintId | null} hintId - Ключ подсказки мимики или null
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
 * @property {boolean} attempted - Был ли реально вызван инференс на кадре
 * @property {FaceLandmarkerStatus} status - Текущее состояние сервиса
 *
 * @typedef {Object} FaceLandmarkerService
 * @property {(video: HTMLVideoElement | HTMLCanvasElement, timestampMs: number) => FaceLandmarkerDetectResult} detectForVideo
 * @property {() => FaceLandmarkerStatus} getStatus
 * @property {() => boolean} isInitialized
 * @property {() => void} dispose
 *
 * @typedef {EffectiveFrameHintResult & { isFaceHint: boolean }} EffectiveFrameHintWithFaceResult
 *
 * @typedef {Object} EngineProfileCapabilities
 * @property {import("./types.js").EngineProfile} profile
 * @property {1 | 3} videoNumPoses
 * @property {boolean} useSubjectLock
 * @property {boolean} useAnatomyValidator
 * @property {boolean} useVisibilityMask
 * @property {boolean} useBodyRatioRetargeting
 * @property {boolean} useBackView
 * @property {boolean} use3dScoring
 * @property {boolean} usePhotobomberGate
 * @property {boolean} useLightAnalyzer
 * @property {boolean} useFaceLandmarker
 * @property {boolean} useBlinkBlurGate
 */

export {};

/**
 * @typedef {Object} JointPoint
 * @property {number} x - Нормализованная координата X [0..1]
 * @property {number} y - Нормализованная координата Y [0..1]
 * @property {number} [z] - Глубина относительно бедер
 * @property {number} [visibility] - Активность/видимость точки [0..1]; < 0.35 считается выключенной
 */

/**
 * @typedef {"preset" | "photo" | "upload" | "recorded" | "custom"} ReferenceSource
 * @typedef {"all" | "portrait" | "fullbody" | "dynamic" | "saved"} PresetCategory
 * @typedef {"full" | "waist" | "closeup"} PoseFraming
 * @typedef {"skeleton" | "silhouette" | "face"} TrackingMode
 * @typedef {"all" | "mine" | "full" | "waist" | "closeup"} HubFilter
 * @typedef {"shoulders" | "elbows" | "torso" | "head" | "hips"} SegmentGroup
 *
 * @typedef {Object} PoseReference
 * @property {string} id - Уникальный идентификатор эталона
 * @property {string} name - Отображаемое название позы
 * @property {ReferenceSource} source - Источник создания эталона
 * @property {PresetCategory} category - Категория для фильтра на Главном хабе
 * @property {PoseFraming} [framing] - Крупность плана ("full" | "waist" | "closeup")
 * @property {string} [framingLabel] - Подпись крупности плана
 * @property {boolean} [favorite] - Флаг «Избранное»
 * @property {boolean} [isCustom] - Пользовательская поза
 * @property {string} imageDataUrl - Data URL изображения эталона
 * @property {string} [photoUrl] - URL/путь фото-референса
 * @property {string} [photoPosition] - Позиция кадрирования фото-референса
 * @property {string} [bg] - CSS-фон карточки позы
 * @property {number} aspect - Соотношение сторон width / height исходного кадра
 * @property {JointPoint[]} landmarks - Массив из 33 точек скелета (текущая калибровка)
 * @property {JointPoint[]} autoLandmarks - Исходные точки от MediaPipe (для сброса)
 * @property {JointPoint[] | null} [worldLandmarks] - 3D-точки MediaPipe в метрах относительно таза (опционально)
 * @property {boolean} autoDetected - true, если поза найдена нейросетью
 * @property {TrackingMode} [trackingMode] - Режим трекинга референса ("skeleton" по умолчанию | "silhouette" | "face")
 * @property {boolean} [isBackView] - Честный ракурс со спины (анатомическое 11.x < 12.x)
 * @property {"skeleton" | "silhouette" | "face"} [recommendedTrackingMode] - Рекомендуемый режим трекинга для стоковых поз (напр. "face" под [AI-40])
 * @property {import("./faceTypes.js").FaceReferencePose | null} [faceData] - Компактный портретный эталон головы (~220B JSON, [AI-40])
 * @property {import("./faceTypes.js").FaceGuideStyle} [faceGuideStyle] - Стиль портретной направляющей ("oval" | "axes")
 * @property {number | null} [targetPitchDeg] - Целевой наклон камеры в градусах ([-45..45] или null, [2.7])
 * @property {boolean} [noHumanDetected] - Эфемерный флаг черновика Калибровки при 0 найденных людей (не сохраняется в localStorage)
 * @property {number} createdAt - Unix timestamp (ms)
 */

/**
 * @typedef {Object} CapturedShot
 * @property {string} id - Уникальный идентификатор снимка
 * @property {string} referenceId - ID эталона PoseReference
 * @property {string} [referenceName] - Название эталона на момент съемки
 * @property {string} [referenceImageDataUrl] - Data URL эталона на момент съемки
 * @property {boolean} [refMirrored] - Был ли включен mirrorRef на момент съемки
 * @property {boolean} [cameraMirrored] - Было ли применено зеркалирование камеры в момент съемки
 * @property {Blob | null} [imageBlob] - Чистый JPEG Blob кадра (с учетом cameraMirrored)
 * @property {string} [imageUrl] - Object URL (`blob:...`), созданный из imageBlob
 * @property {string} [imageDataUrl] - Fallback JPEG Data URL (обратная совместимость для сред без toBlob и тестов)
 * @property {string} [nativeFilePath] - Относительный путь кадра в `cacheDir/pozy_shots/` (нативный Android Capacitor)
 * @property {number} score - Итоговый процент совпадения (0..100)
 * @property {JointPoint[] | null} userLandmarks - Скелет пользователя в момент спуска
 * @property {JointPoint[] | null} refLandmarks - Эффективный скелет эталона
 * @property {TrackingMode} [trackingMode] - Режим трекинга эталона на момент съёмки
 * @property {string} [burstGroupId] - Общий ID серии из 2–3 кадров ([2.2])
 * @property {number} [burstIndex] - 1-based индекс дубля в серии (1..burstCount)
 * @property {number} [burstCount] - Число сохранённых кадров в серии (2..3)
 * @property {boolean} [isBurstBest] - true строго у победителя серии, false у соседних дублей
 * @property {number} [burstQualityScore] - Пост-скор дубля (0..100)
 * @property {import("./runtimeTypes.js").ShotBreakdown | null} [breakdown] - Снэпшот топ 1–3 причин потерь при score < 96% ([2.10])
 * @property {number} createdAt - Unix timestamp (ms)
 */

/**
 * @typedef {"hub" | "ideas" | "calibration" | "camera" | "gallery" | "settings"} ScreenId
 * @typedef {"opal" | "sakura" | "champagne" | "mint"} CoatingTheme
 * @typedef {"solo" | "friend"} ShootingRole
 * @typedef {"kalimba" | "studio"} SoundProfile
 * @typedef {"crystal" | "leica" | "silk" | "drop"} ShutterSoundId
 * @typedef {"auto" | "RU" | "EN"} HintLang
 * @typedef {"RU" | "EN"} UiLang
 * @typedef {"4:3" | "16:9" | "1:1" | "full"} AspectRatio
 * @typedef {AspectRatio | "3:4" | "9:16"} CropAspectRatio
 * @typedef {0 | 3 | 5 | 10} TimerSeconds
 * @typedef {"off" | "auto" | "on"} FlashMode
 * @typedef {"t3" | "t2" | "t1"} TimerHintId
 * @typedef {"rear" | "front"} DefaultCameraFacing
 * @typedef {"basic" | "advanced"} EngineProfile
 * @typedef {"manual" | "auto" | "burst"} CaptureMode
 * @typedef {"skeleton" | "ghost" | "photo" | "outline"} OverlayStyle
 * @typedef {"free" | "waiting" | "in_frame" | "locked"} CameraTrackingState
 * @typedef {"framing" | "torso" | "arms" | "legs" | "lock"} PoseHintGroup
 * @typedef {1 | 2 | 3 | 4 | 5 | 6} PoseHintPriority
 * @typedef {"head" | "shoulders" | "leftArm" | "rightArm" | "leftLeg" | "rightLeg" | "legs"} PoseHintZone
 * @typedef {
 *   | "enter_frame"
 *   | "step_back"
 *   | "step_closer"
 *   | "move_left"
 *   | "move_right"
 *   | "level_shoulders"
 *   | "turn_left"
 *   | "turn_right"
 *   | "tilt_head_left"
 *   | "tilt_head_right"
 *   | "left_arm_up"
 *   | "left_arm_down"
 *   | "right_arm_up"
 *   | "right_arm_down"
 *   | "bend_left_arm"
 *   | "bend_right_arm"
 *   | "straight_left_arm"
 *   | "straight_right_arm"
 *   | "legs_wider"
 *   | "legs_narrower"
 *   | "bend_left_leg"
 *   | "bend_right_leg"
 *   | "left_shoulder_back"
 *   | "right_shoulder_back"
 *   | "left_shoulder_closer"
 *   | "right_shoulder_closer"
 *   | "left_elbow_closer"
 *   | "left_elbow_back"
 *   | "right_elbow_closer"
 *   | "right_elbow_back"
 *   | "left_knee_closer"
 *   | "left_knee_back"
 *   | "right_knee_closer"
 *   | "right_knee_back"
 *   | "straighten_posture"
 *   | "almost"
 *   | "hold"
 * } PoseHintId
 * @typedef {PoseHintId | TimerHintId} VoiceHintId
 *
 * @typedef {Object} PoseHintEntry
 * @property {PoseHintId} id
 * @property {string} text
 * @property {PoseHintGroup} group
 * @property {PoseHintPriority} priority
 * @property {PoseHintZone | null} amberZone
 *
 * @typedef {Object} AppSettings
 * @property {boolean} attachToBody - Режим «К телу»
 * @property {boolean} mirrorRef - Отзеркаливание эталонного скелета
 * @property {boolean} mirrorFrontCamera - Зеркалирование передней камеры (true — «как в зеркале», false — «честный кадр»)
 * @property {boolean} parktronic - Звуковой «Парктроник»
 * @property {boolean} voice - Голосовые подсказки (синхронизируется с voiceHints)
 * @property {boolean} voiceHints - Голосовые подсказки (Настройки v1.2)
 * @property {HintLang} hintLang - Язык голосовых подсказок
 * @property {CaptureMode} captureMode - Режим съёмки ("manual" | "auto" | "burst")
 * @property {ShootingRole} shootingRole - Роль съёмки ("solo" | "friend")
 * @property {OverlayStyle} overlayStyle - Стиль наложения позы ("skeleton" | "ghost" | "photo" | "outline")
 * @property {boolean} showRefPip - Независимое окно «Образец в углу» поверх кадра
 * @property {number} overlayOpacity - Прозрачность наложения позы (0..100)
 * @property {number} threshold - Порог автоспуска (60..95)
 * @property {number} autoThreshold - Порог автозатвора (70..95, шаг 5)
 * @property {UiLang} lang - Язык интерфейса
 * @property {AspectRatio} aspectRatio - Формат кадра
 * @property {TimerSeconds} timer - Таймер съёмки (0 | 3 | 5 | 10)
 * @property {DefaultCameraFacing} defaultCamera - Камера по умолчанию ("rear" | "front")
 * @property {boolean} grid - Сетка 3×3
 * @property {boolean} horizonLevel - Уровень горизонта
 * @property {boolean} hdQuality - HD-качество
 * @property {string} activeDeviceId - ID выбранной камеры
 * @property {CoatingTheme} coating - Оттенок просветления интерфейса (по умолчанию "opal")
 * @property {SoundProfile} soundProfile - Профиль звуковых эффектов
 * @property {ShutterSoundId} shutterSoundId - Звук затвора
 * @property {boolean} audioFxEnabled - Включены ли звуковые эффекты интерфейса и затвора
 * @property {EngineProfile} engineProfile - Профиль движка ИИ ("basic" | "advanced")
 *
 * @typedef {Object} OverlayTransform
 * @property {number} offsetX - Смещение оверлея по горизонтали в px видоискателя
 * @property {number} offsetY - Смещение оверлея по вертикали в px видоискателя
 * @property {number} scale - Масштаб оверлея (0.6..1.5, по умолчанию 1)
 * @property {boolean} flipX - Отражение позы по горизонтали (анатомический L/R swap)
 *
 * @typedef {Object} RuntimeStatus
 * @property {"loading" | "gpu" | "cpu" | "error"} mpStatus - Статус MediaPipe
 * @property {string} mpMessage - Текст статуса нейросети
 * @property {boolean} cameraReady - Активен ли видеопоток
 * @property {string | null} cameraError - Ошибка доступа к камере
 * @property {number} holdMs - Время удержания позы >= threshold (ms, цель 800)
 * @property {number} shutterCooldownMs - Кулдаун после автоспуска (ms)
 *
 * @typedef {Object} AppState
 * @property {ScreenId} currentScreen - Активный экран
 * @property {PresetCategory} activeFilter - Активный фильтр шаблонов (legacy)
 * @property {HubFilter} hubFilter - Активный фильтр каталога «Позы»
 * @property {boolean} hubFavOnly - Фильтр «Только избранное»
 * @property {boolean} seriesMode - Режим выбора серии поз
 * @property {string[]} seriesIds - Упорядоченные ID поз в выбранной серии
 * @property {string[]} poseQueue - Активная очередь поз для съёмки
 * @property {number} poseQueueIndex - Текущий индекс в очереди `poseQueue`
 * @property {PoseReference[]} presets - Встроенные пресеты
 * @property {PoseReference[]} savedCalibrations - Пользовательские калибровки
 * @property {import("./ideasTypes.js").UserPack[]} myPacks - Сохранённые подборки (pozy_my_packs_v1)
 * @property {string[]} [ideaSetIds] - Эфемерный сессионный список ID поз «Мой сет» ([IDEAS-V13])
 * @property {PoseReference | null} activeReference - Активный эталон для съемки
 * @property {PoseReference | null} draftCalibration - Черновик калибровки (Экран 2)
 * @property {CapturedShot[]} shots - Снимки текущей сессии (Экран 4)
 * @property {string | null} selectedShotId - ID снимка для сравнения
 * @property {boolean} showSkeletonOverlay - Отображение скелета поверх фото в галерее
 * @property {AppSettings} settings - Пользовательские настройки
 * @property {OverlayTransform} overlayTransform - Эфемерная подгонка оверлея (Move / Scale / Flip)
 * @property {import("./faceTypes.js").FaceGuideStyle | null} [cameraFaceGuideStyle] - Эфемерный стиль портретной направляющей в Камере
 * @property {RuntimeStatus} runtime - Эфемерное состояние камеры и таймеров
 */

/**
 * @typedef {Object} SegmentResult
 * @property {string} id
 * @property {SegmentGroup} group
 * @property {number} score
 * @property {boolean} match
 * @property {string} hint
 */

/**
 * @typedef {Object} PoseEvaluation
 * @property {number} totalScore
 * @property {Record<SegmentGroup, number | null>} groupScores
 * @property {Map<string, SegmentResult>} segResults
 * @property {string} worstHint
 * @property {PoseHintId} hintId
 * @property {PoseHintZone | null} amberZone
 */

/**
 * @typedef {Object} SmoothingState
 * @property {boolean} initialized
 * @property {number} cx
 * @property {number} cy
 * @property {number} torsoPx
 */

/**
 * @typedef {Object} TargetPointPx
 * @property {number} x
 * @property {number} y
 * @property {boolean} active
 */

/**
 * @typedef {Object} PresetDefinition
 * @property {string} id - Идентификатор пресета
 * @property {string} name - Название пресета
 * @property {string} badge - Короткий бейдж
 * @property {import("./types.js").PresetCategory} category - Категория фильтра
 * @property {import("./types.js").PoseFraming} framing - Крупность плана
 * @property {string} framingLabel - Подпись крупности плана
 * @property {boolean} favorite - Избранное по умолчанию
 * @property {string} bg - Градиентный фон карточки
 * @property {string} photoUrl - Локальный путь к фото-референсу
 * @property {string} [photoPosition] - Позиция кадра для обложки (CSS object-position)
 * @property {string} accent - Акцентный цвет превью
 * @property {number} aspect - Точное соотношение сторон width / height исходного фото
 * @property {"skeleton" | "silhouette" | "face"} [recommendedTrackingMode] - Рекомендуемый режим трекинга для будущих этапов (напр. [AI-40])
 * @property {import("./faceTypes.js").FaceReferencePose | null} [faceData] - Канонический эталон лица для портретных пресетов ([AI-40])
 * @property {import("./faceTypes.js").FaceGuideStyle} [faceGuideStyle] - Стиль направляющей портретного пресета
 * @property {number | null} [targetPitchDeg] - Целевой наклон камеры в градусах ([-45..45] или null)
 * @property {JointPoint[]} landmarks - Массив из 33 точек скелета
 */

/**
 * @typedef {Object} SubjectBox
 * @property {number} minX
 * @property {number} minY
 * @property {number} maxX
 * @property {number} maxY
 * @property {number} width
 * @property {number} height
 * @property {number} area
 * @property {number} cx
 * @property {number} cy
 * @property {number} torsoScale
 * @property {number} torsoVisibility
 */

/**
 * @typedef {Object} SubjectLockOptions
 * @property {number} [graceMs] - Окно временной потери/перекрытия цели в мс (по умолчанию 1000)
 * @property {number} [emaAlpha] - Коэффициент плавного обновления опорного состояния (0.05..1)
 */

/**
 * @typedef {Object} AspectCropRect
 * @property {number} sx - Смещение X исходного прямоугольника кропа
 * @property {number} sy - Смещение Y исходного прямоугольника кропа
 * @property {number} sw - Ширина исходного прямоугольника кропа
 * @property {number} sh - Высота исходного прямоугольника кропа
 * @property {number} targetWidth - Итоговая ширина холста (целое >= 1)
 * @property {number} targetHeight - Итоговая высота холста (целое >= 1)
 */

/**
 * Реэкспорт JSDoc-контрактов из `runtimeTypes.js` (pre-extract) для обратной совместимости импортов.
 * @typedef {import("./runtimeTypes.js").AnatomyRejectionReason} AnatomyRejectionReason
 * @typedef {import("./runtimeTypes.js").AnatomyValidationResult} AnatomyValidationResult
 * @typedef {import("./runtimeTypes.js").AnatomyValidatorOptions} AnatomyValidatorOptions
 * @typedef {import("./runtimeTypes.js").MistLoaderMode} MistLoaderMode
 * @typedef {import("./runtimeTypes.js").MistLoaderPhase} MistLoaderPhase
 * @typedef {import("./runtimeTypes.js").MistLoaderState} MistLoaderState
 * @typedef {import("./runtimeTypes.js").MistLoaderStartOptions} MistLoaderStartOptions
 * @typedef {import("./runtimeTypes.js").MistLoaderCompleteOptions} MistLoaderCompleteOptions
 * @typedef {import("./runtimeTypes.js").MistLoaderController} MistLoaderController
 * @typedef {import("./runtimeTypes.js").Pose3dAnalysisResult} Pose3dAnalysisResult
 * @typedef {import("./runtimeTypes.js").Pose3dAnalyzerOptions} Pose3dAnalyzerOptions
 * @typedef {import("./runtimeTypes.js").Pose3dAnalyzeInput} Pose3dAnalyzeInput
 * @typedef {import("./runtimeTypes.js").ShotBreakdownReasonId} ShotBreakdownReasonId
 * @typedef {import("./runtimeTypes.js").ShotBreakdownCategory} ShotBreakdownCategory
 * @typedef {import("./runtimeTypes.js").ShotBreakdownReason} ShotBreakdownReason
 * @typedef {import("./runtimeTypes.js").ShotBreakdown} ShotBreakdown
 * @typedef {import("./runtimeTypes.js").ShotBreakdownContext} ShotBreakdownContext
 * @typedef {import("./runtimeTypes.js").BurstMetaInput} BurstMetaInput
 * @typedef {import("./faceTypes.js").FaceGuideStyle} FaceGuideStyle
 * @typedef {import("./faceTypes.js").FaceReferencePose} FaceReferencePose
 * @typedef {import("./faceTypes.js").FacePoseEvaluation} FacePoseEvaluation
 */

export {};

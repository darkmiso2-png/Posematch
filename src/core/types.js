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
 * @property {number} score - Итоговый процент совпадения (0..100)
 * @property {JointPoint[] | null} userLandmarks - Скелет пользователя в момент спуска
 * @property {JointPoint[] | null} refLandmarks - Эффективный скелет эталона
 * @property {number} createdAt - Unix timestamp (ms)
 */

/**
 * @typedef {"hub" | "ideas" | "calibration" | "camera" | "gallery" | "settings"} ScreenId
 * @typedef {"opal" | "sakura" | "mint"} CoatingTheme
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
 * @property {OverlayStyle} overlayStyle - Стиль наложения позы ("skeleton" | "ghost" | "photo" | "outline")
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
 * @property {boolean} isRecordingPose - Идет ли 3-секундный отсчет записи позы
 * @property {number} countdownSec - Остаток секунд (3..1 или 0)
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
 * @property {PoseReference | null} activeReference - Активный эталон для съемки
 * @property {PoseReference | null} draftCalibration - Черновик калибровки (Экран 2)
 * @property {CapturedShot[]} shots - Снимки текущей сессии (Экран 4)
 * @property {string | null} selectedShotId - ID снимка для сравнения
 * @property {boolean} showSkeletonOverlay - Отображение скелета поверх фото в галерее
 * @property {AppSettings} settings - Пользовательские настройки
 * @property {OverlayTransform} overlayTransform - Эфемерная подгонка оверлея (Move / Scale / Flip)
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
 * @property {string} accent - Акцентный цвет превью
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
 * @typedef {"invalid_input" | "non_finite_coords" | "degenerate_scale" | "implausible_proportion" | "anomalous_angle" | "bone_length_jump" | "lr_swap" | "joint_teleport"} AnatomyRejectionReason
 */

/**
 * @typedef {Object} AnatomyValidationResult
 * @property {boolean} valid - Прошёл ли скелет анатомическую и временную валидацию
 * @property {JointPoint[] | null} landmarks - Отфильтрованный скелет (или null при отклонении)
 * @property {AnatomyRejectionReason[]} reasons - Причины отклонения (пустой массив при valid: true)
 * @property {number[]} ghostJointsMasked - Индексы «призрачных» суставов, скрытых в этом кадре
 * @property {boolean} recovered - true, если валидатор переключился после серии устойчивых кадров
 */

/**
 * @typedef {Object} AnatomyValidatorOptions
 * @property {number} [maxTemporalGapMs] - Окно актуальности предыдущего кадра для межкадровых проверок (мс)
 * @property {number} [recoveryStreak] - Число последовательных устойчивых кадров для выхода из блокировки
 * @property {number} [minJointAngleDeg] - Минимально допустимый угол сгибания локтя/колена в градусах
 * @property {number} [maxBoneJumpRatio] - Максимально допустимый скачок длины кости между кадрами
 */

/**
 * @typedef {"camera" | "photo"} MistLoaderMode
 * @typedef {"idle" | "scanning" | "ready" | "dissolving"} MistLoaderPhase
 *
 * @typedef {Object} MistLoaderState
 * @property {boolean} active - Видим ли оверлей лоадера
 * @property {MistLoaderPhase} phase - Текущая фаза жизненного цикла
 * @property {MistLoaderMode} mode - Сценарий ("camera" | "photo")
 * @property {string} text - Текст статуса в пилюле
 * @property {number} sessionId - Монотонный токен сессии для защиты от гонок
 *
 * @typedef {Object} MistLoaderStartOptions
 * @property {MistLoaderMode} mode - Сценарий загрузки ("camera" | "photo")
 * @property {string} [text] - Текст статуса на время сканирования
 * @property {boolean} [playAppearSound] - Проиграть мягкий входной аккорд (если звук разблокирован)
 *
 * @typedef {Object} MistLoaderCompleteOptions
 * @property {string} [readyText] - Текст статуса на фазе готовности
 * @property {boolean} [playReadySound] - Проиграть аккорд готовности (если звук разблокирован)
 *
 * @typedef {Object} MistLoaderController
 * @property {HTMLElement} el
 * @property {(opts: MistLoaderStartOptions) => number} start
 * @property {(token: number, opts?: MistLoaderCompleteOptions) => boolean} complete
 * @property {(expectedToken?: number) => void} hideImmediate
 * @property {() => boolean} isActive
 * @property {(token: number) => boolean} isCurrentToken
 * @property {() => MistLoaderState} getState
 * @property {() => void} destroy
 *
 * @typedef {Object} Pose3dAnalysisResult
 * @property {boolean} isBackView - Человек стоит спиной к камере (с гистерезисом)
 * @property {boolean} hasWorldData - Есть валидные 3D-точки пользователя в кадре
 * @property {boolean} hasRefWorldData - Есть валидные 3D-точки эталона
 * @property {PoseHintId | null} hintId - Приоритетная 3D-подсказка (или null)
 * @property {number} shoulderYawDiffDeg - Отклонение разворота плеч по глубине в градусах
 * @property {boolean} slouchDetected - Зафиксирована сутулость / вынос шеи вперёд
 * @property {number} scorePenalty - Ограниченный штраф к 2D-оценке при грубом 3D-развороте
 *
 * @typedef {Object} Pose3dAnalyzerOptions
 * @property {number} [backViewEnterFrames] - Устойчивых кадров для входа в Back-View (по умолчанию 4)
 * @property {number} [backViewExitFrames] - Устойчивых кадров для выхода из Back-View (по умолчанию 4)
 * @property {number} [hintEnterFrames] - Устойчивых кадров для включения 3D-подсказки (по умолчанию 3)
 * @property {number} [hintExitFrames] - Устойчивых кадров для снятия 3D-подсказки (по умолчанию 3)
 * @property {number} [maxTemporalGapMs] - Пауза для автоматического сброса гистерезиса (мс, по умолчанию 600)
 *
 * @typedef {Object} Pose3dAnalyzeInput
 * @property {JointPoint[] | null | undefined} userLandmarks
 * @property {JointPoint[] | null} [userWorldLandmarks]
 * @property {JointPoint[] | null} [refWorldLandmarks]
 * @property {string} [refId]
 * @property {boolean} [effectiveMirrorRef]
 * @property {boolean} [mirrorCamera]
 * @property {"front" | "rear" | "unknown"} [cameraFacing]
 * @property {boolean} [landmarksMirrored]
 * @property {PoseFraming} [framing]
 * @property {number} [now]
 */

export {};

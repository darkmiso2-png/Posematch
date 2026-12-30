/**
 * @typedef {"invalid_input" | "non_finite_coords" | "degenerate_scale" | "implausible_proportion" | "anomalous_angle" | "bone_length_jump" | "lr_swap" | "joint_teleport"} AnatomyRejectionReason
 */

/**
 * @typedef {Object} AnatomyValidationResult
 * @property {boolean} valid - Прошёл ли скелет анатомическую и временную валидацию
 * @property {import("./types.js").JointPoint[] | null} landmarks - Отфильтрованный скелет (или null при отклонении)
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
 * @property {() => void} [onCancel] - Колбэк отмены загрузки (показывает кнопку «Отмена» и включает Escape)
 * @property {string} [cancelLabel] - Подпись кнопки отмены (по умолчанию «Отмена»)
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
 * @property {() => boolean} [isCancellable]
 * @property {() => boolean} [cancelActive]
 * @property {() => MistLoaderState} getState
 * @property {() => void} destroy
 *
 * @typedef {Object} Pose3dAnalysisResult
 * @property {boolean} isBackView - Человек стоит спиной к камере (с гистерезисом)
 * @property {boolean} hasWorldData - Есть валидные 3D-точки пользователя в кадре
 * @property {boolean} hasRefWorldData - Есть валидные 3D-точки эталона
 * @property {import("./types.js").PoseHintId | null} hintId - Приоритетная 3D-подсказка (или null)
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
 * @property {import("./types.js").JointPoint[] | null | undefined} userLandmarks
 * @property {import("./types.js").JointPoint[] | null} [userWorldLandmarks]
 * @property {import("./types.js").JointPoint[] | null} [refWorldLandmarks]
 * @property {string} [refId]
 * @property {boolean} [effectiveMirrorRef]
 * @property {boolean} [mirrorCamera]
 * @property {"front" | "rear" | "unknown"} [cameraFacing]
 * @property {boolean} [landmarksMirrored]
 * @property {import("./types.js").PoseFraming} [framing]
 * @property {number} [now]
 *
 * @typedef {
 *   | "left_shoulder_high" | "left_shoulder_low" | "right_shoulder_high" | "right_shoulder_low"
 *   | "left_arm_higher" | "left_arm_lower" | "right_arm_higher" | "right_arm_lower"
 *   | "left_elbow_bent" | "left_elbow_straight" | "right_elbow_bent" | "right_elbow_straight"
 *   | "torso_turned" | "torso_leaning" | "posture_slouched"
 *   | "head_tilted_left" | "head_tilted_right"
 *   | "left_leg_wider" | "right_leg_wider" | "left_knee_angle" | "right_knee_angle" | "legs_narrower"
 *   | "camera_pitch_high" | "camera_pitch_low"
 *   | "face_yaw_left" | "face_yaw_right" | "face_pitch_up" | "face_pitch_down"
 *   | "face_roll_left" | "face_roll_right" | "face_too_far" | "face_too_close"
 * } ShotBreakdownReasonId
 *
 * @typedef {"shoulders" | "arms" | "torso" | "head" | "legs" | "camera" | "face"} ShotBreakdownCategory
 *
 * @typedef {Object} ShotBreakdownReason
 * @property {ShotBreakdownReasonId} reasonId - Словарный ключ причины потерь (под i18n [4.5])
 * @property {ShotBreakdownCategory} category - Категория причины (для дедупликации)
 * @property {number | null} jointIndex - Индекс отстающего сустава в сохранённом кадре или null
 * @property {number} lossWeight - Вес потери точности (для детерминированной сортировки топ-3)
 *
 * @typedef {Object} ShotBreakdown
 * @property {1} version - Версия формата снэпшота разбора
 * @property {ShotBreakdownReason[]} reasons - Топ 1–3 причины потери точности
 *
 * @typedef {Object} ShotBreakdownFaceInput
 * @property {number} [yawDiffDeg]
 * @property {number} [pitchDiffDeg]
 * @property {number} [rollDiffDeg]
 * @property {number} [scaleDiffRatio]
 *
 * @typedef {Object} ShotBreakdownContext
 * @property {import("./types.js").PoseEvaluation | null} [evaluation]
 * @property {Pose3dAnalysisResult | null} [analysis3d]
 * @property {number} [videoAspect]
 * @property {number | null} [cameraPitchDiffDeg]
 * @property {readonly import("./faceTypes.js").FaceBreakdownFactor[] | null} [faceBreakdownFactors]
 * @property {ShotBreakdownFaceInput | null} [faceMetrics]
 *
 * @typedef {Object} BurstMetaInput
 * @property {string} burstGroupId
 * @property {number} burstIndex - Строго 1-based (1..burstCount)
 * @property {number} burstCount
 */

export {};

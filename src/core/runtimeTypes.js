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
 */

export {};

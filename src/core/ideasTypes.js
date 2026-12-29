/**
 * @typedef {"all" | "signature" | "home" | "street" | "portrait" | "duo"} IdeaFilter
 * @typedef {IdeaFilter | "couple"} IdeaPackTag
 * @typedef {"signature" | "home" | "duo"} IdeaShelfId
 * @typedef {"signature" | "base"} IdeaPackTier
 * @typedef {"anywhere" | "home" | "street" | "duo"} SurpriseContext
 * @typedef {"no_props" | "chair" | "mirror" | "bare_wall"} SurpriseHomeProp
 * @typedef {"idea" | "custom"} UserPackSource
 *
 * @typedef {(
 *   | "home"
 *   | "street"
 *   | "evening_flash"
 *   | "hard_light"
 *   | "no_props"
 *   | "chair"
 *   | "mirror"
 *   | "bare_wall"
 *   | "duo"
 *   | "wide_05x"
 *   | "low_angle"
 *   | "high_angle"
 *   | "back_view"
 *   | "jump_burst"
 *   | "silhouette"
 *   | "portrait"
 *   | "acrobatics"
 * )} IdeaConditionId
 *
 * @typedef {Object} IdeaConditionMeta
 * @property {IdeaConditionId} id
 * @property {1 | 2 | 3 | 4} groupOrder
 * @property {string} ru
 * @property {string} en
 * @property {string} shortRu
 * @property {string} shortEn
 * @property {string} icon
 * @property {boolean} showOnCard
 * @property {number} cardPriority
 * @property {boolean} warn
 * @property {string} coachRu
 * @property {string} coachEn
 * @property {string | null} cameraHint
 *
 * @typedef {Object} SurpriseHistoryEntry
 * @property {string} poseId
 * @property {string} packId
 * @property {"left" | "right"} direction
 * @property {boolean} didAddToSet
 *
 * @typedef {Object} SurprisePoolItem
 * @property {IdeaPack} pack
 * @property {import("./types.js").PoseReference} pose
 * @property {SurpriseContext[]} contexts
 * @property {SurpriseHomeProp | null} homeProp
 * @property {IdeaConditionId[]} conditions
 * @property {string} coachTip
 * @property {string} coachTipEn
 *
 * @typedef {Object} IdeaPackMetaEntry
 * @property {IdeaPackTier} tier
 * @property {IdeaShelfId[]} shelves
 * @property {IdeaConditionId[]} conditions
 * @property {string} teaser
 * @property {string} teaserEn
 * @property {string} coachTip
 * @property {string} coachTipEn
 * @property {SurpriseContext[]} contexts
 * @property {SurpriseHomeProp | null} homeProp
 *
 * @typedef {Object} IdeaPoseMetaEntry
 * @property {string} packId
 * @property {string} titleEn
 * @property {IdeaConditionId[]} conditions
 * @property {SurpriseContext[]} contexts
 * @property {SurpriseHomeProp | null} homeProp
 * @property {string} coachTip
 * @property {string} coachTipEn
 *
 * @typedef {Object} IdeaPoseSpec
 * @property {string} id
 * @property {string} title
 * @property {string} [titleEn]
 * @property {import("./types.js").PoseFraming} framing
 * @property {import("./types.js").TrackingMode} [trackingMode]
 * @property {boolean} [isBackView]
 * @property {string} bg
 * @property {string} photoUrl
 * @property {string} [photoPosition]
 * @property {number | null} [targetPitchDeg] - Целевой наклон камеры в градусах ([-45..45] или null)
 * @property {IdeaConditionId[]} [conditions]
 * @property {SurpriseContext[]} [contexts]
 * @property {SurpriseHomeProp | null} [homeProp]
 * @property {string} [coachTip]
 * @property {string} [coachTipEn]
 * @property {string} [coords] - Устаревшее поле; координаты берутся из stockPhotoCatalog.js
 *
 * @typedef {Object} IdeaPackSpec
 * @property {string} id
 * @property {string} title
 * @property {string} framingSummary
 * @property {string} description
 * @property {string} author
 * @property {string} [authorHandle] - Deprecated legacy field removed in v1.3
 * @property {string} [authorStyle] - Deprecated legacy field removed in v1.3
 * @property {number | null} [priceRub]
 * @property {IdeaPackTier} [tier]
 * @property {IdeaShelfId[]} [shelves]
 * @property {IdeaConditionId[]} [conditions]
 * @property {string} [teaser]
 * @property {string} [teaserEn]
 * @property {string} [coachTip]
 * @property {string} [coachTipEn]
 * @property {SurpriseContext[]} [contexts]
 * @property {SurpriseHomeProp | null} [homeProp]
 * @property {boolean} [isHero]
 * @property {string} [heroBadge]
 * @property {IdeaPackTag[]} tags
 * @property {string} accentBg
 * @property {string} [coverPhotoUrl]
 * @property {string} [photoPosition]
 * @property {IdeaPoseSpec[]} poses
 *
 * @typedef {Object} IdeaPack
 * @property {string} id
 * @property {string} title
 * @property {number} poseCount
 * @property {string} framingSummary
 * @property {string} description
 * @property {string} author
 * @property {string} [authorHandle] - Deprecated legacy field removed in v1.3
 * @property {string} [authorStyle] - Deprecated legacy field removed in v1.3
 * @property {number | null} [priceRub]
 * @property {IdeaPackTier} [tier]
 * @property {IdeaShelfId[]} [shelves]
 * @property {IdeaConditionId[]} [conditions]
 * @property {string} [teaser]
 * @property {string} [teaserEn]
 * @property {string} [coachTip]
 * @property {string} [coachTipEn]
 * @property {boolean} [isHero]
 * @property {string} [heroBadge]
 * @property {IdeaPackTag[]} tags
 * @property {string} accentBg
 * @property {string} [coverPhotoUrl]
 * @property {string} [photoPosition]
 * @property {import("./types.js").PoseReference[]} poses
 *
 * @typedef {Object} UserPack
 * @property {string} id
 * @property {UserPackSource} source
 * @property {string} [ideaPackId]
 * @property {string} title
 * @property {string} [author]
 * @property {string} framingSummary
 * @property {string} accentBg
 * @property {string} [coverPhotoUrl]
 * @property {string} [photoPosition]
 * @property {import("./types.js").PoseReference[]} poses
 * @property {number} createdAt
 *
 * @typedef {Object} FindPoseByIdSources
 * @property {readonly import("./types.js").PoseReference[]} [poses]
 * @property {readonly import("./types.js").PoseReference[]} [presets]
 * @property {readonly import("./types.js").PoseReference[]} [savedCalibrations]
 * @property {readonly UserPack[]} [myPacks]
 * @property {readonly IdeaPack[]} [ideaPacks]
 * @property {import("./types.js").PoseReference | null} [customPhotoPose]
 * @property {readonly import("./types.js").PoseReference[]} [demoReferencePoses]
 */

export {};

/**
 * @typedef {"all" | "street" | "cafe" | "portrait" | "home" | "couple"} IdeaFilter
 * @typedef {"creators" | "free"} IdeaShelfId
 * @typedef {"idea" | "custom"} UserPackSource
 *
 * @typedef {Object} IdeaPoseSpec
 * @property {string} id
 * @property {string} title
 * @property {import("./types.js").PoseFraming} framing
 * @property {string} bg
 * @property {string} photoUrl
 * @property {number | null} [targetPitchDeg] - Целевой наклон камеры в градусах ([-45..45] или null)
 * @property {string} coords - 26 чисел [x, y, ...] через запятую в [0..100] для EDITABLE_JOINTS
 *
 * @typedef {Object} IdeaPackSpec
 * @property {string} id
 * @property {string} title
 * @property {string} framingSummary
 * @property {string} description
 * @property {string} author
 * @property {string} [authorHandle]
 * @property {string} [authorStyle]
 * @property {number | null} priceRub
 * @property {boolean} [isHero]
 * @property {string} [heroBadge]
 * @property {IdeaFilter[]} tags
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
 * @property {string} [authorHandle]
 * @property {string} [authorStyle]
 * @property {number | null} priceRub
 * @property {boolean} [isHero]
 * @property {string} [heroBadge]
 * @property {IdeaFilter[]} tags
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

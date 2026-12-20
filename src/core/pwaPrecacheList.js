import { PRECACHE_ASSETS_URLS } from "./pwaPrecacheAssets.js";
import { PRECACHE_CORE_SERVICE_URLS } from "./pwaPrecacheCore.js";
import { PRECACHE_UI_URLS } from "./pwaPrecacheUi.js";

/**
 * Полный синхронизированный список статических рантайм-ресурсов оболочки PWA для pre-cache.
 * Поддерживается в актуальном состоянии детектором `npm run guardrails`.
 * @type {readonly string[]}
 */
export const PRECACHE_URLS = [
  ...PRECACHE_ASSETS_URLS,
  ...PRECACHE_CORE_SERVICE_URLS,
  ...PRECACHE_UI_URLS
];

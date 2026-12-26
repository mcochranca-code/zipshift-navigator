/**
 * Session-only storage for the public resource finder (brief (c)1, Privacy 1).
 *
 * By default nothing outlives the browser tab: values live in sessionStorage
 * and are gone when the tab closes or the person taps "End session". A person
 * on their own phone can opt in to "remember on this device", which uses
 * localStorage instead. There is never a cross-visit analytics key: the
 * field-test key lives in memory for one page load only.
 */

export const REMEMBER_KEY = "zipshift.rememberDevice";

export const SESSION_KEYS = {
  saved: "zipshift.saved.local",
  recent: "zipshift.recent.local",
  language: "zipshift.language",
  largeText: "zipshift.largeText",
  lowData: "zipshift.lowData",
  lastReferral: "zipshift.lastReferralCode",
  reduceMotion: "zipshift.reduceMotion",
  sidebarCollapsed: "zipshift.sidebar.collapsed",
  mapLegendHidden: "zipshift.map.legendHidden",
  /** "Keep it" reminders (listing follow-ups, benefit renewals). Never sent to the server. */
  reminders: "zipshift.reminders",
} as const;

/** Keys earlier versions kept in localStorage for every visitor. */
const LEGACY_PERSISTENT_KEYS = [
  ...Object.values(SESSION_KEYS),
  "zipshift.sharedDevice",
  "zipshift.field-test.session",
  "zipshift-referral-draft",
  "zipshift-county-favorites",
];

function safe<T>(run: () => T, fallback: T): T {
  try { return run(); } catch { return fallback; }
}

export function rememberOnDevice(): boolean {
  return safe(() => localStorage.getItem(REMEMBER_KEY) === "true", false);
}

function activeStore(): Storage | null {
  return safe(() => (rememberOnDevice() ? localStorage : sessionStorage), null);
}

export function readSession<T>(key: string, fallback: T): T {
  const store = activeStore();
  if (!store) return fallback;
  return safe(() => {
    const raw = store.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  }, fallback);
}

export function writeSession(key: string, value: unknown) {
  const store = activeStore();
  if (!store) return;
  safe(() => store.setItem(key, JSON.stringify(value)), undefined);
}

function zipshiftKeys(store: Storage) {
  const keys: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key && (key.startsWith("zipshift.") || key.startsWith("zipshift-"))) keys.push(key);
  }
  return keys;
}

/**
 * Turn "remember on this device" on or off. Turning it on copies this
 * session's values to the device; turning it off wipes them from the device
 * and keeps them only until the tab closes.
 */
export function setRememberOnDevice(on: boolean) {
  safe(() => {
    if (on) {
      localStorage.setItem(REMEMBER_KEY, "true");
      for (const key of Object.values(SESSION_KEYS)) {
        const value = sessionStorage.getItem(key);
        if (value !== null) localStorage.setItem(key, value);
      }
    } else {
      for (const key of Object.values(SESSION_KEYS)) {
        const value = localStorage.getItem(key);
        if (value !== null) sessionStorage.setItem(key, value);
      }
      zipshiftKeys(localStorage).forEach((key) => localStorage.removeItem(key));
    }
  }, undefined);
}

/**
 * On load, a visitor who never opted in keeps nothing from older versions
 * that wrote saved places, history, and an analytics key to the device.
 */
export function purgeLegacyDeviceData() {
  if (rememberOnDevice()) return;
  safe(() => LEGACY_PERSISTENT_KEYS.forEach((key) => localStorage.removeItem(key)), undefined);
}

let analyticsKey: string | null = null;

/** Per-page-load key for anonymous field-test events. Never stored. */
export function analyticsSessionKey(): string {
  if (!analyticsKey) {
    analyticsKey = safe(() => crypto.randomUUID().replaceAll("-", ""), "") || Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
  return analyticsKey;
}

/** "End session": wipe every ZipShift value from this browser, both stores. */
export function clearAllSessionData() {
  safe(() => zipshiftKeys(sessionStorage).forEach((key) => sessionStorage.removeItem(key)), undefined);
  safe(() => zipshiftKeys(localStorage).forEach((key) => localStorage.removeItem(key)), undefined);
  analyticsKey = null;
}

export function removeSession(key: string) {
  safe(() => sessionStorage.removeItem(key), undefined);
  if (rememberOnDevice()) safe(() => localStorage.removeItem(key), undefined);
}

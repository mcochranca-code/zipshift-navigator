import { useEffect, useState } from "react";

/**
 * Offline-first helpers (brief (c)9). The directory ships with the app, so it
 * always has a "data as of" date to show when the network is gone.
 */
type Dated = { compiled_date?: string | null; last_verified?: string | null; verification_date?: string | null; lastVerified?: string | null };

/** Newest date carried by the listings (YYYY-MM-DD), or null. */
export function dataAsOf(listings: readonly Dated[]): string | null {
  let newest: string | null = null;
  for (const listing of listings) {
    for (const value of [listing.last_verified, listing.verification_date, listing.compiled_date, listing.lastVerified]) {
      if (typeof value !== "string") continue;
      const day = value.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && (!newest || day > newest)) newest = day;
    }
  }
  return newest;
}

export function formatAsOf(day: string | null, language: "en" | "es") {
  if (!day) return language === "es" ? "una fecha anterior" : "an earlier date";
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(language === "es" ? "es-US" : "en-US", { month: "long", day: "numeric", year: "numeric" });
}

export function offlineMessage(day: string | null, language: "en" | "es") {
  return language === "es"
    ? `Está sin conexión. Mostrando la lista del ${formatAsOf(day, language)}.`
    : `You're offline, showing listings as of ${formatAsOf(day, language)}.`;
}

/** Tracks navigator.onLine with online/offline events. */
export function useOnlineStatus() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return online;
}

/** Registers /sw.js in production builds only. */
export function registerServiceWorker(env: { PROD?: boolean } = import.meta.env) {
  if (!env.PROD || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  });
}

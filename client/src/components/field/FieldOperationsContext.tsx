import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fetchSend, replayQueue, type QueuedMutation, type ReplaySend } from "../../lib/offlineQueue";

export type FieldLanguage = "en" | "es";
export type { QueuedMutation };

type FieldOperationsContextValue = {
  privacyMode: boolean;
  setPrivacyMode: (enabled: boolean) => void;
  language: FieldLanguage;
  setLanguage: (language: FieldLanguage) => void;
  online: boolean;
  queue: QueuedMutation[];
  enqueue: (kind: string, payload: unknown) => void;
  /** Replays queued mutations to the API, then keeps only the ones that did not sync. */
  flushQueue: () => Promise<void>;
  /** Drops items that could not sync (staff choice; never automatic). */
  discardUnsynced: () => void;
  syncing: boolean;
  /**
   * True only while a signed-in staff member is using the app. The field-tools
   * dock is staff-only: it stays hidden for signed-out visitors and clients on
   * public screens (owner default, 2026-12-10).
   */
  staffSignedIn: boolean;
  setStaffSignedIn: (value: boolean) => void;
};

const STORAGE_KEY = "zipshift-field-queue";
const PrivacyContext = createContext<FieldOperationsContextValue | null>(null);

function readQueue(): QueuedMutation[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

/** Provides field-tool preferences, connectivity state, and the local offline queue. */
export function FieldOperationsProvider({ children, send = fetchSend }: { children: ReactNode; send?: ReplaySend }) {
  const [privacyMode, setPrivacyMode] = useState(() => localStorage.getItem("zipshift-privacy-mode") === "true");
  const [language, setLanguage] = useState<FieldLanguage>(() => (localStorage.getItem("zipshift-language") as FieldLanguage) || "en");
  const [online, setOnline] = useState(() => navigator.onLine);
  const [queue, setQueue] = useState<QueuedMutation[]>(readQueue);
  const [staffSignedIn, setStaffSignedIn] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const flushing = useRef(false);
  const persistQueue = useCallback((next: QueuedMutation[]) => {
    setQueue(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);
  // Reconnect replays each queued write (idempotently, via /api/events) before clearing it; failures stay queued.
  const flushQueue = useCallback(async () => {
    if (!navigator.onLine || flushing.current) return;
    const pending = readQueue();
    if (!pending.length) return;
    flushing.current = true;
    setSyncing(true);
    try {
      const result = await replayQueue(pending, send);
      const synced = new Set(result.synced);
      const replayed = new Map(result.remaining.map((item) => [item.id, item]));
      // Keep anything queued while the replay ran, and every item that did not sync.
      const latest = readQueue().filter((item) => !synced.has(item.id)).map((item) => replayed.get(item.id) ?? item);
      persistQueue(latest);
    } finally {
      flushing.current = false;
      setSyncing(false);
    }
  }, [persistQueue, send]);
  const discardUnsynced = useCallback(() => persistQueue([]), [persistQueue]);
  const enqueue = useCallback((kind: string, payload: unknown) => {
    if (navigator.onLine) return;
    persistQueue([...readQueue(), { id: crypto.randomUUID(), kind, payload, createdAt: Date.now() }]);
  }, [persistQueue]);

  useEffect(() => { localStorage.setItem("zipshift-privacy-mode", String(privacyMode)); }, [privacyMode]);
  useEffect(() => { localStorage.setItem("zipshift-language", language); window.dispatchEvent(new Event("zipshift-language-change")); }, [language]);
  useEffect(() => {
    const onOnline = () => { setOnline(true); void flushQueue(); };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline); window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, [flushQueue]);
  // Items left from an earlier visit are replayed once the app starts online.
  useEffect(() => { if (navigator.onLine) void flushQueue(); }, [flushQueue]);

  const value = useMemo(() => ({ privacyMode, setPrivacyMode, language, setLanguage, online, queue, enqueue, flushQueue, discardUnsynced, syncing, staffSignedIn, setStaffSignedIn }), [privacyMode, language, online, queue, enqueue, flushQueue, discardUnsynced, syncing, staffSignedIn]);
  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

/** Reads field operations state and enforces use inside its provider. */
export function useFieldOperations() {
  const value = useContext(PrivacyContext);
  if (!value) throw new Error("useFieldOperations must be used within FieldOperationsProvider");
  return value;
}

/** Same as useFieldOperations, but returns null outside the provider (screens rendered on their own in tests). */
export function useOptionalFieldOperations() {
  return useContext(PrivacyContext);
}

/** Masks a person's full name to initials when privacy mode is enabled. */
export function displayName(name: string, privacyMode: boolean) {
  if (!privacyMode) return name;
  return name.split(/\s+/).filter(Boolean).map((part) => `${part[0]}.`).join("");
}

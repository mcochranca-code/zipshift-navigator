/**
 * Once-per-process database preparation (migrations + reference seeds).
 *
 * On serverless this runs once per cold start: concurrent requests share one in-flight
 * promise, a success is remembered for the life of the instance, and a failure is
 * forgotten so the next request retries instead of the instance staying broken.
 */
type ReadinessState = "idle" | "pending" | "ready" | "error";

let inFlight: Promise<void> | undefined;
let state: ReadinessState = "idle";
let lastError: string | undefined;

export function ensureDatabaseReady(prepare: () => Promise<void>): Promise<void> {
  if (state === "ready") return Promise.resolve();
  inFlight ??= (async () => {
    state = "pending";
    try {
      await prepare();
      state = "ready";
      lastError = undefined;
    } catch (error) {
      state = "error";
      lastError = error instanceof Error ? error.message : String(error);
      inFlight = undefined;
      throw error;
    }
  })();
  return inFlight;
}

export function databaseReadiness() {
  return { state, lastError };
}

/** Test helper: forget any previous preparation. */
export function resetDatabaseReadiness() {
  inFlight = undefined;
  state = "idle";
  lastError = undefined;
}

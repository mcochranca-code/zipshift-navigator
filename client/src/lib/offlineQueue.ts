/**
 * Field-tools offline queue replay (brief (c)9 "Get there: offline-friendly").
 *
 * When the device comes back online, each queued mutation is replayed to the API in the order it
 * was queued, before anything is cleared. Replays are idempotent: case-linked items go to
 * POST /api/events with the queued item's id as the idempotency key, so a retry after a dropped
 * response is answered with the original event (200, replayed) instead of a duplicate.
 *
 * Only items that the server accepted leave the queue. Items that fail (network error, signed
 * out, server error, refused, or a kind with no sync route yet) stay queued with the reason and
 * an attempt count, so staff can see what did not sync and nothing is silently lost.
 */
export type QueuedMutation = { id: string; kind: string; payload: unknown; createdAt: number; attempts?: number; lastError?: string | null };

export type ReplayRequest = { url: string; init: RequestInit };
export type ReplaySend = (request: ReplayRequest) => Promise<{ ok: boolean; status: number }>;
export type ReplayResult = { remaining: QueuedMutation[]; synced: string[]; failed: Array<{ id: string; reason: string }> };

/** Queue kinds that map to a case event, and the event type each records. */
export const QUEUE_EVENT_TYPES: Record<string, string> = {
  "soap-note": "FIELD_ENCOUNTER_NOTE_QUEUED",
  "shift-handoff": "FIELD_SHIFT_HANDOFF_QUEUED",
  "share-referral": "FIELD_REFERRAL_SHARE_QUEUED",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY = /^[A-Za-z0-9._~-]{16,100}$/;

/** The API request that replays one queued item, or a reason it cannot be replayed. */
export function toReplayRequest(item: QueuedMutation): ReplayRequest | { error: string } {
  const eventType = QUEUE_EVENT_TYPES[item.kind];
  if (!eventType) return { error: "no_sync_route" };
  const payload = item.payload && typeof item.payload === "object" ? (item.payload as Record<string, unknown>) : {};
  const caseId = typeof payload.caseId === "string" ? payload.caseId : "";
  // Queued items must name a real case record (UUID); demo placeholders such as a case number cannot be replayed.
  if (!UUID.test(caseId)) return { error: "no_case_record" };
  if (!IDEMPOTENCY.test(item.id)) return { error: "bad_queue_id" };
  const eventData: Record<string, unknown> = { queuedAt: item.createdAt, source: "field_tools_offline_queue" };
  for (const [key, value] of Object.entries(payload)) {
    if (key === "caseId") continue;
    if (value === null || ["string", "number", "boolean"].includes(typeof value)) eventData[key] = typeof value === "string" ? value.slice(0, 500) : value;
  }
  return {
    url: "/api/events",
    init: {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Idempotency-Key": item.id },
      body: JSON.stringify({ caseId, eventType, eventData, idempotencyKey: item.id }),
    },
  };
}

/** Replays the queue in order. Accepted items (2xx, including an idempotent replay) are removed; every other item is kept. */
export async function replayQueue(queue: readonly QueuedMutation[], send: ReplaySend): Promise<ReplayResult> {
  const remaining: QueuedMutation[] = [];
  const synced: string[] = [];
  const failed: Array<{ id: string; reason: string }> = [];
  for (const item of queue) {
    const request = toReplayRequest(item);
    if ("error" in request) {
      remaining.push({ ...item, attempts: (item.attempts ?? 0) + 1, lastError: request.error });
      failed.push({ id: item.id, reason: request.error });
      continue;
    }
    try {
      const response = await send(request);
      if (response.ok) { synced.push(item.id); continue; }
      const reason = response.status === 401 ? "signed_out" : response.status >= 500 ? "server_error" : `refused_${response.status}`;
      remaining.push({ ...item, attempts: (item.attempts ?? 0) + 1, lastError: reason });
      failed.push({ id: item.id, reason });
    } catch {
      remaining.push({ ...item, attempts: (item.attempts ?? 0) + 1, lastError: "network_error" });
      failed.push({ id: item.id, reason: "network_error" });
    }
  }
  return { remaining, synced, failed };
}

/** Default sender: fetch with the session cookie. */
export const fetchSend: ReplaySend = async ({ url, init }) => {
  const response = await fetch(url, init);
  return { ok: response.ok, status: response.status };
};

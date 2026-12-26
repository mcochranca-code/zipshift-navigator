import { describe, expect, it, vi } from "vitest";
import { replayQueue, toReplayRequest, type QueuedMutation, type ReplaySend } from "./offlineQueue";

const CASE = "0f8fad5b-d9cb-469f-a165-70867728950e";
const item = (overrides: Partial<QueuedMutation> = {}): QueuedMutation => ({ id: "11111111-2222-4333-8444-555555555555", kind: "soap-note", payload: { caseId: CASE, status: "draft" }, createdAt: 1000, ...overrides });

describe("toReplayRequest", () => {
  it("maps a case-linked item to an idempotent /api/events call", () => {
    const request = toReplayRequest(item());
    expect("url" in request && request.url).toBe("/api/events");
    if (!("url" in request)) return;
    const body = JSON.parse(String(request.init.body));
    expect(body).toEqual({ caseId: CASE, eventType: "FIELD_ENCOUNTER_NOTE_QUEUED", eventData: { queuedAt: 1000, source: "field_tools_offline_queue", status: "draft" }, idempotencyKey: item().id });
  });

  it("refuses kinds without a sync route and placeholder case numbers", () => {
    expect(toReplayRequest(item({ kind: "capacity-report", payload: { status: "limited" } }))).toEqual({ error: "no_sync_route" });
    expect(toReplayRequest(item({ payload: { caseId: "ZS-1042" } }))).toEqual({ error: "no_case_record" });
  });
});

describe("replayQueue", () => {
  it("replays in order before clearing, removes only accepted items, and keeps every failure with its reason", async () => {
    const order: string[] = [];
    const responses = [{ ok: true, status: 201 }, { ok: false, status: 500 }, { ok: true, status: 200 }];
    const send: ReplaySend = vi.fn(async (request) => { order.push(JSON.parse(String(request.init.body)).idempotencyKey); return responses.shift()!; });
    const queue = [
      item({ id: "aaaaaaaa-0000-4000-8000-000000000001" }),
      item({ id: "aaaaaaaa-0000-4000-8000-000000000002", kind: "shift-handoff" }),
      item({ id: "aaaaaaaa-0000-4000-8000-000000000003", kind: "capacity-report", payload: { status: "limited" } }),
      item({ id: "aaaaaaaa-0000-4000-8000-000000000004", kind: "share-referral" }),
    ];
    const result = await replayQueue(queue, send);
    expect(order).toEqual(["aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002", "aaaaaaaa-0000-4000-8000-000000000004"]);
    expect(result.synced).toEqual(["aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000004"]);
    expect(result.remaining.map((entry) => [entry.id, entry.lastError, entry.attempts])).toEqual([
      ["aaaaaaaa-0000-4000-8000-000000000002", "server_error", 1],
      ["aaaaaaaa-0000-4000-8000-000000000003", "no_sync_route", 1],
    ]);
  });

  it("keeps items on network errors and when signed out, and counts attempts", async () => {
    const offline: ReplaySend = async () => { throw new TypeError("Failed to fetch"); };
    const first = await replayQueue([item()], offline);
    expect(first.remaining[0]).toMatchObject({ lastError: "network_error", attempts: 1 });
    const signedOut: ReplaySend = async () => ({ ok: false, status: 401 });
    const second = await replayQueue(first.remaining, signedOut);
    expect(second.remaining[0]).toMatchObject({ lastError: "signed_out", attempts: 2 });
  });

  it("treats an idempotent replay (200 for an already-recorded key) as synced", async () => {
    const result = await replayQueue([item()], async () => ({ ok: true, status: 200 }));
    expect(result.remaining).toEqual([]);
  });
});

/**
 * Where a notification leads. The server attaches one to every item it
 * returns from GET /api/notifications; the client maps it to a screen with
 * notificationTarget() in client/src/lib/routes.ts.
 */
export type NotificationLink =
  | { kind: "privacy" }
  | { kind: "consent"; consentId?: string }
  | { kind: "referral"; caseId?: string; caseNumber?: string; event?: string }
  | { kind: "care-plan"; caseId?: string; caseNumber?: string }
  | { kind: "care-handoff"; caseNumber?: string; handoffId?: string }
  | { kind: "care-document"; caseNumber?: string; documentId?: string }
  | { kind: "care-file"; caseNumber?: string; fileId?: string; signed?: boolean }
  | { kind: "care-milestone"; caseNumber?: string }
  | { kind: "care-task"; caseNumber?: string }
  | { kind: "follow-up"; caseId?: string; caseNumber?: string }
  | { kind: "research"; topic?: "retention" | "consent" | "safety"; participantId?: string }
  | { kind: "staff-notice" };

export type LinkedNotification = { id: string; title: string; message: string; createdAt: number; link: NotificationLink };

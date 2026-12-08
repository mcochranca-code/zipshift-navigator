/**
 * Session-only route and step tracker (brief (c)7; C1, C10; RtH D3).
 *
 * A person can note each step they take toward a place: called, went,
 * redirected, turned away, blocked by a requirement, got help. The log lives
 * in sessionStorage ONLY, even when "remember on this device" is on, and it
 * is gone when the tab closes or the person taps End session.
 *
 * Steps carry a place id, a step code, an optional requirement code, and a
 * time. There is no free text, so nothing typed can identify anyone.
 */
import { ACCESS_BARRIERS, type AccessBarrier } from "../../../shared/accessOutcomes";

export const STEP_LOG_KEY = "zipshift.steps.session";
export const MAX_STEPS = 60;

export const STEP_KINDS = ["called", "went", "redirected", "turned_away", "blocked_requirement", "got_help"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const STEP_REQUIREMENTS = ["photo_id", "proof_of_address", "proof_of_income", "ssn_card", "birth_certificate", "insurance_card", "referral", "appointment", "fee", "other"] as const;
export type StepRequirement = (typeof STEP_REQUIREMENTS)[number];

export type StepEntry = { placeId: string; kind: StepKind; requirement?: StepRequirement; at: number };

export const STEP_COPY = {
  en: {
    title: "Track your steps",
    intro: "Write down what happened, step by step. This stays on this page only. It is gone when you close it or tap End session.",
    kinds: { called: "I called", went: "I went there", redirected: "They sent me somewhere else", turned_away: "They turned me away", blocked_requirement: "They asked for something I didn't have", got_help: "I got help" } as Record<StepKind, string>,
    whichRequirement: "What did they ask for?",
    requirements: { photo_id: "Photo ID", proof_of_address: "Proof of address", proof_of_income: "Proof of income", ssn_card: "Social Security card", birth_certificate: "Birth certificate", insurance_card: "Medi-Cal or insurance card", referral: "A referral", appointment: "An appointment", fee: "A fee", other: "Something else" } as Record<StepRequirement, string>,
    cancel: "Cancel",
    yourSteps: "Your steps here",
    none: "No steps yet.",
    undo: "Remove last step",
    clear: "Clear my steps",
    shareTitle: "Help fix what got in the way (optional)",
    shareIntro: "Send an anonymous report. It has no name, no phone, and no notes. Only the choices below are sent.",
    easy: "It was easy",
    notEasy: "It was hard",
    barriersLabel: "What got in the way?",
    send: "Send anonymous report",
    sending: "Sending…",
    sent: "Thank you. Your report was sent with no name attached.",
    failed: "We couldn't send it. You can try again later.",
    pickRating: "Choose easy or hard, and at least one thing that got in the way.",
  },
  es: {
    title: "Anote sus pasos",
    intro: "Anote lo que pasó, paso por paso. Esto se queda solo en esta página. Se borra al cerrarla o al tocar Terminar.",
    kinds: { called: "Llamé", went: "Fui al lugar", redirected: "Me mandaron a otro lugar", turned_away: "No me atendieron", blocked_requirement: "Me pidieron algo que no tenía", got_help: "Recibí ayuda" } as Record<StepKind, string>,
    whichRequirement: "¿Qué le pidieron?",
    requirements: { photo_id: "Identificación con foto", proof_of_address: "Comprobante de domicilio", proof_of_income: "Comprobante de ingresos", ssn_card: "Tarjeta de Seguro Social", birth_certificate: "Acta de nacimiento", insurance_card: "Tarjeta de Medi-Cal o seguro", referral: "Una referencia", appointment: "Una cita", fee: "Un pago", other: "Otra cosa" } as Record<StepRequirement, string>,
    cancel: "Cancelar",
    yourSteps: "Sus pasos aquí",
    none: "Todavía no hay pasos.",
    undo: "Quitar el último paso",
    clear: "Borrar mis pasos",
    shareTitle: "Ayude a arreglar lo que le impidió (opcional)",
    shareIntro: "Envíe un reporte anónimo. No lleva nombre, teléfono ni notas. Solo se envían las opciones de abajo.",
    easy: "Fue fácil",
    notEasy: "Fue difícil",
    barriersLabel: "¿Qué le impidió?",
    send: "Enviar reporte anónimo",
    sending: "Enviando…",
    sent: "Gracias. Su reporte se envió sin nombre.",
    failed: "No pudimos enviarlo. Puede intentar más tarde.",
    pickRating: "Elija fácil o difícil, y al menos una cosa que le impidió.",
  },
} as const;

function store(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

function isStep(value: unknown): value is StepEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.placeId === "string" && entry.placeId.length <= 80
    && (STEP_KINDS as readonly string[]).includes(entry.kind as string)
    && (entry.requirement === undefined || (STEP_REQUIREMENTS as readonly string[]).includes(entry.requirement as string))
    && typeof entry.at === "number";
}

export function readSteps(): StepEntry[] {
  const session = store();
  if (!session) return [];
  try {
    const parsed = JSON.parse(session.getItem(STEP_LOG_KEY) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter(isStep) : [];
  } catch {
    return [];
  }
}

function writeSteps(steps: StepEntry[]) {
  const session = store();
  if (!session) return;
  try {
    if (steps.length) session.setItem(STEP_LOG_KEY, JSON.stringify(steps.slice(-MAX_STEPS)));
    else session.removeItem(STEP_LOG_KEY);
  } catch { /* storage full or blocked: the log just isn't kept */ }
}

export function addStep(placeId: string, kind: StepKind, requirement?: StepRequirement, now = Date.now()): StepEntry[] {
  const entry: StepEntry = { placeId: placeId.slice(0, 80), kind, at: now };
  if (kind === "blocked_requirement" && requirement && (STEP_REQUIREMENTS as readonly string[]).includes(requirement)) entry.requirement = requirement;
  const next = [...readSteps(), entry];
  writeSteps(next);
  return next;
}

export function removeLastStep(placeId: string): StepEntry[] {
  const steps = readSteps();
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    if (steps[index].placeId === placeId) { steps.splice(index, 1); break; }
  }
  writeSteps(steps);
  return steps;
}

export function clearSteps(placeId?: string): StepEntry[] {
  const next = placeId ? readSteps().filter((step) => step.placeId !== placeId) : [];
  writeSteps(next);
  return next;
}

export function stepsFor(placeId: string, steps = readSteps()) {
  return steps.filter((step) => step.placeId === placeId);
}

const REQUIREMENT_BARRIER: Record<StepRequirement, AccessBarrier> = {
  photo_id: "no_id",
  proof_of_address: "no_address",
  proof_of_income: "documentation",
  ssn_card: "documentation",
  birth_certificate: "documentation",
  insurance_card: "documentation",
  referral: "eligibility",
  appointment: "hours",
  fee: "cost",
  other: "other",
};

/** Barrier codes the steps suggest; the person can change them before sending. */
export function suggestedBarriers(steps: StepEntry[]): AccessBarrier[] {
  const found = new Set<AccessBarrier>();
  for (const step of steps) {
    if (step.kind === "blocked_requirement") found.add(REQUIREMENT_BARRIER[step.requirement ?? "other"]);
    if (step.kind === "turned_away") found.add("eligibility");
    if (step.kind === "redirected") found.add("other");
  }
  return ACCESS_BARRIERS.filter((barrier) => found.has(barrier));
}

/**
 * The anonymous self-report body for POST /api/feedback. Barrier codes and a
 * rating only: no place, no times, no text.
 */
export function selfReportBody(accessRating: "easy" | "not_easy", barriers: readonly string[]) {
  const codes = ACCESS_BARRIERS.filter((barrier) => barriers.includes(barrier));
  return { source: "step_tracker" as const, accessRating, barriers: codes };
}

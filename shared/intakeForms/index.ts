import manifestsJson from "./manifests.json";
import type { IntakeFormManifest } from "./core";

export * from "./core";

const MANIFESTS = manifestsJson as unknown as Record<string, IntakeFormManifest>;

export const INTAKE_FORM_SLUGS = Object.keys(MANIFESTS);

/** The manifest for a seeded form slug, or null. Server-side (the JSON is ~120 KB). */
export function intakeManifest(slug: unknown): IntakeFormManifest | null {
  return typeof slug === "string" && Object.prototype.hasOwnProperty.call(MANIFESTS, slug) ? MANIFESTS[slug] : null;
}

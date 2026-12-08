/**
 * Clearly fictional sample resources for the public demo (DEMO_SEED=1).
 *
 * Every record is labeled "DEMO", uses a 555-01xx fictional phone number, an example.org
 * style address, and source "demo-seed". No client, case, or staff data is created:
 * the demo stays free of personal information. When DEMO_SEED is not 1, any previously
 * seeded demo rows are removed so a real deployment never shows them.
 */

export const DEMO_SEED_SOURCE = "demo-seed";

export type DemoResource = {
  sourceId: string;
  name: string;
  category: string;
  city: string;
  zip: string;
  address: string;
  phone: string;
  hsaiScore: number;
  transitBurden: string;
  requiredDocs: string[];
  latitude: number;
  longitude: number;
  intakeNotes: string;
  accessOutcome: string;
  serviceNotes: string;
  schedule: string;
};

export const DEMO_RESOURCES: readonly DemoResource[] = [
  { sourceId: "demo-001", name: "DEMO Sample Community Food Pantry", category: "Food Assistance", city: "Modesto", zip: "95354", address: "100 Example Ave (demo address), Modesto, CA", phone: "(209) 555-0101", hsaiScore: 7.5, transitBurden: "Low", requiredDocs: ["None (demo record)"], latitude: 37.6391, longitude: -120.9969, intakeNotes: "Demo record: walk-in hours shown for illustration only.", accessOutcome: "Demo record: not a real service.", serviceNotes: "Fictional pantry used to demonstrate search and directions.", schedule: "Demo hours: Mon–Fri 9:00–12:00" },
  { sourceId: "demo-002", name: "DEMO Sample Shelter Intake Center", category: "Shelter", city: "Modesto", zip: "95351", address: "200 Placeholder St (demo address), Modesto, CA", phone: "(209) 555-0102", hsaiScore: 6.8, transitBurden: "Moderate", requiredDocs: ["None (demo record)"], latitude: 37.6205, longitude: -121.0024, intakeNotes: "Demo record: intake steps are illustrative.", accessOutcome: "Demo record: not a real service.", serviceNotes: "Fictional shelter used to demonstrate referrals.", schedule: "Demo hours: open 24 hours" },
  { sourceId: "demo-003", name: "DEMO Sample Behavioral Health Walk-In", category: "Behavioral Health", city: "Turlock", zip: "95380", address: "300 Sample Rd (demo address), Turlock, CA", phone: "(209) 555-0103", hsaiScore: 8.1, transitBurden: "Moderate", requiredDocs: ["None (demo record)"], latitude: 37.4947, longitude: -120.8466, intakeNotes: "Demo record: no appointment needed in this example.", accessOutcome: "Demo record: not a real service.", serviceNotes: "Fictional clinic used to demonstrate the guided start flow.", schedule: "Demo hours: Mon–Sat 8:00–17:00" },
  { sourceId: "demo-004", name: "DEMO Sample Benefits Enrollment Desk", category: "Benefits Enrollment", city: "Ceres", zip: "95307", address: "400 Illustration Way (demo address), Ceres, CA", phone: "(209) 555-0104", hsaiScore: 7.2, transitBurden: "High", requiredDocs: ["Photo ID (demo requirement)"], latitude: 37.5949, longitude: -120.9577, intakeNotes: "Demo record: document checklist is illustrative.", accessOutcome: "Demo record: not a real service.", serviceNotes: "Fictional benefits desk used to demonstrate 'before you go'.", schedule: "Demo hours: Tue & Thu 10:00–15:00" },
];

export function isDemoSeedEnabled(env: Record<string, string | undefined> = process.env) {
  return env.DEMO_SEED === "1";
}

/** Minimal query surface (a mysql2 pool satisfies it). */
export interface DemoSeedExecutor {
  execute(sql: string, params: Array<string | number | boolean | null>): Promise<unknown>;
}

/** Inserts (DEMO_SEED=1) or removes (otherwise) the demo-only directory rows. Idempotent. */
export async function applyDemoSeed(db: DemoSeedExecutor, { enabled = isDemoSeedEnabled(), now = Date.now(), newId }: { enabled?: boolean; now?: number; newId: () => string }) {
  if (!enabled) {
    await db.execute("DELETE FROM directory_resources WHERE source = ?", [DEMO_SEED_SOURCE]);
    await db.execute("DELETE FROM provider_operating_requirements WHERE source_document = ?", [DEMO_SEED_SOURCE]);
    return { seeded: 0 };
  }
  for (const resource of DEMO_RESOURCES) {
    await db.execute(
      `INSERT IGNORE INTO directory_resources
       (id, source_id, canonical_provider_id, name, category, city, zip, address, phone, verified, hsai_score, transit_burden,
        required_docs_json, latitude, longitude, intake_notes, access_outcome, service_notes, source, imported_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId(), resource.sourceId, resource.name, resource.category, resource.city, resource.zip, resource.address, resource.phone, resource.hsaiScore, resource.transitBurden, JSON.stringify(resource.requiredDocs), resource.latitude, resource.longitude, resource.intakeNotes, resource.accessOutcome, resource.serviceNotes, DEMO_SEED_SOURCE, now]
    );
    await db.execute(
      "INSERT IGNORE INTO provider_operating_requirements (provider_id, provider_name, schedule_summary, verification_state, source_document) VALUES (?, ?, ?, ?, ?)",
      [resource.sourceId, resource.name, resource.schedule, "demo", DEMO_SEED_SOURCE]
    );
  }
  return { seeded: DEMO_RESOURCES.length };
}

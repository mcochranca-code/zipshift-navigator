# ZipShift Navigator

ZipShift Navigator is an **informatics-based intervention strategy** for the route between a need and an actionable contact with a community service in Stanislaus County. This repository is its working prototype: a React 19 client with an Express API, MySQL/MariaDB persistence, incremental SQL migrations, consent and role safeguards, field operations tooling, research configuration, and printable resource workflows.

ZipShift has not been validated, and it makes no claim that it improves access to services. That question is for a future blinded comparison against business as usual. It is not live, clinical, emergency, or HIPAA infrastructure.

> **A listing does not guarantee service.** Records can be out of date. The bundled demo records are **sample data**, not checked by staff. Always call or ask before you go. In an emergency, call 911. For free help finding services, call 211.

## Research presentation: Paper Walls

[![Paper Walls — social determinants of health, document burden, and navigation burden](docs/paper-walls/hero-paper-wall.png)](https://mcochranca-code.github.io/zipshift-navigator/paper-walls/)

**Paper Walls** is the research case behind ZipShift: the help exists, but paperwork and navigation stand between people and the services they qualify for. It is an animated, data-centered presentation that traces social determinants of health from Du Bois to today and looks at administrative burden and navigation burden through a California, Medi-Cal, and Stanislaus County lens.

| | |
| --- | --- |
| View the presentation | [Live presentation](https://mcochranca-code.github.io/zipshift-navigator/paper-walls/) · [source folder](docs/paper-walls/) |
| Slide deck | [Paper-Walls.pptx](docs/paper-walls/downloads/Paper-Walls.pptx) |
| References (APA 7, 143 entries) | [PDF](docs/paper-walls/downloads/Paper-Walls-Bibliography.pdf) · [DOCX](docs/paper-walls/downloads/Paper-Walls-Bibliography.docx) |
| Chart data | [`docs/paper-walls/data-*.csv`](docs/paper-walls/) |

## Documentation and implementation map

Use this table of contents to find the architecture diagrams, API contract, migration plan, implementation code, and test coverage from the application landing page.

| Area | Primary links | Implementation pointers |
| --- | --- | --- |
| Getting started | [Local development](#local-development), [API surface](#api-surface) | [`package.json`](package.json), [`vitest.config.ts`](vitest.config.ts) |
| Deploy (Vercel + TiDB) | [Vercel deployment guide](docs/deploy-vercel.md), [Deploying on Vercel](#deploying-on-vercel) | [`vercel.json`](vercel.json), [`api/index.mjs`](api/index.mjs), [`server/vercel.ts`](server/vercel.ts), [`server/db/migrate.ts`](server/db/migrate.ts) |
| Architecture | [PlantUML source](docs/zipshift-architecture.puml), [SVG architecture export](docs/zipshift-architecture.svg), [Mermaid architecture](docs/architecture.mmd) | [`server/index.ts`](server/index.ts), [`server/db/dualDatabase.ts`](server/db/dualDatabase.ts) |
| API and data model | [API reference](docs/API.md), [data-model/API review](docs/data-model-and-api-review.md), [database schema](docs/database-schema.mmd) | [`server/caseEvents.ts`](server/caseEvents.ts), [`server/pagination.ts`](server/pagination.ts) |
| Performance and security | [Implementation plan](docs/performance-security-compliance-implementation-plan.md), [security/user journeys](docs/user-journeys.mmd) | [`server/db/transactions.ts`](server/db/transactions.ts), [`server/pagination.test.ts`](server/pagination.test.ts), [`server/db/transactions.test.ts`](server/db/transactions.test.ts) |
| Database migrations | [Migration strategy](docs/DUAL_DATABASE_MIGRATION.md), [migration guide](server/migrations/README.md) | [`server/migrations/20261019_add_cursor_indexes_and_event_idempotency.sql`](server/migrations/20261019_add_cursor_indexes_and_event_idempotency.sql), [`scripts/migrate-cursor-indexes.ts`](scripts/migrate-cursor-indexes.ts), [`scripts/translate-mysql-migrations.ts`](scripts/translate-mysql-migrations.ts) |
| Security-hardened events | [API event contract](docs/API.md#generic-case-event-ingestion), [implementation plan](docs/performance-security-compliance-implementation-plan.md#5-apievents-hardening-plan) | [`/api/events`](server/index.ts), [`server/caseEvents.ts`](server/caseEvents.ts), [`server/caseEvents.test.ts`](server/caseEvents.test.ts) |
| Test coverage | [Contribution and validation guidance](.github/CONTRIBUTING.md) | [`server/api.integration.test.ts`](server/api.integration.test.ts), [`server/pagination.db.integration.test.ts`](server/pagination.db.integration.test.ts), [`server/db/dualDatabase.test.ts`](server/db/dualDatabase.test.ts) |

The documentation index is [`docs/README.md`](docs/README.md). The implementation proposal includes composite-index SQL, signed cursor pagination, `/api/events` authorization and idempotency, transaction patterns, research/compliance controls, and the FHIR-ready schema plan.

## Featured PlantUML architecture

[![ZipShift Navigator application architecture](docs/zipshift-architecture.svg)](docs/zipshift-architecture.svg)

The diagram above is the canonical large-scale system map. It shows how the React/Vite PWA, Express API domains, MySQL data groups, private object storage, ordered migrations, and runtime assets fit together. The editable source is [`docs/zipshift-architecture.puml`](docs/zipshift-architecture.puml); the SVG is committed so the architecture can be reviewed directly in GitHub without a local PlantUML installation.

The large map is intentionally supported by smaller diagrams, each focused on one boundary:

| Focus | What it explains | PlantUML source | Rendered SVG |
| --- | --- | --- | --- |
| Client | React shell, public navigator flows, role portals, offline field operations, and local storage | [`01-client-architecture.puml`](docs/plantuml/01-client-architecture.puml) | [`01-client-architecture.svg`](docs/plantuml/01-client-architecture.svg) |
| API domains | Express route groups, authorization guards, cursor pagination, transactions, storage, and database boundaries | [`02-api-domain-architecture.puml`](docs/plantuml/02-api-domain-architecture.puml) | [`02-api-domain-architecture.svg`](docs/plantuml/02-api-domain-architecture.svg) |
| Data | Identity, cases, care coordination, research, audit, event idempotency, and keyset-pagination relationships | [`03-data-architecture.puml`](docs/plantuml/03-data-architecture.puml) | [`03-data-architecture.svg`](docs/plantuml/03-data-architecture.svg) |
| Security and events | Authenticated `/api/events` lifecycle, validation, case access, idempotency, commit, and rollback behavior | [`04-security-event-flow.puml`](docs/plantuml/04-security-event-flow.puml) | [`04-security-event-flow.svg`](docs/plantuml/04-security-event-flow.svg) |
| Runtime and deployment | Development proxy, production Express/static serving, database, object storage, migrations, and build outputs | [`05-runtime-deployment.puml`](docs/plantuml/05-runtime-deployment.puml) | [`05-runtime-deployment.svg`](docs/plantuml/05-runtime-deployment.svg) |

Read the large diagram from the outside in: actors enter through the browser, the client routes work into Express domain APIs, cross-cutting guards protect the request, and domain services persist to grouped data tables or private object storage. Then use the focused views when reviewing a specific implementation boundary or planning a change.

## Validation

Run the current checks locally rather than relying on a committed test-count snapshot:

```bash
pnpm run check
pnpm test
pnpm run build
```

Database-backed integration tests and API workflows require a configured MySQL/MariaDB instance. The optional `pwa-node-app/` CockroachDB prototype is a separate application with its own `npm start` command and dependency lockfile.

## Product capabilities

### Client and community-resource experience

- Localized (English and Spanish) resource discovery and directory browsing, with no account needed.
- **Session-only by default:** saved places, history, and the papers checklist stay in the browser tab and are cleared by one-tap **End session** or by closing the page. "Remember on this device" is an explicit opt-in with a plain warning. No cross-visit analytics key.
- **Provenance on every record:** source, last-checked date, a "may be out of date" label past 90 days, and "Not publicly stated" instead of blanks. Seed records are labelled sample data.
- **Requirements before contact:** each document coded as needed, other papers OK, not needed, not publicly stated, or unknown; referral rules with a self-referral route; general California no-fee / reduced-fee ID guidance. The checklist takes no uploads and sends nothing.
- **Try Next:** every channel a listing has plus 211, and a fallback after a wrong number, a closed door, or being turned away (similar services by name, never by score).
- Plain-text next-step summary to share with a navigator (listing facts only, nothing about the person).
- Search, saved resources, referral handoff, and branded printable guides.
- QR codes on provider cards.
- Privacy and research consent entry points with role-aware routing.
- Emergency, county, and specialized resource directories.
- **Report a problem with this listing** on every directory record (wrong phone, address, hours, who can get help, what to bring, closed, language help, or something else) with an optional short note. Nothing about the reporter is stored, and emails, ID numbers and (except on a wrong-phone report) phone numbers are stripped from the note before it is saved.
- **Keep it reminders:** set a follow-up reminder on any listing, or a benefit-renewal reminder (Medi-Cal, CalFresh, CalWORKs, General Assistance, SSI/SSP, other) with a lead time, and download it as a standard `.ics` calendar file. No account; reminders follow the session-only model (kept on the device only with "Remember on this device") and are never sent to the server.

### Staff and field operations

- Staff workspace for referrals, cases, YellowBook encounters, reports, notifications, and audit events.
- Floating field-tools dock for notifications, preparation checklists, transit, capacity reports, referral sharing, SOAP notes, and shift handoffs.
- Offline mutation queue stored in browser `localStorage`. On reconnect (and on start-up when online) queued case-linked writes are replayed in order to `POST /api/events` with the queued item's id as the idempotency key, and only accepted items are cleared. Items that fail (offline, signed out, refused, or a kind with no sync route yet, such as capacity reports) stay queued with the reason; staff can retry or discard them from the dock.
- **Directory steward queue:** listing problem reports (public reports and handoff dead ends) with listing, reason, redacted note and time, shown in the staff/admin Service directory section with an open/resolved status. Stewards and administrators resolve or reopen; other directory roles read only.
- Privacy mode for minimum-necessary display and bilingual labels.
- Persistent session indicators and authorized workspace switching.
- Field-tools Hide/Show control with local persistence.

### Care coordination and intake

- Case-scoped care portal for documents, milestones, tasks, handoffs, and queues.
- Selectable intake packet forms.
- Client/staff signature capture with stored integrity metadata.
- Document audit events and role-aware access boundaries.

### Research and administration

- Study, protocol, membership, consent-document, and participant-control workflows.
- Data Dictionary Manager for study-specific variables and versions.
- Research instruments, instrument items, scoring rules, assessments, and retention tracking.
- Participant completion and retention trend charts with high-resolution export.
- Consent expiry and unanswered safety-item reminder workflows.
- Admin pages, global settings, revision history, user controls, and audit logging.
- **Pathway-audit task events** (The Route to Help, Appendix D3): researchers and research coders record audit attempts per study (scenario, listing, channel, ordered event sequence, contact status, requirement encountered, redirect, capacity observed, actionable contact, dead end, failure reason, missingness code, elapsed time, rater ID). Rows are append-only; per-item percent agreement and Cohen's kappa compare two raters on the same attempt ID; CSV export uses D3 column names and, like other row-level exports, needs a second approver and is audited.

See `docs/research-alignment-2026-12.md` for how each research requirement maps to the app and what remains.

## Architecture

```mermaid
flowchart LR
  Browser["Browser / PWA"] --> Vite["Vite + React 19\nTailwind CSS + shadcn/ui"]
  Vite --> Router["App.tsx + Wouter\nrole-aware screen routing"]
  Router --> Public["Client-facing flows"]
  Router --> Staff["Staff workspace"]
  Router --> Care["Care coordination"]
  Router --> Research["Research workspace"]
  Vite --> API["Express API\nserver/index.ts"]
  API --> Auth["Auth + session safeguards"]
  API --> Workflow["Referral, case, intake\nand coordination workflows"]
  API --> ResearchAPI["Study, consent, participant\nand assessment APIs"]
  API --> MySQL[("MySQL / MariaDB")]
  API --> Storage["Private object storage"]
  Migrations["server/migrations\nordered SQL migrations"] --> MySQL
  Field["FieldOperationsContext\nlocal queue + privacy mode"] --> Staff
  Field --> BrowserStorage["localStorage"]
```

The full editable diagram is [`docs/architecture.mmd`](docs/architecture.mmd).

## Data model

The database is evolved through ordered SQL migrations in `server/migrations/`. The core domains are identity and authorization, referral cases, study and consent management, configurable research instruments, care coordination documents, intake packets, milestones and tasks, field analytics, and administrative audit history.

```mermaid
erDiagram
  APP_USERS ||--o{ STUDY_MEMBERSHIPS : joins
  STUDIES ||--o{ STUDY_MEMBERSHIPS : has
  STUDIES ||--o{ CONSENT_DOCUMENTS : defines
  CONSENT_DOCUMENTS ||--o{ PARTICIPANT_CONSENTS : records
  STUDIES ||--o{ RESEARCH_INSTRUMENTS : configures
  RESEARCH_INSTRUMENTS ||--o{ RESEARCH_INSTRUMENT_ITEMS : contains
  STUDIES ||--o{ RESEARCH_PARTICIPANT_CONTROLS : scopes
  REFERRAL_CASES ||--o{ RESEARCH_PARTICIPANT_CONTROLS : tracks
  RESEARCH_PARTICIPANT_CONTROLS ||--o{ RESEARCH_ASSESSMENTS : receives
  REFERRAL_CASES ||--o{ CASE_MILESTONES : has
  CASE_MILESTONES ||--o{ CASE_TASKS : groups
  REFERRAL_CASES ||--o{ CARE_COORDINATION_DOCUMENTS : stores
  CARE_COORDINATION_DOCUMENTS ||--o{ CARE_DOCUMENT_SIGNATURES : requires
  REFERRAL_CASES ||--o{ INTAKE_PACKETS : receives
  INTAKE_PACKETS ||--o{ INTAKE_PACKET_ITEMS : contains
  REFERRAL_CASES ||--o{ CASE_DOCUMENT_FILES : stores
  CASE_DOCUMENT_FILES ||--o{ CASE_DOCUMENT_FILE_SIGNATURES : requires
  APP_USERS ||--o{ ADMIN_AUDIT_LOG : creates
```

The expanded entity diagram with key fields and foreign-key relationships is [`docs/database-schema.mmd`](docs/database-schema.mmd).

## User and security flows

```mermaid
flowchart TD
  Landing["Landing page"] --> Privacy["Privacy consent"]
  Landing --> ResearchConsent["Research consent"]
  Landing --> SignIn["Sign in / register"]
  Privacy --> ClientPortal["Client portal"]
  ResearchConsent --> ResearchPortal["Research participant portal"]
  SignIn --> RoleCheck{"Role check"}
  RoleCheck -->|staff| StaffPortal["Staff workspace"]
  RoleCheck -->|researcher| ResearchWorkspace["Research workspace"]
  RoleCheck -->|admin| AdminWorkspace["Admin control center"]
  StaffPortal --> FieldTools["Field tools + offline queue"]
  StaffPortal --> Intake["Intake + dual signatures"]
  ResearchWorkspace --> Charts["Assessment and retention charts"]
  AdminWorkspace --> Audit["Audit log + role controls"]
  ConsentGuard["Consent + role guard"] -. protects .-> ClientPortal
  ConsentGuard -. protects .-> ResearchPortal
  ConsentGuard -. protects .-> StaffPortal
  ConsentGuard -. protects .-> ResearchWorkspace
  ConsentGuard -. protects .-> AdminWorkspace
```

The complete editable flow is [`docs/user-journeys.mmd`](docs/user-journeys.mmd).

## Repository structure

```text
client/
  index.html                 Browser entry document and metadata
  public/                    Small public runtime assets and debug helpers
  src/
    App.tsx                  Top-level provider and route shell
    main.tsx                 React bootstrap
    pages/                   Page-level screens
    components/              Product workflows and reusable UI
      field/                 Offline-aware field-tools dock and modals
      ui/                    shadcn/Radix-style primitives
    contexts/                Theme and shared client contexts
    data/                    Curated provider/resource data
    hooks/                   Reusable client hooks
    lib/                     Auth, PDF, coverage, and testable utilities
    index.css                Global design tokens and Tailwind layers
server/
  index.ts                   Express server and API route composition
  authUtils.ts               Authentication and session helpers
  storage.ts                 Private object-storage helpers
  workflowRules.ts           Referral/workflow rules
  zipAnalytics.ts            Search and field analytics
  data/                      Directory and regional resource datasets
  migrations/                Ordered MySQL/MariaDB schema migrations
shared/
  const.ts                   Shared constants
  referralFlow.ts            Shared referral state rules
docs/
  *.mmd                      Mermaid architecture, data, and journey diagrams
  *.md                       Product, workflow, and source notes
patches/                     Package-manager patch files
vite.config.ts               Vite client build configuration
vitest.config.ts             Test configuration
package.json                 Scripts and dependencies
pnpm-lock.yaml               Reproducible dependency lockfile
```

## Local development

Requirements are Node.js 22, pnpm 10.x, and a MySQL-compatible database (TiDB, MySQL 8, or MariaDB) for API-backed flows. Install dependencies and run the checks:

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm test
pnpm run build
```

Start the combined development environment with `pnpm run dev`. The Vite client serves the frontend while the Express API listens on port `3001` by default. For a frontend-only production preview after building:

```bash
pnpm run preview -- --host 0.0.0.0 --port 4173
```

Use environment variables for database and storage configuration. Never commit credentials, session secrets, signed URLs, private PDFs, or production data. Migrations in `server/migrations` are applied automatically (once per process or serverless cold start, under `GET_LOCK`, tracked in `schema_migrations`); `pnpm db:migrate` applies them on demand.

## Deploying on Vercel

The frontend and the Express API deploy together as one Vercel project on one origin: static files come from `dist/public`, and every `/api/*` request runs the Express app in the `api/index.mjs` function (Node.js 22). The database is TiDB Cloud Starter (or any MySQL 8-compatible database) over verified TLS. The full guide is [`docs/deploy-vercel.md`](docs/deploy-vercel.md).

Environment variables (names only; see the guide for values):

| Variable | Purpose |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | TiDB / MySQL connection (port 4000 for TiDB). Or set `DATABASE_URL` instead. |
| `RESEARCH_PSEUDONYM_SECRET` | 32+ byte secret for research pseudonyms. Without it, research and export endpoints return 503 and everything else works. |
| `DEMO_SEED` | `1` loads clearly fictional demo resources for a public demo. |
| `DB_POOL_SIZE`, `DB_AUTO_MIGRATE` | Optional tuning (pool size per instance; `0` turns off automatic migrations). |

`/api/health` always answers 200 JSON with `db: "ok" | "unconfigured" | "error"`. Without a database, the other database-backed routes answer 503 JSON. Sessions live in the `app_sessions` table behind an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, so no session secret is needed and they work across serverless instances.

## API surface

The Express server groups endpoints by capability: `/api/auth/*`, `/api/profile`, `/api/directory`, `/api/resources/*`, `/api/analytics/*`, `/api/intake`, `/api/cases/*`, `/api/staff/*`, `/api/care-portal/*`, `/api/admin/*`, `/api/research/*`, `/api/profile/consents`, and `/api/pages/*`. `/api/health` is the unauthenticated health probe.

Authorization is enforced at the API boundary in addition to client-side route visibility. Consent, role, study membership, case ownership/team access, and audit requirements must be preserved when adding new screens or endpoints.

## Design principles

ZipShift uses a shared dark navy and teal product language with compact rounded controls, restrained borders, readable metadata, and high-contrast status accents. The application favors task-oriented panels over decorative pages, keeps client and staff experiences in the same shell, and treats accessibility, localization, minimum-necessary data display, and offline resilience as product behavior rather than optional polish.

## License and data handling

The repository is licensed under MIT as indicated by `package.json`. The software is a workflow implementation, not medical advice and not a substitute for local clinical, legal, privacy, or research governance review. Configure deployment privacy, retention, consent, storage, and access policies for the operating organization before using real client or participant data.

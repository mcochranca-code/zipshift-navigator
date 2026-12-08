# ZipShift Navigator Documentation

- [`../README.md`](../README.md) — product overview, setup, architecture summary, data model, and validation status.
- [`deploy-vercel.md`](deploy-vercel.md) — Vercel + TiDB Cloud Starter deployment: same-origin API function, environment variables, automatic migrations, health and 503 behavior.
- [`API.md`](API.md) — Express API route reference, authentication, authorization, payload conventions, and domain endpoint groups.
- [`component-hierarchy.md`](component-hierarchy.md) — React shell, product workflows, field operations tree, state boundaries, and extension guidance.
- [`DUAL_DATABASE_MIGRATION.md`](DUAL_DATABASE_MIGRATION.md) — dual-database refactor strategy, rollout modes, parity checks, and cutover gates.
- [`DUAL_DATABASE_IMPLEMENTATION.md`](DUAL_DATABASE_IMPLEMENTATION.md) — adapter, repository, monitoring endpoint, dashboard, and baseline snapshot implementation notes.
- [`architecture.mmd`](architecture.mmd) — editable Mermaid system architecture.
- [`zipshift-architecture.puml`](zipshift-architecture.puml) — editable PlantUML component/deployment architecture.
- [`zipshift-architecture.svg`](zipshift-architecture.svg) — vector export of the PlantUML architecture diagram.
- [`plantuml/01-client-architecture.puml`](plantuml/01-client-architecture.puml) / [`01-client-architecture.svg`](plantuml/01-client-architecture.svg) — React shell, role portals, and offline field operations.
- [`plantuml/02-api-domain-architecture.puml`](plantuml/02-api-domain-architecture.puml) / [`02-api-domain-architecture.svg`](plantuml/02-api-domain-architecture.svg) — Express API domains and cross-cutting guards.
- [`plantuml/03-data-architecture.puml`](plantuml/03-data-architecture.puml) / [`03-data-architecture.svg`](plantuml/03-data-architecture.svg) — logical data groups, relationships, idempotency, and pagination indexes.
- [`plantuml/04-security-event-flow.puml`](plantuml/04-security-event-flow.puml) / [`04-security-event-flow.svg`](plantuml/04-security-event-flow.svg) — authenticated `/api/events` lifecycle and transaction behavior.
- [`plantuml/05-runtime-deployment.puml`](plantuml/05-runtime-deployment.puml) / [`05-runtime-deployment.svg`](plantuml/05-runtime-deployment.svg) — development, production, storage, database, and migration runtime boundaries.
- [`database-schema.mmd`](database-schema.mmd) — editable Mermaid entity relationship diagram.
- [`user-journeys.mmd`](user-journeys.mmd) — editable Mermaid user and security journey diagram.
- [`data-model-and-api-review.md`](data-model-and-api-review.md) — detailed data relationships plus Express security and performance recommendations.
- [`performance-security-compliance-implementation-plan.md`](performance-security-compliance-implementation-plan.md) — composite-index and cursor-pagination migrations, `/api/events` hardening, transaction patterns, research compliance controls, and FHIR-ready schema planning.
- [`../.github/CONTRIBUTING.md`](../.github/CONTRIBUTING.md) — setup, coding, testing, migration, privacy, and pull-request expectations.
- [`../server/migrations/README.md`](../server/migrations/README.md) — ordered migration guidance.
- [`../db/cockroach-migrations/README.md`](../db/cockroach-migrations/README.md) — generated Cockroach DDL candidate review and baseline-schema warning.

When adding a public endpoint, new role workflow, schema domain, or cross-cutting component, update the relevant documentation in the same pull request.

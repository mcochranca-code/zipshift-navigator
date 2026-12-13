# Deploying ZipShift on Vercel with TiDB Cloud Starter

The Vite frontend and the Express API deploy as **one Vercel project on one origin**.
Static assets come from the Vercel CDN (`dist/public`); every `/api/*` request runs the
existing Express app inside a single Vercel Function (`api/index.mjs`, Node.js 22).
The database is a TiDB Cloud Starter cluster (MySQL-compatible, TLS required, port 4000).

```
browser ──► vercel.json rewrites
              ├─ /api/<rest>  ──► /api?__path=<rest> ──► api/index.mjs ──► server/vercel.ts ──► Express (server/index.ts)
              └─ everything else ──► /index.html (SPA fallback; real files are served first)
```

## How it works

| Piece | File | Notes |
| --- | --- | --- |
| Function entry | `api/index.mjs` | Re-exports the bundled handler from `dist/api/zipshift-api.mjs`. |
| Handler | `server/vercel.ts` | Maps `/api?__path=…` back to `/api/…`, builds the Express app once per cold start, answers 503 JSON if the app cannot start. |
| Bundle step | `pnpm run build:api` | esbuild bundles `server/vercel.ts` + `server/index.ts` + JSON data into `dist/api/zipshift-api.mjs` (npm packages stay external and are traced by Vercel). `pnpm run build:vercel` runs `vite build` and then this step. |
| DB config | `server/db/config.ts`, `server/db/pool.ts` | `DATABASE_URL` **or** `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME`. Verified TLS (TLSv1.2+, system CAs; TiDB's certificate chains to ISRG Root X1). Pool of 2 per warm instance on Vercel, created lazily: no connection is opened until a request needs one. |
| Migrations | `server/db/migrate.ts`, `server/migrations/*.sql` | Run automatically once per cold start under `GET_LOCK('zipshift_schema_migrations')`, tracked in `schema_migrations`. |
| Sessions | `app_sessions` table | Sessions are stored in the database and referenced by an opaque random cookie, so they work across stateless function instances. No `SESSION_SECRET` is needed. Cookie: `zipshift_session`, `HttpOnly`, `Secure`, `SameSite=Lax`, 7 days. |
| Health | `GET /api/health` | Always `200` JSON: `{ ok, db: "ok" \| "unconfigured" \| "error", schema, researchExports, demoSeed, databaseMode }`. |

## Behavior without configuration

- **No database configured:** `/api/health` answers 200 with `db: "unconfigured"`; bundled reference routes (`/api/providers`, `/api/coverage/zips`, `/api/emergency-resources`, `/api/county-resources`) keep working; every other `/api/*` route answers `503 {"code":"db_unconfigured"}`. Incomplete DB_* settings answer `db_misconfigured`; an unreachable database answers `db_unavailable`. Nothing crashes.
- **`RESEARCH_PSEUDONYM_SECRET` missing or under 32 bytes:** everything under `/api/research/*` and every export endpoint (`/api/staff/reports/export`, `/api/staff/yellowbook/:id/export.pdf`, `…/export.csv`) answers `503 {"code":"research_secret_missing"}`. All other features keep working. There is no per-process fallback secret, because each serverless instance would otherwise mint different pseudonyms.

## Environment variables

Set these in **Vercel → Project → Settings → Environment Variables** (Production, and Preview if previews should reach a database).

| Name | Required | Value |
| --- | --- | --- |
| `DB_HOST` | yes* | TiDB host, e.g. `gateway01.us-west-2.prod.aws.tidbcloud.com` |
| `DB_PORT` | no | `4000` (default for `*.tidbcloud.com` hosts) |
| `DB_USER` | yes* | TiDB user, e.g. `xxxxxxxx.root` |
| `DB_PASSWORD` | yes* | Pasted raw; no URL-encoding |
| `DB_NAME` | yes* | Database name, e.g. `zipshift` (create it first in the TiDB SQL editor: `CREATE DATABASE zipshift;`) |
| `DATABASE_URL` | alternative* | `mysql://USER:PASSWORD@HOST:4000/zipshift` (URL-encode special characters). Wins over the DB_* variables when both are set. |
| `RESEARCH_PSEUDONYM_SECRET` | for research/exports | 32+ random bytes, e.g. `openssl rand -hex 32`. Keep it stable forever; changing it changes every research pseudonym. |
| `DEMO_SEED` | no | `1` loads clearly fictional "DEMO" directory resources for the public demo. Any other value removes them. |
| `DB_POOL_SIZE` | no | Connections per warm instance (default 2 on Vercel). |
| `DB_AUTO_MIGRATE` | no | `0` disables automatic migrations (then run `pnpm db:migrate` yourself). |
| `APP_BASE_URL` | for Google/Microsoft sign-in | Public origin, no trailing slash: `https://zipshift-navigator.vercel.app`. Redirect URIs are built from it. |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | no | Shows "Continue with Google" for client accounts. See `docs/client-oauth.md`. |
| `MICROSOFT_OAUTH_CLIENT_ID` / `MICROSOFT_OAUTH_CLIENT_SECRET` | no | Shows "Continue with Microsoft" for client accounts. |
| `MICROSOFT_OAUTH_TENANT` | no | `common` (default: personal + work/school), `organizations`, `consumers`, or a tenant GUID. |

\* Use either `DATABASE_URL` or the four `DB_HOST`/`DB_USER`/`DB_PASSWORD`/`DB_NAME` values.

Vercel sets `VERCEL` and `NODE_ENV=production` itself; both turn on `Secure` cookies and stop the module from opening its own port.
Existing optional variables keep their meaning: `BUILT_IN_FORGE_API_URL` / `BUILT_IN_FORGE_API_KEY` (managed PDF storage for the intake packet library), `DB_MODE`, `COCKROACH_DATABASE_URL`, `LEGACY_DATABASE_URL` (dual-database rollout; leave unset for TiDB). A `DATABASE_URL`, `LEGACY_DATABASE_URL`, or `COCKROACH_DATABASE_URL` that is not a valid URL or still holds template placeholders such as `<host>` is ignored with a warning (the value is never logged); an ignored `LEGACY_DATABASE_URL` falls back to the primary `DATABASE_URL`/`DB_*` pool. Delete such placeholder values rather than relying on this.

## Deploy steps

1. **TiDB Cloud:** create a Starter cluster, open *Connect*, choose "General" / Node.js, and generate a password. Note the host, port (4000), user and password. In the SQL editor run `CREATE DATABASE zipshift;`. TLS is on by default; no CA file is needed (Node's bundled CAs include ISRG Root X1).
2. **Vercel:** import the GitHub repo (or use the existing project). `vercel.json` already sets the install command, `build:vercel` build command, `dist/public` output, the function, and the rewrites. Leave *Framework Preset* as Vite and *Root Directory* empty. Node.js 22 comes from `engines` in `package.json`.
3. Add the environment variables above, then redeploy.
4. Open `https://<your-app>/api/health`. Expect `"db":"ok"` and `"researchExports":"enabled"`. `schema` reads `idle` until the first database-backed request, then `ready`.
5. Open `https://<your-app>/api/setup/status` (this first request applies all migrations; allow a few seconds on a fresh database). It returns `{"needsAdminSetup":true}` on a new database; create the first administrator from the app.

## Migrations

- Every `server/migrations/*.sql` file runs once, in filename order, recorded in `schema_migrations (name, checksum, applied_at)`. `20260801_base_schema.sql` creates the core tables; `20261106_add_access_outcomes_and_housing_status.sql` and every other file follow.
- The runner rewrites MariaDB-only clauses (`ADD COLUMN IF NOT EXISTS`, `ADD INDEX IF NOT EXISTS`, multi-clause `ALTER`) into one portable statement per clause, each guarded by an `information_schema` lookup. That makes every file idempotent on MySQL 8, TiDB, and MariaDB, including databases that already have some of the objects.
- `20261006_add_case_tasks_milestone_links.sql` runs after `20261006_add_longitudinal_milestone_permissions.sql` because its foreign key references `case_milestones`.
- Concurrent cold starts serialize on `GET_LOCK`; a request that cannot get the lock within 10 seconds answers 503 and the next request retries.
- Nothing manual is required. To apply migrations ahead of a deploy instead, run `DB_HOST=… DB_USER=… DB_PASSWORD=… DB_NAME=… pnpm db:migrate` locally and optionally set `DB_AUTO_MIGRATE=0`.
- Verified locally against MySQL 8.4.4 and TiDB v8.5.3 (fresh database, re-run, and re-run with `schema_migrations` dropped), plus the existing database integration tests.

## Local checks

```bash
pnpm install --frozen-lockfile
pnpm run check            # TypeScript
pnpm test                 # unit tests (DB integration tests run when DATABASE_URL is set)
pnpm run build:vercel     # vite build + API bundle
DATABASE_URL=mysql://root@127.0.0.1:4000/zipshift pnpm db:migrate   # local TiDB/MySQL; TLS is skipped only for localhost
```

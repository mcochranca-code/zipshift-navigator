/**
 * The build that wrote a row (staff workflow spec §6, "Frozen study build").
 *
 * PR 1 stamps this on field-test events, case events, the access audit log and
 * export approvals so later analysis can tell which build produced each row.
 * PR 6 sets STUDY_BUILD_ID (git SHA + codebook version + condition) for a study
 * window; until then the deployment's git SHA is used.
 */
const SAFE_BUILD_ID = /^[A-Za-z0-9._:+@-]{1,80}$/;

export function resolveBuildId(env: Record<string, string | undefined> = process.env): string {
  const candidates = [
    env.STUDY_BUILD_ID,
    env.VERCEL_GIT_COMMIT_SHA ? `git-${env.VERCEL_GIT_COMMIT_SHA.slice(0, 12)}` : undefined,
    env.GIT_COMMIT_SHA ? `git-${env.GIT_COMMIT_SHA.slice(0, 12)}` : undefined,
  ];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && SAFE_BUILD_ID.test(trimmed)) return trimmed;
  }
  return "dev-unversioned";
}

let cached: string | null = null;

/** The current build ID, resolved once per process. */
export function currentBuildId() {
  cached ??= resolveBuildId();
  return cached;
}

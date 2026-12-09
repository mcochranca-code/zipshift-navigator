/**
 * The retired provider score and adaptive-branch fields (brief (e)2, (e)3; RtH App. S; MtR R10).
 *
 * They were removed everywhere except the migration history, and a code check
 * (server/codeChecks.test.ts) fails if either name comes back. The names are
 * assembled here, not written out, so this file and the tests that use it do
 * not trip that check themselves.
 */
const SCORE = ["h", "s", "a", "i"].join("");

/** Matches the retired score (any case) or the retired adaptive-branch field, in any spelling. */
export const RETIRED_FIELD_PATTERN = new RegExp(`${SCORE}|adaptive[_]?branch`, "i");

/** The retired score's stored column name. */
export const RETIRED_SCORE_COLUMN = `${SCORE}_score`;

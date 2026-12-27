# Coverage updates: monthly runbook

ZipShift posts one **Coverage updates** edition a month: short, plain reminders about Medi-Cal managed care
for people in **Stanislaus, San Joaquin and Merced** counties, many of them homeless or close to it.
Plans covered: **HPSJ** (Health Plan of San Joaquin / Mountain Valley Health Plan), **Health Net**,
**Medi-Cal (DHCS)** and **CalAIM**. Every item is in English and Spanish at about a 5th-grade reading level.

The page lives at `https://zipshift-navigator.vercel.app/?screen=coverage-updates` (menu: Find help →
"Coverage updates (Medi-Cal)"; home screen: "Medi-Cal coverage updates" button).

Follow this every month, in order. Do the work for month **M** in the last week of month M−1.

## Files

| What | Where |
| --- | --- |
| One edition per month | `shared/coverage-updates/YYYY-MM.json` |
| Edition registry (one import per month) | `shared/coverage-updates/index.ts` |
| Schema, validation, helpers | `shared/coverageUpdates.ts` |
| Schema and edition tests | `shared/coverageUpdates.test.ts` |
| Screen | `client/src/components/CoverageUpdates.tsx` (+ `CoverageUpdates.test.tsx`) |

## Hard rules

1. **Official sources only.** Each item's `source_url` (and every `more_sources` url) must be an https page from
   the state (`*.ca.gov`, e.g. dhcs.ca.gov), federal government (`medicaid.gov`, `cms.gov`, `congress.gov`),
   a county agency (stanworks.com, sjgov.org/sjchsa.org, countyofmerced.com) or the plan itself (hpsj.com,
   healthnet.com, thealliance.health). News sites, blogs, advocacy groups, and SEO "guides" are never a source,
   even when they are right. The allowlist is `OFFICIAL_SOURCE_DOMAINS` in `shared/coverageUpdates.ts`; add a
   domain only if it is truly an official government or plan site, and say why in the PR.
2. **Open the page before you write.** Fetch every source page this month and read the sentence that backs each
   fact. A search snippet is not a source. Set `checked_at` to the day you opened it.
3. **Never invent dates, dollar amounts, phone numbers or counts.** If the official page does not say it, leave
   it out. If two official pages disagree, use the more specific/newer one (an All County Welfare Directors
   Letter over a general web page) and mention the other in `more_sources`, or leave the item out and note it in
   the PR.
4. **Carry forward what still matters.** Copy each item from last month that is still true and still ahead of
   people (an upcoming date, a standing help line, a plan-by-county fact). Re-check its source, update
   `checked_at`, and give it a new id with this month's prefix. The test fails on any `checked_at` older than
   45 days before the first day of the edition month, so a stale carry-forward cannot slip through.
   Drop items whose date has passed and no longer needs action.
5. **Keep each item short.** Title ≤ 90 characters; summary ≤ 480; "What to do" ≤ 260 (enforced). Aim for
   2–4 short sentences in the summary and one clear action. Use "you". One idea per sentence. No jargon without
   a plain word next to it ("Fee-for-Service (Medi-Cal straight from the state)"). The test fails any English
   summary or action above Flesch-Kincaid grade 10; aim for 5–8.
6. **Spanish.** Write careful, plain Spanish with "usted". Keep program names in English where people will see
   them that way on letters, with the Spanish meaning next to them the first time (e.g. "Transitional Rent
   (renta de transición)"). Leave `spanish_review` saying it needs a human check until a fluent reader signs
   off, and flag that in the PR every month.
7. **County scope.** Only tag a county an item really applies to. Plan-specific items stay in the counties the
   plan serves for Medi-Cal (see the plan-by-county check below).
8. **Additive.** Never delete or edit a past edition file; it stays in the archive. Fix a mistake in a past
   edition only by publishing a correction item in the current month.

## Sources to check every month

Check each one. Note in the PR which ones had nothing new.

**State (DHCS)**
- Medi-Cal Changes timeline: https://www.dhcs.ca.gov/medi-cal/updates/medi-cal-changes
- Work rules (and screener): https://www.dhcs.ca.gov/medi-cal/updates/work-rules/
- Tracking Federal Impact (H.R. 1 eligibility): https://www.dhcs.ca.gov/tracking-federal-impact-medi-cal-eligibility/
- H.R. 1 implementation plan page: https://www.dhcs.ca.gov/implementation-plan-for-new-federal-eligibility-and-enrollment-changes-under-h-r-1/
- Fee-for-Service transition: https://www.dhcs.ca.gov/medi-cal/updates/fee-for-service-transition/
- DHCS newsroom and Stakeholder News / Updates (newest issues): https://www.dhcs.ca.gov/newsroom-office-of-communications/
- Coverage Ambassador webinars, Q&As and slides: https://www.dhcs.ca.gov/coverage-ambassadors/webinars/
- All County Welfare Directors Letters (eligibility rules, exact timing): https://www.dhcs.ca.gov/services/medi-cal/eligibility/letters/Pages/2026ACWDL.aspx (use the current year's page)
- Medi-Cal Eligibility Division Information Letters (MEDILs), e.g. the high-unemployment county/month list
- Managed care All Plan Letters (APLs): https://www.dhcs.ca.gov/formsandpubs/Pages/AllPlanLetters.aspx (search the DHCS site for "All Plan Letters" if the URL moved)
- CalAIM: https://www.dhcs.ca.gov/calaim-transforming-medi-cal/ and the 1115/1915(b) waiver page
  https://www.dhcs.ca.gov/providers-partners/calaim-1115-demonstration-1915b-waiver/ (ECM, Community Supports,
  Transitional Rent, justice-involved reentry, Recuperative Care)
- **Plan-by-county directory** (check every month):
  - https://www.dhcs.ca.gov/individuals/medi-cal-managed-care-health-plan-directory/stanislaus-county
  - https://www.dhcs.ca.gov/individuals/medi-cal-managed-care-health-plan-directory/san-joaquin-county
  - https://www.dhcs.ca.gov/individuals/medi-cal-managed-care-health-plan-directory/merced-county

**Plans**
- HPSJ / Mountain Valley Health Plan: https://www.hpsj.com/ (News You Can Use) and https://www.hpsj.com/keep/
- Health Net California Medi-Cal members: https://www.healthnet.com/content/healthnet/en_us/members/medi-cal.html
  and its linked member notices (e.g. the UIS Fee-for-Service page)
- Merced's plan (Central California Alliance for Health): https://thealliance.health/ (for Merced items only)

**Counties**
- Stanislaus County Community Services Agency, Medi-Cal: https://stanworks.com/medi-cal/index.html
- Stanislaus CSA H.R. 1 page: https://stanworks.com/hr1/index.html
- San Joaquin County Human Services Agency and Merced County Human Services Agency Medi-Cal pages (official
  county sites only)

## Plan-by-county check (every month)

Open the three DHCS county directory pages above and confirm which Medi-Cal plans each lists.
As of 2026-12-26: **Stanislaus** and **San Joaquin**: Health Net Community Solutions, Health Plan of San
Joaquin, Kaiser Permanente (limited eligibility), plus PACE. **Merced**: Central California Alliance for Health
(County Organized Health System), plus PACE; HPSJ and Health Net are not Medi-Cal plans there.
If this changes, publish a "plan change" item that says so plainly, and move Health Net/HPSJ items to the
counties they serve.

## Writing an item

```json
{
  "id": "2027-02-six-month-renewals",
  "plan": "Medi-Cal (DHCS)",
  "category": "renewal reminder",
  "effective_date": "2027-03-01",
  "counties": ["Stanislaus", "San Joaquin", "Merced"],
  "title": { "en": "…", "es": "…" },
  "summary": { "en": "…", "es": "…" },
  "action": { "en": "…", "es": "…" },
  "source_url": "https://www.dhcs.ca.gov/…",
  "source_name": "DHCS: Medi-Cal Changes",
  "checked_at": "2027-01-27",
  "more_sources": [{ "name": "DHCS: ACWDL 26-14", "url": "https://www.dhcs.ca.gov/…" }]
}
```

- `id`: `YYYY-MM-` + a short slug; unique in the edition.
- `plan`: `HPSJ` | `Health Net` | `Medi-Cal (DHCS)` | `CalAIM`.
- `category`: `renewal reminder` | `benefit change` | `policy update` | `deadline` | `plan change`.
- `effective_date`: the day the change starts or is due (ISO), or `null` for a standing reminder. A `deadline`
  must have a date. Dated items today or later get an "Add to calendar" (.ics) button automatically.
- `counties`: any of `Stanislaus`, `San Joaquin`, `Merced`.
- Put the most important, soonest items first in the file; the screen shows dated items soonest first, then
  undated reminders in file order.

## Steps

1. `git checkout main && git pull origin main`, then `git checkout -b hark/coverage-YYYY-MM`.
2. Check every source above. Keep a scratch list of what changed, with the exact sentence and URL.
3. Copy last month's file to `shared/coverage-updates/YYYY-MM.json`. Set `edition`, `published_at` (today),
   `title`, `intro`. Re-check and re-date carried-forward items, give them this month's id prefix, drop
   expired ones, add new ones.
4. Register it in `shared/coverage-updates/index.ts` (one import, one array entry).
5. Run:
   - `pnpm install --frozen-lockfile` (first time only)
   - `pnpm run check`
   - `pnpm exec vitest run --config vitest.config.ts shared/coverageUpdates.test.ts client/src/components/CoverageUpdates.test.tsx client/src/lib/spanishCoverage.test.ts client/src/lib/routes.test.ts`
   - Then the full suite in chunks: `shared server`, `client/src/lib client/src/components`, `client/src/pages`.
   The edition test tells you exactly which item failed and why (no official URL, stale `checked_at`, too long,
   missing Spanish, grade too high). Fix the content; never loosen the validator to make content pass.
6. Commit (`Coverage updates: YYYY-MM edition`), push, open a PR titled
   `Coverage updates: <Month YYYY> edition`. In the PR body list each item (title, plan, effective date,
   source), the plan-by-county result, sources that had nothing new, and the line
   **"Spanish text needs a human check by a fluent reader."**
7. Merge to main (Matthew approved live updates; merge commit is fine).
8. Verify the deploy: Vercel builds production from main automatically (team "zipshift"). Read the commit status
   or check runs for the merge commit on GitHub until the Vercel status is `success`. Then confirm
   `https://zipshift-navigator.vercel.app/` and `https://zipshift-navigator.vercel.app/?screen=coverage-updates`
   both return HTTP 200 (e.g. `curl -s -o /dev/null -w "%{http_code}"`). If the deploy fails, read the Vercel
   status target URL / build log, fix on a new branch, and repeat. If something fails the same way more than
   twice, stop and report.
9. Write the month's result in the project notes (what was published, anything left out and why).

## What not to do

- No item without an official source you opened this month.
- No guesses about which months a county qualifies for an exemption, or exact future dates DHCS has not posted.
- No legal advice; point people to their county office, plan member services, or the number on their letter.
- No personal data; the content is static and the screen makes no network calls.

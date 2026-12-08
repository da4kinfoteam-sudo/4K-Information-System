# Staffing Hire Date Persistence Fix

## Scope

Local urgent fix on production baseline 1.10.6 / PR115 / `ad02797`.
No JSX, CSS, layout, label, control, authentication or paused Catch Up/locking changes.
No new columns, tables, saved-policy changes, inferred dates or business-data backfill.

The existing Staffing parent `actualObligationDate` represents Date Hired.
The field must not be removed from a mixed accomplishment payload or replaced by a
financial-stage summary. Expense-level obligation dates remain financial data.

## Changes

- `lib/programManagementPersistence.ts`: retain the parent hire date in the root
  business diff and in legacy no-expense hydration; keep ordinary financial
  summaries and nested expense dates on their existing identity-aware ledger paths.
- `202612080010_staffing_hire_date_persistence.sql`: replace only
  `dcf_check_field_change`, `dcf_apply_financial` and `dcf_check_retry_access`.
  Classify the Staffing parent date as physical, including receipt authorization,
  and prevent root-ledger obligation edits from overwriting it. Preserve existing
  function signatures, execution privileges, security settings and all other
  field classifications and permission checks.
- The existing Details form already derives Filled/Proposed from Date Hired;
  its unchanged atomic writer now receives both intended fields. No UI alteration
  or new status policy is necessary.

## Verification (2026-12-08)

- `npm run test:staffing-hire-date`: 12 checks passed using the real client
  adapter and committed SQL in a disposable modeled PGlite database. Covers
  install/reapply row/security preservation, exact three-function replacement,
  Proposed-to-Filled, corrections/removal, retries, financial identity/date/amount
  preservation, mixed-save rollback, no-child legacy records, root-ledger edits,
  Physical ACF, physical-only access/retry/revocation, Guest/OU denial and other
  Program Management field classifications.
- `npm run test:staffing-hire-date-ui`: 4 checks passed using the unchanged real
  Staffing Details component: one confirmed save/callback, reopen/reload, cancel,
  rollback/draft preservation and no external requests/runtime errors. Evidence:
  `%TEMP%/4kis-dcf-staffing-hire-date-ui-hT3EoT/results.json`.
- `node scripts/run-dcf-program-management-check.mjs`: 22 checks passed with the
  corrective migration installed. Covers all three Program Management families,
  repeated Financial ACF saves, Physical ACF, financial History/Restore/Undo,
  stale baselines, rollback, retries and access. Evidence:
  `%TEMP%/4kis-dcf-program-management-pXUTLN/results.json`.
- `npm run lint` and `npm run build`: passed. Existing large-chunk/dynamic import
  build warnings remain. Initial checks against incomplete shared dependencies
  failed for missing document-preview packages; using the available complete
  dependency installation resolved this without changing package versions or
  copying application source/auth overrides.

These checks are not a hosted catalog audit or a real-user production save.
For local SQL checks, set `PGLITE_RUNTIME` to an existing installation of
`@electric-sql/pglite` (tested with 0.3.7). Browser checks require the repository's
existing Playwright runtime and Edge configuration.

## Deployment Boundary

Not promoted or applied to any hosted database. Apply and verify the corrective
migration on the explicitly authorized target before deploying the frontend fix.
It executes function DDL only and performs no install-time record mutation.
Do not include the six migrations or UI/auth changes from the paused DCF goal.
When that goal resumes, rebase its overlapping SQL definitions on this fix;
do not overwrite these corrections with older function bodies.

Previously omitted hire dates cannot be reconstructed from Filled status alone.
Recover only through trustworthy evidence or permitted explicit user re-entry.

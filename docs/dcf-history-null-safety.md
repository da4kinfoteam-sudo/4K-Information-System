# DCF History Null-Safety And Supplemental Activity Funding

## Local Status (2026-12-01)

Prepared for fix 1.10.3 on `fix/dcf-history-null-and-supplemental-funding`, based
on Main 1.10.2 / PR111 / `2d57a0e00cc5e787c584870f66aae99e646ac2c8`.
Not committed, promoted or applied to production. No migration is required.
Preexisting Login/AuthContext overrides are unrelated and must remain excluded.

## Cause And Reader Contract

Production Activity 21534 has SQL NULL legacy history and an empty expense array.
The old legacy reader called `flatMap` on NULL during every History render,
including collapsed History. Empty funding totals were already safe.

`inspectLegacyDcfHistory` treats NULL/undefined as no legacy rows. It validates
arrays and known event fields, returns valid events in their original order and
reports malformed data through a History-only warning. Stored evidence is never
rewritten. Legacy indices, exact tuple deduplication and recorded actors remain.
The non-UI `legacyDcfHistory` wrapper accepts NULL but rejects malformed evidence
rather than silently hiding its warning. Activity/Subproject history types and
the shared component explicitly accept NULL.

The shared History render boundary contains unexpected render failures and
offers Retry History. Other detail sections and permitted editing stay mounted.
Canonical revisions, current authorization, pagination, restore and undo are
unchanged. Neither an absent legacy array nor a warning means canonical revisions
are missing. No client-generated Created event is persisted by this correction.

## Funding Validation And Creation Paths

- New whole-parent Savings/Realignment Activity/Training creation requires a
  finite positive amount on at least one active expense, using the existing
  cancellation and supplement-approval predicates. Existing row/reference and
  independent target-schedule validation still applies.
- Single/multi-day/repeating forms retain their drafts and show an inline
  warning on Expenses before dispatch. Each repeating payload and its fresh
  persistence attempt also validate the rule.
- Confirmed or uncertain repeating saves retain their original recovery order:
  reconcile by authorized UID read before applying any new-create requirement.
  Do not change an old request identity or retry an unknown insert as a new one.
- New spreadsheet imports validate before creating a row journal. Their existing
  parsed parent `isSavings`/`isRealignment` fields now survive the import transport
  allowlist; previously the parser accepted them but transport dropped them.
  Local-only imports apply the same rule. Old stored journals replay their exact
  original payload/receipt rather than being reclassified or blocked retroactively.
- Normal clones already clear whole-parent origin flags and remain independent
  regular Proposed records. Dedicated transfer/supplement RPCs are unchanged.
  Obsolete nonwriting Activity screens do not provide another create path.
- Ordinary unfunded creation and unrelated edits of existing zero-budget parents
  remain allowed. Existing permitted Proposed expense editing can add real funding.

These are application workflow validations, not new database constraints. No
global mutation-adapter guard was added, because that could break recovery of an
already dispatched request. Existing server permissions and approval rules remain.

## Verification

All checks used synthetic local data, mocked transports or memory-only SQL:

- `npm run test:dcf-null-history-ui`: 32 real-detail/shared-History checks with
  direct NULL/undefined/empty/valid/mixed/non-array props; Activity, Training and
  Subproject empty/funded states; canonical viewing; boundary recovery; actual
  Proposed expense and unrelated metadata saves; raw SQL NULL preservation;
  no external requests or unexpected errors. Evidence:
  `%TEMP%/4kis-dcf-null-history-ui-V0hVMI/results.json`.
- `npm run test:activity-funding-guard`: active/invalid funding, repeating no-write
  rejection, old uncertain recovery, clone behavior and import journal contract.
- Expanded `node scripts/run-activity-repeating-ui-check.mjs`: Activity/Training,
  Savings/Realignment and single/repeating rejection/recovery through real form
  controls, plus existing ordinary, partial/uncertain, approval and OU cases.
  Evidence: `%TEMP%/4kis-activity-repeating-ui-pVpe02`.
- History domain/UI checks pass, including all-five canonical views and bounded
  lazy pagination. `run-dcf-revision-e2e-check.mjs`: 13 browser-to-SQL checks,
  including financial restoration, lost-response recovery, refresh-safe Undo,
  acknowledgement, rollback and authorization changes. Evidence:
  `%TEMP%/4kis-dcf-e2e-VQwAJu`.
- Existing import 19 checks, supplement/domain, repeating/domain, budget UI and
  supplemental UI checks pass. Budget UI evidence:
  `%TEMP%/4kis-budget-schedule-ui-isZt1s`; supplemental UI:
  `%TEMP%/4kis-supplement-ui-x9dAHg`.
- Lint/build pass; build retains existing chunk-size and mixed-import advisories.
  Desktop/mobile screenshots were reviewed. No CSS redesign was introduced.

## Rollout And Limits

Local full app: `http://127.0.0.1:3047/`. This is not the disposable fixture.
Production still serves 1.10.2 until separately authorized promotion. Preserve
drafts before refreshing. After promotion, re-open Activity 21534 read-only to
confirm the deployed correction; do not repair its data to make it render.

No production mutation, backfill, test record, SQL change, actual-date/amount
rewrite, privilege change, broad fetch or polling was performed. Local SQL
fixtures are modeled/PGlite evidence, not hosted RLS or native concurrency
certification. No 4KISTest sync; preserve its auth/permission/Activity naming
differences when adapting separately.

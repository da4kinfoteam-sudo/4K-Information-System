# Program Management UACS Controls

## Local Fix

Implemented 2026-12-01; v1.10.2 promotion authorized after local review. Checkout:
`Worktrees/budget-item-transfer`, branch `fix/program-management-uacs-controls`,
baseline Main/prod v1.10.1/PR110 `e8edded7450b06b4d763889e9494deaa65670376`.
No migration or production business-data operation is required. Verified release
state is recorded in the authoritative Obsidian release notes.

## Cause And Contract

Other Expenses create/edit selected the first UACS code when Particular changed.
All three Program Management modules used native datalists with saved raw codes
as search text and separate description fields. Staffing also deferred writing
the selected expense Particular until its code-input handler ran.

All six create/detail forms now use `ProgramUacsFields` and the existing
`ReferenceCombobox`/Subproject UACS option helper. New codes remain blank, even
with one eligible option. Genuine Object Type/Particular changes clear dependent
selections and queries; choosing the same classification preserves them. Blank
Particular exposes all codes under Object Type and a listed selection infers it.
Particulars are sorted; UACS labels combine code and description. Explicit typed
queries search labels case-insensitively, but only listed choices commit values.

Opening/focusing shows all eligible choices, not just the displayed saved code.
The shared combobox protects its anchor from outside-interaction dismissal and
opens on click without clearing an actively edited search. Scope keys reset
dependent text; Staffing editor versions reset only on explicit add/edit/cancel,
not on ordinary typing or unrelated expense-list changes.

## Persistence Safety

- Options carry the full Object Type/Particular/code triple to distinguish
  overlapping codes during selection. Only existing raw persisted fields save.
- Office/Other parent records store only raw `uacsCode`; their classification
  retains the existing deterministic reference lookup. This fix does not invent
  a stored classification or resolve historical ambiguity with a migration.
- Staffing keeps its existing nested classification fields and expense IDs.
- New/reclassified references must match exactly. An unchanged saved triple may
  remain unavailable in current references; unrelated edits still save. An
  unchanged legacy Staffing code may retain its missing Particular as well.
- Confirmed-save adapters, revision capture, request receipts, policy checks,
  OU scope, approvals, financial actuals and target calculations are unchanged.
- No extra reference request, import change, database rewrite, test seed upload,
  or 4KISTest synchronization is introduced. One v1.10.2 patch entry accompanies
  this promotion; published release history remains unchanged.

## Verification

`npm run test:program-management-uacs-ui` mounts the six real components and
uses the actual persistence adapters/SQL functions against memory-only PGlite.
It checks blank defaults, same/changed scope, sorted/searchable choices, keyboard
selection, raw-code inserts, one confirmed write/callback, reload, rejected-save
drafts, cancellation, unavailable legacy references and financial preservation.
Desktop/mobile screenshots verify contained popovers. Fixture auth/policy and
modeled legacy DDL do not certify hosted RLS or live multi-user concurrency.
All external requests are blocked. No production records are used.

Also run the existing Program Management persistence/ACF/restore suite,
Subproject and Activity budget UI checks, `npm run lint`, `npm run build` and
`git diff --check`. Production build retains existing nonfatal chunk-size and
mixed static/dynamic Supabase import advisories.

Detailed evidence and deployment state are maintained in the authoritative
Obsidian audit `04-audits/2026-12-01 Program Management UACS Controls`.

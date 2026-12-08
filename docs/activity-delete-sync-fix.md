# Activity Delete Synchronization Fix

Local implementation on `fix/activity-delete-local-sync`, production baseline
1.10.6 / ad02797. No production deletion, migration, promotion, version assignment
or UI redesign. Staffing PR116 and the paused DCF goal are excluded.

## Correction

- All three App list routes pass a required `onActivitiesDeleted` callback.
- Single/bulk handlers call it only for database-confirmed deletions, including
  partial bulk success. Existing request identities, permissions and delete RPC
  are unchanged; there is no second write through a database-backed setter.
- App removes confirmed IDs functionally from its current full local list,
  preserving hidden and concurrently added rows. Matching financial rows,
  selected/direct-route entries and IPO-link caches are reconciled locally.
- IndexedDB removes matching Activity/financial records for the current user
  and invalidates affected scope metadata. Other users and unrelated scopes
  remain untouched. No schema or server-side history protection changes.

## Verification

`npm run test:activity-delete-sync` passes 10 checks using real route JSX,
App callback and Activities handlers extracted from the checked-out sources,
the real component/cache/SQL adapters, and disposable synthetic auth/policy/data.
This is not the entire App authentication/loading tree or a production save.
Evidence: `%TEMP%/4kis-dcf-activity-delete-sync-QAlC8w/results.json`.

Checks cover all three routes, eligible legacy Completed Realignment records,
one submission, retained hidden/concurrent rows, failure/retry, partial bulk
success, single-delete handler, cache ownership, financial ownership, and both
client and database frozen-history/Guest safeguards. Historical no-snapshot
fixtures bypass only automatic snapshot creation during insertion; DELETE
guards remain enabled. New Completed records with frozen budgets stay blocked.

Lint/build pass. There are no stylesheet or UI markup changes except invisible
callback props. Early harness failures involved AlertDialog selection, date-only
serialization, newly frozen test records and a missing harness import; they were
corrected in the tests, not by weakening product permissions or database guards.

The existing `test:dcf-delete-conflict` native PostgreSQL suite also passes all
9 checks (all five DCF families, archival/receipt identity, stale/concurrent
financial conflicts and permission denial). Evidence:
`%TEMP%/4kis-dcf-native-TmL0Op`; its temporary server stopped. The first attempt
could not start because its default runtime lacked pg; rerunning with the existing
`NATIVE_PG_DRIVER_RUNTIME=%TEMP%/4kis-catchup-native-runtime` resolved the setup.

The specific production Activity still requires an exact URL/ID and dependency
review before any separately authorized production-record action. Fixing the
missing callback does not authorize bypassing a genuine history constraint.

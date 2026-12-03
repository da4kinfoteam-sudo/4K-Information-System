# Resources Rollout Gate

## Awards Source Timeout Correction (Locally Verified, 2026-12-01)

Production baseline is1.10.3/Main `a421107`. The pending corrective migration
`202612010001_awards_source_capture_performance.sql` changes only the Awards
source query and the three capture/revalidation RPC timeout configurations.
It does not rewrite business data, captures, controller values or winners.
The Resources endpoint also needs the explicit timeout/capacity mappings and
sanitized Awards diagnostics; the frontend retry correction is a separate
deployment. None has been applied or deployed by local implementation.

Final national/native API9 passes at `%TEMP%/4kis-dcf-native-J61O9F/awards-performance.json`:
1962 records, exact value/hash parity, source24.822s to10.187s, actual PostgREST
capture13.000s and refresh14.794s. Final API-only5 at
`%TEMP%/4kis-dcf-native-m87CaU/awards-performance.json` proves thirty-second
cancellation with no partial capture and hot schema-cache cutover without a
restart. Existing8s limits outside Awards are unchanged. Source, calculation,
versioning, gateway, MVCC/concurrency, UI/export/recovery, protocol/client,
release identity, bundle, Deno, lint and build checks pass. These are local
disposable fixtures, not hosted post-deployment certification.

Do not promote until the native performance/API receipt and stable-source
regressions are reviewed. The five-second source-read target remains unmet
in the current synthetic1962-parent fixture; a longer timeout is not proof of
that target. On2026-12-01 the user accepted preparing for review with the
measured10.7s timing disclosed, not production deployment. Retain this limitation
in the promotion review. Never change global role timeouts/work_mem, narrow a valid national
cohort, truncate evidence or substitute a previous scope's result.

Runtime validation uses native PostgreSQL17.7 and actual PostgREST14.5 on
random loopback ports with disposable credentials/data only. Run
`npm run test:awards-performance`; provide `POSTGREST_TEST_BINARY` when its
binary is not at `%TEMP%/4kis-postgrest-14.5-runtime/postgrest.exe`. On Windows
the runtime must include compatible libpq DLLs. This is test tooling, not a
production dependency. The ordinary eight-second role timeout must remain
effective outside the three Awards RPCs; capture, refresh and finalization
must demonstrate their finite thirty-second allowance through PostgREST.
The migration also sends `NOTIFY pgrst,'reload schema'` at commit so the running
API refreshes its cached function settings. See the official
[schema-cache reload guidance](https://docs.postgrest.org/en/stable/references/schema_cache.html).
Verify the reload on the target; installation SQL success alone is not an API
runtime receipt. The local API check removes/reapplies the exact runtime tail
against one running PostgREST instance to test this cutover without a restart.

After separate production authorization: apply/verify the corrective SQL,
preserving signatures, owners, grants and business fingerprints; verify
PostgREST's effective RPC timeout settings without running production test
transfers/finalizations; deploy the compatible Resources endpoint and then
the frontend. Record SQL, endpoint and Vercel identities separately. Verify
normal provisional loading for an authorized real scope without creating
test winners or changing inputs. Preserve every existing finalized version
and receipt on rollback. Do not undo security closures or delete evidence.

## Awards Calculation And Versioning (Local, Not Promoted, 2026-11-26)

The pending Resources endpoint now also hosts protected Awards operations and imports a deterministic generated calculator. The local six-tab controller, immutable result/history/restore workflow, compact header-filter tables and selected-version Excel export are connected. Financial lineage, explicit original-allocation replacement pools and retained-version paging are implemented locally. Complete the final unchanged-source verification receipt before calling the work locally verified; this is not deployment authorization.

The November27 presentation refinement supersedes the earlier continuation-sheet layout. Each logical table now stays complete on one worksheet, following the supplied Awards workbook's merged headings and fitted widths. It retains official metadata, logo, extraction date, typed financial values, all ranking fields and supporting evidence. Printing may paginate without creating continuation worksheets. Export filtering never changes official results or drops hidden table rows. Browser checks compare every ranking field against the selected stored snapshot.

The new additive `202611250002_awards_versioned_results.sql` and `202611250003_awards_source_capture.sql` require the existing Resources and DCF/revision/financial schemas. They must be separately authorized, applied and verified before deploying the dependent endpoint/frontend. They do not seed policy/result versions, execute transfers or rewrite existing business/actual/manual/Repository records. Initial annual cutoff activation and finalization remain explicit administrator actions. Preserve old finalized versions on rollback; never delete audit evidence or backfill results to imitate history.

The source migration explicitly requires the existing `202611030002_dcf_revision_mutations.sql` financial-lineage table. Current local fixtures install that real prerequisite rather than fabricating a substitute schema. Legacy-to-central storage conversion uses its durable historical/live identity mapping; equal dates/amounts are never deduplication keys.

New unapplied `202611260001_awards_controller_privacy.sql` is a separate access-only cutover: enable RLS and revoke obsolete browser table/sequence access for legacy Awards settings/manual scores. It contains no data DML. Apply it only after verifying the protected endpoint and compatible frontend, with refresh communication for cached old clients. Do not redeploy an old direct-write frontend or reopen browser grants as a casual rollback; retain the protected service path and all saved values/history. Separate production authorization remains required. Local preservation tests prove values unchanged and protected saves/reads still work after closure; they do not constitute production grant verification.

Run `npm run build:awards-calculator` after changing shared math, then `npm run test:awards-calculator-bundle`. The generated module must match its source hash before endpoint deployment. Run the expanded Resources suite plus Deno entry-point verification. Local calculation, HTTP/client/SQL and native race fixtures never read a production DB URL or deploy seed records. They do not certify hosted size/CPU limits. Finalized reads/exports must use the selected stored result, while repeated finalization recovers its original request receipt even after a changed active head.

## Upload Recovery (Local Only, 2026-11-25)

This pending change also requires `202611250001_repository_storage_workflow.sql`, the modified Resources endpoint and dependent frontend. With separate authorization, apply/verify Nov23 then Nov25 migrations, confirm protected grants and unchanged business records, deploy the endpoint, then promote the frontend. No local fixture records are deployable inputs. Existing published release identity remains v1.9.0/PR105 until an authorized promotion records real metadata.

New writes now use the existing configured IPO master parent, then Documentary Repository/year/subject/optional assignment OU. The older separate-root instructions below describe the deployed baseline, not the new intended placement. Before enabling hosted uploads, verify that exact configured parent and descendants have compatible private effective ACLs. If shared or inaccessible, stop for administrator review; do not change ACLs, broaden scopes, create an alternate master or move originals implicitly. Limited-access configuration or physical migration requires separate authorization. Legacy registered originals retain their validated old-root read path and immutable IDs. New year/name/single-document columns are nullable; there is no automatic backfill or business-data DML on migration application.

Preflight both direct document and folder uploads, ordinary/required reporting years, duplicate subjects, pause/retry/lost replies, direct refresh and legacy multi-file/original reads. Confirm pending folder-name synchronization remains recoverable after a metadata save succeeds. Rollback must retain all schema additions, files, mappings, request receipts and history; an old endpoint cannot create the new hierarchy safely, so disable new upload writes while restoring a compatible endpoint/frontend. Local SQL/native/simulated Drive checks do not certify live OAuth/ACL or hosted limits.

## Repository Refinement (Local Only, 2026-11-23)

Base v1.9.0/PR105, four Resources migrations and endpoint were deployed2026-11-20 with separate authorization. The original release checklist below is retained as preparation history. Current refinement adds only `202611230001_repository_table_reads.sql`: a protected read helper plus the existing entries-read delegation. It contains no business-data DML, new tables, seed, backfill or permission configuration changes. Browser execution remains denied; existing resource_read grants/signature and non-entry branches are preserved. Apply/verify this new migration before deploying the dependent header filters, only after explicit authorization. No Edge redeployment or Drive operation is required. Keep Manual scoring and existing private originals/receipts unchanged. Local tests use disposable SQL/simulated Drive and cannot certify hosted user workflows.

Prepared locally for the combined1.9.0 Documentary Repository and Submit Ticket release. This document is not authorization to apply SQL, deploy an Edge Function, activate scoring or promote the frontend. No production test records or file uploads are permitted by this checklist.

## Local Preparation

- Preserve the unrelated Login/AuthContext overrides and existing published catalog history. The single1.9.0 feature entry has no PR/release date until the authorized promotion workflow supplies verified values.
- Run `npm run test:resources-suite`, `npm run lint`, `npm run build` and `npx --yes deno check supabase/functions/resources/index.ts`. The suite is sequential and records source hashes before/after, logs and results under TEMP.
- The native race test uses a generated TEMP cluster, random loopback port, explicit fixture credentials and mandatory shutdown. It never reads a database environment URL. Native runtime and `pg` are test-only dependencies outside the checkout, not production dependencies. Existing helper defaults remain compatible; Resources can use `NATIVE_PG_DRIVER_RUNTIME` for its separate runtime.
- Native fixture setup on Windows: install `pg@8.16.3` and `@embedded-postgres/windows-x64@17.7.0-beta.16` into a disposable test runtime with npm. The Resources runner defaults to `%TEMP%/4kis-resources-native-driver`. Do not install into or prune another project's runtime. A partially retained binary cache without its DLLs/share files is not a runnable server.
- Review the four additive migrations in order: `202611200001_resources_foundation`, `202611200002_resources_workflows`, `202611200003_resources_reads`, `202611200004_resources_storage`. They introduce new Resources tables/functions/indexes/strict grants and seed only missing rows for the two module keys. They do not rewrite existing business rows, deadlines, manual scores or Drive originals.

## Disposable Hosted Preflight

Use a separately authorized disposable Supabase project and private test Drive account/tree. A production connection is not an acceptable implicit substitute. Local PGlite/native PostgreSQL and simulated Drive do not certify hosted limits, OAuth scope/account compatibility or real inherited ACLs.

1. Record the disposable project/account identity without logging keys, credentials or tokens. Verify the baseline users/role configuration schema matches the expected quoted fields. Inventory existing data and grants before applying only the four new migrations.
2. Verify browser roles cannot directly read/write new protected tables or execute service-only helpers. Verify actual credential exchange, expiry, permission revocation, same-OU/cross-OU draft versus submitted reads, direct-ID spoofing and cached retries.
3. Configure exact HTTPS origins using `RESOURCE_ALLOWED_ORIGINS` (no wildcard), server-only Supabase service credentials and the established Drive connection. The new `resources` Edge Function intentionally disables gateway JWT checking because Main uses a separate server-verified credential/session bridge; this does not authorize anonymous data access. An anon key or supplied user ID is not identity proof.
4. Use the isolated private My Drive root identified by immutable appProperties, outside the existing master tree. Verify owner-only ACLs on every ancestor and file. Shared drives, public/domain/group and additional-user grants must fail closed. Do not change old IPO/GAD/DCF ACLs to make the test pass.
5. Verify a10MiB original through sequential1MiB resumable chunks, supported file formats,10-file submission manifest, lease contention, interrupted chunks, uncertain final response and safe reconciliation. Confirm type/SHA/fingerprint/size checks and bounded actual streamed bytes. Cleanup must never delete a Ready original or a previous submitted version.
6. Preview/download every supported format through protected access. Confirm static Office output, no external viewer/macro/formula/script execution, nonblank PDF canvas, bounded parsing/rendering and exact original download bytes. Scan/restrict test documents appropriately; directory/signature validation is not antivirus or signature verification.
7. Verify explicit Submit/server receipt, Philippine end-of-day boundary, on-behalf reason, return/correction/withdrawal/waivers and lifecycle. Confirm one OU credit per requirement,100/50/0 and future/N=0 cases; no draft upload credit.
8. Verify native concurrency scenarios on the hosted engine as well: duplicate UUID, stale ticket edits, submit/finalize order, finalization-first late submission, return/re-submit, upload lease contention and permission revocation during request/row lock waits. Failed authorization must roll back the new mutation and request receipt, not expose a cached result.

## Authorized Production Sequence

Only after explicit authorization, use the promote skill and verified target identities. Do not push a partial module release.

1. Review the exact PR/file scope, additive SQL and backup/recovery plan. Exclude local auth overrides and4KISTest-specific differences. Fill actual promotion PR and approved release date for the single1.9.0 entry; never guess a PR number or commit.
2. Apply/verify only the required migrations through the approved migration process, preserving business rows and prior role rows. Record exact applied versions and resulting protected grants. Do not run transfers, backfills, historical imports or automated submissions.
3. Deploy the protected endpoint/configuration and verify private account/origin/identity access before the dependent frontend. A frontend deployed before the new endpoint can make Awards reportorial verification unavailable; do not silently fall back to Manual.
4. Promote both Resources modules plus their scoped integrations as one release. Verify exact served build/alias, no-store manifest, permissions, direct routes and safe failure states. Ordinary production testing must use real authorized workflows, not invented test submissions/tickets.
5. Keep existing periods Manual. Activate Repository scoring only for explicitly selected authorized year/quarter through the reasoned control. Finalization freezes reportorial evidence only; it does not freeze other financial/physical history. Leave existing manual integer counts and national-attendance settings unchanged.
6. Record promotion/migration/environment/verification evidence in Obsidian and the sync ledger. No4KISTest adaptation is included without separate authorization.

## Recovery

Prefer a frontend/endpoint rollback or disable the affected new workflow while retaining new private originals, audit records, requests and snapshots. Do not reset the database, drop populated new tables, delete files or rewrite manual scores as compensation. A frontend rollback to a Manual-only Awards build changes which reportorial source it can display; communicate that limitation and preserve the configured source/evidence rather than automatically rewriting historical periods. Any reopen/source change remains a new authorized reasoned action.

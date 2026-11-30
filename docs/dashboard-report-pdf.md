# Consolidated Dashboard Report And Private PDF Conversion

Status: PowerPoint exports use overview-only content and the official UI logo. See the release catalog for the version. Private PDF remains undeployed/unconfigured.

## Report Contract

Physical, Financial, GAD, IPO LOD and FPI invoke one Download Report dialog. The applied typed funding/OU selections are captured on confirmation, with explicit Physical reporting month and LOD/PIMME assessment years. LOD starts with visible report-only funding controls rather than hidden last-used filters. All required authorized source reads must succeed; a missing database connection never substitutes sample records.

`consolidatedReportLoader.ts` obtains bounded funding/OU/source cohorts, their parent-ID-scoped ledgers and authorized independent assessment data. `dashboardReportSources.ts` preserves App's central-over-embedded actual precedence. The five dashboard models are extracted from their original calculations and shared by both UI and exporter. Physical/Financial actual-year differences remain unchanged. Multi-FY GAD uses separate annual blocks, never a fabricated combined membership total.

LOD and GAD are separately permission-scoped. LOD assessments do not inherit funding constraints. FPI market income retains the current partner/agreement scope, with a visible qualification; it is not falsely labeled as independently Fund Source/Tier/Type-classified income. Current membership is not a historical snapshot. Unsupported collaboration narratives are omitted, as approved.

The report is an overview of cards and charts, not a detailed table export. Per-OU/per-IPO monitoring, membership, inclusion, commodity, market and SCAD tables are omitted, including table repeats beside charts. GAD attribution uses the existing dashboard aggregate summary cards; missing PIMME stays unavailable rather than zero. Redundant highlights/takeaways and repeated financial-value charts are removed. A normal single-Fund-Year report has 17 slides; additional distinct GAD annual cohorts remain separate rather than silently combined.

The PPTX renderer rebuilds the reference using native editable text/cards/charts, without business screenshots. Every header, cover and closing uses the unchanged official UI `/assets/4klogo.png`, not the unused white reference crop. Only the unlettered header motif comes from `public/report-template`. Overview charts never append detailed category-key tables; long plotted labels use ellipses while full labels and exact values remain in editable chart workbooks. It uses the existing pinned lazy-loaded PptxGenJS version. Financial display stays two-decimal with full-precision source values. Generic renderer table compatibility remains separately tested, but cannot be used in overview-mode reports.

## Private Endpoint

The browser posts to the existing Supabase project's `/functions/v1/dashboard-report-pdf` using the existing anon headers and custom-account proof. An authenticated availability request contains no report bytes. Conversion uploads one generated PPTX as multipart `file` and proof as `auth`; credentials are never put in a URL, returned in errors, written to logs, or forwarded to the converter.

The Edge Function uses the existing service-only `dcf_authenticate` RPC and current Dashboards role/override precedence, with checks both before conversion and before releasing the PDF. Explicit inactive accounts are denied. Legacy users without an active flag remain compatible, as with the existing account bridge. No new tables, functions, roles, grants or migrations are required.

Only configure these server-side Edge Function secrets after separate deployment authorization:

| Secret | Meaning |
| --- | --- |
| `REPORT_PDF_ALLOWED_ORIGINS` | Comma-separated exact application HTTPS origins; explicit localhost HTTP origins only for isolated development. No wildcard. |
| `REPORT_PDF_CONVERTER_URL` | Approved private HTTPS origin, without credentials, path, query or fragment. The endpoint appends `/forms/libreoffice/convert`. |
| `REPORT_PDF_CONVERTER_TOKEN` | Bearer credential for the approved private TLS gateway. Never prefix it with VITE or include it in frontend configuration. |

Standard `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` remain server-only. This is not a reason to copy the service key into a local app build. Keep the function's normal platform JWT verification; the anon key alone is not account authorization.

The configured gateway must enforce the Bearer token and proxy the single conversion route to a private Gotenberg/LibreOffice instance. Bare Gotenberg is not assumed to implement this token scheme automatically. Do not use a public conversion website or a browser-supplied converter URL. Redirects, remote `downloadFrom` sources and arbitrary conversion options are not accepted.

## Security And Operational Limits

- Requests are streamed and bounded: 20 MiB PPTX, 21 MiB multipart body, 32 MiB PDF, 96 MiB total expanded package, 4,096 entries, 128 chart workbooks, 4 MiB XML entry and 16 MiB other entry.
- ZIP directory names/local records, expanded sizes, OOXML relationships, embedded XLSX, images and XML are checked. Macros, OLE/ActiveX, external relationships, DTD/entity declarations, active content and nested arbitrary archives are rejected. This is a format guard, not a guarantee that every Office parser is vulnerability-free.
- Time bounds: 80-second Edge request, 45-second converter operation; browser conversion timeout 90 seconds. Error/cancellation cannot release an incomplete PDF. Responses are private/no-store.
- Run the converter with restricted CPU/memory/concurrency, a read-only container filesystem except bounded temporary storage, an unprivileged user, disabled outbound network/file-fetch capabilities and no business storage mounts. Configure gateway rate limits and global queue/concurrency controls. Do not rely on a single Edge instance for global throttling.
- Require ephemeral conversion and deletion of temporary uploads/outputs. Disable request-body/credential logging, public object storage, document retention and public caching. Check the chosen provider's actual retention behavior before approval.
- Install appropriately licensed Georgia, Arial and Arial Narrow fonts, or separately approve and visually revalidate substitutions. Fonts are named in the file, not embedded or redistributed by this change.

## Deployment Gates

Local work does not configure or provision a hosted converter. Before promotion, separately authorize endpoint deployment and verify private connectivity, TLS/Bearer enforcement, origins, identity/role changes, installed fonts, retention, time/size bounds and actual hosted conversion of a synthetic report. An unset configuration leaves PDF visibly unavailable while editable PPTX remains usable. An availability response confirms configuration/account access, not hosted service health or font fidelity.

Local verification distinguishes three kinds of evidence:

1. Model/loader/UI checks use synthetic data and mocked read-only identity/data sources, with the actual client and private conversion handler exercised end-to-end. The mocked converter's small PDF proves protocol/error/authorization behavior, not layout fidelity.
2. Native PowerPoint opens the exact generated PPTX, exercises text/table/chart edits in memory, restores them, exports every slide and saves a real PDF copy without changing the source file. Poppler renders every PDF page for visual comparison and verifies page parity. This proves local PowerPoint rendering, not hosted LibreOffice equivalence.
3. Hosted converter/auth/font certification remains a pre-promotion gate, explicitly deferred by the user. Do not describe the local tests as production certification.

Useful commands:

```powershell
npm run test:consolidated-report
npx --yes deno test --node-modules-dir=none --no-lock --allow-read supabase/functions/_shared/dashboardReportPdf.test.ts
npx --yes deno check --node-modules-dir=none --no-lock supabase/functions/dashboard-report-pdf/index.ts
& ./scripts/render-consolidated-report-powerpoint-check.ps1 -PresentationPath <synthetic-pptx> -VerifyEdits -ExportPdf
& ./scripts/render-consolidated-report-pdf-check.ps1 -ReceiptPath <native-receipt.json>
```

Keep test artifacts in private temporary directories. Local fixtures are not production assets or seed data. No production test records or file uploads are needed for this verification.

References: [PptxGenJS charts](https://gitbrent.github.io/PptxGenJS/docs/api-charts/), [Gotenberg office conversion](https://gotenberg.dev/docs/libreoffice/convert).

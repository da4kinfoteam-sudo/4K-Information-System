import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

const output = await mkdtemp(path.join(tmpdir(), '4kis-reporting-year-native-matrix-'));
const files = ['lib/reportingYearReportModel.ts', 'lib/reportingYearPresentation.ts', 'lib/reportTemplatePowerPoint.ts', 'lib/bpFormsBudget.ts', 'components/reports/BPFormsReport.tsx', 'lib/dashboardReportContext.ts', 'lib/consolidatedReportLoader.ts', 'lib/scopedDataFetch.ts', 'lib/financialAggregation.ts', 'lib/consolidatedReportTypes.ts', 'components/ui/DashboardReportDialog.tsx', 'scripts/render-consolidated-report-powerpoint-check.ps1', 'scripts/prepare-reporting-year-template.ps1', 'public/assets/report-template-4kis-v1.pptx'];
const hash = async () => Object.fromEntries(await Promise.all(files.map(async file => [file, createHash('sha256').update(await readFile(file)).digest('hex')])));
const before = await hash(), results = [];
const run = (executable, args) => execFileSync(executable, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 180_000, windowsHide: true });
const modelLog = run(process.execPath, ['scripts/run-reporting-year-presentation-check.mjs']);
await writeFile(path.join(output, 'models.log'), modelLog);
const modelDirectory = modelLog.match(/artifacts=(.+)/)?.[1]?.trim(); assert(modelDirectory);
try {
    for (const name of ['national', 'singleOu', 'sparse', 'actualOnly', 'configured', 'undated', 'fullPeso']) {
        console.log(`RUN native ${name}`);
        const model = path.join(modelDirectory, `${name}.json`);
        const generateLog = run(process.execPath, ['scripts/render-reporting-year-presentation.mjs', model]);
        const generated = JSON.parse(generateLog.trim().split('\n').findLast(line => line.startsWith('{')));
        const compareLog = run(process.execPath, ['scripts/check-reporting-year-artifact.mjs', model, generated.file]);
        const comparison = JSON.parse(compareLog.trim().split('\n').findLast(line => line.startsWith('{')));
        const nativeLog = run('pwsh.exe', ['-NoProfile', '-File', 'scripts/render-consolidated-report-powerpoint-check.ps1', '-PresentationPath', generated.file, '-VerifyEdits']);
        const native = JSON.parse(nativeLog);
        assert.deepEqual(native.TextOverflows, [], `${name} must not overflow native text/table geometry`);
        assert(Object.values(native.NativeEditChecks).every(value => value === true || value === null), `${name} native editing`);
        assert.equal(native.Slides, generated.slides);
        results.push({ name, generated, comparison, native });
        await writeFile(path.join(output, `${name}.json`), JSON.stringify(results.at(-1), null, 2));
        console.log(`PASS native ${name}: ${native.Slides} slides, ${comparison.fields} fields, ${comparison.cells} cells, ${comparison.charts} charts, ${comparison.dataPoints} data points`);
    }
} finally {
    const after = await hash(), stable = JSON.stringify(before) === JSON.stringify(after);
    await writeFile(path.join(output, 'receipt.json'), JSON.stringify({ source: before, stable, results, models: modelDirectory }, null, 2));
    assert(stable, 'Sources changed during native verification');
    console.log(`Native matrix receipt: ${path.join(output, 'receipt.json')}`);
}
assert.equal(results.length, 7);

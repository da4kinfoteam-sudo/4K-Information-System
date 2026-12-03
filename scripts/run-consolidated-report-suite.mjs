import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const output = await mkdtemp(path.join(tmpdir(), '4kis-consolidated-final-'));
const npm = process.env.npm_execpath || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const commands = [
    ['model', ['scripts/run-reporting-year-model-check.mjs']],
    ['program-management-bp', ['scripts/run-report-program-management-check.mjs']],
    ['slide-refinements', ['scripts/run-report-slide-refinement-check.mjs']],
    ['presentation', ['scripts/run-reporting-year-presentation-check.mjs']],
    ['loader', ['scripts/run-consolidated-report-loader-check.mjs']],
    ['physical-parity', ['scripts/run-physical-dashboard-model-check.mjs']],
    ['financial-fpi-parity', ['scripts/run-financial-fpi-model-parity-check.mjs']],
    ['lod-gad-parity', ['scripts/run-lod-gad-extraction-check.mjs']],
    ['native-pptx', ['scripts/run-report-template-package-check.mjs']],
    ['consolidated-ui', ['scripts/run-consolidated-report-ui-check.mjs']],
    ['dashboard-scope', ['scripts/run-dashboard-scope-check.mjs']],
    ['dashboard-scope-ui', ['scripts/run-dashboard-scope-ui-check.mjs']],
    ['report-scope', ['scripts/run-report-scope-check.mjs']],
    ['financial-breakdown', ['scripts/run-financial-breakdown-hierarchy-check.mjs']],
    ['independent-targets', ['scripts/run-independent-budget-target-check.mjs']],
    ['signed-actuals', ['--experimental-strip-types', 'scripts/run-signed-obligation-check.mjs']],
    ['gad-resilience-ui', ['scripts/run-gad-dashboard-resilience-ui-check.mjs']],
    ['lod-ui', ['scripts/run-lod-dashboard-ui-check.mjs']],
    ['private-pdf', [npm, 'exec', '--yes', '--', 'deno', 'test', '--node-modules-dir=none', '--no-lock', '--allow-read', 'supabase/functions/_shared/dashboardReportPdf.test.ts']],
    ['private-pdf-types', [npm, 'exec', '--yes', '--', 'deno', 'check', '--node-modules-dir=none', '--no-lock', 'supabase/functions/dashboard-report-pdf/index.ts']],
    ['lint', [npm, 'run', 'lint']],
    ['build', [npm, 'run', 'build']],
];
async function receipt() {
    const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(file => /\.(?:tsx?|mjs|json|css|html|ps1|jpe?g|png|pptx)$/.test(file)))].sort();
    const result = {};
    for (const file of files) {
        try { result[file] = createHash('sha256').update(await readFile(file)).digest('hex'); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return result;
}
const before = await receipt(), results = [];
for (const [name, args] of commands) {
    console.log(`RUN ${name}`);
    const started = new Date().toISOString();
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 300_000, windowsHide: true });
    const log = (result.stdout || '') + (result.stderr || '');
    await writeFile(path.join(output, `${name}.log`), log);
    results.push({ name, args, started, finished: new Date().toISOString(), exit: result.status, error: result.error?.message });
    console.log(`${result.status === 0 ? 'PASS' : 'FAIL'} ${name}`);
    if (result.status !== 0) { console.log(log.slice(-8000)); break; }
}
const after = await receipt(), stable = JSON.stringify(before) === JSON.stringify(after);
const result = { branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(), baseline: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), stable, source: before, results, output };
await writeFile(path.join(output, 'results.json'), JSON.stringify(result, null, 2));
console.log(`${results.filter(row => row.exit === 0).length}/${commands.length} passed; stable=${stable}; receipt=${path.join(output, 'results.json')}`);
if (!stable || results.length !== commands.length || results.some(row => row.exit !== 0)) process.exitCode = 1;

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const baselineCommit = '3a64bea45862bf0587896c053c03fc459dddcd14';
const dashboardPath = 'components/dashboards/PhysicalDashboard.tsx';
const baseline = execFileSync('git', ['show', `${baselineCommit}:${dashboardPath}`], { cwd: root, encoding: 'utf8' }).replace(/\r\n/g, '\n');
const current = readFileSync(new URL(`../${dashboardPath}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const modelSource = readFileSync(new URL('../lib/physicalDashboardModel.ts', import.meta.url), 'utf8');
const slice = (source, start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert(from >= 0 && to > from, `Missing source boundary: ${start}`);
    return source.slice(from, to);
};

// Execute the committed pre-extraction memo, rather than a second hand-written formula.
const legacyHelpers = slice(baseline, 'const monthNames =', 'const sanitizeSheetName =');
const legacyMemo = slice(baseline, '    const analytics = useMemo(() => {\n', '    const activeScope =');
const legacyBody = legacyMemo.slice(legacyMemo.indexOf('\n') + 1, legacyMemo.lastIndexOf('    }, ['))
    .replace(/^\s*icon: <\w+ \/>,\n/gm, '\n');
const locationSource = execFileSync('git', ['show', `${baselineCommit}:components/LocationPicker.tsx`], { cwd: root, encoding: 'utf8' });
const legacyLocation = slice(locationSource, 'export const parseLocation =', 'const LocationPicker:').replace('export const', 'const');
const legacyCode = ts.transpileModule(`${legacyLocation}\n${legacyHelpers}
return ({data, selectedYear, selectedYears, selectedOu = 'All', selectedOus, asOfMonth}) => {
    const regionToOuMap = {};
    Object.entries(ouToRegionMap).forEach(([ou, region]) => { regionToOuMap[region] = ou; });
    ${legacyBody}
};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

const expectedUi = baseline.slice(baseline.indexOf('    const activeScope ='))
    .replace(slice(baseline, '    const hasPhysicalExportData = useMemo(', '    const getDetailRows ='), '')
    .replace(slice(baseline, '    const handleExportPowerPoint = async () => {', '    const chartMax ='), '')
    .replace('onClick={handleExportPowerPoint}', 'onClick={() => onDownloadReport?.({ physical: { viewMode, asOfMonth } })}')
    .replace('className="btn btn-primary btn-responsive physical-dashboard-ppt-button"', 'className="btn btn-primary btn-responsive physical-dashboard-ppt-button"\n                        aria-label="Download Report" title="Download Report"')
    .replace('disabled={isPowerPointExporting || !hasPhysicalExportData}', 'disabled={!onDownloadReport}')
    .replace("{isPowerPointExporting ? 'Generating...' : 'Generate PowerPoint'}", 'Download Report')
    .replace(slice(baseline, '                    {powerPointExportMessage && (', '                    <label>'), '');
assert.equal(current.slice(current.indexOf('    const activeScope =')), expectedUi,
    'All post-analytics UI and Excel handlers remain unchanged except approved PPT removal/report wiring');
assert(current.includes('onDownloadReport?: (settings?: DashboardReportSettings) => void;'));
assert(current.includes("import type { DashboardReportSettings } from '../../lib/consolidatedReportTypes';"));
assert(!/PptxGenJS|JSZip|handleExportPowerPoint|isPowerPointExporting|powerPointExportMessage|hasPhysicalExportData|sanitizeFileSegment|toDataUri/.test(current),
    'No superseded inline PowerPoint implementation or physical-only empty-data gate');
for (const [id, icon] of [['ipos', 'Users'], ['subprojects', 'Briefcase'], ['iposWithSubprojects', 'Building2'], ['trainings', 'BookOpen'], ['iposTrained', 'GraduationCap'], ['ads', 'Landmark']]) {
    assert(current.includes(`${id}: <${icon} />`), `Preserved ${id} icon`);
}
assert(current.includes('{metricIcons[metric.id]}'));
assert(current.includes('useMemo(() => buildPhysicalDashboardModel({'));
const ast = ts.createSourceFile('physicalDashboardModel.ts', modelSource, ts.ScriptTarget.Latest, true);
const inspect = node => {
    assert(!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node), 'Pure model has no JSX');
    if (ts.isImportDeclaration(node)) {
        assert(!/components|react|lucide/.test(node.moduleSpecifier.text), 'Pure model never imports a UI module');
    }
    ts.forEachChild(node, inspect);
};
inspect(ast);
assert(!/\b(fetch|window|document|FileReader)\b/.test(modelSource), 'No browser or network operations');

const freeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        Object.values(value).forEach(freeze);
    }
    return value;
};
const now = new Date(2026, 5, 15, 12);
const stamp = { updated_at: '2026-06-02T12:00:00Z' };
const subproject = (id, patch = {}) => ({
    ...stamp, id, name: `Project ${id}`, operatingUnit: 'RPMO 1', indigenousPeopleOrganization: 'IPO A',
    estimatedCompletionDate: '2026-06-01', status: 'Ongoing', fundingYear: 2026, ...patch,
});
const training = (id, patch = {}) => ({
    ...stamp, id, name: `Training ${id}`, operatingUnit: 'RPMO 1', type: 'Training', component: 'Capacity Building',
    date: '2026-01-05', endDate: '2026-06-01', participatingIpos: ['IPO A'], status: 'Ongoing', fundingYear: 2026, ...patch,
});
const emptyData = () => ({ subprojects: [], trainings: [], otherActivities: [], officeReqs: [], staffingReqs: [], ipos: [] });
const data = freeze({
    ipos: [
        { id: 1, name: 'IPO A', region: 'Region I', location: 'Town A, Province A', ancestralDomainNo: 'AD-1' },
        { id: 2, name: 'IPO B', region: 'Region II', location: 'Brgy. A, Sitio B, Town B, Province B', ancestralDomainNo: 'AD-1' },
        { id: 3, name: 'IPO C', region: 'Unknown', location: 'Online', ancestralDomainNo: 'AD-2' },
        { id: 4, name: 'IPO D', region: 'Unknown', location: 'Single location' },
        { id: 5, name: 'IPO E', region: 'Unknown', location: 'Town, ' },
    ],
    subprojects: [
        subproject(1, { status: 'Completed', actualCompletionDate: '2026-06-10', physical_accomplishment_submitted_at: '2026-06-12T03:00:00Z' }),
        subproject(2, { status: 'Completed', actualCompletionDate: '2027-01-01', estimatedCompletionDate: '2025-12-15' }),
        subproject(3, { status: 'Cancelled', actualCompletionDate: '2026-06-10' }),
        subproject(4, { isSavings: true, status: 'Completed', actualCompletionDate: '2026-05-01' }),
        subproject(5, { isRealignment: true, status: 'Completed', actualCompletionDate: '2026-07-01' }),
        subproject(6, { isTransferTargetExcluded: true, budgetItemTransferId: 'approved', workflow_status: 'APPROVED', status: 'Completed', actualCompletionDate: '2026-06-05' }),
        subproject(7, { isTransferTargetExcluded: true, budgetItemTransferId: 'pending', workflow_status: 'PENDING', status: 'Completed', actualCompletionDate: '2026-06-05' }),
        subproject(8, { isTransferTargetExcluded: true, budgetItemTransferId: 'rejected', workflow_status: 'REJECTED', status: 'Completed', actualCompletionDate: '2026-06-05' }),
        subproject(9, { indigenousPeopleOrganization: 'Missing IPO', estimatedCompletionDate: '2026-01-05' }),
        subproject(10, { indigenousPeopleOrganization: 'IPO B', operatingUnit: 'RPMO 2', estimatedCompletionDate: '2026-05-31' }),
        subproject(11, { indigenousPeopleOrganization: 'IPO C', operatingUnit: 'Unknown OU', estimatedCompletionDate: 'invalid', status: 'Completed', actualCompletionDate: 'invalid' }),
        subproject(12, { indigenousPeopleOrganization: '', estimatedCompletionDate: undefined }),
        subproject(13, { indigenousPeopleOrganization: 'IPO D', status: 'Completed' }),
        subproject(14, { indigenousPeopleOrganization: 'IPO E', status: 'Ongoing', actualCompletionDate: '2026-06-10' }),
        subproject(15, { estimatedCompletionDate: '2027-02-01', status: 'Completed', actualCompletionDate: '2025-12-31' }),
    ],
    trainings: [
        training(1, { status: 'Ongoing', actualDate: '2026-06-02', endDate: '2026-06-30' }),
        training(2, { actualDate: '2025-12-31', endDate: undefined }),
        training(3, { actualDate: '2027-01-01', endDate: '2026-12-31', participatingIpos: ['IPO B', 'IPO B', 'Missing IPO'] }),
        training(4, { status: 'Cancelled', actualDate: '2026-06-01' }),
        training(5, { isSavings: true, actualDate: '2026-06-01' }),
        training(6, { isRealignment: true, actualDate: '2026-06-01' }),
        training(7, { isTransferTargetExcluded: true, budgetItemTransferId: 'approved', workflow_status: 'APPROVED', actualDate: '2026-06-01' }),
        training(8, { isTransferTargetExcluded: true, budgetItemTransferId: 'pending', workflow_status: 'PENDING', actualDate: '2026-06-01' }),
        training(9, { participatingIpos: [], endDate: '2026-02-01' }),
        training(10, { participatingIpos: ['IPO C', 'IPO D', 'IPO E'], operatingUnit: 'RPMO 2', endDate: '2026-01-01' }),
        training(11, { participatingIpos: ['Missing IPO'], operatingUnit: 'RPMO 2', endDate: '2026-01-01', actualDate: '2026-06-01', updated_at: undefined }),
        training(12, { endDate: 'invalid', actualDate: 'invalid' }),
    ],
    otherActivities: [
        training(21, { type: 'Other Activity', actualDate: '2024-01-01', physical_accomplishment_submitted_at: '2026-07-01T03:00:00Z' }),
        training(22, { type: 'Other Activity', status: 'Cancelled', actualDate: '2026-01-01' }),
    ],
    officeReqs: [
        { ...stamp, id: 1, equipment: 'Equipment', actualObligationDate: '2026-02-01', operatingUnit: 'NPMO' },
        { ...stamp, id: 2, equipment: 'Cancelled', actualDate: '2026-02-01', status: 'Cancelled' },
    ],
    staffingReqs: [
        { ...stamp, id: 1, personnelPosition: 'Filled', actualDate: '2026-02-01', actualObligationDate: '2026-01-01', hiringStatus: 'Filled' },
        { ...stamp, id: 2, personnelPosition: 'Unfilled', actualDate: '2026-02-01', hiringStatus: 'Unfilled' },
    ],
});

const vite = await createServer({ root, configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] } });
try {
    const { buildPhysicalDashboardModel, percent, getStatus } = await vite.ssrLoadModule('/lib/physicalDashboardModel.ts');
    const { operatingUnits, ouToRegionMap } = await vite.ssrLoadModule('/constants.tsx');
    const { isMonthTargetOverdue } = await vite.ssrLoadModule('/lib/dateStatus.ts');
    const { isTransferAccomplishmentActive } = await vite.ssrLoadModule('/lib/budgetItemTransferRules.ts');
    const { getActivityDisplayTitle } = await vite.ssrLoadModule('/lib/activityTitles.ts');
    const makeLegacy = clock => new Function('operatingUnits', 'ouToRegionMap', 'isMonthTargetOverdue', 'isTransferAccomplishmentActive', 'getActivityDisplayTitle', legacyCode)(
        operatingUnits, ouToRegionMap, date => isMonthTargetOverdue(date, clock), isTransferAccomplishmentActive, getActivityDisplayTitle,
    );
    const legacy = makeLegacy(now);
    let checks = 0;
    const parity = (input, clock = now) => {
        const before = structuredClone(input);
        const actual = buildPhysicalDashboardModel({ ...input, now: clock });
        assert.deepEqual(actual, (clock === now ? legacy : makeLegacy(clock))(input), `Full model parity: ${JSON.stringify({ ...input, data: undefined })}`);
        assert.deepEqual(input, before, 'Input is unchanged');
        assert.deepEqual(actual, buildPhysicalDashboardModel({ ...input, now: clock }), 'Deterministic with injected clock');
        for (const metric of actual.metrics) assert.strictEqual(actual.metricMap.get(metric.id), metric);
        checks++;
        return actual;
    };
    const selections = [
        { selectedYear: '2026' }, { selectedYear: '2025', selectedOu: 'RPMO 2' },
        { selectedYear: 'All' }, { selectedYear: 'All', selectedYears: ['2025', '2026'], selectedOus: ['RPMO 2', 'RPMO 1'] },
        { selectedYear: 'All', selectedYears: [], selectedOus: [] },
        { selectedYear: '2026', selectedYears: ['2027'], selectedOus: ['RPMO 1'] },
    ];
    for (const cohort of [freeze(emptyData()), data]) {
        for (const selection of selections) {
            for (let asOfMonth = 0; asOfMonth < 12; asOfMonth++) parity({ data: cohort, ...selection, asOfMonth });
        }
    }
    parity({ data: freeze({}), selectedYear: 'All', asOfMonth: 5 });
    parity({ data, selectedYear: 'invalid', asOfMonth: 5 });
    for (const asOfMonth of [-1, 12]) parity({ data, selectedYear: '2026', asOfMonth });
    const result = parity({ data, selectedYear: '2026', asOfMonth: 5 });
    const ids = (metric, scope, collection) => result.metricMap.get(metric)[scope][collection].map(item => item.id);
    assert.deepEqual(ids('subprojects', 'annual', 'accomplishments'), [1, 4, 5, 6]);
    assert.deepEqual(ids('trainings', 'annual', 'accomplishments'), [1, 5, 6, 7, 11]);
    assert.deepEqual(ids('subprojects', 'monthly', 'accomplishments'), [1, 6]);
    assert.deepEqual(ids('subprojects', 'quarterly', 'accomplishments'), [1, 4, 6]);
    assert.deepEqual(ids('subprojects', 'cumulative', 'accomplishments'), [1, 4, 6]);
    for (const excluded of [3, 4, 5, 6, 7, 8]) assert(!ids('subprojects', 'annual', 'targets').includes(excluded));
    assert.equal(result.metricMap.get('ads').annual.target, 2, 'Shared AD deduplicates and unresolved IPOs do not create ADs');
    assert(result.metricMap.get('ipos').annual.targets.some(item => item.id === 'unresolved-ipo:Missing IPO' && item.isUnresolvedPlaceholder));
    assert.equal(result.submissions[0].id, 'activity-21', 'Activity submissions retain their existing independent date scope');
    assert.equal(result.submissions.find(row => row.id === 'staffing-1').completionDate, '2026-02-01');
    assert.equal(result.submissions.find(row => row.id === 'office-1').completionDate, '2026-02-01');
    const scoped = parity({ data: emptyData(), selectedYear: '2026', selectedOus: ['RPMO 2', 'RPMO 1'], asOfMonth: 5 });
    assert.deepEqual(scoped.ouRows.map(row => row.ou), ['RPMO 1', 'RPMO 2']);
    const early = parity({ data, selectedYear: '2026', asOfMonth: 5 }, new Date(2025, 0, 1));
    assert.equal(early.metricMap.get('subprojects').annual.targets.find(item => item.id === 9).isOverdue, false);
    assert.equal(result.metricMap.get('subprojects').annual.targets.find(item => item.id === 9).isOverdue, true);
    assert.deepEqual(buildPhysicalDashboardModel({ data, selectedYear: '2026', asOfMonth: 5 }), makeLegacy(new Date())({ data, selectedYear: '2026', asOfMonth: 5 }), 'Default clock retains current-date behavior');
    assert.equal(percent(3, 2), 150);
    assert.equal(percent(1, 0), 0);
    assert.equal(getStatus(0, 0, { notYetDue: true }).label, 'Not Yet Due');
    assert.equal(getStatus(1, 0).label, 'Recorded');
    assert.equal(getStatus(0, 0).label, 'No target');
    console.log(`PASS: ${checks} full baseline parity cases, immutable inputs, deterministic clocks, preserved UI/icons/Excel, shared report wiring/PPT removal, date scopes, exclusions, unresolved IPO/AD drilldowns, trends, geography, alerts and submissions. Synthetic data only.`);
} finally {
    await vite.close();
}

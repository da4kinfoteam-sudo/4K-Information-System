import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'vite';

globalThis.window = {};
const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] } });
let passed = 0;
const check = (name, run) => { run(); passed++; console.log(`PASS ${name}`); };
try {
    const { collectBpBudgetLines, summarizeBpAppropriation } = await server.ssrLoadModule('/lib/bpFormsBudget.ts');
    const { getBudgetLineAmount, isBudgetLineExcludedFromTargets } = await server.ssrLoadModule('/lib/budgetLineAdjustments.ts');
    const { getObjectTypeByCode } = await server.ssrLoadModule('/components/reports/ReportUtils.ts');
    const { captureDashboardReportContext: capture } = await server.ssrLoadModule('/lib/dashboardReportContext.ts');
    const { buildReportingYearCohort: build } = await server.ssrLoadModule('/lib/reportingYearReportModel.ts');
    const { buildReportingYearPresentation: presentation } = await server.ssrLoadModule('/lib/reportingYearPresentation.ts');
    const baseline = execFileSync('git', ['show', '51f5a64:components/reports/BPFormsReport.tsx'], { encoding: 'utf8' });
    const block = baseline.slice(baseline.indexOf('        const lineItems: any[] = [];'), baseline.indexOf('        // Derive flat lists'))
        .replace('const lineItems: any[]', 'const lineItems').replace('(item: any)', '(item)')
        .replace('            ensureHeader(item.objectType, item.particularName, item.uacsCode, item.amount);', '');
    const originalLines = new Function('data', 'uacsCodes', 'getBudgetLineAmount', 'isBudgetLineExcludedFromTargets', 'getObjectTypeByCode', `${block}\nreturn lineItems;`);
    const all = { mode: 'all' }, selected = (...values) => ({ mode: 'values', values });
    const references = [{ uid: 'FS-1', label: '4K Fund', is_active: true }];
    const context = capture({ source: 'Financial', reportingYear: 2026, scope: { years: all, fundTypes: all, operatingUnits: all, tiers: all, fundSources: all }, references, buildVersion: 'synthetic-only', access: { actorId: '1', operatingUnit: 'RPMO 1', dashboard: { view: true, allOus: true }, lod: { view: false, allOus: false }, gad: { view: false, allOus: false } } });
    const uacsCodes = { MOOE: { Services: { '50211990-00': 'Other Professional Services', '50299050-00': 'Other Maintenance' } }, CO: { Equipment: { '50604050-00': 'Office Equipment' } } };
    const base = { id: 1, operatingUnit: 'RPMO 1', fundYear: 2026, fundType: 'Current', tier: 'Tier 1', fundSourceUid: 'FS-1', status: 'Completed', workflow_status: 'APPROVED', obligationDate: '2026-02-01', actualDate: '2026-03-01' };
    const line = { id: 'e1', amount: 100, objectType: 'MOOE', uacsCode: '50211990-00', obligationDate: '2026-02-01', disbursementDate: '2026-04-01', obligations: [{ date: '2026-03-01', amount: 40 }], disbursements: [{ date: '2026-04-01', amount: 10 }] };
    const data = {
        subprojects: [], trainings: [], otherActivities: [],
        staffingReqs: [{ ...base, personnelPosition: 'Position A', component: 'Program Management', expenses: [line, { ...line, id: 'e2', amount: 200 }] }, { ...base, id: 2, personnelPosition: 'Position B', annualSalary: 500, uacsCode: '50211990-00', actualObligationAmount: 20, actualObligationDate: '2026-03-01' }],
        officeReqs: [{ ...base, equipment: 'Computer', uacsCode: '50604050-00', numberOfUnits: 3, pricePerUnit: 100 }, { ...base, id: 2, equipment: 'Printer', uacsCode: '50604050-00', numberOfUnits: 2, pricePerUnit: 50 }],
        otherProgramExpenses: [{ ...base, particulars: 'Utilities', uacsCode: '50299050-00', amount: 70 }, { ...base, id: 2, particulars: 'Communications', uacsCode: '50299050-00', amount: 30 }],
    };
    const sources = { ...data, activities: [], ipos: [], marketingPartners: [] };
    const before = JSON.stringify({ sources, data, uacsCodes });
    const result = build(context, sources, references, 'Current', uacsCodes);
    check('Staffing and Office Requirements aggregate all canonical physical leaves into one indicator each', () => {
        const staff = result.indicators.find(row => row.title === 'Staffing Requirements'), office = result.indicators.find(row => row.title === 'Office Requirements');
        assert.equal(staff.indicators.length, 1); assert.deepEqual(staff.indicators[0], { label: 'Number of Staff Supported', target: 2, actual: 2 });
        assert.equal(office.indicators.length, 1); assert.equal(office.indicators[0].target, 5); assert.equal(office.indicators[0].actual, 5);
        assert.equal(staff.financial.allocation, 800); assert.equal(staff.financial.obligation, 100);
        assert.equal(office.financial.allocation, 400);
        assert(!result.indicators.some(row => ['Position A', 'Position B', 'Computer', 'Printer'].includes(row.title)));
    });
    check('Other Expenses aggregate once and expose no physical indicator', () => {
        const other = result.indicators.filter(row => row.title === 'Other Expenses');
        assert.equal(other.length, 1); assert.deepEqual(other[0].indicators, []); assert.equal(other[0].financial.allocation, 100);
        assert.equal(result.indicators.reduce((sum, row) => sum + row.financial.allocation, 0), result.financial.allocation);
    });
    check('BP appropriation reclassifies Other Professional Services exactly once and balances', () => {
        assert.deepEqual(result.appropriation, { personnelServices: 800, mooe: 100, capitalOutlay: 400, totalAppropriation: 1300, allotment: 1300 });
        assert.equal(result.appropriation.totalAppropriation, collectBpBudgetLines(data, uacsCodes).reduce((sum, row) => sum + row.amount, 0));
        assert.equal(uacsCodes.MOOE.Services['50211990-00'], 'Other Professional Services');
    });
    check('extracted BP line collection matches the deployed component across legacy and adjusted records', () => {
        for (const status of ['Proposed', 'Ongoing', 'Completed', 'Cancelled']) for (const patch of [{}, { isSavings: true }, { isRealignment: true }, { isCancelled: true }, { isSuperseded: true }, { isTransferTargetExcluded: true }, { fundingOrigin: 'Supplemental' }]) {
            const sample = structuredClone(data);
            sample.subprojects = [{ ...base, status, packageType: 'Package 1', name: 'Project', details: [{ ...line, ...patch }] }];
            sample.trainings = [{ ...base, status, type: 'Training', name: 'Training', component: 'Social Preparation', expenses: [{ ...line, ...patch }] }];
            sample.otherActivities = [{ ...base, status, type: 'Activity', name: 'Activity', component: 'Marketing and Enterprise', expenses: [{ ...line, ...patch }] }];
            sample.staffingReqs[0].expenses[0] = { ...line, ...patch };
            assert.deepEqual(collectBpBudgetLines(sample, uacsCodes), originalLines(sample, uacsCodes, getBudgetLineAmount, isBudgetLineExcludedFromTargets, getObjectTypeByCode));
        }
    });
    check('CO classification matches BP header precedence, rather than guessing from arbitrary descriptions', () => {
        const sample = { ...data, staffingReqs: [], officeReqs: [], otherProgramExpenses: [], subprojects: [{ ...base, details: [{ ...line, amount: 150, uacsCode: '50604050-00', objectType: 'MOOE', particulars: 'Other Professional Services' }] }] };
        assert.equal(summarizeBpAppropriation(sample, uacsCodes).mooe, 150);
        assert.equal(summarizeBpAppropriation(sample, uacsCodes).personnelServices, 0);
        sample.subprojects[0].details.push({ ...line, amount: 50, uacsCode: '50604050-00', objectType: 'CO' });
        assert.equal(summarizeBpAppropriation(sample, uacsCodes).capitalOutlay, 200);
    });
    check('Current and Continuing PM groups remain independent with full original Continuing targets', () => {
        const combined = { ...sources, staffingReqs: [...sources.staffingReqs, { ...sources.staffingReqs[0], id: 3, fundYear: 2025, fundType: 'Continuing', obligationDate: '2025-01-01' }] };
        const continuing = build(context, combined, references, 'Continuing', uacsCodes);
        assert.equal(continuing.indicators.length, 1); assert.equal(continuing.indicators[0].indicators[0].target, 1);
        assert.equal(continuing.indicators[0].indicators[0].actual, 1); assert.equal(continuing.appropriation.totalAppropriation, 300);
        assert.deepEqual(build(context, combined, references, 'Current', uacsCodes), result);
    });
    check('pending, savings and transfer parents retain physical/actual rules and BP exclusions', () => {
        for (const patch of [{ isSavings: true }, { isRealignment: true }, { workflow_status: 'PENDING' }]) {
            const sample = { ...sources, officeReqs: [], otherProgramExpenses: [], staffingReqs: [{ ...sources.staffingReqs[0], ...patch }] };
            const cohort = build(context, sample, references, 'Current', uacsCodes);
            assert.equal(cohort.appropriation.totalAppropriation, 0);
            if (patch.workflow_status === 'PENDING') assert.equal(cohort.primary.actual, 0);
        }
        const transfer = { ...sources, staffingReqs: [], officeReqs: [], otherProgramExpenses: [], subprojects: [{ ...base, fundingYear: 2026, name: 'Transfer', packageType: 'Package 1', isTransferTargetExcluded: true, details: [line] }] };
        assert.equal(build(context, transfer, references, 'Current', uacsCodes).appropriation.totalAppropriation, 0);
    });
    check('funding scopes and identical display names cannot duplicate the grouped PM financials', () => {
        const narrowed = structuredClone(context); narrowed.scope.operatingUnits = selected('RPMO 1');
        const sample = { ...sources, officeReqs: [{ ...sources.officeReqs[0], equipment: 'Position A' }, { ...sources.officeReqs[1], operatingUnit: 'RPMO 2' }] };
        const cohort = build(narrowed, sample, references, 'Current', uacsCodes);
        assert.equal(cohort.indicators.find(row => row.title === 'Staffing Requirements').financial.allocation, 800);
        assert.equal(cohort.indicators.find(row => row.title === 'Office Requirements').financial.allocation, 300);
    });
    check('presentation uses one-indicator Staff/Office and three financial cards for Other Expenses', () => {
        const report = presentation(context, { sources, references, uacsCodes });
        const grouped = report.slides.filter(row => /^Current\/Program Management\/(Staff Requirements|Office Requirements|Other Expenses)\//.test(row.key));
        assert.equal(grouped.length, 3);
        assert(grouped.every(row => row.template.sourceSlide === 10));
        assert.equal(grouped.find(row => row.title === 'Other Expenses').template.variant, 'financial-only');
        const summary = report.slides.find(row => row.key === 'financial-fund-summary').template.tables[0].cells;
        assert.deepEqual([1, 2, 3, 4, 5].map(column => summary[`2:${column}`]), ['\u20b10.80', '\u20b10.10', '\u20b10.40', '\u20b11.30', '\u20b11.30']);
        for (const row of [4, 6, 7]) assert.equal(summary[`${row}:4`], summary[`${row}:5`]);
        assert(!summary['2:7'].includes('Manual')); assert.equal(summary['5:8'], '[Manual]');
    });
    check('empty PM datasets add no phantom indicator slide and all sources remain unchanged', () => {
        assert.equal(build(context, { ...sources, staffingReqs: [], officeReqs: [], otherProgramExpenses: [] }, references, 'Current', uacsCodes).indicators.length, 0);
        assert.equal(JSON.stringify({ sources, data, uacsCodes }), before);
    });
    console.log(`${passed} Program Management and BP appropriation checks passed`);
} finally { await server.close(); }

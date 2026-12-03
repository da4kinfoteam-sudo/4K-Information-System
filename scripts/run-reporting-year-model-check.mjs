import assert from 'node:assert/strict';
import { createServer } from 'vite';

globalThis.window = {};
const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] } });
let passed = 0;
const check = (name, run) => { run(); passed++; console.log(`PASS ${name}`); };
try {
    const { captureDashboardReportContext: capture, reportCohortScope, reportSectionScope } = await server.ssrLoadModule('/lib/dashboardReportContext.ts');
    const { buildReportingYearCohort: build, reportDateYear } = await server.ssrLoadModule('/lib/reportingYearReportModel.ts');
    const all = { mode: 'all' }, values = (...items) => ({ mode: 'values', values: items });
    const access = { actorId: 'test', operatingUnit: 'RPMO 1', dashboard: { view: true, allOus: true }, lod: { view: true, allOus: true }, gad: { view: true, allOus: true } };
    const references = [{ uid: 'FS-1', label: '4K Fund', is_active: true }];
    const args = { source: 'Physical', reportingYear: 2026, scope: { years: values('2024'), fundTypes: values('Continuing'), operatingUnits: all, tiers: all, fundSources: all }, references, access, buildVersion: 'test', now: new Date('2026-12-02T01:00:00Z'), lod: { year: 'All', province: 'Hidden' }, gad: { year: 2025, classification: 'Hidden' }, physical: { asOfMonth: 3, viewMode: 'Monthly' } };
    const context = capture(args);
    const base = { operatingUnit: 'RPMO 1', fundingYear: 2026, fundType: 'Current', tier: 'Tier 1', fundSourceUid: 'FS-1', status: 'Completed', workflow_status: 'APPROVED' };
    const budget = { id: 'L1', amount: 1000, targetScheduleVersion: 2, targetObligationSchedules: [{ id: 'O1', month: '2026-01-01', amount: 100 }, { id: 'O2', month: '2026-03-01', amount: 200 }, { id: 'OX', month: '2027-01-01', amount: 700 }], targetDisbursementSchedules: [{ id: 'D1', month: '2026-02-01', amount: 10 }, { id: 'D2', month: '2026-04-01', amount: 20 }, { id: 'D3', month: '2026-05-01', amount: 30 }], obligations: [{ date: '2025-12-01', amount: 200 }, { date: '2026-03-01', amount: 100 }, { date: '2026-03-02', amount: -10 }, { date: '2027-01-01', amount: 700 }], disbursements: [{ date: '2025-12-01', amount: 50 }, { date: '2026-05-01', amount: 25 }, { date: '2027-01-01', amount: 100 }] };
    const ipo = { id: 1, name: 'Shared IPO', region: 'Region I (Ilocos Region)', ancestralDomainNo: 'AD-1', totalMembers: 50 };
    const project = { ...base, id: 1, name: 'Current Project', ipo_id: 1, indigenousPeopleOrganization: ipo.name, packageType: 'Package 1', estimatedCompletionDate: '2026-01-01', actualCompletionDate: '2026-05-01', details: [budget] };
    const sources = { subprojects: [project,
        { ...project, id: 2, fundingYear: 2025, fundType: 'Continuing', estimatedCompletionDate: '2025-02-01', name: 'Continuing Project' },
        { ...project, id: 3, fundingYear: 2024, fundType: 'Continuing', name: 'Old Continuing' },
        { ...project, id: 4, fundingYear: 2026, fundType: 'Continuing', name: 'Wrong Current-Year Type' },
        { ...project, id: 5, fundingYear: 2025, fundType: 'Current', name: 'Wrong Prior-Year Type' }],
        activities: [], ipos: [ipo], officeReqs: [], staffingReqs: [], otherProgramExpenses: [], marketingPartners: [] };
    const before = JSON.stringify(sources);
    const current = build(context, sources, references, 'Current');
    const continuing = build(context, sources, references, 'Continuing');
    check('Reporting Year overrides hidden dashboard funding/period/assessment filters', () => {
        assert.equal(context.reportingYear, 2026);
        assert.deepEqual(context.fundingCohorts, [{ year: 2026, fundType: 'Current' }, { year: 2025, fundType: 'Continuing' }]);
        assert.equal(context.lod.year, '2026'); assert.equal(context.lod.province, 'All');
        assert.equal(context.gad.year, 2026); assert.equal(context.gad.classification, 'All');
        assert.deepEqual(context.physical, { viewMode: 'Annual', asOfMonth: 11 });
        assert(Object.isFrozen(context.fundingCohorts[0]));
    });
    check('exact cohort scopes exclude crossed pairs and older Continuing', () => {
        assert.deepEqual(current.data.filteredData.subprojects.map(row => row.id), [1]);
        assert.deepEqual(continuing.data.filteredData.subprojects.map(row => row.id), [2]);
        assert.deepEqual(reportCohortScope(context, 'Continuing').years, values('2025'));
    });
    check('Continuing retains original physical target and counts RY completion', () => {
        assert.deepEqual(continuing.primary, { target: 1, actual: 1 });
        assert.equal(continuing.indicators.find(row => row.title === 'Package 1').indicators.length, 3);
        assert(continuing.indicators.find(row => row.title === 'Package 1').indicators.every(row => row.target === 1 && row.actual === 1));
    });
    check('Current summaries ignore all changes to Continuing', () => {
        const changed = structuredClone(sources); changed.subprojects[1].details = structuredClone(changed.subprojects[1].details);
        changed.subprojects[1].details[0].obligations.push({ date: '2026-06-01', amount: 99999 });
        assert.deepEqual(build(context, changed, references, 'Current'), current);
    });
    check('obligation/disbursement schedules have independent annual amounts and counts', () => {
        assert.equal(current.financial.obligationTarget, 300); assert.equal(current.financial.disbursementTarget, 60);
    });
    check('legacy PM monthly disbursement targets retain their BEDS3 funding-year basis and exclusions', () => {
        const expense = { ...base, fundingYear: undefined, fundYear: 2026, id: 55, particulars: 'Legacy Monthly Plan', amount: 1000, obligationDate: '2026-01-01', disbursementJan: 50, disbursementFeb: 60 };
        const data = { ...sources, subprojects: [], otherProgramExpenses: [expense] };
        assert.equal(build(context, data, references, 'Current').financial.disbursementTarget, 110);
        assert.equal(build(context, { ...data, otherProgramExpenses: [{ ...expense, isSavings: true }] }, references, 'Current').financial.disbursementTarget, 0);
        assert.equal(build(context, { ...data, otherProgramExpenses: [{ ...expense, targetScheduleVersion: 2, targetObligationSchedules: [], targetDisbursementSchedules: [] }] }, references, 'Current').financial.disbursementTarget, 0);
        assert.equal(build(context, { ...data, otherProgramExpenses: [{ ...expense, fundYear: 2025, fundType: 'Continuing' }] }, references, 'Continuing').financial.disbursementTarget, 0);
    });
    check('annual signed actuals exclude opening and future transactions', () => {
        assert.equal(current.financial.obligation, 90); assert.equal(current.financial.disbursement, 25);
        assert.equal(current.financial.obligationByMonth[2], 90);
        assert.equal(current.financial.obligationByMonth.reduce((a, b) => a + b), 90);
        assert.equal(current.financial.disbursementByMonth.reduce((a, b) => a + b), 25);
    });
    check('opening and closing financial balances reconcile', () => {
        assert.equal(current.financial.openingObligation, 200); assert.equal(current.financial.openingDisbursement, 50);
        assert.equal(current.financial.closingObligation, 290); assert.equal(current.financial.closingDisbursement, 75);
        assert.equal(current.financial.unobligated, 710); assert.equal(current.financial.undisbursed, 215);
    });
    check('earlier-year first encounter cannot suppress RY IPO/AD actuals or targets', () => {
        const data = structuredClone(sources);
        data.subprojects.push({ ...project, id: 10, actualCompletionDate: '2025-01-01', estimatedCompletionDate: '2025-01-01', details: [] });
        const row = build(context, data, references, 'Current').indicators.find(row => row.title === 'Package 1');
        assert.equal(row.indicators[0].actual, 1); assert.equal(row.indicators[1].actual, 1);
        assert.equal(row.indicators[0].target, 1); assert.equal(row.indicators[1].target, 1);
    });
    check('actual-only Savings counts accomplishments without targets', () => {
        const data = structuredClone(sources); data.subprojects = [{ ...project, isSavings: true }];
        const result = build(context, data, references, 'Current');
        assert.deepEqual(result.primary, { target: 0, actual: 1 });
        assert.equal(result.financial.allocation, 0); assert.equal(result.financial.supplemental, 1000);
        assert.equal(result.indicators.length, 1);
    });
    check('cancelled/pending/incomplete parents and invalid/out-of-year completion dates do not count', () => {
        for (const patch of [{ status: 'Cancelled' }, { workflow_status: 'PENDING' }, { status: 'Ongoing' }, { actualCompletionDate: '2026-02-30' }, { actualCompletionDate: '2025-05-01' }, { actualCompletionDate: undefined }]) {
            const result = build(context, { ...sources, subprojects: [{ ...project, ...patch }] }, references, 'Current');
            assert.equal(result.primary.actual, 0, JSON.stringify(patch));
        }
    });
    check('training custom titles remain grouped by canonical component', () => {
        const training = { ...base, id: 20, type: 'Training', name: 'Custom Name One', component: 'Social Preparation', date: '2026-01-01', actualDate: '2026-03-01', participatingIpos: [ipo.name], participantsMale: 2, participantsFemale: 3, actualParticipantsMale: 1, actualParticipantsFemale: 4, expenses: [budget] };
        const result = build(context, { ...sources, subprojects: [], activities: [training, { ...training, id: 21, name: 'Another Custom Name' }] }, references, 'Current');
        assert.equal(result.indicators.length, 1); assert.equal(result.indicators[0].title, 'Trainings');
        assert.equal(result.indicators[0].indicators.length, 3); assert.equal(result.indicators[0].indicators[0].actual, 2);
        assert.equal(result.indicators[0].financial.obligation, 180);
    });
    check('financial-only Other Expenses stay eligible', () => {
        const result = build(context, { ...sources, subprojects: [], otherProgramExpenses: [{ ...base, fundingYear: undefined, fundYear: 2026, id: 55, particulars: 'Utilities', ...budget }] }, references, 'Current');
        assert.equal(result.indicators.length, 1); assert.equal(result.indicators[0].indicators.length, 0);
        assert.equal(result.indicators[0].financial.obligation, 90);
    });
    check('net-zero signed disbursements remain financial activity, not an omitted empty group', () => {
        const result = build(context, { ...sources, subprojects: [], otherProgramExpenses: [{ ...base, fundingYear: undefined, fundYear: 2026, id: 55, particulars: 'Signed Corrections', amount: 0, disbursements: [{ date: '2026-01-01', amount: 10 }, { date: '2026-01-02', amount: -10 }] }] }, references, 'Current');
        assert.equal(result.financial.disbursement, 0); assert.equal(result.financial.hasFinancialActivity, true);
        assert.equal(result.indicators.length, 1);
    });
    check('stable IPO IDs prevent renamed or absent labels from splitting reach', () => {
        const training = { ...base, id: 20, type: 'Training', name: 'Training', component: 'Social Preparation', date: '2026-01-01', actualDate: '2026-03-01', participating_ipo_ids: [1], participatingIpos: ['Old IPO Label'], expenses: [] };
        const result = build(context, { ...sources, subprojects: [{ ...project, indigenousPeopleOrganization: 'Another Old Label' }], activities: [training, { ...training, id: 21, participatingIpos: [] }] }, references, 'Current');
        assert.equal(result.overview[1].target, 1); assert.equal(result.overview[1].actual, 1);
        assert.equal(result.overview[4].actual, 1);
        assert.equal(result.indicators.find(row => row.title === 'Trainings').indicators[1].actual, 1);
    });
    check('different IPO IDs with the same display name remain separate in national reach', () => {
        const result = build(context, { ...sources, subprojects: [project, { ...project, id: 99, ipo_id: 2 }], ipos: [ipo, { ...ipo, id: 2, ancestralDomainNo: 'AD-2' }] }, references, 'Current');
        assert.equal(result.overview[0].actual, 2); assert.equal(result.overview[1].actual, 2);
        assert.equal(result.indicators.find(row => row.title === 'Package 1').indicators[1].actual, 2);
        assert.equal(result.data.filteredData.ipos[0].name, ipo.name, 'private identity keys must not escape into FPI or display data');
    });
    check('overview reach retains Subproject/Training definitions while BEDS2 includes generic activities', () => {
        const activity = { ...base, id: 20, type: 'Activity', name: 'Coordination Meeting', component: 'Social Preparation', date: '2026-01-01', actualDate: '2026-03-01', participating_ipo_ids: [1], participatingIpos: [ipo.name], expenses: [] };
        const result = build(context, { ...sources, subprojects: [], activities: [activity] }, references, 'Current');
        assert.deepEqual(result.primary, { target: 1, actual: 1 });
        assert.equal(result.overview[0].actual, 0); assert.equal(result.overview[5].actual, 0);
        assert.equal(result.indicators[0].indicators[0].actual, 1);
    });
    check('Current generic BAR1 start dates and BEDS2 end-date targets retain their distinct reference rules', () => {
        const activity = { ...base, id: 20, type: 'Activity', name: 'Consultation', component: 'Social Preparation', date: '2025-12-31', endDate: '2026-01-02', actualDate: '2026-01-02', participating_ipo_ids: [1], participatingIpos: [ipo.name], expenses: [] };
        const result = build(context, { ...sources, subprojects: [], activities: [activity] }, references, 'Current');
        assert.equal(result.primary.target, 1, 'BEDS2 primary target uses end date');
        assert.equal(result.indicators[0].indicators[0].target, 0, 'generic BAR1 leaf uses start date');
        assert.equal(result.indicators[0].indicators[0].actual, 1);
        const continuing = build(context, { ...sources, subprojects: [], activities: [{ ...activity, fundingYear: 2025, fundType: 'Continuing' }] }, references, 'Continuing');
        assert.equal(continuing.indicators[0].indicators[0].target, 1, 'Continuing retains full original BAR1 target');
    });
    check('pending actual arrays do not leak into opening balances or activity evidence', () => {
        const result = build(context, { ...sources, subprojects: [{ ...project, workflow_status: 'PENDING' }] }, references, 'Current');
        assert.equal(result.financial.openingObligation, 0); assert.equal(result.financial.openingDisbursement, 0);
        assert.equal(result.financial.hasFinancialActivity, false);
    });
    check('undated scalar/array actuals remain manual evidence, never inferred from Fund Year or targets', () => {
        const detail = { ...budget, obligations: [{ date: '2026-03-01', amount: 30 }, { amount: 70 }, { date: '2026-02-30', amount: -5 }], disbursements: [], actualDisbursementAmount: 40, actualDisbursementDate: 'March' };
        const data = { ...sources, subprojects: [{ ...project, details: [detail] }] }, snapshot = JSON.stringify(data);
        for (const fundType of ['Current', 'Continuing']) {
            const result = build(context, { ...data, subprojects: [{ ...data.subprojects[0], fundingYear: fundType === 'Current' ? 2026 : 2025, fundType }] }, references, fundType).financial;
            assert.equal(result.obligation, 30); assert.equal(result.disbursement, 0);
            assert.equal(result.openingObligation, 0); assert.equal(result.openingDisbursement, 0);
            assert.equal(result.closingObligation, 30); assert.equal(result.closingDisbursement, 0);
            assert.deepEqual(result.unallocatedActuals.map(row => row.amount), [70, -5, 40]);
            assert.equal(result.disbursementByMonth.reduce((sum, value) => sum + value, 0), 0);
        }
        assert.equal(JSON.stringify(data), snapshot);
    });
    check('legacy month-only disbursements preserve signed/net-zero evidence and central precedence', () => {
        const expense = { ...base, fundingYear: undefined, fundYear: 2026, id: 55, particulars: 'Legacy Actuals', amount: 0, actualDisbursementJan: 25, actualDisbursementFeb: -25, actualDisbursementAmount: 0, actualDisbursementDate: '2026-01-01' };
        const data = { ...sources, subprojects: [], otherProgramExpenses: [expense] };
        const result = build(context, data, references, 'Current');
        assert.equal(result.financial.disbursement, 0); assert.equal(result.financial.hasFinancialActivity, true);
        assert.deepEqual(result.financial.unallocatedActuals.map(row => [row.recordedDate, row.amount]), [['Jan', 25], ['Feb', -25]]);
        assert.equal(result.indicators.length, 1);
        const scalar = build(context, { ...data, otherProgramExpenses: [{ ...expense, actualDisbursementAmount: 800 }] }, references, 'Current');
        assert.equal(scalar.financial.disbursement, 800, 'existing scalar precedence must survive zero-total monthly fields');
        assert.deepEqual(scalar.financial.unallocatedActuals, []);
        const dated = build(context, { ...data, otherProgramExpenses: [{ ...expense, disbursements: [{ date: '2026-01-01', amount: 10 }] }] }, references, 'Current');
        assert.equal(dated.financial.disbursement, 10); assert.deepEqual(dated.financial.unallocatedActuals, []);
        const pending = build(context, { ...data, otherProgramExpenses: [{ ...expense, workflow_status: 'PENDING' }] }, references, 'Current');
        assert.deepEqual(pending.financial.unallocatedActuals, []);
    });
    check('Own OU / Tier / Fund Source filters remain enforced', () => {
        const data = { ...sources, subprojects: [{ ...project, operatingUnit: 'RPMO 2' }, { ...project, id: 21, tier: 'Tier 2' }, { ...project, id: 22, fundSourceUid: null }] };
        const own = capture({ ...args, scope: { ...args.scope, tiers: values('Tier 1'), fundSources: values('FS-1') }, access: { ...access, dashboard: { view: true, allOus: false } } });
        assert.deepEqual(own.scope.operatingUnits, values('RPMO 1')); assert.equal(build(own, data, references, 'Current').primary.target, 0);
        const denied = capture({ ...args, scope: { ...args.scope, operatingUnits: values('RPMO 2') }, access: { ...access, gad: { view: true, allOus: false } } });
        assert.deepEqual(reportSectionScope(denied, 'gad').operatingUnits, values());
    });
    check('invalid Reporting Years and unavailable reference UIDs fail closed', () => {
        for (const reportingYear of [2026.5, 1900, 10000, NaN]) assert.throws(() => capture({ ...args, reportingYear }));
        assert.throws(() => capture({ ...args, scope: { ...args.scope, fundSources: values('missing') } }));
        assert.equal(reportDateYear('2026-02-30'), null); assert.equal(reportDateYear('2024-02-29'), 2024);
    });
    check('source records, financial arrays and stored dates remain unchanged', () => assert.equal(JSON.stringify(sources), before));
    console.log(`${passed} Reporting Year model checks passed`);
} finally { await server.close(); }

import assert from 'node:assert/strict';
import { createServer } from 'vite';

globalThis.window = {};
const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] } });
let passed = 0;
const check = (name, run) => { run(); passed++; console.log(`PASS ${name}`); };
try {
    const { captureDashboardReportContext: capture } = await server.ssrLoadModule('/lib/dashboardReportContext.ts');
    const { buildReportingYearCohort: cohort } = await server.ssrLoadModule('/lib/reportingYearReportModel.ts');
    const { buildReportingYearPresentation: presentation } = await server.ssrLoadModule('/lib/reportingYearPresentation.ts');
    const all = { mode: 'all' }, values = (...values) => ({ mode: 'values', values });
    const access = { actorId: 'synthetic', operatingUnit: 'RPMO 1', dashboard: { view: true, allOus: true }, lod: { view: false, allOus: false }, gad: { view: false, allOus: false } };
    const references = [{ uid: 'FS-1', label: '4K Fund', is_active: true }];
    const args = { source: 'Physical', reportingYear: 2026, scope: { years: all, fundTypes: all, operatingUnits: all, tiers: all, fundSources: all }, access, references, buildVersion: 'synthetic-only' };
    const context = capture(args);
    const base = { fundingYear: 2026, operatingUnit: 'RPMO 1', fundType: 'Current', tier: 'Tier 1', fundSourceUid: 'FS-1', status: 'Completed', workflow_status: 'APPROVED' };
    const line = { id: 1, amount: 1000, obligationMonth: '2026-01', disbursementMonth: '2026-02', obligations: [{ date: '2026-01-01', amount: 600 }], disbursements: [{ date: '2026-02-01', amount: 400 }] };
    const ipos = [1, 2, 3].map(id => ({ id, name: `IPO ${id}`, region: 'Region I (Ilocos Region)', ancestralDomainNo: id < 3 ? 'AD-1' : 'AD-TRAINING-ONLY', commodities: [] }));
    const project = { ...base, id: 1, name: 'Project 1', packageType: 'Package 1', ipo_id: 1, indigenousPeopleOrganization: 'Old IPO Name', estimatedCompletionDate: '2026-01-01', actualCompletionDate: '2026-02-01', details: [line] };
    const components = ['Social Preparation', 'Production and Livelihood', 'Marketing and Enterprise', 'Program Management'];
    const trainings = components.map((component, index) => ({ ...base, id: 10 + index, type: 'Training', name: `Custom title ${index}`, component, date: '2026-03-01', actualDate: '2026-04-01', participating_ipo_ids: [3], participatingIpos: ['Old Training IPO Name'], participantsMale: 2, participantsFemale: 3, actualParticipantsMale: 1, actualParticipantsFemale: 2, expenses: [] }));
    const empty = { subprojects: [], activities: [], ipos, officeReqs: [], staffingReqs: [], otherProgramExpenses: [], marketingPartners: [] };
    const sources = { ...empty, subprojects: [project, { ...project, id: 2, ipo_id: 2, details: [] }, { ...project, id: 3, details: [] }], activities: trainings };
    const original = JSON.stringify(sources);
    const result = cohort(context, sources, references, 'Current');
    const overview = label => result.overview.find(row => row.label === label);
    const report = presentation(context, { sources, references }), slide = (source, report) => report.slides.find(row => row.template.sourceSlide === source);
    check('slide 4 counts unique ADs through eligible Subprojects only, not Training-only ADs', () => {
        assert.deepEqual(overview('AD With Subprojects'), { label: 'AD With Subprojects', target: 1, actual: 1 });
        assert.equal(overview('Subprojects').actual, 3); assert.equal(overview('IPOs With Subprojects').actual, 2);
        assert.equal(overview('Trainings').actual, 4); assert.equal(overview('IPOs Trained').actual, 1);
    });
    check('slide 4 sums recorded participants from Trainings in every component without counting generic activities', () => {
        assert.deepEqual(overview('IP Participants Trained'), { label: 'IP Participants Trained', target: 20, actual: 12 });
        const generic = { ...trainings[0], id: 50, type: 'Activity', participantsMale: 999, actualParticipantsMale: 999 };
        assert.deepEqual(cohort(context, { ...sources, activities: [...trainings, generic] }, references, 'Current').overview, result.overview);
    });
    check('slide 4 excludes Continuing and other funding years regardless of hidden dashboard selections', () => {
        const withContinuing = { ...sources, activities: [...trainings, { ...trainings[0], id: 90, fundingYear: 2025, fundType: 'Continuing', actualParticipantsMale: 999 }] };
        assert.deepEqual(cohort(context, withContinuing, references, 'Current').overview, result.overview);
        const future = capture({ ...args, reportingYear: 2027 });
        assert(cohort(future, sources, references, 'Current').overview.every(row => row.target === 0 && row.actual === 0));
    });
    check('permissions, OU, Tier and Fund Source narrow all six indicators together', () => {
        for (const patch of [{ operatingUnit: 'RPMO 2' }, { tier: 'Tier 2' }, { fundSourceUid: null }]) {
            const own = capture({ ...args, access: { ...access, dashboard: { view: true, allOus: false } }, scope: { ...args.scope, tiers: values('Tier 1'), fundSources: values('FS-1') } });
            const data = { ...sources, subprojects: sources.subprojects.map(row => ({ ...row, ...patch })), activities: trainings.map(row => ({ ...row, ...patch })) };
            assert(cohort(own, data, references, 'Current').overview.every(row => row.target === 0 && row.actual === 0));
        }
    });
    check('participant targets retain Savings exclusions and actuals require Completed, approved, RY-dated Training evidence', () => {
        const supplemental = cohort(context, { ...empty, activities: [{ ...trainings[0], isSavings: true }] }, references, 'Current').overview.at(-1);
        assert.equal(supplemental.target, 0); assert.equal(supplemental.actual, 3);
        for (const patch of [{ status: 'Cancelled' }, { status: 'Ongoing' }, { workflow_status: 'PENDING' }, { actualDate: '2026-02-30' }, { actualDate: '2025-04-01' }, { actualDate: undefined }]) {
            assert.equal(cohort(context, { ...empty, activities: [{ ...trainings[0], ...patch }] }, references, 'Current').overview.at(-1).actual, 0);
        }
    });
    check('missing recorded participant actuals are never substituted with planned counts', () => {
        const value = cohort(context, { ...empty, activities: [{ ...trainings[0], actualParticipantsMale: null, actualParticipantsFemale: undefined }] }, references, 'Current').overview.at(-1);
        assert.equal(value.target, 5); assert.equal(value.actual, 0);
    });
    check('slide 4 card order and table order match the edited template', () => {
        const fields = slide(4, report).template.fields;
        assert.deepEqual([45, 48, 51, 54, 57, 60].map(id => fields[`TextBox ${id}`]), ['1', '2', '3', '4', '1', '12']);
        const cells = slide(4, report).template.tables[0].cells;
        assert.equal(cells['1:0'], 'AD With Subprojects'); assert.equal(cells['6:0'], 'IP Participants Trained');
        assert.equal(cells['6:1'], '12'); assert.equal(cells['6:2'], '20');
    });
    check('slide 5 balance cards use exactly the signed subtraction of the three top cards', () => {
        const fields = slide(5, report).template.fields;
        assert.equal(fields['TextBox 32'], 'Alloted'); assert.equal(fields['TextBox 33'], '\u20b11,000.00');
        assert.equal(fields['TextBox 37'], '\u20b1600.00'); assert.equal(fields['TextBox 41'], '\u20b1400.00');
        assert.equal(fields['TextBox 49'], '\u20b1-400.00'); assert.equal(fields['TextBox 55'], '\u20b1-200.00');
    });
    check('supplemental budget and opening transactions cannot independently change snapshot balances', () => {
        const changed = { ...sources, subprojects: [{ ...project, details: [{ ...line, obligations: [{ date: '2025-12-01', amount: 90000 }, ...line.obligations], disbursements: [{ date: '2025-12-01', amount: 50000 }, ...line.disbursements] }, { ...line, id: 2, isSavings: true, amount: 900000, obligations: [], disbursements: [] }] }] };
        const fields = slide(5, presentation(context, { sources: changed, references })).template.fields;
        for (const id of [33, 37, 41, 49, 55]) assert.equal(fields[`TextBox ${id}`], slide(5, report).template.fields[`TextBox ${id}`]);
    });
    check('component and indicator cards show full pesos and signed Catch Up, never a thousands conversion or Math.abs', () => {
        const indicator = report.slides.find(row => row.key === 'Current/Production and Livelihood/Package 1/0');
        assert.equal(indicator.template.fields['FIELD obl_target'], '\u20b11,000.00');
        assert.equal(indicator.template.fields['FIELD obl_accomplishment'], '\u20b1600.00');
        assert.equal(indicator.template.fields['FIELD var_header'], 'CATCH UP');
        assert.equal(indicator.template.fields['FIELD var_obligation'], '\u20b1-400.00');
        assert.equal(indicator.template.fields['FIELD var_disbursement'], '\u20b1-600.00');
    });
    check('slide 3 remains the annual combined summary and slide 39 is not generated', () => {
        assert.equal(report.slides.filter(row => row.template.sourceSlide === 3).length, 1);
        assert(!report.slides.some(row => row.template.sourceSlide === 39 || row.key === 'financial-fund-summary'));
        const fields = slide(3, report).template.fields;
        assert(fields['Rate calculation note'].includes('obligation target'));
        assert(!slide(3, report).template.tables[0].cells['2:9']);
    });
    check('zero-denominator percentages use a plain dash across tables and cards, including unknown-year cases', () => {
        const sparse = presentation(context, { sources: empty, references });
        assert.equal(slide(3, sparse).template.tables[0].cells['2:1'], '-');
        assert.equal(slide(3, sparse).template.tables[0].cells['2:5'], '-');
        assert.equal(slide(4, sparse).template.tables[0].cells['1:3'], '-');
        assert(!JSON.stringify(sparse).includes('No Basis'));
        const unknown = presentation(context, { sources: { ...empty, otherProgramExpenses: [{ ...base, fundingYear: undefined, fundYear: 2026, id: 1, particulars: 'Unallocated', amount: 0, obligations: [{ amount: 100 }] }] }, references });
        assert.equal(slide(3, unknown).template.tables[0].cells['2:5'], '-');
    });
    check('source records and their independent actual dates/amounts remain unchanged', () => assert.equal(JSON.stringify(sources), original));
    console.log(`${passed} slide refinement checks passed`);
} finally { await server.close(); }

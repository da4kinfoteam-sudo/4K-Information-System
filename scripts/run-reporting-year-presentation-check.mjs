import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

globalThis.window = {};
const output = await mkdtemp(path.join(tmpdir(), '4kis-reporting-year-presentation-'));
const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] } });
let passed = 0;
const check = (name, run) => { run(); passed++; console.log(`PASS ${name}`); };
try {
    const { captureDashboardReportContext: capture } = await server.ssrLoadModule('/lib/dashboardReportContext.ts');
    const { buildConsolidatedDashboardReport: build } = await server.ssrLoadModule('/lib/consolidatedDashboardReport.ts');
    const { reportIndicatorChunks } = await server.ssrLoadModule('/lib/reportingYearPresentation.ts');
    const { EMPTY_LOD_DASHBOARD_DATA: emptyLod } = await server.ssrLoadModule('/lib/lodDashboardModel.ts');
    const { ouToRegionMap } = await server.ssrLoadModule('/constants.tsx');
    const all = { mode: 'all' }, values = (...items) => ({ mode: 'values', values: items });
    const access = { actorId: 'synthetic', operatingUnit: 'RPMO 1', dashboard: { view: true, allOus: true }, lod: { view: true, allOus: true }, gad: { view: true, allOus: true } };
    const references = [{ uid: 'FS-1', label: '4K Fund', is_active: true }];
    const args = { source: 'Physical', reportingYear: 2026, scope: { years: all, fundTypes: all, operatingUnits: all, tiers: values('Tier 1'), fundSources: all }, access, references, buildVersion: 'synthetic-only', now: new Date('2026-12-02T03:00:00Z') };
    const context = capture(args);
    const base = { fundingYear: 2026, operatingUnit: 'RPMO 1', fundType: 'Current', tier: 'Tier 1', status: 'Completed', workflow_status: 'APPROVED', fundSourceUid: 'FS-1' };
    const line = { id: 1, amount: 1000, expenseParticular: 'Synthetic Equipment', numberOfUnits: 1, pricePerUnit: 1000, isCompleted: true, actualNumberOfUnits: 1, actualDeliveryDate: '2026-08-01', deliveryDate: '2026-01-01', obligationMonth: '2026-02', disbursementMonth: '2026-03', obligations: [{ date: '2026-02-01', amount: 100 }], disbursements: [{ date: '2026-03-01', amount: 50 }] };
    const ipos = [1, 2, 3].map(id => ({ id, name: `Synthetic IPO ${id}`, region: ouToRegionMap['RPMO 1'], location: 'Barangay, Municipality, Province', ancestralDomainNo: `AD-${id}`, totalMembers: 20, totalFemaleMembers: 12, totalMaleMembers: 8, commodities: [] }));
    const subproject = { ...base, id: 1, name: 'Synthetic Current Package', packageType: 'Package 1', ipo_id: 1, indigenousPeopleOrganization: ipos[0].name, estimatedCompletionDate: '2026-01-01', actualCompletionDate: '2026-08-01', details: [line], actualMaleBeneficiaries: 2, actualFemaleBeneficiaries: 3, commodities: [] };
    const training = { ...base, id: 10, type: 'Training', name: 'Custom Training Title', component: 'Social Preparation', date: '2026-01-01', endDate: '2026-01-02', actualDate: '2026-08-01', participatingIpos: [ipos[0].name], participating_ipo_ids: [1], participantsMale: 10, participantsFemale: 10, actualParticipantsMale: 7, actualParticipantsFemale: 8, expenses: [line] };
    const sources = { subprojects: [subproject, { ...subproject, id: 2, fundingYear: 2025, fundType: 'Continuing', ipo_id: 2, indigenousPeopleOrganization: ipos[1].name, estimatedCompletionDate: '2025-01-01', details: [{ ...line, obligations: [{ date: '2026-04-01', amount: 9999 }] }] }], activities: [training, { ...training, id: 11, name: 'Another Custom Training Title' }, { ...training, id: 12, fundingYear: 2025, fundType: 'Continuing', component: 'Marketing and Enterprise', date: '2025-01-01', expenses: [] }], ipos, officeReqs: [], staffingReqs: [], otherProgramExpenses: [{ ...base, fundingYear: undefined, fundYear: 2026, id: 20, particulars: 'Synthetic Utilities', ...line }], marketingPartners: [] };
    const data = { sources, references,
        lod: { ...emptyLod, ipos, assessments: [{ id: 1, ipo_id: 3, year: 2026, computed_level: 5, total_score: 100, is_complete: true }] },
        gadAssessments: [{ operating_unit: 'RPMO 1', year: 2026, total_score: 17, answered_count: 22, status: 'Completed' }, { operating_unit: 'RPMO 2', year: 2025, total_score: 20, answered_count: 22, status: 'Completed' }],
    };
    const original = JSON.stringify(data), report = build(context, data);
    const slide = (source, result = report) => result.slides.find(row => row.template.sourceSlide === source);
    check('Current-only summaries cover source layouts 4-8 without Continuing values', () => {
        assert.equal(slide(4).template.fields['TextBox 48'], '1');
        assert.equal(slide(4).template.fields['TextBox 54'], '2');
        assert.equal(slide(5).template.fields['TextBox 37'], '\u20b1400.00');
        const changed = structuredClone(data); changed.sources.subprojects[1].details[0].obligations[0].amount = 55555;
        const comparison = build(context, changed);
        for (let source = 4; source <= 8; source++) assert.deepEqual(slide(source), slide(source, comparison));
    });
    check('all Current component/indicator slides precede all Continuing slides', () => {
        const indicators = report.slides.filter(row => /^(Current|Continuing)\//.test(row.key));
        const firstContinuing = indicators.findIndex(row => row.key.startsWith('Continuing/'));
        assert(firstContinuing > 0); assert(indicators.slice(0, firstContinuing).every(row => row.key.startsWith('Current/')));
        assert(indicators.slice(firstContinuing).every(row => row.key.startsWith('Continuing/')));
    });
    check('package and training groups use three-indicator native layouts and canonical names', () => {
        const packageSlide = report.slides.find(row => row.key.includes('/Package 1/0'));
        assert.equal(packageSlide.template.sourceSlide, 11);
        assert.equal(packageSlide.template.fields['FIELD pi3_name'], 'Number of Subprojects');
        const trainings = report.slides.filter(row => row.key.includes('/Social Preparation/Trainings/'));
        assert.equal(trainings.length, 1); assert.equal(trainings[0].template.fields['FIELD pi1_accomplishment'], '2');
        assert(!trainings[0].title.includes('Custom'));
    });
    check('one/two/three and continuation layouts preserve every canonical leaf without duplication', () => {
        for (let count = 0; count <= 8; count++) {
            const leaves = Array.from({ length: count }, (_, index) => index), chunks = reportIndicatorChunks(leaves);
            assert.deepEqual(chunks.flatMap(row => row.indicators), leaves);
            assert(chunks.every(row => row.indicators.length <= 3));
            assert.deepEqual(chunks.map(row => row.sourceSlide), chunks.map(row => row.indicators.length >= 3 ? 11 : row.indicators.length === 2 ? 12 : 10));
        }
    });
    check('financial-only items and manual template sections are retained', () => {
        const other = report.slides.find(row => row.title === 'Other Expenses');
        assert.equal(other.template.variant, 'financial-only');
        assert(!Object.keys(other.template.fields).some(key => key.startsWith('FIELD pi') || key === 'FIELD var_physical'));
        for (const source of [2, 49, 50, 51]) assert(slide(source));
        assert(!slide(39));
        assert.equal(slide(3).template.tables[0].cells['2:0'], 'Current FY 2026');
        assert.equal(slide(3).template.tables[0].cells['3:0'], 'Continuing FY 2025');
    });
    check('PIMME uses RY assessments without previous-year fallback or funding coupling', () => {
        assert.equal(slide(45).template.fields['Text 8'], '1');
        assert.equal(slide(45).template.fields['Text 17'], '17.00 / 20');
        const changed = build(capture({ ...args, scope: { ...args.scope, tiers: values('Tier 2') } }), data);
        for (const key of ['Text 8', 'Text 11', 'Text 14', 'Text 17']) assert.equal(slide(45).template.fields[key], slide(45, changed).template.fields[key]);
    });
    check('LOD includes year R assessed IPO without a linked project', () => {
        assert.equal(slide(40).template.fields['Text 8'], '1'); assert.equal(slide(40).template.fields['Text 11'], '1');
        assert.equal(slide(40).template.fields.Subtitle, 'Assessment Year 2026');
    });
    check('GAD financial and membership figures include Current only', () => {
        assert.equal(slide(45).template.fields['TextBox 47'], '\u20b1400.00');
        assert.equal(slide(46).template.fields['Text 8'], '20');
        assert(!report.slides.some(row => /gad.*2025/i.test(row.key)));
    });
    check('identical explicit contexts give identical report slides across all entry points', () => {
        for (const source of ['Physical', 'Financial', 'GAD', 'IPO Level of Development', 'Farm Productivity and Income']) assert.deepEqual(build(capture({ ...args, source }), data).slides, report.slides);
    });
    check('denied GAD and LOD sections expose no values or sample slides', () => {
        const denied = build(capture({ ...args, access: { ...access, gad: { view: false, allOus: false }, lod: { view: false, allOus: false } } }), data);
        assert(!denied.slides.some(row => row.template.sourceSlide >= 40 && row.template.sourceSlide <= 42));
        assert(!denied.slides.some(row => row.template.sourceSlide >= 45 && row.template.sourceSlide <= 48));
    });
    check('GAD supplemental activities keep actuals but exclude target participant counts', () => {
        const adjusted = { ...data, sources: { ...sources, subprojects: [], otherProgramExpenses: [], activities: [{ ...training, isSavings: true }] } };
        const result = build(context, adjusted), totals = slide(47, result).template.tables[0].cells;
        assert.equal(totals['5:4'], '0'); assert.equal(totals['5:5'], '1');
        assert.equal(totals['5:6'], '0'); assert.equal(totals['5:7'], '0'); assert.equal(totals['5:8'], '7');
    });
    check('missing participant actuals remain unreported rather than becoming a zero accomplishment', () => {
        const result = build(context, { ...data, sources: { ...sources, activities: [{ ...training, actualParticipantsMale: null, actualParticipantsFemale: null }] } });
        assert.equal(slide(48, result).template.fields['Text 14'], 'Not Reported');
        assert.equal(slide(48, result).template.tables[0].cells['1:2'], 'Not Reported');
        assert.equal(slide(47, result).template.tables[0].cells['5:8'], 'Not Reported');
    });
    check('Own OU LOD does not trust an overbroad in-memory assessment registry', () => {
        const foreign = { id: 99, name: 'Outside Scope', region: ouToRegionMap['RPMO 2'] };
        const ownContext = capture({ ...args, access: { ...access, dashboard: { view: true, allOus: false } } });
        const result = build(ownContext, { ...data, lod: { ...data.lod, ipos: [...ipos, foreign], assessments: [...data.lod.assessments, { id: 99, ipo_id: 99, year: 2026, computed_level: 5, total_score: 100, is_complete: true }] } });
        assert.equal(slide(40, result).template.fields['Text 8'], '1');
    });
    const sections = [{ id: 1, title: 'Configured Organizational Component', weight: 40, order: 1 }, { id: 2, title: 'Configured Social Services Component', weight: 5, order: 2 }];
    const questions = [{ id: 1, section_id: 1, text: 'Configured question one', order: 1 }, { id: 2, section_id: 2, text: 'Configured question two', order: 1 }];
    const choices = [{ id: 1, question_id: 1, points: 2 }, { id: 2, question_id: 1, points: 4 }, { id: 3, question_id: 2, points: 4 }];
    const configured = build(context, { ...data, lod: { ...emptyLod, ipos, sections, questions, choices,
        assessments: [{ id: 1, ipo_id: 3, year: 2026, computed_level: 4, is_complete: true, questionnaire_version_id: 1 }],
        answers: [{ id: 1, assessment_id: 1, question_id: 1, choice_id: 1 }, { id: 2, assessment_id: 1, question_id: 2, choice_id: 3 }],
        versions: [{ id: 1, version_number: 1, effective_year: 2026, config: { sections, questions, choices, levels: [] } }],
    } });
    check('LOD export uses configured names and bound component percentages, not raw weighted totals', () => {
        assert.deepEqual(slide(41, configured).charts[0].categories, sections.map(row => row.title));
        assert.deepEqual(slide(41, configured).charts[0].series[0].values, [50, 100]);
    });
    check('report creation does not change business source objects', () => assert.equal(JSON.stringify(data), original));
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    const emptySources = { subprojects: [], activities: [], ipos: [], officeReqs: [], staffingReqs: [], otherProgramExpenses: [], marketingPartners: [] };
    const variants = {
        sparse: build(context, { sources: emptySources, references, lod: emptyLod, gadAssessments: [] }),
        actualOnly: build(context, { ...data, sources: { ...emptySources, ipos, subprojects: [{ ...subproject, isSavings: true }], activities: [{ ...training, isRealignment: true }] } }),
        singleOu: build(capture({ ...args, scope: { ...args.scope, operatingUnits: values('RPMO 1') } }), data),
    };
    const fullPesoLine = { ...line, amount: 300000000, pricePerUnit: 300000000, obligations: [{ date: '2026-02-01', amount: 200000000 }], disbursements: [{ date: '2026-03-01', amount: 150000000 }] };
    variants.fullPeso = build(context, { ...data, sources: { ...emptySources, ipos, subprojects: [{ ...subproject, details: [fullPesoLine] }], otherProgramExpenses: [{ ...base, fundingYear: undefined, fundYear: 2026, id: 20, particulars: 'Large Financial-only Expense', ...fullPesoLine }] } });
    check('large full-peso amounts preserve signs and are not divided by one thousand', () => {
        const packageSlide = variants.fullPeso.slides.find(row => row.key === 'Current/Production and Livelihood/Package 1/0');
        assert.equal(packageSlide.template.fields['FIELD obl_target'], '\u20b1300,000,000.00');
        assert.equal(packageSlide.template.fields['FIELD obl_accomplishment'], '\u20b1200,000,000.00');
        assert.equal(packageSlide.template.fields['FIELD var_obligation'], '\u20b1-100,000,000.00');
        assert.equal(packageSlide.template.fields['FIELD var_header'], 'CATCH UP');
    });
    const undatedSources = { ...sources, subprojects: [{ ...subproject, details: [{ ...line, obligations: [{ date: '2026-02-01', amount: 100 }, { amount: 60 }], disbursements: [{ date: '2026-03-01', amount: 50 }, ...Array.from({ length: 6 }, (_, index) => ({ amount: index % 2 ? -10 : 20, date: index % 2 ? 'March' : undefined }))] }] }], activities: [], otherProgramExpenses: [] };
    const undated = build(context, { ...data, sources: undatedSources });
    check('undated evidence is visible, paginated, editable and excluded from GAD and annual subtotals', () => {
        assert.equal(slide(5, undated).template.fields['TextBox 37'], '\u20b1100.00*');
        assert.equal(slide(5, undated).template.fields['TextBox 41'], '\u20b150.00*');
        assert.equal(slide(45, undated).template.fields['TextBox 47'], '\u20b1100.00*');
        assert(slide(5, undated).title.endsWith('*'));
        const evidence = undated.slides.filter(row => row.key.startsWith('year-allocation/'));
        assert.equal(evidence.length, 2); assert.equal(evidence.flatMap(row => row.template.tables[0].body.rows).length, 7);
        assert(evidence.every(row => row.template.tables[0].body.rows.every(cells => cells[5] === '[Manual]')));
        assert(evidence[0].template.fields['Panel heading'].includes('Dated subtotals'));
        assert.equal(undatedSources.subprojects[0].details[0].disbursements.length, 7);
    });
    const ous = Object.keys(ouToRegionMap).filter(ou => /^RPMO /.test(ou));
    const nationalIpos = ous.map((ou, index) => ({ ...ipos[0], id: index + 100, name: `National Synthetic IPO ${index + 1}`, region: ouToRegionMap[ou], ancestralDomainNo: `NAD-${index}` }));
    const nationalSources = {
        ...emptySources, ipos: nationalIpos,
        subprojects: nationalIpos.flatMap((ipo, index) => [
            { ...subproject, id: index + 100, operatingUnit: ous[index], ipo_id: ipo.id, indigenousPeopleOrganization: ipo.name, details: [{ ...line, id: index + 100 }] },
            { ...subproject, id: index + 200, operatingUnit: ous[index], fundingYear: 2025, fundType: 'Continuing', estimatedCompletionDate: '2025-01-01', ipo_id: ipo.id, indigenousPeopleOrganization: ipo.name, details: [{ ...line, id: index + 200 }] },
        ]),
        activities: [...nationalIpos.map((ipo, index) => ({ ...training, id: index + 100, operatingUnit: ous[index], participating_ipo_ids: [ipo.id], participatingIpos: [ipo.name], expenses: [{ ...line, id: index + 100 }] })), { ...training, id: 900, type: 'Activity', name: 'Consultation', component: 'Marketing and Enterprise' }],
        officeReqs: [500, 501].map(id => ({ ...base, fundingYear: undefined, fundYear: 2026, id, equipment: `Synthetic Equipment ${id}`, uacsCode: '50604050-00', numberOfUnits: 3, pricePerUnit: 1000, physicalDeliveryDate: '2026-01-01', obligationDate: '2026-01-01', actualDate: '2026-08-01' })),
        staffingReqs: [600, 601, 602].map(id => ({ ...base, fundingYear: undefined, fundYear: 2026, id, personnelPosition: `Synthetic Staff Position ${id}`, component: 'Program Management', annualSalary: 12000, obligationDate: '2026-01-01', actualDate: '2026-08-01', expenses: [{ ...line, id: `staff-${id}`, objectType: 'MOOE', uacsCode: '50211990-00' }] })),
        otherProgramExpenses: [700, 701].map(id => ({ ...base, fundingYear: undefined, fundYear: 2026, id, particulars: `Synthetic Other Expense ${id}`, ...line, uacsCode: '50299050-00' })),
    };
    const national = build(context, {
        sources: nationalSources, references, uacsCodes: { MOOE: { Services: { '50211990-00': 'Other Professional Services', '50299050-00': 'Other Expenses' } }, CO: { Equipment: { '50604050-00': 'Office Equipment' } } },
        lod: { ...emptyLod, ipos: nationalIpos, assessments: nationalIpos.map((ipo, index) => ({ id: index + 100, ipo_id: ipo.id, year: 2026, computed_level: index % 5 + 1, total_score: 100, is_complete: true })) },
        gadAssessments: ous.map((ou, index) => ({ operating_unit: ou, year: 2026, total_score: [0, 6, 12, 20][index % 4], answered_count: 22, status: 'Completed' })),
    });
    check('national variant preserves all four PIMME classifications in native chart data', () => {
        assert.equal(slide(45, national).charts[0].categories.length, 4);
        assert.equal(slide(40, national).template.fields['Text 8'], String(ous.length));
    });
    check('national PM slides stay grouped and the retired appropriation slide is omitted', () => {
        assert.equal(national.slides.filter(row => row.title === 'Staffing Requirements').length, 1);
        assert.equal(national.slides.find(row => row.title === 'Staffing Requirements').template.fields['FIELD pi1_target'], '3');
        assert.equal(national.slides.find(row => row.title === 'Office Requirements').template.fields['FIELD pi1_target'], '6');
        assert.equal(national.slides.filter(row => row.title === 'Other Expenses').length, 1);
        assert(!national.slides.some(row => row.template.sourceSlide === 39));
    });
    for (const [name, variant] of Object.entries({ ...variants, national, configured, undated })) await writeFile(path.join(output, `${name}.json`), JSON.stringify(variant, null, 2));
    console.log(`${passed} Reporting Year presentation checks passed; slides=${report.slides.length}; artifacts=${output}`);
} finally { await server.close(); }

import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] } });
let checks = 0;
const check = (name, run) => { run(); checks++; console.log(`PASS ${name}`); };
const deepFreeze = value => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; };
try {
    const { captureDashboardReportContext: capture, reportSectionScope, reportFileStem, reportExtractionLabel } = await server.ssrLoadModule('/lib/dashboardReportContext.ts');
    const { allSelection: all, selectedValues: selected, dashboardScopeKey } = await server.ssrLoadModule('/lib/dashboardScope.ts');
    const { hydrateDashboardReportSources: hydrate, prepareDashboardReportSources: prepare } = await server.ssrLoadModule('/lib/dashboardReportSources.ts');
    const { buildConsolidatedDashboardReport: build } = await server.ssrLoadModule('/lib/consolidatedDashboardReport.ts');
    const { EMPTY_LOD_DASHBOARD_DATA: emptyLod } = await server.ssrLoadModule('/lib/lodDashboardModel.ts');
    const { UNSPECIFIED_FUND_SOURCE_FILTER } = await server.ssrLoadModule('/lib/fundSources.ts');
    const references = [{ uid: 'FS-1', label: '4K Fund', is_active: true }, { uid: 'FS-2', label: 'Renamed Rice', is_active: false }];
    const access = { actorId: '1', operatingUnit: 'RPMO 1', dashboard: { view: true, allOus: true }, lod: { view: true, allOus: true }, gad: { view: true, allOus: true } };
    const scope = { years: selected(['2026']), operatingUnits: all(), tiers: all(), fundTypes: all(), fundSources: all() };
    const options = { source: 'Physical', scope, references, access, buildVersion: '1.9.3', now: new Date('2026-11-30T04:00:00Z'), physical: { asOfMonth: 8 } };
    const context = capture(options);
    const base = { operatingUnit: 'RPMO 1', fundingYear: 2026, tier: 'Tier 1', fundType: 'Current', status: 'Completed', workflow_status: 'APPROVED', actualCompletionDate: '2026-09-14', estimatedCompletionDate: '2026-09-01', fundSourceUid: 'FS-1', commodities: [] };
    const line = { id: 11, type: 'Equipment', particulars: 'Equipment', expenseParticular: 'Equipment', uacsCode: '123', deliveryDate: '2026-09-01', obligationMonth: '2026-08', disbursementMonth: '2026-09', numberOfUnits: 1, pricePerUnit: 100.25, unitOfMeasure: 'unit', isCompleted: true, actualDeliveryDate: '2026-09-14', actualNumberOfUnits: 1, obligations: [{ id: 1, date: '2026-08-01', amount: 30 }], disbursements: [{ id: 2, date: '2026-09-01', amount: 10 }] };
    const ipo = { id: 1, name: 'Test IPO', region: 'Region I (Ilocos Region)', location: 'Barangay, Municipality, Province', ancestralDomainNo: 'AD-1', totalMembers: 21, totalMaleMembers: 10, totalFemaleMembers: 11, isWomenLed: true, commodities: [] };
    const sources = { subprojects: [{ ...base, id: 1, uid: 'SP-1', name: 'Test Subproject', indigenousPeopleOrganization: ipo.name, ipo_id: 1, details: [line], actualFemaleBeneficiaries: 3, actualMaleBeneficiaries: 2 }], activities: [], ipos: [ipo], officeReqs: [], staffingReqs: [], otherProgramExpenses: [], marketingPartners: [] };
    const before = JSON.stringify(sources);
    deepFreeze(sources);
    const loaded = hydrate(sources, [{ id: 100, entity_type: 'subproject_detail', parent_id: 1, item_id: 11, obligation_date: '2026-08-01', amount: 50.25 }], [{ id: 101, entity_type: 'subproject_detail', parent_id: 1, item_id: 11, disbursement_date: '2026-09-01', amount: 20.15 }]);
    check('central actuals override embedded arrays without mutating parents', () => {
        assert.equal(loaded.subprojects[0].details[0].obligations[0].amount, 50.25);
        assert.equal(loaded.subprojects[0].details[0].disbursements[0].amount, 20.15);
        assert.equal(JSON.stringify(sources), before);
    });
    check('missing central rows retain legacy actuals', () => assert.deepEqual(hydrate(sources, [], []).subprojects[0].details[0].disbursements, line.disbursements));
    check('signed and net-zero central entries are not dropped', () => {
        const result = hydrate(sources, [], [{ id: 3, entity_type: 'subproject_detail', parent_id: 1, item_id: 11, disbursement_date: '2026-01-01', amount: 5 }, { id: 4, entity_type: 'subproject_detail', parent_id: 1, item_id: 11, disbursement_date: '2026-01-01', amount: -5 }]);
        assert.equal(result.subprojects[0].details[0].disbursements.length, 2);
    });
    check('frozen context preserves typed multi-selection', () => {
        const years = selected(['2025', '2026']);
        const multi = capture({ ...options, scope: { ...scope, years, operatingUnits: selected(['RPMO 1', 'RPMO 2']) } });
        assert.deepEqual(multi.scope.years.values, ['2025', '2026']);
        assert(Object.isFrozen(multi.scope.years.values));
        assert.equal(multi.labels.operatingUnits, 'RPMO 1, RPMO 2');
        assert.throws(() => multi.scope.years.values.push('2027'));
    });
    check('Own OU clamps source scope and invalid assignments fail closed', () => {
        const own = capture({ ...options, access: { ...access, dashboard: { view: true, allOus: false } } });
        assert.deepEqual(own.scope.operatingUnits, selected(['RPMO 1']));
        assert.throws(() => capture({ ...options, access: { ...access, operatingUnit: '', dashboard: { view: true, allOus: false } } }));
    });
    check('GAD and LOD module visibility intersects shared OU scope', () => {
        const restricted = capture({ ...options, scope: { ...scope, operatingUnits: selected(['RPMO 2']) }, access: { ...access, gad: { view: true, allOus: false }, lod: { view: false, allOus: false } } });
        assert.deepEqual(reportSectionScope(restricted, 'gad').operatingUnits, selected([]));
        assert.equal(reportSectionScope(restricted, 'lod'), null);
    });
    check('invalid empty and malformed years are not widened', () => {
        assert.throws(() => capture({ ...options, scope: { ...scope, years: selected([]) } }));
        assert.throws(() => capture({ ...options, scope: { ...scope, years: selected(['20xx']) } }));
        assert.throws(() => capture({ ...options, gad: { year: 2.5 } }));
        assert.throws(() => capture({ ...options, lod: { year: 'Latest' } }));
    });
    check('legacy source matching is not remapped to default 4K Fund', () => {
        const legacy = { ...sources, subprojects: [{ ...sources.subprojects[0], fundSourceUid: null, fundSource: null }] };
        assert.equal(prepare(legacy, { ...scope, fundSources: selected([UNSPECIFIED_FUND_SOURCE_FILTER]) }, references).filteredData.subprojects.length, 1);
        assert.equal(prepare(legacy, { ...scope, fundSources: selected(['FS-1']) }, references).filteredData.subprojects.length, 0);
    });
    check('generic and financial approval policies stay separate', () => {
        const candidate = { ...sources, subprojects: [{ ...sources.subprojects[0], workflow_status: 'PENDING' }] };
        const result = prepare(candidate, scope, references);
        assert.equal(result.filteredData.subprojects.length, 0);
        assert.equal(result.financialSourceData.subprojects.length, 1);
    });
    const assessment = { operating_unit: 'RPMO 1', year: 2026, total_score: 17, answered_count: 22, status: 'Completed' };
    const data = { sources: loaded, references, lod: { ...emptyLod, ipos: [{ ...ipo, id: 999, name: 'Assessed Without A DCF Link' }], assessments: [{ id: 99, ipo_id: 999, year: 2026, is_complete: true, computed_level: 5, total_score: 100 }] }, gadAssessments: [assessment] };
    const report = build(context, data);
    check('all five dashboard sections are included', () => {
        for (const key of ['physical-scorecard', 'financial-snapshot', 'gad-attribution-2026', 'lod-overview', 'fpi-income']) assert(report.slides.some(slide => slide.key === key), key);
    });
    check('LOD includes assessed IPOs without linked funding records', () => {
        const overview = report.slides.find(slide => slide.key === 'lod-overview');
        assert.equal(overview.metrics.find(metric => metric.label === 'High-Performing IPOs').value, '1');
        assert.equal(overview.metrics.find(metric => metric.label === 'Assessed IPOs').value, '1');
    });
    check('financial precision uses actual confirmed amounts', () => {
        const amounts = report.slides.find(slide => slide.key === 'financial-snapshot').metrics.map(metric => metric.value);
        assert(amounts.some(amount => amount.includes('50.25')));
        assert(amounts.some(amount => amount.includes('20.15')));
    });
    check('equal complete context gives identical content from five entry points', () => {
        for (const source of ['Physical', 'Financial', 'IPO Level of Development', 'GAD', 'Farm Productivity and Income']) {
            const candidate = build(capture({ ...options, source }), data);
            assert.deepEqual(candidate.slides, report.slides);
            assert.equal(candidate.fileName, report.fileName);
        }
    });
    check('denied modules do not require data or expose their figures', () => {
        const denied = build(capture({ ...options, access: { ...access, lod: { view: false, allOus: true }, gad: { view: false, allOus: true } } }), { sources: loaded, references });
        assert(denied.slides.some(slide => slide.key === 'gad-unavailable'));
        assert(!denied.slides.some(slide => slide.key.startsWith('gad-attribution')));
        assert(!JSON.stringify(denied).includes('Assessed Without A DCF Link'));
    });
    check('required authorized missing data fails instead of pretending empty', () => {
        assert.throws(() => build(context, { sources: loaded, references }), /PIMME/);
        assert.throws(() => build(context, { sources: loaded, references, gadAssessments: [] }), /LOD/);
    });
    check('PIMME missing is unavailable and a real zero remains zero', () => {
        const zero = build(context, { ...data, gadAssessments: [{ ...assessment, total_score: 0 }] });
        assert.equal(zero.slides.find(slide => slide.key === 'gad-assessment-2026').metrics.find(metric => metric.label === 'Average PIMME Score').value, '0 / 20');
        assert.match(zero.slides.find(slide => slide.key === 'gad-attribution-2026').metrics.find(metric => metric.label === 'Attributed Obligations').value, /0\.00/);
        const missing = build(context, { ...data, gadAssessments: [] });
        assert.equal(missing.slides.find(slide => slide.key === 'gad-assessment-2026').metrics.find(metric => metric.label === 'Average PIMME Score').value, 'Not Available');
        assert.equal(missing.slides.find(slide => slide.key === 'gad-attribution-2026').metrics.find(metric => metric.label === 'Attributed Obligations').value, 'Not Available');
    });
    check('multiple Fund Years produce distinct GAD annual blocks', () => {
        const multi = build(capture({ ...options, scope: { ...scope, years: selected(['2025', '2026']) } }), data);
        assert(multi.slides.some(slide => slide.key === 'gad-attribution-2025'));
        assert(multi.slides.some(slide => slide.key === 'gad-attribution-2026'));
    });
    check('overview exports only cards and charts, without detailed tables or duplicate summaries', () => {
        assert.equal(report.overviewOnly, true);
        assert.equal(report.slides.length, 17);
        assert(report.slides.every(slide => !slide.table && slide.layout !== 'table'));
        for (const key of ['highlights', 'physical-periods', 'physical-monitoring', 'gad-membership-2026', 'gad-physical-2026', 'gad-inclusion-2026', 'lod-records', 'lod-monitoring', 'fpi-commodities', 'fpi-markets', 'scad-registry', 'takeaways']) assert(!report.slides.some(slide => slide.key === key), key);
    });
    check('large monitoring registries change summary counts but never grow the deck', () => {
        const candidate = build(context, { ...data, lod: { ...emptyLod, ipos: Array.from({ length: 57 }, (_, i) => ({ ...ipo, id: 1000 + i, name: `IPO ${i + 1}` })) } });
        assert.equal(candidate.slides.length, report.slides.length);
        assert.equal(candidate.slides.find(slide => slide.key === 'lod-overview').metrics.find(metric => metric.label === 'For Assessment').value, '57');
        assert(!JSON.stringify(candidate.slides).includes('IPO 57'));
    });
    check('context labels and filenames do not use sample regional details', () => {
        assert(!/Cagayan Valley|Ueshima|AGYAMAN/.test(JSON.stringify(report)));
        assert(!/[<>:"/\\|?*]/.test(reportFileStem(context)));
        assert.match(reportExtractionLabel(context.extractedAt), /12:00.*UTC\+08:00/);
        assert.equal(dashboardScopeKey(context.scope), dashboardScopeKey(scope));
    });
    check('report preparation never mutates input business records', () => assert.equal(JSON.stringify(sources), before));
    console.log(`${checks} consolidated report model checks passed.`);
} finally { await server.close(); }

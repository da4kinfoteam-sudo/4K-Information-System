import assert from 'node:assert/strict';
import { createServer } from 'vite';

const requests = [], tables = {};
let failTable = '', failCohort = '', enabled = true;
const client = { from(table) {
    const filters = [];
    const evaluate = () => {
        requests.push({ table, filters: structuredClone(filters) });
        if (failTable === table && (!failCohort || filters.some(filter => filter.field === 'fundType' && filter.value.includes(failCohort)))) return { data: null, error: new Error('Synthetic read failure') };
        return { error: null, data: (tables[table] ?? []).filter(row => filters.every(filter => filter.kind === 'legacy' ? row.fundSourceUid == null || row.fundSourceUid === '' : filter.kind === 'in' ? filter.value.includes(row[filter.field]) : filter.kind === 'gte' ? row[filter.field] >= filter.value : filter.kind === 'lte' ? row[filter.field] <= filter.value : row[filter.field] === filter.value)) };
    };
    const query = {
        select() { return query; }, order() { return query; },
        eq(field, value) { filters.push({ kind: 'eq', field, value }); return query; },
        in(field, value) { filters.push({ kind: 'in', field, value }); return query; },
        gte(field, value) { filters.push({ kind: 'gte', field, value }); return query; },
        lte(field, value) { filters.push({ kind: 'lte', field, value }); return query; },
        or(expression) { assert.equal(expression, 'fundSourceUid.is.null,fundSourceUid.eq.""'); filters.push({ kind: 'legacy' }); return query; },
        range(start, end) { const result = evaluate(); return Promise.resolve({ ...result, data: result.data?.slice(start, end + 1) }); },
        then(resolve, reject) { return Promise.resolve(evaluate()).then(resolve, reject); },
    };
    return query;
} };
globalThis.__consolidatedReadClient = () => enabled ? client : null;
const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] }, plugins: [{
    name: 'consolidated-read-only-client', enforce: 'pre',
    resolveId(id) { if (id.replace(/\\/g, '/').endsWith('/supabaseClient')) return '\0consolidated-client'; },
    load(id) { if (id === '\0consolidated-client') return 'export const supabase=globalThis.__consolidatedReadClient();'; },
}] });
try {
    const { loadDashboardReportSources } = await server.ssrLoadModule('/lib/scopedDataFetch.ts');
    const { dashboardDataScope, selectedValues: values } = await server.ssrLoadModule('/lib/dashboardScope.ts');
    const references = [{ uid: 'FS-1', label: '4K Fund', is_active: true }];
    const base = { id: 1, operatingUnit: 'RPMO 1', fundingYear: 2026, tier: 'Tier 1', fundType: 'Current', fundSourceUid: 'FS-1', details: [], expenses: [] };
    tables.subprojects = [{ ...base, id: 1 }, { ...base, id: 2, operatingUnit: 'RPMO 2' }, { ...base, id: 3, fundingYear: 2025 }];
    tables.activities = [{ ...base, id: 10, type: 'Training' }];
    tables.ipos = [{ id: 5, region: 'Region I (Ilocos Region)', name: 'Authorized IPO' }, { id: 6, region: 'Region II (Cagayan Valley)', name: 'Different OU IPO' }];
    tables.marketing_partners = [{ id: 7, region: 'Region I (Ilocos Region)', marketingLinkages: [] }, { id: 8, region: 'Region II (Cagayan Valley)', marketingLinkages: [] }];
    const scope = { years: values(['2026']), operatingUnits: values(['RPMO 1']), tiers: values(['Tier 1']), fundTypes: values(['Current']), fundSources: values(['FS-1']) };
    const request = dashboardDataScope(scope, 'consolidated_dashboard_report', true, 1);
    const result = await loadDashboardReportSources(request, references);
    assert.deepEqual(result.subprojects.map(row => row.id), [1]);
    assert.deepEqual(result.activities.map(row => row.id), [10]);
    assert.deepEqual(result.ipos.map(row => row.id), [5]);
    assert.deepEqual(result.marketingPartners.map(row => row.id), [7]);
    const business = new Set(['subprojects', 'activities', 'office_requirements', 'staffing_requirements', 'other_program_expenses']);
    for (const entry of requests.filter(row => business.has(row.table))) {
        for (const [field, expected] of [['operatingUnit', ['RPMO 1']], ['tier', ['Tier 1']], ['fundType', ['Current']], [entry.table === 'subprojects' || entry.table === 'activities' ? 'fundingYear' : 'fundYear', [2026]]]) assert(entry.filters.some(filter => filter.field === field && filter.kind === 'in' && JSON.stringify(filter.value) === JSON.stringify(expected)), `${entry.table}:${field}`);
    }
    assert(!requests.some(row => /^ref_|^reference_|^deadlines$|^budget_ceilings$|^gida_|^elcac_|^activity_monitoring/.test(row.table)), 'no unrelated reference/media fetches');
    for (const entry of requests.filter(row => row.table.startsWith('financial_'))) assert(entry.filters.some(filter => filter.field === 'parent_id' && filter.kind === 'in'), 'financial entries remain parent-ID scoped');
    failTable = 'subprojects';
    await assert.rejects(() => loadDashboardReportSources(request, references), /Synthetic read failure/);
    failTable = '';
    await assert.rejects(() => loadDashboardReportSources({ ...request, requestedBy: null }, references), /Sign in/);
    requests.length = 0;
    const missing = await loadDashboardReportSources({ ...request, canViewAllOus: false, operatingUnit: '', operatingUnits: [] }, references);
    assert.equal(missing.subprojects.length, 0);
    assert.equal(requests.length, 0, 'missing Own OU causes no broad read');
    globalThis.window = {};
    const { captureDashboardReportContext } = await server.ssrLoadModule('/lib/dashboardReportContext.ts');
    const { loadConsolidatedDashboardReport } = await server.ssrLoadModule('/lib/consolidatedReportLoader.ts');
    const context = captureDashboardReportContext({ source: 'Financial', reportingYear: 2026, scope, references, buildVersion: 'synthetic-only', access: { actorId: '1', operatingUnit: 'RPMO 1', dashboard: { view: true, allOus: true }, gad: { view: false, allOus: false }, lod: { view: false, allOus: false } } });
    tables.subprojects.push({ ...base, id: 30, fundingYear: 2025, fundType: 'Continuing' }, { ...base, id: 31, fundingYear: 2026, fundType: 'Continuing' });
    tables.reference_uacs = [{ id: 'u1', objectType: 'CO', particular: 'Equipment', uacsCode: '50604050-00', description: 'Office Equipment' }];
    await loadConsolidatedDashboardReport(context, references);
    assert.equal(requests.filter(row => row.table === 'reference_uacs').length, 1, 'the shared BP classification reference is read once per export, not once per funding cohort');
    for (const table of business) {
        const reads = requests.filter(row => row.table === table);
        const pairs = new Set();
        for (const read of reads) {
            const yearColumn = ['subprojects', 'activities'].includes(table) ? 'fundingYear' : 'fundYear';
            const years = read.filters.find(row => row.field === yearColumn).value;
            const types = read.filters.find(row => row.field === 'fundType').value;
            assert.equal(years.length, 1); assert.equal(types.length, 1);
            const pair = `${years[0]}:${types[0]}`; pairs.add(pair);
            assert(['2026:Current', '2025:Continuing'].includes(pair), `${table} never requests a crossed funding pair`);
        }
        assert.deepEqual([...pairs].sort(), ['2025:Continuing', '2026:Current']);
    }
    assert.equal(requests.filter(row => row.table === 'ipos').length, 1, 'shared authorized registry is reused within this export');
    assert.equal(requests.filter(row => row.table === 'marketing_partners').length, 1, 'shared OU marketing data is reused within this export');
    failTable = 'activities'; failCohort = 'Continuing';
    await assert.rejects(() => loadConsolidatedDashboardReport(context, references), /Synthetic read failure/, 'second-cohort failure must not yield a partial report');
    failTable = ''; failCohort = '';
    failTable = 'reference_uacs';
    await assert.rejects(() => loadConsolidatedDashboardReport(context, references), /Synthetic read failure/, 'missing UACS reference must not silently misclassify BP appropriation');
    failTable = '';
    const controller = new AbortController(); controller.abort(); requests.length = 0;
    await assert.rejects(() => loadConsolidatedDashboardReport(context, references, controller.signal));
    assert.equal(requests.length, 0, 'cancelled export does not start another source fetch');
    console.log('PASS report source loading is funding/OU/UID bounded, parent-ledger scoped, read-only and fails closed.');
} finally { await server.close(); delete globalThis.__consolidatedReadClient; }

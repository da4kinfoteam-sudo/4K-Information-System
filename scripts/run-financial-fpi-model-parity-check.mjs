import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const baseline = '3a64bea45862bf0587896c053c03fc459dddcd14';
const financialFile = 'components/dashboards/FinancialDashboard.tsx';
const farmFile = 'components/dashboards/FarmProductivityDashboard.tsx';
const original = file => execFileSync('git', ['show', `${baseline}:${file}`], { cwd: root, encoding: 'utf8' });
const financialSource = original(financialFile);
const farmSource = original(farmFile);
const financialOutputs = [
    'items', 'totals', 'componentRows', 'ouRows', 'monthly', 'adjustmentRows', 'savingsChart',
    'realignmentChart', 'obligationRate', 'disbursementEfficiency', 'unobligated', 'undisbursed', 'totalAdjustments',
];

// Execute the original declarations with a factory-only memo shim, never a dashboard mount.
function declarations(source, names) {
    const file = ts.createSourceFile('baseline.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found = new Map();
    const visit = node => {
        if (ts.isVariableDeclaration(node) && names.includes(node.name.getText(file))) {
            const name = node.name.getText(file);
            assert(!found.has(name), `Ambiguous baseline declaration: ${name}`);
            found.set(name, `const ${node.getText(file)};`);
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return names.map(name => {
        assert(found.has(name), `Missing baseline declaration: ${name}`);
        return found.get(name);
    }).join('\n');
}

const oracle = `
import { collectFinancialLineItems, FINANCIAL_COMPONENTS } from './lib/financialAggregation';
import { ouToRegionMap } from './constants';
import { isTransferAccomplishmentActive } from './lib/budgetItemTransferRules';
import { isParentExcludedFromTargets } from './lib/budgetLineAdjustments';
import { calculateMarketLinkageSales, createEmptyMarketQuantityTotals } from './lib/marketSalesAggregation';
import { parseLocation } from './components/LocationPicker';
export { buildFinancialDashboardModel } from './lib/financialDashboardModel';
export { buildFarmProductivityModel } from './lib/farmProductivityModel';
const useMemo = <T,>(factory: () => T, dependencies?: unknown[]) => factory();
export function originalFinancial({ data, selectedYear, selectedOu, selectedTier, selectedFundType }) {
    ${declarations(financialSource, ['MONTHS', 'COMPONENT_COLORS', 'rate', 'adjustmentType', 'lineLabel', 'aggregate', 'filters', ...financialOutputs.slice(0, 6), 'adjustmentChart', ...financialOutputs.slice(6)])}
    return { ${financialOutputs.join(', ')} };
}
export function originalFarm({ subprojects, ipos, marketingPartners, selectedYear, selectedYears, selectedOu, selectedTier, selectedFundType }) {
    ${declarations(farmSource, ['toNumber', 'normalizeText', 'normalizeKey', 'percent', 'ratio', 'kgToMt', 'clampPercent', 'getDateYear', 'getMonthIndex', 'matchesYear', 'getCommodityKey', 'getIpoKey', 'getSubprojectIpoName', 'getMatchingIpo', 'getFallbackTargetYield', 'analytics'])}
    return analytics;
}
`;

function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
    }
    return value;
}

const scope = { selectedYear: '2026', selectedOu: 'NPMO', selectedTier: 'Tier 1', selectedFundType: 'Current' };
const parent = { fundingYear: 2026, fundYear: 2026, operatingUnit: 'NPMO', tier: 'Tier 1', fundType: 'Current', workflow_status: 'APPROVED', status: 'Ongoing' };
const line = (id, extra = {}) => ({ id, amount: 100.125, expenseParticular: `Line ${id}`, obligationMonth: '2026-01-01', disbursementMonth: '2026-02-01', ...extra });
const commodity = (name, extra = {}) => ({ typeName: 'Crop', name, area: 2, averageYield: 200, actualYield: 250, marketingPercentage: 70, foodSecurityPercentage: 60, income: 75.25, ...extra });
const project = (id, extra = {}) => ({ ...parent, id, uid: `SP-${id}`, name: `Project ${id}`, indigenousPeopleOrganization: 'IPO A', ipo_id: 1, location: 'Brgy. One, Town, Province', estimatedCompletionDate: '2026-01-31', actualCompletionDate: '2027-02-28', details: [line(`d-${id}`)], subprojectCommodities: [commodity('Rice')], ...extra });
const activity = (id, extra = {}) => ({ ...parent, id, type: 'Training', name: `Activity ${id}`, component: 'Social Preparation', expenses: [line(`e-${id}`)], ...extra });
const emptyData = () => ({ subprojects: [], trainings: [], otherActivities: [], officeReqs: [], staffingReqs: [], otherProgramExpenses: [], ipos: [] });
const ipo = { id: 1, name: 'IPO A', region: 'Cagayan Valley', location: 'Town, Province', commodities: [{ type: 'Crop', particular: 'Rice', yield: 25 }, { type: 'Crop', particular: 'Corn', yield: 30 }] };
const link = (extra = {}) => ({ ipoName: 'IPO A', negotiationStatus: 'Agreed', agreementDate: '2026-03-01', agreedQuantityValue: 10, agreedPricePerKg: 2.5, unitOfMeasure: 'KG', ...extra });
const partner = (id, links, extra = {}) => ({ id, companyName: `Market ${id}`, region: 'Cagayan Valley', commodityNeeds: [], marketingLinkages: links, ...extra });

const signed = line('signed', { obligations: [{ id: 'o1', date: '2025-01-02', amount: 40.125 }, { id: 'o2', date: '2026-02-02', amount: -40.125 }], disbursements: [{ id: 'p1', date: '2027-03-02', amount: 15.75 }] });
const tagged = [
    line('savings', { isSavings: true }),
    line('realignment', { isRealignment: true }),
    line('cancelled', { isCancelled: true, isSavings: true }),
    line('replaced', { isSuperseded: true, isRealignment: true }),
];
const mixedData = {
    ...emptyData(),
    subprojects: [
        project(1, { details: [signed, ...tagged, null, line('zero', { amount: 0, actualObligationAmount: -2, actualObligationDate: 'invalid' }), line('planned', { targetScheduleVersion: 2, targetObligationSchedules: [{ id: 't1', month: '2026-06-01', amount: 40 }], targetDisbursementSchedules: [] })] }),
        project(2, { status: 'Cancelled', details: [line('cancelled-parent', { obligations: [{ date: '2026-01-01', amount: 5 }] })] }),
        project(3, { status: 'Proposed', details: [line('proposed-cancel', { isCancelled: true })] }),
        project(4, { budgetItemTransferId: 'pending', workflow_status: 'PENDING' }),
        project(5, { budgetItemTransferId: 'applied', isTransferTargetExcluded: true }),
        project(6, { workflow_status: null, isSavings: true }),
        project(7, { operatingUnit: 'RFO 02', fundingYear: 2025, tier: 'Tier 2', fundType: 'Continuing' }),
    ],
    trainings: [activity(11), activity(12, { workflow_status: 'PENDING' })],
    otherActivities: [activity(13, { type: 'Activity', component: 'Marketing and Enterprise' })],
    officeReqs: [{ ...parent, id: 21, equipment: 'Printer', pricePerUnit: 5.25, numberOfUnits: 3, actualObligationAmount: 2.75 }],
    staffingReqs: [{ ...parent, id: 31, personnelPosition: 'Staff', annualSalary: 120.125 }, { ...parent, id: 32, personnelPosition: 'Staff 2', expenses: [line(3201, { obligationDate: '2026-04-01' })] }],
    otherProgramExpenses: [{ ...parent, id: 41, particulars: 'Utilities', amount: 90.25, actualDisbursementJan: 2, actualDisbursementDec: 3 }],
    ipos: [ipo],
};
const farmData = {
    subprojects: [
        project(1, { subprojectCommodities: [commodity('Rice'), commodity('Corn', { area: 6, averageYield: 0, actualYield: 100, marketingPercentage: -5, foodSecurityPercentage: 120 }), commodity('Pig', { typeName: 'Livestock', area: 10, income: 0 })] }),
        project(2, { ipo_id: 999, indigenousPeopleOrganization: ' ipo a ', subprojectCommodities: [commodity('Rice', { area: 0, averageYield: 0, income: -3 }), commodity('Corn', { area: 0, income: 100 })], actualCompletionDate: undefined, estimatedCompletionDate: 'invalid' }),
        project(3, { isRealignment: true }),
        project(4, { status: 'Cancelled' }),
        project(5, { budgetItemTransferId: 'pending', workflow_status: 'PENDING' }),
        project(6, { budgetItemTransferId: 'applied', isTransferTargetExcluded: true }),
        project(7, { ipo_id: undefined, indigenousPeopleOrganization: 'Missing IPO', location: 'Online', subprojectCommodities: [commodity('Rice', { averageYield: 0, actualYield: NaN, area: Infinity })] }),
        project(8, { subprojectCommodities: [] }),
    ],
    ipos: [ipo],
    marketingPartners: [
        partner(1, [link({ commodityName: 'Rice', commodityType: 'Crop' }), link(), link({ agreementDate: '2025-04-01', unitOfMeasure: 'sack' }), link({ agreementDate: 'invalid' }), link({ negotiationStatus: 'Negotiating' }), link({ agreedQuantityValue: 0 })]),
        partner(2, [link({ negotiationStatus: 'Contract Signed', unitOfMeasure: 'head', commodityName: 'Pig', commodityType: 'Livestock' })]),
        partner(3, [link({ ipoName: 'Unmatched IPO', unitOfMeasure: 'invalid', agreedPricePerKg: 0 })], { region: 'Other Region' }),
        partner(4, [link()], { commodityNeeds: [{ name: 'No Match' }] }),
    ],
};

const directory = await mkdtemp(path.join(tmpdir(), '4kis-financial-fpi-parity-'));
let comparisons = 0;
try {
    const output = path.join(directory, 'models.mjs');
    const bundled = await build({
        stdin: { contents: oracle, resolveDir: root, sourcefile: 'baseline-model-oracles.ts', loader: 'ts' },
        bundle: true, platform: 'node', format: 'esm', outfile: output, logLevel: 'silent', metafile: true,
        plugins: [{
            name: 'no-database-client',
            setup(builder) {
                builder.onResolve({ filter: /supabaseClient$/ }, () => ({ path: 'offline', namespace: 'parity' }));
                builder.onLoad({ filter: /.*/, namespace: 'parity' }, () => ({ contents: 'export const supabase = null;' }));
            },
        }],
    });
    const models = await import(pathToFileURL(output).href);
    function compare(name, input, current, old) {
        deepFreeze(input);
        const before = structuredClone(input);
        const expected = old(input);
        const actual = current(input);
        assert.deepStrictEqual(actual, expected, name);
        assert.deepStrictEqual(current(input), actual, `${name}: repeatability`);
        assert.deepStrictEqual(input, before, `${name}: input mutation`);
        comparisons++;
        return actual;
    }
    for (const [name, data] of [['empty', emptyData()], ['five-domain', mixedData]]) {
        for (const filters of [scope, { ...scope, selectedYear: 'All', selectedOu: 'All', selectedTier: 'All', selectedFundType: 'All' }, { ...scope, selectedYear: '2025' }, { ...scope, selectedOu: 'RFO 02' }]) {
            compare(`Financial ${name} ${JSON.stringify(filters)}`, { data: structuredClone(data), ...filters }, models.buildFinancialDashboardModel, models.originalFinancial);
        }
    }
    // Invalid/duplicate legacy staffing IDs already use Date.now in the shared normalizer.
    // Control only that ambient clock so the unchanged fallback can be compared exactly.
    const realNow = Date.now;
    try {
        Date.now = () => 1795996800000;
        compare('Financial legacy staffing identity', {
            ...scope,
            data: { ...emptyData(), staffingReqs: [{ ...parent, id: 33, expenses: [line(undefined), line(1), line(1)] }] },
        }, models.buildFinancialDashboardModel, models.originalFinancial);
    } finally {
        Date.now = realNow;
    }
    for (const selectedYears of [undefined, ['2026'], ['2025', '2026'], [], ['2027']]) {
        for (const selectedYear of ['2026', 'All']) {
            compare(`FPI years ${selectedYear}/${selectedYears}`, { ...structuredClone(farmData), ...scope, selectedYear, selectedYears }, models.buildFarmProductivityModel, models.originalFarm);
        }
    }
    compare('FPI empty', { subprojects: [], ipos: [], marketingPartners: [], ...scope }, models.buildFarmProductivityModel, models.originalFarm);
    compare('FPI missing IPO registry', { ...structuredClone(farmData), ipos: [], ...scope }, models.buildFarmProductivityModel, models.originalFarm);
    compare('FPI no investment scope', { ...structuredClone(farmData), ...scope, selectedYear: '2024', selectedOu: 'RFO 02' }, models.buildFarmProductivityModel, models.originalFarm);
    for (const [index, subproject] of farmData.subprojects.entries()) {
        compare(`FPI isolated project ${index}`, { subprojects: [structuredClone(subproject)], ipos: [structuredClone(ipo)], marketingPartners: [], ...scope }, models.buildFarmProductivityModel, models.originalFarm);
    }
    const financial = models.buildFinancialDashboardModel(deepFreeze({ data: structuredClone(mixedData), ...scope }));
    assert(financial.items.some(item => item.line.id === 'signed' && item.obli === 0));
    assert.equal(financial.monthly[0].obligation - financial.items.filter(item => item.line.id !== 'signed').reduce((sum, item) => sum + item.obligationByMonth[0], 0), 40.125);
    assert(financial.adjustmentRows.some(row => row.type === 'Replaced'));
    assert.equal(financial.totalAdjustments, financial.totals.savings + financial.totals.realignment + financial.totals.cancelled);
    const farm = models.buildFarmProductivityModel(deepFreeze({ ...structuredClone(farmData), ...scope }));
    assert(farm.commoditySummaries.every(row => row.ipos instanceof Set && row.subprojects instanceof Set));
    assert(farm.marketingRows.some(row => !row.ipo));
    assert(farm.marketingRows.some(row => row.unitOfMeasure === 'head'));
    assert(farm.commodityRows.some(row => row.foodSecurityYieldKg === row.actualYieldKg - row.marketedYieldKg));
    assert.equal(farm.monthlyIncome[1], farm.commodityRows.filter(row => row.subproject.actualCompletionDate).reduce((sum, row) => sum + row.subprojectIncome, 0));
    for (const [file, builder] of [[financialFile, 'buildFinancialDashboardModel'], [farmFile, 'buildFarmProductivityModel']]) {
        const source = await readFile(path.join(root, file), 'utf8');
        assert(source.includes(`useMemo(() => ${builder}({`), `${file} must use its builder`);
        const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
        const buttons = [];
        const visit = node => {
            if (ts.isJsxElement(node) && node.openingElement.tagName.getText(parsed) === 'button'
                && node.getText(parsed).includes('Download Report')) buttons.push(node);
            ts.forEachChild(node, visit);
        };
        visit(parsed);
        assert.equal(buttons.length, 1, `${file}: one shared-report button`);
        const onClick = buttons[0].openingElement.attributes.properties.find(attribute =>
            ts.isJsxAttribute(attribute) && attribute.name.getText(parsed) === 'onClick');
        const expression = onClick.initializer.expression;
        assert(ts.isArrowFunction(expression), `${file}: callback must not receive a click event`);
        const handlerSource = ts.transpileModule(`(${expression.getText(parsed)})`, {
            compilerOptions: { target: ts.ScriptTarget.ES2022 },
        }).outputText;
        const makeHandler = new Function('onDownloadReport', `return ${handlerSource}`);
        const calls = [];
        makeHandler((...args) => calls.push(args))({ type: 'click' });
        assert.deepStrictEqual(calls, [[]], `${file}: report callback receives no settings/event`);
        assert.doesNotThrow(() => makeHandler(undefined)(), `${file}: callback remains optional`);
    }
    const farmComponent = await readFile(path.join(root, farmFile), 'utf8');
    const excelHandler = value => declarations(value, ['handleDownloadExcel']).replace(/\r\n/g, '\n');
    assert.equal(excelHandler(farmComponent), excelHandler(farmSource), 'FPI: existing Excel export changed');
    const financialComponent = await readFile(path.join(root, financialFile), 'utf8');
    assert(!/financialPowerPoint|PptxGenJS|exportPptx|isPowerPointExporting|powerPointExportMessage/.test(financialComponent), 'Financial: obsolete PPT-only path remains');
    for (const file of ['lib/financialDashboardModel.ts', 'lib/farmProductivityModel.ts']) {
        const source = await readFile(path.join(root, file), 'utf8');
        assert(!/from ['"]react|\buseMemo\b|\buseEffect\b|\bwindow\b|\bdocument\b/.test(source), `${file}: framework/UI dependency`);
    }
    assert(!Object.keys(bundled.metafile.inputs).some(file => file.includes('dashboards/')), 'Parity must not import dashboard components');
    console.log(`Financial/FPI parity: ${comparisons} frozen-input differential fixtures passed; repeatability and builder wiring verified (baseline ${baseline}).`);
    console.log('Shared report callbacks pass; FPI Excel handler matches baseline; Financial standalone PPT path removed.');
} finally {
    await rm(directory, { recursive: true, force: true });
}

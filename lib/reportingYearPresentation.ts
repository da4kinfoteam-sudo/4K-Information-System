import { operatingUnits, ouToRegionMap, type RefFundSource } from '../constants';
import { FINANCIAL_COMPONENTS, collectFinancialLineItems } from './financialAggregation';
import { buildReportingYearCohort, reportDateYear, summarizeAnnualFinancials, type AnnualFinancialSummary, type ReportMeasure, type ReportingYearCohortModel } from './reportingYearReportModel';
import { isParentExcludedFromTargets } from './budgetLineAdjustments';
import { reportCohortScope, reportExtractionLabel, reportFileStem, reportSectionScope } from './dashboardReportContext';
import { prepareDashboardReportSources, type DashboardReportSources } from './dashboardReportSources';
import { selectionValues } from './dashboardScope';
import { buildGadDashboardModel, type GadAssessmentSummary } from './gadDashboardModel';
import { calculateGadAttribution, summarizeGadAttribution } from './gadAttribution';
import { buildLodDashboardModel, buildLodDashboardMetrics, type LodDashboardData } from './lodDashboardModel';
import { buildFarmProductivityModel } from './farmProductivityModel';
import type { ConsolidatedDashboardReport, DashboardReportContext, ReportChart, ReportSlide } from './consolidatedReportTypes';
import type { BpUacsCodes } from './bpFormsBudget';

type Fields = NonNullable<ReportSlide['template']>['fields'];
type TablePatch = NonNullable<NonNullable<ReportSlide['template']>['tables']>[number];
export interface ReportingYearPresentationData { sources: DashboardReportSources; references: RefFundSource[]; uacsCodes?: BpUacsCodes; lod?: LodDashboardData; gadAssessments?: GadAssessmentSummary[] }
const number = (value: number, digits = 0) => value.toLocaleString('en-PH', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const money = (value: number) => `\u20b1${number(value, 2)}`;
const rate = (actual: number, target: number) => target === 0 ? 'No Basis' : `${number(actual / target * 100, 1)}%`;
const chart = (title: string, type: ReportChart['type'], categories: string[], series: ReportChart['series'], unit?: string): ReportChart => ({ title, type, categories, series, unit });
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const cumulative = (values: number[]) => { let total = 0; return values.map(value => total += value); };
const marked = (f: Pick<AnnualFinancialSummary, 'unallocatedActuals'>, value: string, stage?: 'Obligation' | 'Disbursement') =>
    f.unallocatedActuals.some(entry => !stage || entry.stage === stage) ? `${value}*` : value;
const financialFields = (f: AnnualFinancialSummary): Fields => ({
    'FIELD obl_target': money(f.obligationTarget / 1000), 'FIELD obl_accomplishment': marked(f, money(f.obligation / 1000), 'Obligation'), 'FIELD obl_pct': marked(f, rate(f.obligation, f.obligationTarget), 'Obligation'),
    'FIELD disb_target': money(f.disbursementTarget / 1000), 'FIELD disb_accomplishment': marked(f, money(f.disbursement / 1000), 'Disbursement'), 'FIELD disb_pct': marked(f, rate(f.disbursement, f.disbursementTarget), 'Disbursement'),
    'FIELD var_obligation': marked(f, money((f.obligation - f.obligationTarget) / 1000), 'Obligation'), 'FIELD var_disbursement': marked(f, money((f.disbursement - f.disbursementTarget) / 1000), 'Disbursement'),
    'FIELD obl_header': 'OBLIGATION\n(BEDS 1)', 'FIELD disb_header': 'DISBURSEMENT\n(BEDS 3)',
});
const cells = (rows: Array<Array<string | number>>, start = 0): Record<string, string> => Object.fromEntries(rows.flatMap((row, r) => row.map((value, c) => [`${r + start}:${c}`, String(value)])));
const relevant = (primary: ReportMeasure, f: AnnualFinancialSummary) => f.hasFinancialActivity || primary.target !== 0 || primary.actual !== 0
    || [f.activeBudget, f.obligationTarget, f.disbursementTarget, f.obligation, f.disbursement, f.openingObligation, f.openingDisbursement, f.cancelled].some(value => value !== 0);

export function reportIndicatorChunks<T>(indicators: T[]) {
    const chunks = indicators.length ? Array.from({ length: Math.ceil(indicators.length / 3) }, (_, index) => indicators.slice(index * 3, index * 3 + 3)) : [[]];
    return chunks.map(indicators => ({ indicators, sourceSlide: indicators.length >= 3 ? 11 : indicators.length === 2 ? 12 : 10 }));
}

export function buildReportingYearPresentation(context: DashboardReportContext, data: ReportingYearPresentationData): ConsolidatedDashboardReport {
    const current = buildReportingYearCohort(context, data.sources, data.references, 'Current', data.uacsCodes);
    const continuing = buildReportingYearCohort(context, data.sources, data.references, 'Continuing', data.uacsCodes);
    const R = context.reportingYear, f = current.financial, slides: ReportSlide[] = [];
    const scopeTitle = `FY ${R} Current`;
    const add = (sourceSlide: number, key: string, section: string, title: string, fields: Fields = {}, charts: ReportChart[] = [], tables: TablePatch[] = [], notes: string[] = []) => {
        slides.push({ key, section, title, layout: 'overview', charts, notes,
            template: { sourceSlide, fields: { ...(sourceSlide === 49 || sourceSlide === 50 ? {} : { Title: title }), ...fields }, tables } });
    };
    const extraction = reportExtractionLabel(context.extractedAt);
    add(1, 'cover', '4K Information System', 'Performance Report', {
        Subtitle: `${context.labels.operatingUnits}\nReporting Year ${R}`,
        'Text 6': `${context.labels.tiers}, ${context.labels.fundSources}\nExtracted ${extraction}\n4KIS ${context.buildVersion}`,
    });
    add(2, 'where-we-are', 'Operating Unit Overview', 'WHERE WE ARE', { 'FIELD operating_unit_period': `${context.labels.operatingUnits}, Reporting Year ${R}` });
    const annualRows = [current, continuing].map(cohort => [
        `${cohort.fundType} FY ${cohort.fundYear}`, cohort.primary.target ? '100%' : 'No Basis', rate(cohort.primary.actual, cohort.primary.target),
        money(cohort.financial.obligationTarget), marked(cohort.financial, money(cohort.financial.obligation), 'Obligation'), marked(cohort.financial, rate(cohort.financial.obligation, cohort.financial.obligationTarget), 'Obligation'),
        money(cohort.financial.disbursementTarget), marked(cohort.financial, money(cohort.financial.disbursement), 'Disbursement'), marked(cohort.financial, rate(cohort.financial.disbursement, cohort.financial.disbursementTarget), 'Disbursement'),
    ]);
    const summed = (key: keyof AnnualFinancialSummary) => Number(current.financial[key]) + Number(continuing.financial[key]);
    const combinedEvidence = { unallocatedActuals: [...f.unallocatedActuals, ...continuing.financial.unallocatedActuals] };
    const primaryTarget = current.primary.target + continuing.primary.target, primaryActual = current.primary.actual + continuing.primary.actual;
    annualRows.push(['Both Fund Types', primaryTarget ? '100%' : 'No Basis', rate(primaryActual, primaryTarget), money(summed('obligationTarget')), marked(combinedEvidence, money(summed('obligation')), 'Obligation'), marked(combinedEvidence, rate(summed('obligation'), summed('obligationTarget')), 'Obligation'), money(summed('disbursementTarget')), marked(combinedEvidence, money(summed('disbursement')), 'Disbursement'), marked(combinedEvidence, rate(summed('disbursement'), summed('disbursementTarget')), 'Disbursement')]);
    add(3, 'annual-fund-types', 'Performance Summary', 'Annual Performance Summary by Fund Type', {
        'FIELD operating_unit_period': `${context.labels.operatingUnits}, Reporting Year ${R}`,
        'FIELD annual_reporting_basis': `Actuals and financial target schedules: January-December ${R}. Continuing physical targets retain their original basis. Amounts in Philippine pesos.`,
    }, [], [{ cells: cells(annualRows, 2) }]);
    add(4, 'physical-scorecard', 'Physical Performance', `Physical Performance, ${scopeTitle}`, Object.fromEntries(current.overview.map((row, index) => [`TextBox ${[45, 48, 51, 54, 57, 60][index]}`, number(row.actual)])), [], [{ cells: cells(current.overview.map(row => [row.label, number(row.actual), number(row.target), rate(row.actual, row.target)]), 1) }]);
    add(5, 'financial-snapshot', 'Financial Performance', `Financial Performance, ${scopeTitle}`, {
        'TextBox 33': money(f.allocation), 'TextBox 34': 'Original target allocation', 'TextBox 37': marked(f, money(f.obligation), 'Obligation'), 'TextBox 38': `${marked(f, rate(f.obligation, f.allocation), 'Obligation')} of target allocation`,
        'TextBox 41': marked(f, money(f.disbursement), 'Disbursement'), 'TextBox 42': `${marked(f, rate(f.disbursement, f.obligation))} of annual obligations`,
        'TextBox 43': 'Funding Pathway (PHP million)', 'TextBox 49': marked(f, money(f.unobligated), 'Obligation'), 'TextBox 50': `Opening Obligations: ${marked(f, money(f.openingObligation), 'Obligation')}`,
        'TextBox 55': marked(f, money(f.undisbursed)), 'TextBox 56': `Opening Disbursements: ${marked(f, money(f.openingDisbursement), 'Disbursement')}`,
    }, [chart('Funding Pathway', 'bar', ['Allocation', 'Obligations', 'Disbursements'], [{ name: 'PHP million', values: [f.allocation, f.obligation, f.disbursement].map(value => value / 1_000_000) }], 'PHP million')]);
    const componentFinancials = FINANCIAL_COMPONENTS.map(component => current.financialByComponent[component]);
    add(6, 'financial-components', 'Financial Performance', `Financial Performance by Component, ${scopeTitle}`, {
        'TextBox 17': `Annual transactions: January-December ${R}. Amounts in PHP; chart axis in millions.`,
    }, [chart('Allocation, Obligations and Disbursements', 'bar', [...FINANCIAL_COMPONENTS], ['allocation', 'obligation', 'disbursement'].map(key => ({ name: { allocation: 'Allocation', obligation: 'Obligations', disbursement: 'Disbursements' }[key]!, values: componentFinancials.map(row => Number(row[key])) })), 'PHP')], [{ cells: cells([
        ['Allocation', ...[...componentFinancials, f].map(row => money(row.allocation))],
        ['Obligations', ...[...componentFinancials, f].map(row => marked(row, money(row.obligation), 'Obligation'))],
        ['Disbursements', ...[...componentFinancials, f].map(row => marked(row, money(row.disbursement), 'Disbursement'))],
        ['Obligation Rate (Allocation)', ...[...componentFinancials, f].map(row => marked(row, rate(row.obligation, row.allocation), 'Obligation'))],
        ['Disbursement Rate (Obligations)', ...[...componentFinancials, f].map(row => marked(row, rate(row.disbursement, row.obligation)))],
    ], 1) }]);
    const adjustments = f.savings + f.realignment + f.cancelled;
    add(7, 'financial-adjustments', 'Financial Performance', `Budget Adjustments, ${scopeTitle}`, {
        'Text 7': money(f.savings), 'Text 10': money(f.realignment), 'Text 13': money(f.cancelled), 'Text 16': money(adjustments), 'TextBox 30': `Composition of Adjustments (${money(adjustments)})`,
    }, [chart('Budget Adjustments', 'doughnut', ['Savings', 'Realignment', 'Cancelled'], [{ name: 'Amount', values: [f.savings, f.realignment, f.cancelled] }], 'PHP')]);
    const peak = (values: number[]) => values.indexOf(Math.max(...values));
    add(8, 'financial-monthly', 'Financial Performance', `Monthly Financial Trends, ${scopeTitle}`, {
        'TextBox 26': marked(f, money(f.obligation), 'Obligation'), 'TextBox 29': marked(f, money(f.disbursement), 'Disbursement'), 'TextBox 32': marked(f, money(Math.max(...f.obligationByMonth)), 'Obligation'), 'TextBox 33': `Obligations, ${months[peak(f.obligationByMonth)]}`,
        'TextBox 34': marked(f, money(Math.max(...f.disbursementByMonth)), 'Disbursement'), 'TextBox 35': `Disbursements, ${months[peak(f.disbursementByMonth)]}`,
    }, [chart('Monthly Actuals', 'bar', months, [{ name: 'Obligations', values: f.obligationByMonth }, { name: 'Disbursements', values: f.disbursementByMonth }], 'PHP'), chart('Cumulative Annual Actuals', 'line', months, [{ name: 'Obligations', values: cumulative(f.obligationByMonth) }, { name: 'Disbursements', values: cumulative(f.disbursementByMonth) }], 'PHP')]);
    for (const cohort of [current, continuing]) {
        const evidence = cohort.financial.unallocatedActuals;
        for (let offset = 0; offset < evidence.length; offset += 5) {
            const rows = evidence.slice(offset, offset + 5).map(entry => [entry.operatingUnit, entry.item, entry.stage, entry.recordedDate, money(entry.amount), '[Manual]']);
            add(6, `year-allocation/${cohort.fundType}/${offset}`, 'Financial Performance', `Financial Year Allocation, FY ${cohort.fundYear} ${cohort.fundType}`, {
                'Panel heading': '* Dated subtotals exclude these amounts. Allocate years manually before final use.',
                'TextBox 17': 'Unknown years are not Fund Year. Original records are unchanged; allocation is manual in this report.',
            }, [], [{ cells: cells([['OU', 'Item', 'Stage', 'Recorded Date / Month', 'Unallocated Amount', 'Allocation Year']]), body: { start: 1, count: 5, rows },
                bounds: { y: 2.25, height: 4.25, columnWidths: [1, 2.6, 1.15, 1.5, 1.5, 1.3] } }]);
        }
    }

    const block = (cohort: ReportingYearCohortModel) => {
        for (const [index, component] of FINANCIAL_COMPONENTS.entries()) {
            const primary = cohort.primaryByComponent[component], financial = cohort.financialByComponent[component];
            if (!relevant(primary, financial)) continue;
            const metadata = `${component}, FY ${cohort.fundYear} ${cohort.fundType}`;
            add([9, 17, 26, 30][index], `${cohort.fundType}/${component}/summary`, component, `${component} Summary`, {
                ...financialFields(financial), 'TextBox 18': metadata,
                'FIELD pi1_pct': rate(primary.actual, primary.target), 'FIELD var_physical': number(primary.actual - primary.target),
            });
            for (const group of cohort.indicators.filter(row => row.component === component)) {
                if (group.key === 'Program Management/Other Expenses') {
                    add(10, `${cohort.fundType}/${group.key}/0`, component, group.title, {
                        ...financialFields(group.financial), 'TextBox 18': metadata,
                    }, [], [], [metadata, 'Grouped Other Expenses. Financial figures in thousands of PHP; no physical indicator applies.']);
                    slides[slides.length - 1].template!.variant = 'financial-only';
                    continue;
                }
                reportIndicatorChunks(group.indicators).forEach(({ indicators, sourceSlide }, chunk) => {
                    const fields: Fields = { ...(chunk === 0 ? financialFields(group.financial) : {}), 'TextBox 18': metadata };
                    for (let i = 0; i < 3; i++) {
                        const row = indicators[i];
                        fields[`FIELD pi${i + 1}_name`] = row?.label ?? 'Physical Output Not Recorded';
                        fields[`FIELD pi${i + 1}_target`] = row ? number(row.target) : 'Not Available';
                        fields[`FIELD pi${i + 1}_accomplishment`] = row ? number(row.actual) : 'Not Available';
                        fields[`FIELD pi${i + 1}_pct`] = row ? rate(row.actual, row.target) : 'No Basis';
                        fields[`FIELD var_pi${i + 1}`] = row ? number(row.actual - row.target) : 'Not Available';
                    }
                    fields['FIELD var_physical'] = indicators[0] ? number(indicators[0].actual - indicators[0].target) : 'Not Available';
                    // Template variance captions refer to sample indicators; replace them with the actual labels.
                    const caption = (label?: string) => !label ? '' : /Ancestral Domains/i.test(label) ? 'ADs' : /IPOs/i.test(label) ? 'IPOs' : /Participants/i.test(label) ? 'Participants' : /Subprojects/i.test(label) ? 'Subprojects' : /Trainings/i.test(label) ? 'Trainings' : /Activities/i.test(label) ? 'Activities' : 'Output';
                    fields['TextBox 62'] = caption(indicators[0]?.label); fields['TextBox 64'] = caption(indicators[1]?.label); fields['TextBox 66'] = caption(indicators[2]?.label);
                    if (chunk > 0) for (const key of Object.keys(financialFields(group.financial))) fields[key] = key.endsWith('header') ? (key.includes('obl') ? 'OBLIGATION\n(BEDS 1)' : 'DISBURSEMENT\n(BEDS 3)') : 'See First Slide';
                    add(sourceSlide, `${cohort.fundType}/${group.key}/${chunk}`, component, `${group.title}${chunk ? ' (Continued)' : ''}`, fields, [], [], [metadata, 'Financial figures in thousands of PHP. Shared group financials occur only on the first continuation.']);
                });
            }
        }
    };
    block(current); block(continuing);

    const financialSummaryCells: Record<string, string> = {};
    const appropriation = (cohort: ReportingYearCohortModel) => [cohort.appropriation.personnelServices, cohort.appropriation.mooe, cohort.appropriation.capitalOutlay, cohort.appropriation.totalAppropriation, cohort.appropriation.allotment];
    const combinedAppropriation = appropriation(current).map((amount, index) => amount + appropriation(continuing)[index]);
    for (const row of [4, 6, 7]) combinedAppropriation.forEach((amount, index) => { financialSummaryCells[`${row}:${index + 1}`] = money(amount / 1000); });
    [current, continuing].forEach((cohort, index) => {
        financialSummaryCells[`${index + 2}:0`] = `${cohort.fundType} FY ${cohort.fundYear}`;
        appropriation(cohort).forEach((amount, column) => { financialSummaryCells[`${index + 2}:${column + 1}`] = money(amount / 1000); });
        financialSummaryCells[`${index + 2}:6`] = marked(cohort.financial, money(cohort.financial.obligation / 1000), 'Obligation');
        financialSummaryCells[`${index + 2}:7`] = marked(cohort.financial, rate(cohort.financial.obligation, cohort.appropriation.allotment), 'Obligation');
        financialSummaryCells[`${index + 2}:8`] = marked(cohort.financial, money(cohort.financial.disbursement / 1000), 'Disbursement');
        financialSummaryCells[`${index + 2}:9`] = marked(cohort.financial, rate(cohort.financial.disbursement, cohort.financial.obligation));
    });
    financialSummaryCells['4:6'] = marked(combinedEvidence, money(summed('obligation') / 1000), 'Obligation'); financialSummaryCells['4:8'] = marked(combinedEvidence, money(summed('disbursement') / 1000), 'Disbursement'); financialSummaryCells['4:9'] = marked(combinedEvidence, rate(summed('disbursement'), summed('obligation')));
    financialSummaryCells['4:7'] = marked(combinedEvidence, rate(summed('obligation'), combinedAppropriation[4]), 'Obligation');
    for (const row of [6, 7]) { financialSummaryCells[`${row}:6`] = marked(combinedEvidence, money(summed('closingObligation') / 1000), 'Obligation'); financialSummaryCells[`${row}:7`] = marked(combinedEvidence, rate(summed('closingObligation'), combinedAppropriation[4]), 'Obligation'); financialSummaryCells[`${row}:8`] = marked(combinedEvidence, money(summed('closingDisbursement') / 1000), 'Disbursement'); financialSummaryCells[`${row}:9`] = marked(combinedEvidence, rate(summed('closingDisbursement'), summed('closingObligation'))); }
    financialSummaryCells['5:8'] = '[Manual]';
    add(39, 'financial-fund-summary', 'Financial Performance', 'Financial Summary by Fund Type', {
        'FIELD fund_summary_context': `${context.labels.operatingUnits}, RY ${R}, GAA No. [Manual]. Amounts in thousands of PHP`,
    }, [], [{ cells: financialSummaryCells }], ['Appropriation uses the same planned budget lines as BP Forms. UACS 50211990-00 (Other Professional Services) is shown under Personnel Services instead of MOOE in this presentation only. Allotment equals total appropriation. GAA number and prior-year payment classification remain manual. Cumulative and overall rows repeat the combined basis and closing actuals; do not add them to the annual subtotal.']);

    const lodScope = reportSectionScope(context, 'lod');
    if (lodScope && (lodScope.operatingUnits.mode === 'all' || lodScope.operatingUnits.values.length)) {
        if (!data.lod) throw new Error('LOD assessment data was not loaded.');
        const allowedLodOus = selectionValues(lodScope.operatingUnits), allowedLodRegions = allowedLodOus && new Set(allowedLodOus.map(ou => ouToRegionMap[ou]).filter(Boolean));
        const scopedLod = { ...data.lod, ipos: data.lod.ipos.filter(ipo => !allowedLodRegions || allowedLodRegions.has(ipo.region)) };
        const lod = buildLodDashboardMetrics(buildLodDashboardModel(scopedLod, String(R)), { regionFilter: 'All', provinceFilter: 'All', statusFilter: 'All', levelFilter: 'All' });
        const subtitle = `Assessment Year ${R}`;
        add(40, 'lod-overview', 'IPO Level of Development', 'Level of Development', {
            Subtitle: subtitle, 'Text 8': number(lod.metrics.assessedTotal), 'Text 11': number(lod.metrics.highPerforming), 'Text 15': number(lod.forAssessmentRows.length), 'Text 18': number(lod.incompleteRows.length), 'Text 21': number(lod.droppedRows.length),
        }, [chart('LOD Distribution', 'bar', lod.levelDistribution.map(row => row.name), [{ name: 'IPOs', values: lod.levelDistribution.map(row => row.count) }])]);
        const components = lod.componentAverages.filter(row => row.percent !== null);
        add(41, 'lod-components', 'IPO Level of Development', 'LOD Component Performance', { Subtitle: subtitle }, [{ ...chart('Average Component Achievement', 'bar', components.map(row => row.component), [{ name: 'Achievement', values: components.map(row => row.percent!) }], '%'), minimum: 0, maximum: 100 }]);
        const years = [R - 2, R - 1, R], byYear = new Map(lod.progressionByYear.filter(row => row.year <= R).map(row => [row.year, row]));
        const table: Array<Array<string | number>> = [['Level', ...years.map(String), 'Change']];
        for (let level = 1; level <= 5; level++) {
            const values = years.map(year => byYear.get(year)?.[`level${level}` as 'level1']);
            table.push([`Level ${level}`, ...values.map(value => value === undefined ? '-' : number(value)), values[1] === undefined || values[2] === undefined ? '-' : number(values[2] - values[1])]);
        }
        table.push(['Total Assessed', ...years.map(year => { const row = byYear.get(year); return row ? number([1, 2, 3, 4, 5].reduce((sum, level) => sum + row[`level${level}` as 'level1'], 0)) : '-'; }), '-']);
        table.push(['For Assessment', '-', '-', number(lod.forAssessmentRows.length), '-'], ['Incomplete', '-', '-', number(lod.incompleteRows.length), '-'], ['Dropped', '-', '-', number(lod.droppedRows.length), '-']);
        const available = years.filter(year => byYear.has(year));
        add(42, 'lod-progression', 'IPO Level of Development', 'IPO Progression Over Time', { 'TextBox 22': `Change: ${R} vs ${R - 1}. Status counts: ${R} only. Dash: no published assessment or comparison basis.` }, [chart('Assessed IPOs by Level', 'line', available.map(String), [1, 2, 3, 4, 5].map(level => ({ name: `Level ${level}`, values: available.map(year => byYear.get(year)![`level${level}` as 'level1']) })), 'IPOs')], [{ cells: cells(table) }]);
    }

    const funded = { ...current.data.filteredData, subprojects: [...current.data.filteredData.subprojects, ...continuing.data.filteredData.subprojects] };
    const programScope = reportSectionScope(context, 'program')!;
    const allowedOus = selectionValues(programScope.operatingUnits), allowedRegions = allowedOus && new Set(allowedOus.map(ou => ouToRegionMap[ou]).filter(Boolean));
    const partners = data.sources.marketingPartners.filter(partner => !allowedRegions || allowedRegions.has(partner.region));
    const fpi = buildFarmProductivityModel({ subprojects: funded.subprojects, ipos: data.sources.ipos, marketingPartners: partners, selectedYear: 'All', selectedYears: [String(R), String(R - 1)], selectedOu: 'All', selectedTier: 'All', selectedFundType: 'All' });
    const stats = fpi.stats;
    add(43, 'fpi-production', 'Farm Productivity and Income', 'Production and Food Security', {
        'Text 7': `${number(stats.totalHectares, 2)} ha`, 'Text 10': `${number(stats.livestockHeads)} heads`, 'Text 13': `${number(stats.actualYieldKg / 1000, 2)} MT`,
    }, [chart('Crop Yield', 'bar', ['Target', 'Actual', 'Marketed', 'Food Security'], [{ name: 'Yield', values: [stats.targetYieldKg, stats.actualYieldKg, stats.marketedYieldKg, stats.foodSecurityYieldKg].map(value => value / 1000) }], 'MT')]);
    add(44, 'fpi-trends', 'Farm Productivity and Income', 'Income and Productivity Trends', {
        'Text 7': number(stats.highImpactCount), 'Text 10': `${number(stats.commercializationRate, 1)}%`, 'Text 13': `${number(stats.foodSecurityContributionRate, 1)}%`, 'Text 17': 'Monthly Crop Yield Achievement (%)',
    }, [chart('Monthly Income', 'bar', months, [{ name: 'Income', values: fpi.monthlyIncome }], 'PHP'), chart('Monthly Crop Yield Achievement', 'line', months, [{ name: 'Achievement', values: fpi.monthlyYieldRate }], '%')], [], ['FPI retains completion/agreement-date attribution and current scalar income/yield evidence, not a reconstructed annual harvest/sales ledger. Market income is not independently classified by Tier/Fund Source.']);

    const gadScope = reportSectionScope(context, 'gad');
    if (gadScope && (gadScope.operatingUnits.mode === 'all' || gadScope.operatingUnits.values.length)) {
        if (!data.gadAssessments) throw new Error('PIMME assessment data was not loaded.');
        const prepared = prepareDashboardReportSources(data.sources, reportCohortScope(context, 'Current', gadScope), data.references);
        const normalizeActivity = (row: typeof prepared.financialSourceData.trainings[number]) => ({
            ...row, participantsMale: isParentExcludedFromTargets(row) ? 0 : row.participantsMale, participantsFemale: isParentExcludedFromTargets(row) ? 0 : row.participantsFemale,
            actualDate: row.status === 'Completed' && reportDateYear(row.actualDate) === R ? row.actualDate : undefined,
        });
        const gadData = { ...prepared.financialSourceData, trainings: prepared.financialSourceData.trainings.map(normalizeActivity), otherActivities: prepared.financialSourceData.otherActivities.map(normalizeActivity) };
        const gad = buildGadDashboardModel({ data: gadData, assessments: data.gadAssessments, year: R, assessmentYear: R, visibleOus: selectionValues(gadScope.operatingUnits) ?? [...operatingUnits], classificationFilter: 'All', selectedTier: 'All', selectedFundType: 'Current', selectedOu: 'All' });
        const activityCompletion = {
            targets: gad.scopedProgramData.activities.filter(row => !isParentExcludedFromTargets(row)).length,
            completed: gad.scopedProgramData.activities.filter(row => row.status === 'Completed' && reportDateYear(row.actualDate) === R).length,
        };
        const lines = collectFinancialLineItems({ ...prepared.financialSourceData, activities: [...prepared.financialSourceData.trainings, ...prepared.financialSourceData.otherActivities] }, { year: String(R), actualYear: String(R) });
        const gadFinancial = summarizeAnnualFinancials(lines, R);
        const attributed = summarizeGadAttribution(gad.rows.map(row => {
            const own = summarizeAnnualFinancials(lines.filter(line => line.operatingUnit === row.ou), R), allocation = own.allocation, obligation = own.obligation;
            return { allocation, obligation, ...calculateGadAttribution({ allocation, obligation, pimmeScore: row.score }) };
        }));
        const trend = gad.trendData.filter(row => row.year <= R && row.average !== null).slice(-3);
        add(45, 'gad-assessment', 'Gender and Development', 'Gender and Development Assessment', {
            Subtitle: `PIMME Assessment Year ${R}; Financial Data: ${scopeTitle}`,
            'Text 8': number(gad.completedRows.length), 'Text 11': number(gad.rows.filter(row => row.state === 'Incomplete').length), 'Text 14': number(gad.rows.filter(row => row.state === 'For Assessment').length), 'Text 17': gad.averageScore === null ? 'Not Available' : `${number(gad.averageScore, 2)} / 20`,
            'Exact classification count': gad.classificationData.map(row => `${row.name} ${number(row.value)}`),
            'TextBox 40': money(attributed.allocation), 'TextBox 43': money(attributed.attributableAllocation), 'TextBox 47': marked(gadFinancial, money(attributed.obligation), 'Obligation'), 'TextBox 50': attributed.hasAttributedObligation ? marked(gadFinancial, money(attributed.attributableObligation), 'Obligation') : 'Not Available',
        }, [{ ...chart('PIMME Classifications', 'doughnut', gad.classificationData.map(row => `${row.name} (${number(row.value)})`), [{ name: 'Completed Assessments', values: gad.classificationData.map(row => row.value) }]), legend: true, colors: gad.classificationData.map(row => row.color) }, { ...chart('PIMME Score Trend', 'line', trend.map(row => String(row.year)), [{ name: 'Average Score', values: trend.map(row => row.average!) }], 'Score / 20'), minimum: 0, maximum: 20 }]);
        slides[slides.length - 1].template!.hideShapes = ['Classification key', 'Exact classification count'];
        const training = gad.physicalMetrics.training, beneficiaries = gad.physicalMetrics.beneficiaries;
        const nullable = (value: number | null) => value === null ? 'Not Reported' : number(value);
        const sdd = [gad.membership.female.value, gad.membership.male.value, beneficiaries.reported ? beneficiaries.female : null, beneficiaries.reported ? beneficiaries.male : null, training.reportedFemale ? training.actualFemale : null, training.reportedMale ? training.actualMale : null];
        const pie = (title: string, offset: number) => chart(title, 'doughnut', sdd[offset] === null || sdd[offset + 1] === null ? [] : ['Female', 'Male'], [{ name: title, values: sdd[offset] === null || sdd[offset + 1] === null ? [] : [sdd[offset]!, sdd[offset + 1]!] }]);
        add(46, 'gad-sdd', 'Gender and Development', 'Sex-Disaggregated Data', {
            Subtitle: `${scopeTitle}, Reporting Year ${R}`, 'Text 8': nullable(gad.membership.total.value), 'Text 9': `${gad.membership.total.reported} IPOs with reported totals`, 'Text 12': nullable(gad.membership.female.value), 'Text 15': nullable(gad.membership.male.value),
            'Exact sex-disaggregated count': sdd.map((value, index) => `${index % 2 ? 'Male' : 'Female'} ${nullable(value)}`),
        }, [pie('Current IPO Membership', 0), pie('Subproject Actual Beneficiaries', 2), pie('Training Actual Participants', 4)], [], ['Registry membership is current, not a historical membership snapshot. Participant counts are reported events, not unique people across events.']);
        // PAP classifications and unrecorded sex-split inclusion measures remain explicitly manual.
        const manualBody = [['[Manual PAP]', 'Activity/Indicator [Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]'], ['[Manual PAP]', 'Activity/Indicator [Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]', '[Manual]']];
        add(47, 'gad-targets-actuals', 'Gender and Development', 'GAD Targets vs. Accomplishments', {}, [], [{ body: { start: 3, count: 2, rows: manualBody }, cells: { '5:0': 'Recorded Scope Totals', '5:2': money(attributed.allocation), '5:3': marked(gadFinancial, money(attributed.obligation), 'Obligation'), '5:4': number(activityCompletion.targets), '5:5': number(activityCompletion.completed), '5:6': number(training.targetMale), '5:7': number(training.targetFemale), '5:8': training.reportedMale ? number(training.actualMale) : 'Not Reported', '5:9': training.reportedFemale ? number(training.actualFemale) : 'Not Reported', '5:10': '[Manual]', '5:11': '[Manual]' } }], ['Totals summarize the authorized Current scope; PAP allocation is manual, not inferred. Individual totals use recorded Training participants; group and sex-split inclusion fields are not stored.']);
        add(48, 'gad-accomplishment-summary', 'Gender and Development', 'GAD Accomplishment Summary', {
            Subtitle: `${scopeTitle}, Reporting Year ${R}`, 'Text 8': marked(gadFinancial, rate(attributed.obligation, attributed.allocation), 'Obligation'), 'Text 11': rate(activityCompletion.completed, activityCompletion.targets), 'Text 14': training.missingActual || !training.conducted ? 'Not Reported' : rate(training.actualMale + training.actualFemale, training.targetMale + training.targetFemale), 'Text 17': '[Manual]',
            'Text 19': 'Recorded Training Participants', 'TextBox 37': `${marked(gadFinancial, number(attributed.obligation / 1000, 2), 'Obligation')} / ${number(attributed.allocation / 1000, 2)} (PHP thousand)`,
            'TextBox 38': `Actual ${number(activityCompletion.completed)} / Target ${number(activityCompletion.targets)}`,
            'TextBox 39': `Actual ${number(training.actualMale + training.actualFemale)} / Target ${number(training.targetMale + training.targetFemale)}`, 'TextBox 40': '[Manual Group Counts]',
        }, [], [{ cells: cells([
            ['Male', number(training.targetMale), training.reportedMale ? number(training.actualMale) : 'Not Reported', training.reportedMale ? rate(training.actualMale, training.targetMale) : 'Not Reported'],
            ['Female', number(training.targetFemale), training.reportedFemale ? number(training.actualFemale) : 'Not Reported', training.reportedFemale ? rate(training.actualFemale, training.targetFemale) : 'Not Reported'],
            ['Total', number(training.targetMale + training.targetFemale), training.missingActual || !training.conducted ? 'Not Reported' : number(training.actualMale + training.actualFemale), training.missingActual || !training.conducted ? 'Not Reported' : rate(training.actualMale + training.actualFemale, training.targetMale + training.targetFemale)],
        ], 1) }]);
    }
    add(49, 'collaboration', 'Collaboration and Convergence', '[Partner / Collaborating Agency]');
    add(50, 'issues', 'Issues Encountered', '[Issue / Challenge Encountered]', { 'TextBox 18': `[Reporting Year ${R}, Category: Financial, Program Management, Operational, Administrative or Others. Duplicate this slide for additional issues.]` });
    add(51, 'closing', 'Department of Agriculture', 'Thank You', { 'Text 6': `Extracted ${extraction}` });
    if (combinedEvidence.unallocatedActuals.length) for (const slide of slides) {
        if (Object.values(slide.template!.fields).some(value => typeof value === 'string' && value.includes('*')) || slide.template!.tables?.some(table => Object.values(table.cells ?? {}).some(value => value.includes('*')))) {
            slide.title += '*'; slide.template!.fields.Title = slide.title;
            slide.notes!.push('* Dated-record subtotal only. Undated financial evidence is excluded from annual transactions, opening/closing balances and rates; see Financial Year Allocation. Manually allocate years before final use.');
        }
    }
    return { context, title: '4KIS Reporting Year Performance Report', fileName: reportFileStem(context), slides, warnings: ['GAA number, prior-year payment classification, PAP classifications and unsupported inclusion details remain editable manual fields.', 'FPI and registry membership retain their stated current-record attribution, not reconstructed historical snapshots.', ...(combinedEvidence.unallocatedActuals.length ? ['* Dated financial subtotals exclude undated amounts. Allocate years manually in Financial Year Allocation before final use.'] : [])] };
}

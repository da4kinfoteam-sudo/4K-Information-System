import { operatingUnits, type RefFundSource } from '../constants';
import { selectedValues, selectionScalar, selectionValues } from './dashboardScope';
import { reportExtractionLabel, reportFileStem, reportSectionScope } from './dashboardReportContext';
import { prepareDashboardReportSources, type DashboardReportSources } from './dashboardReportSources';
import { buildPhysicalDashboardModel, percent as physicalPercent } from './physicalDashboardModel';
import { buildFinancialDashboardModel } from './financialDashboardModel';
import { buildFarmProductivityModel } from './farmProductivityModel';
import { buildGadDashboardModel, type GadAssessmentSummary, type GadFilter } from './gadDashboardModel';
import { buildLodDashboardMetrics, buildLodDashboardModel, type LodDashboardData } from './lodDashboardModel';
import type { ConsolidatedDashboardReport, DashboardReportContext, ReportChart, ReportSlide } from './consolidatedReportTypes';

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const money = (value: number) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const number = (value: number, digits = 0) => new Intl.NumberFormat('en-PH', { maximumFractionDigits: digits }).format(value);
const value = (v: number | null, digits = 0) => v === null ? 'Not Reported' : number(v, digits);
const percent = (a: number, b: number) => b === 0 ? 'No Basis' : `${number(a / b * 100, 1)}%`;
const chart = (title: string, type: ReportChart['type'], categories: string[], series: ReportChart['series'], unit?: string): ReportChart => ({ title, type, categories, series, unit });
const unavailable = (key: string, section: string, title: string): ReportSlide => ({ key, section, title, layout: 'overview', notes: ['This section is outside your current module or Operating Unit access.'] });

export interface ConsolidatedReportData {
    sources: DashboardReportSources;
    references: RefFundSource[];
    lod?: LodDashboardData;
    gadAssessments?: GadAssessmentSummary[];
}

export function buildConsolidatedDashboardReport(context: DashboardReportContext, data: ConsolidatedReportData): ConsolidatedDashboardReport {
    const programScope = reportSectionScope(context, 'program');
    if (!programScope) throw new Error('Dashboard report access is unavailable.');
    const { filteredData, financialSourceData } = prepareDashboardReportSources(data.sources, programScope, data.references);
    const scalar = { selectedYear: selectionScalar(programScope.years), selectedOu: selectionScalar(programScope.operatingUnits), selectedTier: selectionScalar(programScope.tiers), selectedFundType: selectionScalar(programScope.fundTypes) };
    const physical = buildPhysicalDashboardModel({ data: filteredData, ...scalar, selectedYears: selectionValues(programScope.years), selectedOus: selectionValues(programScope.operatingUnits), asOfMonth: context.physical.asOfMonth, now: new Date(context.extractedAt) });
    const financial = buildFinancialDashboardModel({ data: financialSourceData, ...scalar });
    const fpi = buildFarmProductivityModel({ subprojects: filteredData.subprojects, ipos: filteredData.ipos, marketingPartners: data.sources.marketingPartners, ...scalar, selectedYears: selectionValues(programScope.years) });
    const totals = financial.totals;
    const warnings = ['Financial actuals include the existing funded-cohort actual-date basis; monthly buckets can include more than one calendar year.', 'Market income retains the FPI dashboard partner/agreement scope and is not independently classified by Fund Source, Tier or Fund Type.'];
    const active = context.physical.viewMode === 'Annual' ? 'annual' : 'monthly';
    const period = context.physical.viewMode === 'Annual' ? 'Annual' : months[context.physical.asOfMonth];
    const slides: ReportSlide[] = [
        { key: 'cover', section: '4K Information System', title: 'Consolidated Performance Report', layout: 'cover', subtitle: `${context.labels.operatingUnits}\n${context.labels.years}`, notes: [`${context.labels.tiers} | ${context.labels.fundTypes} | ${context.labels.fundSources}`, `Extracted ${reportExtractionLabel(context.extractedAt)}`, `4KIS ${context.buildVersion}`] },
        { key: 'physical-scorecard', section: 'Physical Performance', title: 'Physical Performance Scorecard', layout: 'scorecard', metrics: physical.metrics.map(metric => ({ label: metric.label, value: `${number(metric[active].actual)} / ${number(metric[active].target)}`, detail: `${physicalPercent(metric[active].actual, metric[active].target)}% | ${period}` })), notes: ['Values show actual / target. Physical actuals retain the dashboard calendar-year rules.'] },
        { key: 'physical-trend', section: 'Physical Performance', title: 'Cumulative Physical Performance', layout: 'chart', charts: [chart('Subprojects', 'line', physical.monthSeries.map(row => row.monthShort), [
            { name: 'Target', values: physical.cumulativeTrendSeries.map(row => row.subprojects.target) },
            { name: 'Actual', values: physical.cumulativeTrendSeries.map(row => row.subprojects.actual) },
        ], 'Subprojects')] },
        { key: 'financial-snapshot', section: 'Financial Performance', title: 'Financial Snapshot', layout: 'financial', metrics: [
            { label: 'Allocation', value: money(totals.allocation) }, { label: 'Obligations', value: money(totals.obligation), detail: `${percent(totals.obligation, totals.allocation)} of Allocation` },
            { label: 'Disbursements', value: money(totals.disbursement), detail: `${percent(totals.disbursement, totals.obligation)} of Obligations` },
            { label: 'Unobligated Balance', value: money(financial.unobligated) }, { label: 'Undisbursed Balance', value: money(financial.undisbursed) },
        ], notes: [warnings[0]] },
        { key: 'financial-components', section: 'Financial Performance', title: 'Performance By Component', layout: 'chart', charts: [chart('Allocation, Obligations And Disbursements', 'bar', financial.componentRows.map(row => row.label), [
            { name: 'Allocation', values: financial.componentRows.map(row => row.allocation) }, { name: 'Obligations', values: financial.componentRows.map(row => row.obligation) }, { name: 'Disbursements', values: financial.componentRows.map(row => row.disbursement) },
        ], 'PHP')] },
        { key: 'financial-adjustments', section: 'Financial Performance', title: 'Budget Adjustments', layout: 'financial', metrics: [
            { label: 'Savings', value: money(totals.savings) }, { label: 'Realignment', value: money(totals.realignment) }, { label: 'Cancelled', value: money(totals.cancelled) }, { label: 'Total Adjustments', value: money(financial.totalAdjustments) },
        ], notes: ['Replaced budget lines retain the existing separate detail treatment; they are not added to this adjustment total.'] },
        { key: 'financial-monthly', section: 'Financial Performance', title: 'Monthly Financial Trends', layout: 'charts', charts: [
            chart('Monthly Actuals', 'bar', financial.monthly.map(row => row.month), [{ name: 'Obligations', values: financial.monthly.map(row => row.obligation) }, { name: 'Disbursements', values: financial.monthly.map(row => row.disbursement) }], 'PHP'),
            chart('Cumulative Actuals', 'line', financial.monthly.map(row => row.month), [{ name: 'Obligations', values: financial.monthly.map(row => row.cumulativeObligation) }, { name: 'Disbursements', values: financial.monthly.map(row => row.cumulativeDisbursement) }], 'PHP'),
        ], notes: [warnings[0]] },
    ];

    const gadScope = reportSectionScope(context, 'gad');
    if (!gadScope || gadScope.operatingUnits.mode === 'values' && !gadScope.operatingUnits.values.length) slides.push(unavailable('gad-unavailable', 'Gender And Development', 'GAD Assessment And Inclusion'));
    else {
        if (!data.gadAssessments) throw new Error('PIMME assessment data was not loaded.');
        const visibleOus = selectionValues(gadScope.operatingUnits) ?? [...operatingUnits];
        const years = selectionValues(gadScope.years) ?? [...new Set([...data.sources.subprojects, ...data.sources.activities, ...data.sources.officeReqs, ...data.sources.staffingReqs, ...data.sources.otherProgramExpenses].map(row => String((row as { fundingYear?: number; fundYear?: number }).fundingYear ?? (row as { fundYear?: number }).fundYear ?? '')).filter(year => /^\d{4}$/.test(year)))].sort();
        // Keep annual cohorts separate rather than double-counting membership across years.
        for (const fundingYear of years.length ? years : [String(context.gad.year)]) {
            const annual = { ...gadScope, years: selectedValues([fundingYear]) };
            const prepared = prepareDashboardReportSources(data.sources, annual, data.references);
            const gad = buildGadDashboardModel({ data: prepared.financialSourceData, assessments: data.gadAssessments, year: fundingYear, assessmentYear: context.gad.year, visibleOus, classificationFilter: context.gad.classification as GadFilter, selectedTier: scalar.selectedTier, selectedFundType: scalar.selectedFundType, selectedOu: selectionScalar(gadScope.operatingUnits) });
            const subtitle = `Fund Year ${fundingYear} | PIMME Assessment Year ${context.gad.year}`;
            const scoredTrend = gad.trendData.filter(row => row.average !== null);
            slides.push({ key: `gad-assessment-${fundingYear}`, section: 'Gender And Development', title: 'PIMME Assessment Summary', layout: 'overview', subtitle, metrics: [
                { label: 'Completed Assessments', value: number(gad.completedRows.length) },
                { label: 'Incomplete', value: number(gad.rows.filter(row => row.state === 'Incomplete').length) },
                { label: 'For Assessment', value: number(gad.rows.filter(row => row.state === 'For Assessment').length) },
                { label: 'Average PIMME Score', value: gad.averageScore === null ? 'Not Available' : `${number(gad.averageScore, 2)} / 20` },
            ], charts: [
                chart('PIMME Classifications', 'doughnut', gad.classificationData.map(row => row.name), [{ name: 'Completed Assessments', values: gad.classificationData.map(row => row.value) }]),
                { ...chart('Completed PIMME Score Trend', 'line', scoredTrend.map(row => String(row.year)), [{ name: 'Average Score', values: scoredTrend.map(row => row.average!) }], 'Score / 20'), minimum: 0, maximum: 20 },
            ], notes: ['Averages use completed assessments only. Missing years are omitted from the trend, not treated as zero.'] });
            slides.push({ key: `gad-attribution-${fundingYear}`, section: 'Gender And Development', title: 'GAD Financial Attribution', layout: 'overview', subtitle, metrics: [
                { label: 'Allocation', value: money(gad.attributionTotals.allocation) },
                { label: 'Attributed Allocation', value: money(gad.attributionTotals.attributableAllocation), detail: 'HGDG: 17.33 / 20' },
                { label: 'Actual Obligations', value: money(gad.attributionTotals.obligation) },
                { label: 'Attributed Obligations', value: gad.attributionTotals.hasAttributedObligation ? money(gad.attributionTotals.attributableObligation) : 'Not Available', detail: 'Completed PIMME Assessments Only' },
            ], notes: ['Attributed obligations use each completed PIMME score. Missing/incomplete assessments are not zero.'] });
            const training = gad.physicalMetrics.training, beneficiaries = gad.physicalMetrics.beneficiaries;
            const pies: ReportChart[] = [];
            if (gad.membership.female.value !== null && gad.membership.male.value !== null) pies.push(chart('Current IPO Membership', 'doughnut', ['Female', 'Male'], [{ name: 'Members', values: [gad.membership.female.value, gad.membership.male.value] }]));
            if (beneficiaries.reported) pies.push(chart('Subproject Actual Beneficiaries', 'doughnut', ['Female', 'Male'], [{ name: 'Beneficiaries', values: [beneficiaries.female, beneficiaries.male] }]));
            if (training.reportedFemale && training.reportedMale) pies.push(chart('Training Actual Participants', 'doughnut', ['Female', 'Male'], [{ name: 'Participants', values: [training.actualFemale, training.actualMale] }]));
            slides.push({ key: `gad-sdd-${fundingYear}`, section: 'Gender And Development', title: 'Sex-Disaggregated Data', layout: 'charts', subtitle, metrics: [
                { label: 'Current IPO Members', value: value(gad.membership.total.value), detail: `${gad.membership.total.reported} IPOs with reported totals` },
                { label: 'Female Members', value: value(gad.membership.female.value) }, { label: 'Male Members', value: value(gad.membership.male.value) },
            ], charts: pies, notes: ['Registry membership is current, not a historical membership snapshot. Beneficiary/participant totals represent reported events, not deduplicated people across events.'] });
        }
    }

    const lodScope = reportSectionScope(context, 'lod');
    if (!lodScope || lodScope.operatingUnits.mode === 'values' && !lodScope.operatingUnits.values.length) slides.push(unavailable('lod-unavailable', 'IPO Level Of Development', 'IPO Level Of Development'));
    else {
        if (!data.lod) throw new Error('LOD assessment data was not loaded.');
        const lod = buildLodDashboardModel(data.lod, context.lod.year);
        const metrics = buildLodDashboardMetrics(lod, { regionFilter: context.lod.region, provinceFilter: context.lod.province, statusFilter: context.lod.status, levelFilter: context.lod.level });
        const subtitle = context.lod.year === 'All' ? 'Latest Assessment Per IPO' : `Assessment Year ${context.lod.year}`;
        const componentRows = metrics.componentAverages.filter(row => row.percent !== null);
        slides.push({ key: 'lod-overview', section: 'IPO Level Of Development', title: 'Level Of Development', layout: 'overview', subtitle, metrics: [
            { label: 'Assessed IPOs', value: number(metrics.metrics.assessedTotal) }, { label: 'High-Performing IPOs', value: number(metrics.metrics.highPerforming), detail: 'Level 5 Only' },
            { label: 'For Assessment', value: number(metrics.forAssessmentRows.length) }, { label: 'Incomplete', value: number(metrics.incompleteRows.length) }, { label: 'Dropped', value: number(metrics.droppedRows.length) },
        ], charts: [chart('LOD Distribution', 'bar', metrics.levelDistribution.map(row => row.name), [{ name: 'IPOs', values: metrics.levelDistribution.map(row => row.count) }])], notes: ['Assessments are independent of Fund Year, Fund Type, Tier and Fund Source. IPOs without linked projects remain included.'] });
        slides.push({ key: 'lod-components', section: 'IPO Level Of Development', title: 'LOD Component Performance', layout: 'chart', subtitle,
            charts: [{ ...chart('Average Component Achievement', componentRows.length >= 3 ? 'radar' : 'bar', componentRows.map(row => row.component), [{ name: 'Achievement', values: componentRows.map(row => row.percent!) }], '%'), maximum: 100, minimum: 0 }],
            notes: ['Each recorded component score is normalized against its applicable questionnaire-version weight before averaging.'] });
        slides.push({ key: 'lod-progression', section: 'IPO Level Of Development', title: 'IPO Progression Over Time', layout: 'chart', charts: [chart('Assessed IPOs By Level', 'line', metrics.progressionByYear.map(row => String(row.year)), [1, 2, 3, 4, 5].map(level => ({ name: `Level ${level}`, values: metrics.progressionByYear.map(row => row[`level${level}` as 'level1']) })), 'IPOs')], notes: ['Only IPOs with an actual published LOD are included.'] });
    }

    const stats = fpi.stats;
    slides.push({ key: 'fpi-income', section: 'Farm Productivity And Income', title: 'Farm Productivity And Income', layout: 'scorecard', metrics: [
        { label: 'Investment', value: money(stats.totalInvestment) }, { label: 'Subproject Income', value: money(stats.subprojectIncome) }, { label: 'Market Income', value: money(stats.marketingIncome), detail: 'Partner / Agreement Scope' },
        { label: 'Total Income', value: money(stats.totalIncome) }, { label: 'Income Per Peso', value: number(stats.incomePerPeso, 2) }, { label: 'Net Income Gain', value: money(stats.netIncomeGain) },
    ], notes: [warnings[1]] });
    slides.push({ key: 'fpi-production', section: 'Farm Productivity And Income', title: 'Production And Food Security', layout: 'charts', metrics: [
        { label: 'Crop Area', value: `${number(stats.totalHectares, 2)} ha` }, { label: 'Livestock', value: `${number(stats.livestockHeads)} heads` }, { label: 'Actual Crop Yield', value: `${number(stats.actualYieldKg / 1000, 2)} MT` },
    ], charts: [chart('Crop Yield', 'bar', ['Target', 'Actual', 'Marketed', 'Food Security'], [{ name: 'Yield', values: [stats.targetYieldKg, stats.actualYieldKg, stats.marketedYieldKg, stats.foodSecurityYieldKg].map(v => v / 1000) }], 'MT')], notes: ['Crop yields use metric tons. Livestock head counts are separate and are not added to crop volume.'] });
    slides.push({ key: 'fpi-trends', section: 'Farm Productivity And Income', title: 'Income And Productivity Trends', layout: 'charts', metrics: [
        { label: 'High-Impact Subprojects', value: number(stats.highImpactCount) },
        { label: 'Commercialization Rate', value: `${number(stats.commercializationRate, 1)}%` },
        { label: 'Food Security Contribution', value: `${number(stats.foodSecurityContributionRate, 1)}%` },
    ], charts: [
        chart('Monthly Income', 'bar', months.map(month => month.slice(0, 3)), [{ name: 'Income', values: fpi.monthlyIncome }], 'PHP'),
        chart('Monthly Crop Yield Achievement', 'line', months.map(month => month.slice(0, 3)), [{ name: 'Achievement', values: fpi.monthlyYieldRate }], '%'),
    ], notes: ['Monthly income retains the FPI dashboard completion/agreement-date rules, not a new financial reporting cutoff.'] });
    slides.push({ key: 'closing', section: 'Department Of Agriculture', title: 'Thank You', layout: 'closing', subtitle: '4K Program', notes: [`Extracted ${reportExtractionLabel(context.extractedAt)}`] });
    return { context, title: '4KIS Consolidated Performance Report', fileName: reportFileStem(context), slides, warnings, overviewOnly: true };
}

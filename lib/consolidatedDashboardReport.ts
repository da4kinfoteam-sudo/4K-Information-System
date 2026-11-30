import { operatingUnits, ouToRegionMap, type RefFundSource } from '../constants';
import { dashboardDataScope, selectedValues, selectionScalar, selectionValues } from './dashboardScope';
import { reportExtractionLabel, reportFileStem, reportSectionScope } from './dashboardReportContext';
import { prepareDashboardReportSources, type DashboardReportSources } from './dashboardReportSources';
import { buildPhysicalDashboardModel, getStatus as physicalStatus, percent as physicalPercent, type PhysicalDashboardModel } from './physicalDashboardModel';
import { buildFinancialDashboardModel } from './financialDashboardModel';
import { buildFarmProductivityModel } from './farmProductivityModel';
import { buildGadDashboardModel, type GadAssessmentSummary, type GadFilter } from './gadDashboardModel';
import { buildLodDashboardMetrics, buildLodDashboardModel, type LodDashboardData } from './lodDashboardModel';
import { buildLodMonitoringSummary, LOD_SUMMARY_COLUMNS } from './lodDashboard';
import { buildReportInclusionRows } from './dashboardReportInclusion';
import { reportedMembershipCount } from './gadIpoMembership';
import type { ConsolidatedDashboardReport, DashboardReportContext, ReportChart, ReportMetric, ReportSlide, ReportTable } from './consolidatedReportTypes';

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const money = (value: number) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const number = (value: number, digits = 0) => new Intl.NumberFormat('en-PH', { maximumFractionDigits: digits }).format(value);
const value = (v: number | null, digits = 0) => v === null ? 'Not Reported' : number(v, digits);
const percent = (a: number, b: number) => b === 0 ? 'No Basis' : `${number(a / b * 100, 1)}%`;
const table = (labels: string[], rows: ReportTable['rows'], widths?: number[]): ReportTable => ({ columns: labels.map((label, i) => ({ label, width: widths?.[i], align: i === 0 ? 'left' : 'right' })), rows });
const chart = (title: string, type: ReportChart['type'], categories: string[], series: ReportChart['series'], unit?: string): ReportChart => ({ title, type, categories, series, unit });
const unavailable = (key: string, section: string, title: string): ReportSlide => ({ key, section, title, layout: 'overview', notes: ['This section is outside your current module or Operating Unit access.'] });

export interface ConsolidatedReportData {
    sources: DashboardReportSources;
    references: RefFundSource[];
    lod?: LodDashboardData;
    gadAssessments?: GadAssessmentSummary[];
}

function physicalSlides(context: DashboardReportContext, model: PhysicalDashboardModel): ReportSlide[] {
    const active = context.physical.viewMode === 'Annual' ? 'annual' : 'monthly';
    const period = context.physical.viewMode === 'Annual' ? 'Annual' : months[context.physical.asOfMonth];
    const metrics: ReportMetric[] = model.metrics.map(metric => ({ label: metric.label, value: `${number(metric[active].actual)} / ${number(metric[active].target)}`, detail: `${physicalPercent(metric[active].actual, metric[active].target)}% | ${period}` }));
    const rows = model.metrics.map(metric => [metric.label,
        `${metric.annual.actual} / ${metric.annual.target}`, `${physicalPercent(metric.annual.actual, metric.annual.target)}%`,
        `${metric.monthly.actual} / ${metric.monthly.target}`, `${metric.quarterly.actual} / ${metric.quarterly.target}`,
        `${metric.cumulative.actual} / ${metric.cumulative.target}`, physicalStatus(metric.cumulative.actual, metric.cumulative.target).label]);
    const byOu = context.scope.operatingUnits.mode === 'all' || context.scope.operatingUnits.values.length > 1;
    const breakdown = byOu ? model.ouRows : model.provinceRows;
    return [
        { key: 'physical-scorecard', section: 'Physical Performance', title: 'Physical Performance Scorecard', layout: 'scorecard', metrics, notes: ['Values show actual / target. Physical actuals retain the dashboard calendar-year rules.'] },
        { key: 'physical-periods', section: 'Physical Performance', title: 'Physical Performance By Period', layout: 'table', subtitle: `Month: ${months[context.physical.asOfMonth]} | Quarter: Q${Math.floor(context.physical.asOfMonth / 3) + 1} | Cumulative through ${months[context.physical.asOfMonth]}`,
            table: table(['Indicator', 'Annual Actual / Target', 'Annual Rate', 'Month Actual / Target', 'Quarter Actual / Target', 'Cumulative Actual / Target', 'Status'], rows, [2.9, 1.55, 1, 1.55, 1.55, 1.7, 1.3]) },
        { key: 'physical-trend', section: 'Physical Performance', title: 'Cumulative Physical Performance', layout: 'chart', charts: [chart('Subprojects', 'line', model.monthSeries.map(row => row.monthShort), [
            { name: 'Target', values: model.cumulativeTrendSeries.map(row => row.subprojects.target) },
            { name: 'Actual', values: model.cumulativeTrendSeries.map(row => row.subprojects.actual) },
        ], 'Subprojects')] },
        { key: 'physical-monitoring', section: 'Physical Performance', title: byOu ? 'Physical Performance By Operating Unit' : 'Physical Performance By Province', layout: 'table',
            table: table([byOu ? 'Operating Unit' : 'Province', 'IPOs Actual / Target', 'Subprojects Actual / Target', 'Trainings Actual / Target', 'Rate'], breakdown.map(row => [byOu ? row.ou : row.province, `${row.actualIpos} / ${row.targetIpos}`, `${row.actualSubprojects} / ${row.targetSubprojects}`, `${row.actualTrainings} / ${row.targetTrainings}`, `${number(row.rate, 1)}%`]), [3, 2.3, 2.6, 2.6, 1]) },
    ];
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
    const slides: ReportSlide[] = [
        { key: 'cover', section: '4K Information System', title: 'Consolidated Performance Report', layout: 'cover', subtitle: `${context.labels.operatingUnits}\n${context.labels.years}`, notes: [`${context.labels.tiers} | ${context.labels.fundTypes} | ${context.labels.fundSources}`, `Extracted ${reportExtractionLabel(context.extractedAt)}`, `4KIS ${context.buildVersion}`] },
        { key: 'highlights', section: 'Overview', title: 'Highlights At A Glance', layout: 'overview', metrics: [
            ...physical.metrics.filter(metric => ['ipos', 'subprojects', 'trainings', 'ads'].includes(metric.id)).map(metric => ({ label: metric.label, value: `${number(metric.annual.actual)} / ${number(metric.annual.target)}`, detail: 'Annual actual / target' })),
            { label: 'Obligation Rate', value: percent(totals.obligation, totals.allocation), detail: 'Obligations / Allocation' },
            { label: 'Disbursement Efficiency', value: percent(totals.disbursement, totals.obligation), detail: 'Disbursements / Obligations' },
        ] },
        ...physicalSlides(context, physical),
        { key: 'financial-snapshot', section: 'Financial Performance', title: 'Financial Snapshot', layout: 'financial', metrics: [
            { label: 'Allocation', value: money(totals.allocation) }, { label: 'Obligations', value: money(totals.obligation), detail: `${percent(totals.obligation, totals.allocation)} of Allocation` },
            { label: 'Disbursements', value: money(totals.disbursement), detail: `${percent(totals.disbursement, totals.obligation)} of Obligations` },
            { label: 'Unobligated Balance', value: money(financial.unobligated) }, { label: 'Undisbursed Balance', value: money(financial.undisbursed) },
        ], charts: [chart('Funding Utilization', 'bar', ['Allocation', 'Obligations', 'Disbursements'], [{ name: 'Amount', values: [totals.allocation, totals.obligation, totals.disbursement] }], 'PHP')], notes: [warnings[0]] },
        { key: 'financial-components', section: 'Financial Performance', title: 'Performance By Component', layout: 'chart', charts: [chart('Allocation, Obligations And Disbursements', 'bar', financial.componentRows.map(row => row.label), [
            { name: 'Allocation', values: financial.componentRows.map(row => row.allocation) }, { name: 'Obligations', values: financial.componentRows.map(row => row.obligation) }, { name: 'Disbursements', values: financial.componentRows.map(row => row.disbursement) },
        ], 'PHP')], table: table(['Component', 'Allocation (PHP)', 'Obligations (PHP)', 'Disbursements (PHP)', 'Obligation Rate', 'Disbursement Efficiency'], financial.componentRows.map(row => [row.label, money(row.allocation), money(row.obligation), money(row.disbursement), percent(row.obligation, row.allocation), percent(row.disbursement, row.obligation)]), [3, 2, 2, 2, 1.3, 1.5]) },
        { key: 'financial-adjustments', section: 'Financial Performance', title: 'Budget Adjustments', layout: 'financial', metrics: [
            { label: 'Savings', value: money(totals.savings) }, { label: 'Realignment', value: money(totals.realignment) }, { label: 'Cancelled', value: money(totals.cancelled) }, { label: 'Total Adjustments', value: money(financial.totalAdjustments) },
        ], charts: [chart('Adjustment Composition', [totals.savings, totals.realignment, totals.cancelled].some(v => v < 0) ? 'bar' : 'doughnut', ['Savings', 'Realignment', 'Cancelled'], [{ name: 'Amount', values: [totals.savings, totals.realignment, totals.cancelled] }], 'PHP')], notes: ['Replaced budget lines retain the existing separate detail treatment; they are not added to this adjustment total.'] },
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
        // Separate annual cohorts avoid duplicating membership across a multi-year total.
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
            slides.push({ key: `gad-attribution-${fundingYear}`, section: 'Gender And Development', title: 'GAD Assessment And Financial Attribution', layout: 'table', subtitle,
                table: table(['Operating Unit', 'PIMME / 20', 'Classification', 'Allocation (PHP)', 'Attributed Allocation (PHP)', 'Actual Obligations (PHP)', 'Attributed Obligations (PHP)'], gad.rows.map(row => [row.ou, row.score === null ? row.state : number(row.score, 2), row.classification ?? row.state, money(row.allocation), money(row.attributableAllocation), money(row.obligation), row.attributableObligation === null ? 'Not Available' : money(row.attributableObligation)]), [1.2, 1.1, 2, 1.7, 1.9, 1.8, 1.9]), notes: ['HGDG: 17.33 / 20. Attributed obligations use each completed PIMME score. Missing/incomplete assessments are not zero.'] });
            const training = gad.physicalMetrics.training, beneficiaries = gad.physicalMetrics.beneficiaries;
            const pies: ReportChart[] = [];
            if (gad.membership.female.value !== null && gad.membership.male.value !== null) pies.push(chart('Current IPO Membership', 'doughnut', ['Female', 'Male'], [{ name: 'Members', values: [gad.membership.female.value, gad.membership.male.value] }]));
            if (beneficiaries.reported) pies.push(chart('Subproject Actual Beneficiaries', 'doughnut', ['Female', 'Male'], [{ name: 'Beneficiaries', values: [beneficiaries.female, beneficiaries.male] }]));
            if (training.reportedFemale && training.reportedMale) pies.push(chart('Training Actual Participants', 'doughnut', ['Female', 'Male'], [{ name: 'Participants', values: [training.actualFemale, training.actualMale] }]));
            slides.push({ key: `gad-sdd-${fundingYear}`, section: 'Gender And Development', title: 'Sex-Disaggregated Data', layout: 'charts', subtitle, metrics: [
                { label: 'Current IPO Members', value: value(gad.membership.total.value), detail: `${gad.membership.total.reported} IPOs with reported totals` },
                { label: 'Female Members', value: value(gad.membership.female.value) }, { label: 'Male Members', value: value(gad.membership.male.value) },
            ], charts: pies, notes: ['Registry membership is current, not a historical membership snapshot. Beneficiary/participant totals represent reported events, not deduplicated people across events.'] });
            slides.push({ key: `gad-membership-${fundingYear}`, section: 'Gender And Development', title: 'Targeted IPO Membership And Participation', layout: 'table', subtitle,
                table: table(['IPO', 'Total Members', 'Female', 'Male', 'Subprojects Linked', 'Subprojects Completed', 'Trainings Linked', 'Trainings Conducted'], gad.membership.rows.map(row => [row.ipo.name, value(row.total), value(row.female), value(row.male), row.subprojectsLinked, row.subprojectsCompleted, row.trainingsLinked, row.trainingsConducted]), [3.5, 1.2, 1, 1, 1.4, 1.5, 1.4, 1.5]), notes: ['Each IPO is counted once in this annual cohort. Program relationship counts must not be summed as distinct global records.'] });
            slides.push({ key: `gad-physical-${fundingYear}`, section: 'Gender And Development', title: 'GAD Physical Accomplishments', layout: 'table', subtitle,
                table: table(['Operating Unit', 'Women-Led IPOs Targeted', 'Women-Led IPOs Assisted', 'Training Female Actual', 'Training Male Actual', 'Subproject Female Actual', 'Subproject Male Actual'], gad.detailedRows.map(row => {
                    const conducted = gad.scopedProgramData.activities.filter(item => item.operatingUnit === row.ou && item.type === 'Training' && item.actualDate && new Date(item.actualDate).getFullYear() === Number(fundingYear));
                    return [row.ou, row.womenTargeted, row.womenAssisted,
                        conducted.some(item => reportedMembershipCount(item.actualParticipantsFemale) !== null) ? row.actualFemaleParticipants : 'Not Reported',
                        conducted.some(item => reportedMembershipCount(item.actualParticipantsMale) !== null) ? row.actualMaleParticipants : 'Not Reported',
                        row.beneficiaryCoverage === null ? 'Not Reported' : row.femaleBeneficiaries, row.beneficiaryCoverage === null ? 'Not Reported' : row.maleBeneficiaries];
                }), [1.4, 1.5, 1.5, 1.7, 1.7, 1.7, 1.7]), notes: ['Actual Obligations and Attributed Obligations are separate financial measures in the preceding table. No unavailable planned-sex or group targets have been invented.'] });
            const inclusion = buildReportInclusionRows(gad.scopedProgramData, Number(fundingYear));
            slides.push({ key: `gad-inclusion-${fundingYear}`, section: 'Gender And Development', title: 'Reported Inclusion Accomplishments', layout: 'table', subtitle,
                table: table(['Category', 'Subproject Actuals', 'Records Reporting', 'Training Actuals', 'Records Reporting', 'Activity Actuals', 'Records Reporting'], inclusion.map(row => [row.label, value(row.subprojects.value), row.subprojects.reported, value(row.trainings.value), row.trainings.reported, value(row.activities.value), row.activities.reported]), [2.3, 1.7, 1.5, 1.7, 1.5, 1.7, 1.5]),
                notes: ['Reported parent-level actuals only, using existing GAD completion/date scope. Categories may overlap and must not be added as distinct people. Missing values remain Not Reported.'] });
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
            charts: componentRows.length ? [{ ...chart('Average Component Achievement', componentRows.length >= 3 ? 'radar' : 'bar', componentRows.map(row => row.component), [{ name: 'Achievement', values: componentRows.map(row => row.percent!) }], '%'), maximum: 100, minimum: 0 }] : [],
            table: table(['Configured Component', 'Average Achievement', 'Assessed IPOs'], metrics.componentAverages.map(row => [row.component, row.percent === null ? 'Not Available' : `${number(row.percent, 1)}%`, row.count]), [7, 3, 2]), notes: ['Each recorded component score is normalized against its applicable questionnaire-version weight before averaging.'] });
        slides.push({ key: 'lod-progression', section: 'IPO Level Of Development', title: 'IPO Progression Over Time', layout: 'chart', charts: [chart('Assessed IPOs By Level', 'line', metrics.progressionByYear.map(row => String(row.year)), [1, 2, 3, 4, 5].map(level => ({ name: `Level ${level}`, values: metrics.progressionByYear.map(row => row[`level${level}` as 'level1']) })), 'IPOs')], notes: ['Only IPOs with an actual published LOD are included.'] });
        const ownOu = !context.access.dashboard.allOus || !context.access.lod.allOus;
        const summary = buildLodMonitoringSummary({ registry: metrics.summaryRegistry, assessments: data.lod.assessments, year: Number(context.lod.year), ownOu, ownRegion: ouToRegionMap[context.access.operatingUnit] ?? '', regionToOu: new Map(Object.entries(ouToRegionMap).map(([ou, region]) => [region, ou])), region: context.lod.region, province: context.lod.province });
        if (context.lod.year !== 'All') slides.push({ key: 'lod-monitoring', section: 'IPO Level Of Development', title: 'Level Of Development Monitoring', layout: 'table', subtitle,
            table: table([summary.groupLabel, ...LOD_SUMMARY_COLUMNS.map(row => row.label)], [...summary.rows, summary.totals].map(row => [row.group, ...LOD_SUMMARY_COLUMNS.map(column => row[column.key])]), [2.5, ...LOD_SUMMARY_COLUMNS.map(() => 1.1)]), notes: ['Monitoring covers all authorized IPOs in the selected geography; level/status browsing filters do not change its complete status counts.'] });
        slides.push({ key: 'lod-records', section: 'IPO Level Of Development', title: 'IPO Assessment Monitoring', layout: 'table', subtitle,
            table: table(['IPO', 'Region', 'Province', 'Assessment Year', 'LOD', 'Status'], metrics.filteredRows.map(row => [row.ipo.name, row.region, row.province, row.currentAssessment?.year ?? 'Not Assessed', row.currentLevel === null ? row.effectiveState.label : `Level ${row.currentLevel}`, row.status]), [3.5, 2.3, 2.2, 1.3, 1.5, 2]) });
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
    slides.push({ key: 'fpi-commodities', section: 'Farm Productivity And Income', title: 'Commodity Performance', layout: 'table', table: table(['Commodity', 'Type', 'Area / Heads', 'Investment (PHP)', 'Subproject Income (PHP)', 'Target Crop Yield (MT)', 'Actual Crop Yield (MT)'], fpi.commoditySummaries.map(row => [row.name, row.unit === 'crop' ? 'Crop' : 'Livestock', `${number(row.area, 2)} ${row.unit === 'crop' ? 'ha' : 'heads'}`, money(row.investment), money(row.subprojectIncome), row.unit === 'crop' ? number(row.targetYieldKg / 1000, 2) : 'Not Applicable', row.unit === 'crop' ? number(row.actualYieldKg / 1000, 2) : 'Not Applicable']), [2.5, 1.1, 1.4, 1.8, 1.9, 1.7, 1.7]) });
    slides.push({ key: 'fpi-markets', section: 'Farm Productivity And Income', title: 'Market Linkage Income', layout: 'table', table: table(['Partner', 'IPO', 'Commodity', 'Quantity', 'Unit', 'Sales (PHP)'], fpi.marketingRows.map(row => [row.marketName, row.ipoName, row.commodityName, number(row.quantity, 2), row.unitOfMeasure, money(row.salesValue)]), [2.5, 3, 2.5, 1.2, 1, 1.8]), notes: [warnings[1]] });

    const scad = filteredData.ipos.flatMap(ipo => (ipo.commodities ?? []).filter(row => row.isScad).map(row => [ipo.name, ipo.region, row.particular, row.type, number(Number(row.value) || 0, 2)]));
    if (scad.length) slides.push({ key: 'scad-registry', section: 'SCAD', title: 'SCAD Commodity Registry', layout: 'table', table: table(['IPO', 'Region', 'Commodity', 'Type', 'Recorded Area / Heads'], scad, [4, 2.5, 3, 1.2, 1.6]), notes: ['Current registry flags only. No historical milestones, collaboration outcomes or action plans are inferred.'] });
    slides.push({ key: 'takeaways', section: 'Summary', title: 'Key Takeaways', layout: 'overview', notes: [
        ...physical.metrics.filter(row => ['subprojects', 'trainings'].includes(row.id)).map(row => `${row.label}: ${row.annual.actual} actual against ${row.annual.target} annual targets.`),
        `Allocation: ${money(totals.allocation)}. Obligations: ${money(totals.obligation)}. Disbursements: ${money(totals.disbursement)}.`,
        ...warnings,
    ] });
    slides.push({ key: 'closing', section: 'Department Of Agriculture', title: 'Thank You', layout: 'closing', subtitle: '4K Program', notes: [`Extracted ${reportExtractionLabel(context.extractedAt)}`] });
    return { context, title: '4KIS Consolidated Performance Report', fileName: reportFileStem(context), slides, warnings };
}

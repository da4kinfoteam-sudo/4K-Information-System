import { calculateBAR1ReportData } from '../components/reports/BAR1Calculation';
import { getReportingMonthIndex, isParentRealignmentOrSavings } from '../components/reports/ReportUtils';
import type { RefFundSource } from '../constants';
import { reportCohortScope, reportSectionScope } from './dashboardReportContext';
import { prepareDashboardReportSources, type DashboardReportSources } from './dashboardReportSources';
import { isTransferAccomplishmentActive } from './budgetItemTransferRules';
import { collectFinancialLineItems, FINANCIAL_COMPONENTS, type FinancialLine, type FinancialLineItem } from './financialAggregation';
import type { DashboardReportContext } from './consolidatedReportTypes';
import { getActivityIpoIds, getActivityIpoNames } from './activityIpoLinks';
import { summarizeBpAppropriation, type BpUacsCodes } from './bpFormsBudget';

export interface ReportMeasure { target: number; actual: number }
export interface AnnualFinancialSummary {
    hasFinancialActivity: boolean;
    unallocatedActuals: UnallocatedFinancialActual[];
    allocation: number; activeBudget: number; supplemental: number;
    obligationTarget: number; disbursementTarget: number;
    obligation: number; disbursement: number;
    openingObligation: number; openingDisbursement: number;
    closingObligation: number; closingDisbursement: number;
    unobligated: number; undisbursed: number;
    savings: number; realignment: number; cancelled: number;
    obligationByMonth: number[]; disbursementByMonth: number[];
}
export interface UnallocatedFinancialActual {
    operatingUnit: string; item: string; stage: 'Obligation' | 'Disbursement';
    recordedDate: string; amount: number;
}
export interface ReportIndicatorGroup {
    key: string; component: string; title: string;
    indicators: Array<ReportMeasure & { label: string }>;
    financial: AnnualFinancialSummary;
}
export interface ReportingYearCohortModel {
    fundType: 'Current' | 'Continuing'; fundYear: number; reportingYear: number;
    data: ReturnType<typeof prepareDashboardReportSources>;
    primary: ReportMeasure;
    primaryByComponent: Record<string, ReportMeasure>;
    overview: Array<ReportMeasure & { label: string }>;
    financial: AnnualFinancialSummary;
    financialByComponent: Record<string, AnnualFinancialSummary>;
    appropriation: ReturnType<typeof summarizeBpAppropriation>;
    indicators: ReportIndicatorGroup[];
}

const n = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;

/** Validate real date-only values without guessing a calendar year from a month label. */
export function reportDateYear(value: unknown): number | null {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) return null;
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? year : null;
}

export function summarizeAnnualFinancials(items: FinancialLineItem[], reportingYear: number): AnnualFinancialSummary {
    const sum = (read: (item: FinancialLineItem) => number) => items.reduce((total, item) => total + read(item), 0);
    const before = (date?: string) => { const year = reportDateYear(date); return year !== null && year < reportingYear; };
    const adjustment = (kind: string) => sum(item => {
        const tag = item.status === 'Cancelled' || item.isCancelledLine ? 'Cancelled'
            : item.lineTag || (item.isRealignment ? 'Realignment' : item.isSavings ? 'Savings' : '');
        return tag === kind ? n(item.excludedTargetAllocation) : 0;
    });
    const approved = (item: FinancialLineItem) => !item.workflowStatus || item.workflowStatus === 'APPROVED';
    const evidence = items.filter(approved).map(item => ({ item, entries: financialActualEvidence(item.line) }));
    const total = (stage: 'Obligation' | 'Disbursement', accepts: (date?: string) => boolean) => evidence.reduce((sum, row) => sum + row.entries
        .filter(entry => entry.stage === stage && accepts(entry.date)).reduce((value, entry) => value + entry.amount, 0), 0);
    const annual = (date?: string) => reportDateYear(date) === reportingYear;
    const allocation = sum(item => item.alloc), obligation = total('Obligation', annual), disbursement = total('Disbursement', annual);
    const savings = adjustment('Savings'), realignment = adjustment('Realignment'), cancelled = adjustment('Cancelled');
    const activeBudget = allocation + savings + realignment;
    const openingObligation = total('Obligation', before), openingDisbursement = total('Disbursement', before);
    const unallocatedActuals = evidence.flatMap(({ item, entries }) => entries.filter(entry => reportDateYear(entry.date) === null && entry.amount !== 0)
        .map(entry => ({ operatingUnit: item.operatingUnit || 'Not Recorded', item: item.activityName || 'Not Recorded', stage: entry.stage,
            recordedDate: entry.date || 'Not Recorded', amount: entry.amount })));
    const schedules = (stage: 'Obligation' | 'Disbursement') => sum(item => {
        // BEDS 3 retains the original twelve-month target columns for legacy PM records.
        if (stage === 'Disbursement' && item.line.targetScheduleVersion !== 2 && item.alloc > 0) {
            const monthly = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
                .reduce((total, month) => total + n(item.line[`disbursement${month}`]), 0);
            if (monthly > 0) return item.recordYear === reportingYear ? monthly : 0;
        }
        return item[`target${stage}Schedules`].reduce((total, entry) =>
            getReportingMonthIndex(entry.month, String(reportingYear), item.recordYear) === undefined ? total : total + entry.amount, 0);
    });
    const closingObligation = openingObligation + obligation, closingDisbursement = openingDisbursement + disbursement;
    return {
        hasFinancialActivity: unallocatedActuals.length > 0 || evidence.some(row => row.entries.some(entry => annual(entry.date))),
        unallocatedActuals,
        allocation, activeBudget, supplemental: savings + realignment,
        obligationTarget: schedules('Obligation'), disbursementTarget: schedules('Disbursement'),
        obligation, disbursement, openingObligation, openingDisbursement, closingObligation, closingDisbursement,
        unobligated: activeBudget - closingObligation, undisbursed: closingObligation - closingDisbursement,
        savings, realignment, cancelled,
        obligationByMonth: Array.from({ length: 12 }, (_, index) => total('Obligation', date => annual(date) && Number(date!.slice(5, 7)) === index + 1)),
        disbursementByMonth: Array.from({ length: 12 }, (_, index) => total('Disbursement', date => annual(date) && Number(date!.slice(5, 7)) === index + 1)),
    };
}

/** Export-only evidence precedence; unknown years never inherit a funding or target date. */
function financialActualEvidence(line: FinancialLine) {
    const entries: Array<{ stage: 'Obligation' | 'Disbursement'; date?: string; amount: number }> = [];
    const add = (stage: 'Obligation' | 'Disbursement', amount: unknown, date?: string) => entries.push({ stage, amount: n(amount), date });
    if (line.obligations?.length) line.obligations.forEach(entry => add('Obligation', entry.amount, entry.date));
    else add('Obligation', line.actualObligationAmount, line.actualObligationDate);
    if (line.disbursements?.length) line.disbursements.forEach(entry => add('Disbursement', entry.amount, entry.date));
    else {
        const monthly = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const monthlyTotal = monthly.reduce((total, month) => total + n(line[`actualDisbursement${month}`]), 0);
        // Month-only legacy columns contain no calendar-year evidence, even on a dated parent.
        // Preserve the existing positive-month-total/scalar precedence. Only retain otherwise
        // unrepresented signed monthly evidence when no nonzero scalar actual competes with it.
        if (monthlyTotal > 0 || n(line.actualDisbursementAmount) === 0 && monthly.some(month => n(line[`actualDisbursement${month}`]) !== 0)) monthly.forEach(month => {
            if (n(line[`actualDisbursement${month}`]) !== 0) add('Disbursement', line[`actualDisbursement${month}`], month);
        });
        else add('Disbursement', line.actualDisbursementAmount, line.actualDisbursementDate);
    }
    return entries;
}

type PhysicalData = ReturnType<typeof prepareDashboardReportSources>['filteredData'];
type Parent = PhysicalData['subprojects'][number] | PhysicalData['trainings'][number] | PhysicalData['officeReqs'][number] | PhysicalData['staffingReqs'][number];
const eligibleActual = (row: Parent, date: unknown, year: number, needsCompleted = false) => row.status !== 'Cancelled'
    && (!needsCompleted || row.status === 'Completed') && isTransferAccomplishmentActive(row) && reportDateYear(date) === year;
const targetIncluded = (row: Parent, date: unknown, year: number, continuing: boolean) => row.status !== 'Cancelled'
    && !isParentRealignmentOrSavings(row) && (continuing ? reportDateYear(date) !== null : reportDateYear(date) === year);

function primaryOutputs(data: PhysicalData, year: number, continuing: boolean) {
    const components = Object.fromEntries(FINANCIAL_COMPONENTS.map(component => [component, { target: 0, actual: 0 }])) as Record<string, ReportMeasure>;
    const add = (row: Parent, component: string, targetDate: unknown, actualDate: unknown, count: number, needsCompleted: boolean) => {
        const bucket = components[component] ?? components['Program Management'];
        if (targetIncluded(row, targetDate, year, continuing)) bucket.target += count;
        if (eligibleActual(row, actualDate, year, needsCompleted)) bucket.actual += count;
    };
    data.subprojects.forEach(row => add(row, 'Production and Livelihood', row.estimatedCompletionDate, row.actualCompletionDate, 1, true));
    [...data.trainings, ...data.otherActivities].forEach(row => add(row, row.component, row.endDate || row.date, row.actualDate, 1, true));
    data.officeReqs.forEach(row => add(row, 'Program Management', row.physicalDeliveryDate || row.obligationDate, row.actualDate || row.actualObligationDate, n(row.numberOfUnits) || 1, false));
    data.staffingReqs.forEach(row => add(row, row.component || 'Program Management', row.obligationDate, row.actualDate || row.actualObligationDate, 1, false));
    return { components, total: Object.values(components).reduce((sum, row) => ({ target: sum.target + row.target, actual: sum.actual + row.actual }), { target: 0, actual: 0 }) };
}

/** Only copies used for aggregation are changed; stored dates and input objects are untouched. */
function annualPhysicalData(data: PhysicalData, year: number): PhysicalData {
    const annualDate = (row: Parent, date: string | undefined, completed = false) => eligibleActual(row, date, year, completed) ? date : undefined;
    return {
        ...data,
        subprojects: data.subprojects.filter(row => row.status !== 'Cancelled').map(row => ({ ...row, actualCompletionDate: annualDate(row, row.actualCompletionDate, true) })),
        trainings: data.trainings.filter(row => row.status !== 'Cancelled').map(row => ({ ...row, actualDate: annualDate(row, row.actualDate, true) })),
        otherActivities: data.otherActivities.filter(row => row.status !== 'Cancelled').map(row => ({ ...row, actualDate: annualDate(row, row.actualDate, true) })),
        officeReqs: data.officeReqs.filter(row => row.status !== 'Cancelled').map(row => ({ ...row, actualDate: annualDate(row, row.actualDate), actualObligationDate: annualDate(row, row.actualObligationDate) })),
        staffingReqs: data.staffingReqs.filter(row => row.status !== 'Cancelled').map(row => ({ ...row, actualDate: annualDate(row, row.actualDate), actualObligationDate: annualDate(row, row.actualObligationDate) })),
    };
}

function annualTargetData(data: PhysicalData, year: number): PhysicalData {
    const date = (value?: string) => reportDateYear(value) === year ? value : undefined;
    return {
        ...data,
        subprojects: data.subprojects.map(row => ({ ...row, estimatedCompletionDate: date(row.estimatedCompletionDate) })),
        trainings: data.trainings.map(row => ({ ...row, endDate: date(row.endDate || row.date), date: date(row.endDate || row.date) })),
        otherActivities: data.otherActivities.map(row => ({ ...row, endDate: date(row.endDate), date: date(row.date) })),
        officeReqs: data.officeReqs.map(row => ({ ...row, obligationDate: date(row.obligationDate) })),
        staffingReqs: data.staffingReqs.map(row => ({ ...row, obligationDate: date(row.obligationDate) })),
    };
}

function canonicalPhysicalLinks(data: PhysicalData): PhysicalData {
    const byId = new Map(data.ipos.map(ipo => [Number(ipo.id), ipo]));
    const byName = new Map<string, number[]>();
    for (const ipo of data.ipos) { const key = ipo.name.trim().toLocaleLowerCase(); byName.set(key, [...(byName.get(key) ?? []), Number(ipo.id)]); }
    const identity = (id: unknown, name = '') => {
        if (Number.isSafeInteger(Number(id)) && Number(id) > 0) return `ipo-id:${id}`;
        const matches = byName.get(name.trim().toLocaleLowerCase());
        return matches?.length === 1 ? `ipo-id:${matches[0]}` : name.trim() ? `ipo-label:${name.trim().toLocaleLowerCase()}` : '';
    };
    const names = (row: PhysicalData['trainings'][number]) => {
        const ids = getActivityIpoIds(row);
        return ids.length ? ids.map(id => identity(id, byId.get(id)?.name)) : getActivityIpoNames(row).map(name => identity(undefined, name));
    };
    return {
        ...data,
        ipos: data.ipos.map(ipo => ({ ...ipo, name: identity(ipo.id, ipo.name) })),
        subprojects: data.subprojects.map(row => ({ ...row, indigenousPeopleOrganization: identity(row.ipo_id, row.indigenousPeopleOrganization) })),
        trainings: data.trainings.map(row => ({ ...row, participatingIpos: names(row) })),
        otherActivities: data.otherActivities.map(row => ({ ...row, participatingIpos: names(row) })),
    };
}

function flattenIndicators(tree: ReturnType<typeof calculateBAR1ReportData>) {
    type Leaf = { indicator: string; target: { total: number }; actual: { total: number } };
    const groups: Array<{ key: string; component: string; title: string; financialPackage?: string; leaves: Leaf[] }> = [];
    for (const component of FINANCIAL_COMPONENTS) {
        const section = tree[component];
        if (Array.isArray(section)) {
            for (const group of section) groups.push({ key: `${component}/${group.indicator}`, component, title: group.indicator, leaves: group.items ?? [group] });
        } else for (const [name, group] of Object.entries(section?.packages ?? {}) as Array<[string, { items: any[] }]>) {
            if (name === 'Subproject Reach') continue; // Its reach rows are already present in the package outputs.
            if (component === 'Program Management' && (name === 'Staff Requirements' || name === 'Office Requirements')) {
                const staffing = name === 'Staff Requirements';
                groups.push({ key: `${component}/${name}`, component, title: staffing ? 'Staffing Requirements' : name, financialPackage: name,
                    leaves: [{ indicator: staffing ? 'Number of Staff Supported' : 'Number of Office Requirement Units',
                        target: { total: group.items.reduce((sum, item) => sum + n(item.target.total), 0) },
                        actual: { total: group.items.reduce((sum, item) => sum + n(item.actual.total), 0) } }],
                });
            } else if (component === 'Program Management') {
                for (const item of group.items) groups.push({ key: `${component}/${name}/${item.indicator}`, component, title: item.indicator, leaves: item.items ?? [item] });
            } else groups.push({ key: `${component}/${name}`, component, title: name, leaves: group.items });
        }
    }
    return groups;
}

function buildOverview(data: PhysicalData, year: number, continuing: boolean) {
    const sp = data.subprojects;
    const tr = data.trainings;
    const iposByName = new Map(data.ipos.map(ipo => [ipo.name, ipo]));
    const ipoKey = (name: string) => iposByName.has(name) ? `id:${iposByName.get(name)!.id}` : `name:${name}`;
    const reach = (actual: boolean) => {
        const subprojects = sp.filter(row => actual ? eligibleActual(row, row.actualCompletionDate, year, true) : targetIncluded(row, row.estimatedCompletionDate, year, continuing));
        const trainings = tr.filter(row => actual ? eligibleActual(row, row.actualDate, year, true) : targetIncluded(row, row.endDate || row.date, year, continuing));
        const spNames = subprojects.map(row => row.indigenousPeopleOrganization).filter(Boolean);
        const trNames = trainings.flatMap(row => row.participatingIpos ?? []).filter(Boolean);
        const allNames = [...spNames, ...trNames];
        return [new Set(allNames.map(ipoKey)).size, subprojects.length, new Set(spNames.map(ipoKey)).size, trainings.length,
            new Set(trNames.map(ipoKey)).size, new Set(allNames.map(name => iposByName.get(name)?.ancestralDomainNo).filter(Boolean)).size];
    };
    const targets = reach(false), actuals = reach(true);
    return ['IPOs Assisted', 'Subprojects', 'IPOs With Subprojects', 'Trainings Conducted', 'IPOs With Trainings', 'Ancestral Domains Assisted'].map((label, index) => ({ label, target: targets[index], actual: actuals[index] }));
}

export function buildReportingYearCohort(context: DashboardReportContext, sources: DashboardReportSources, references: RefFundSource[], fundType: 'Current' | 'Continuing', uacsCodes: BpUacsCodes = {}): ReportingYearCohortModel {
    const scope = reportSectionScope(context, 'program');
    if (!scope) throw new Error('Dashboard report access is unavailable.');
    const data = prepareDashboardReportSources(sources, reportCohortScope(context, fundType, scope), references);
    // BAR1 uses labels for reach sets. Give this private calculation view stable ID keys,
    // without changing source labels or the data passed to FPI/GAD and other report consumers.
    const physicalData = canonicalPhysicalLinks({ ...data.filteredData, ipos: data.financialSourceData.ipos });
    const year = context.reportingYear, continuing = fundType === 'Continuing';
    const annual = annualPhysicalData(physicalData, year);
    const actualGroups = flattenIndicators(calculateBAR1ReportData(annual, 'All', 'All', { reportingYear: String(year) }));
    const targetData = { ...physicalData, subprojects: physicalData.subprojects.filter(row => row.status !== 'Cancelled'), trainings: physicalData.trainings.filter(row => row.status !== 'Cancelled'), otherActivities: physicalData.otherActivities.filter(row => row.status !== 'Cancelled'), officeReqs: physicalData.officeReqs.filter(row => row.status !== 'Cancelled'), staffingReqs: physicalData.staffingReqs.filter(row => row.status !== 'Cancelled') };
    const targets = new Map(flattenIndicators(calculateBAR1ReportData(continuing ? targetData : annualTargetData(targetData, year), 'All', 'All', { reportingYear: continuing ? 'All' : String(year) })).map(group => [group.key, group]));
    const input = { ...data.financialSourceData, activities: [...data.financialSourceData.trainings, ...data.financialSourceData.otherActivities] };
    // Collect evidence once; the export summary, not the collector's legacy year fallback,
    // assigns dated actuals to annual/opening windows and preserves undated amounts separately.
    const items = collectFinancialLineItems(input, { year: 'All', actualYear: 'All', includeTaggedExclusions: true, includeZeroActualEntries: true });
    const physical = primaryOutputs(data.filteredData, year, continuing);
    const indicators: ReportIndicatorGroup[] = actualGroups.map(group => {
        const financialItems = items.filter(item => {
            if (item.component !== group.component) return false;
            if (group.financialPackage) return item.sourceType === 'programManagement' && item.packageType === group.financialPackage;
            if (group.title === 'Trainings') return item.sourceType === 'training';
            if (group.component === 'Production and Livelihood') return item.sourceType === 'subproject' && item.packageType === group.title;
            return item.activityName === group.title && item.sourceType !== 'training';
        });
        const target = targets.get(group.key);
        return { key: group.key, component: group.component, title: group.title,
            indicators: group.leaves.map((leaf, index) => ({ label: leaf.indicator, actual: leaf.actual.total, target: target?.leaves[index]?.target.total ?? 0 })),
            financial: summarizeAnnualFinancials(financialItems, year),
        };
    });
    // Other Expenses have no physical BAR1 leaves, but must not disappear with financial activity.
    const otherExpenses = items.filter(item => item.packageType === 'Other Expenses');
    indicators.push({ key: 'Program Management/Other Expenses', component: 'Program Management', title: 'Other Expenses', indicators: [], financial: summarizeAnnualFinancials(otherExpenses, year) });
    return {
        fundType, fundYear: year - (continuing ? 1 : 0), reportingYear: year, data,
        primary: physical.total, primaryByComponent: physical.components, overview: buildOverview(physicalData, year, continuing),
        financial: summarizeAnnualFinancials(items, year),
        financialByComponent: Object.fromEntries(FINANCIAL_COMPONENTS.map(component => [component, summarizeAnnualFinancials(items.filter(item => item.component === component), year)])),
        appropriation: summarizeBpAppropriation(data.filteredData, uacsCodes),
        indicators: indicators.filter(group => group.financial.hasFinancialActivity || group.indicators.some(leaf => leaf.target !== 0 || leaf.actual !== 0)
            || ['allocation', 'activeBudget', 'obligationTarget', 'disbursementTarget', 'obligation', 'disbursement', 'openingObligation', 'openingDisbursement', 'cancelled'].some(key => group.financial[key] !== 0)),
    };
}

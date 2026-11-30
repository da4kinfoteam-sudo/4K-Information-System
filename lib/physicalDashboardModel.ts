import type { Subproject, IPO, Training, OtherActivity, OfficeRequirement, StaffingRequirement } from '../constants';
import { operatingUnits, ouToRegionMap } from '../constants';
import { getActivityDisplayTitle } from './activityTitles';
import { isMonthTargetOverdue } from './dateStatus';
import { isTransferAccomplishmentActive } from './budgetItemTransferRules';

export type PhysicalDashboardData = {
    subprojects: Subproject[];
    trainings: Training[];
    otherActivities: OtherActivity[];
    officeReqs: OfficeRequirement[];
    staffingReqs: StaffingRequirement[];
    ipos: IPO[];
};

export interface PhysicalDashboardModelOptions {
    /** Already-authorized, applied funding/OU cohort, as supplied to the dashboard. */
    data: PhysicalDashboardData;
    selectedYear: string;
    selectedYears?: string[];
    selectedOu?: string;
    selectedOus?: string[];
    /** Zero-based month, matching the dashboard control. */
    asOfMonth: number;
    /** Clock used only for overdue flags; reporting periods still use selectedYear/asOfMonth. */
    now?: Date;
}

export type ModalType = 'ipos' | 'subprojects' | 'trainings' | 'ads' | 'provinces';
export type MetricId = 'ipos' | 'subprojects' | 'iposWithSubprojects' | 'trainings' | 'iposTrained' | 'ads';
export type TrendIndicatorId = 'physicalPercentage' | 'ipos' | 'subprojects' | 'trainings' | 'ads';

export type ModalItemWithOu = {
    id: string | number;
    name: string;
    details?: string;
    operatingUnit?: string;
    targetDate?: string;
    actualDate?: string;
    isCompleted?: boolean;
    isOverdue?: boolean;
    isUnresolved?: boolean;
    isUnresolvedPlaceholder?: boolean;
    unresolvedIpoReferences?: string[];
};

export type MetricScope = {
    target: number;
    actual: number;
    targets: ModalItemWithOu[];
    accomplishments: ModalItemWithOu[];
};

export type Metric = {
    id: MetricId;
    label: string;
    variant: string;
    modalType: ModalType;
    annual: MetricScope;
    monthly: MetricScope;
    quarterly: MetricScope;
    cumulative: MetricScope;
};

export type ProvincePerformance = {
    key: string;
    ou: string;
    province: string;
    targetIpos: number;
    actualIpos: number;
    targetSubprojects: number;
    actualSubprojects: number;
    targetTrainings: number;
    actualTrainings: number;
    rate: number;
};

export type RecentSubmission = {
    id: string;
    name: string;
    type: string;
    component: string;
    operatingUnit: string;
    editedAt: string;
    completionDate: string;
};

export type CumulativeTrendRow = {
    month: string;
    monthShort: string;
    target: number;
    actual: number;
    rate: number;
};

export const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

export const shortMonthNames = monthNames.map(month => month.slice(0, 3));

const OU_DISPLAY_ORDER = [
    'NPMO',
    'RPMO CAR',
    'RPMO 1',
    'RPMO 2',
    'RPMO 3',
    'RPMO 4A',
    'RPMO 4B',
    'RPMO 5',
    'RPMO 6',
    'RPMO 7',
    'RPMO NIR',
    'RPMO 8',
    'RPMO 9',
    'RPMO 10',
    'RPMO 11',
    'RPMO 12',
    'RPMO 13',
];

export const getOuSortIndex = (ou?: string) => {
    if (!ou) return 9999;
    const preferredIndex = OU_DISPLAY_ORDER.indexOf(ou);
    if (preferredIndex >= 0) return preferredIndex;
    const canonicalIndex = operatingUnits.indexOf(ou);
    return canonicalIndex >= 0 ? 1000 + canonicalIndex : 9999;
};

export const compareOuThenName = (a?: string, b?: string, aName = '', bName = '') => {
    const orderDiff = getOuSortIndex(a) - getOuSortIndex(b);
    if (orderDiff !== 0) return orderDiff;
    return (a || '').localeCompare(b || '') || aName.localeCompare(bName);
};

export const formatDate = (dateString?: string) => {
    if (!dateString) return 'N/A';
    const date = new Date(`${dateString}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return 'N/A';
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
};


const parseDate = (dateString?: string) => {
    if (!dateString) return null;
    const date = new Date(`${dateString}T00:00:00`);
    return Number.isNaN(date.getTime()) ? null : date;
};

const getDateYear = (dateString?: string) => parseDate(dateString)?.getFullYear().toString();
const getDateMonth = (dateString?: string) => {
    const parsed = parseDate(dateString);
    return parsed ? parsed.getMonth() : -1;
};

const getActivityTargetDate = (activity: Training | OtherActivity) => activity.endDate || activity.date;

export const getQuarterBounds = (monthIndex: number) => {
    const start = Math.floor(Math.max(0, Math.min(11, monthIndex)) / 3) * 3;
    return { start, end: start + 2, label: `Q${Math.floor(start / 3) + 1}` };
};

const isDateInMonthRange = (dateString: string | undefined, startMonth: number, endMonth: number) => {
    const month = getDateMonth(dateString);
    return month >= startMonth && month <= endMonth;
};


const getSelectedAsOfCutoff = (selectedYear: string, asOfMonth: number) => {
    const safeMonth = Math.max(0, Math.min(11, asOfMonth));
    const selectedYearNumber = Number(selectedYear);
    return {
        month: safeMonth,
        label: monthNames[safeMonth],
        cutoffDate: Number.isFinite(selectedYearNumber)
            ? new Date(selectedYearNumber, safeMonth + 1, 0, 23, 59, 59, 999)
            : null as Date | null,
    };
};

const isDueByCutoff = (dateString: string | undefined, cutoff: ReturnType<typeof getSelectedAsOfCutoff>) => {
    if (!dateString) return false;
    if (!cutoff.cutoffDate) {
        const month = getDateMonth(dateString);
        return month >= 0 && month <= cutoff.month;
    }
    const parsed = parseDate(dateString);
    return !!parsed && parsed.getTime() <= cutoff.cutoffDate.getTime();
};

const matchesSelectedYear = (dateString: string | undefined, selectedYear: string, selectedYears?: string[]) => {
    if (selectedYears) return selectedYears.includes(getDateYear(dateString));
    if (selectedYear === 'All') return true;
    return getDateYear(dateString) === selectedYear;
};

const isTargetRecord = (record: { status?: string; isRealignment?: boolean; isSavings?: boolean; isTransferTargetExcluded?: boolean }) =>
    record.status !== 'Cancelled' && !record.isRealignment && !record.isSavings && !record.isTransferTargetExcluded;

const isCompletedSubproject = (subproject: Subproject) =>
    isTransferAccomplishmentActive(subproject) && subproject.status === 'Completed' && !!subproject.actualCompletionDate;

const isCompletedTraining = (training: Training) =>
    isTransferAccomplishmentActive(training) && training.status !== 'Cancelled' && !!training.actualDate;

export const percent = (actual: number, target: number) => target > 0 ? Math.round((actual / target) * 100) : 0;

export const getStatus = (actual: number, target: number, options: { notYetDue?: boolean } = {}) => {
    if (target === 0) {
        if (options.notYetDue) return { label: 'Not Yet Due', tone: 'neutral' };
        return { label: actual > 0 ? 'Recorded' : 'No target', tone: 'neutral' };
    }
    const value = percent(actual, target);
    if (value >= 80) return { label: 'On Track', tone: 'good' };
    if (value >= 50) return { label: 'Needs Attention', tone: 'warning' };
    return { label: 'Critical', tone: 'danger' };
};


// Keep the LocationPicker province rules without importing its React UI module.
const getProvinceForIpo = (ipo?: IPO) => {
    const location = ipo?.location || '';
    if (!location || location === 'Online') return 'Unspecified Province';
    const parts = location.split(',').map(part => part.trim());
    return (parts.length >= 2 ? parts[parts.length - 1] : '') || 'Unspecified Province';
};

// Preserve the dashboard's existing calculations; scope enforcement belongs to the caller.
export const buildPhysicalDashboardModel = ({
    data,
    selectedYear,
    selectedYears,
    selectedOu = 'All',
    selectedOus,
    asOfMonth,
    now = new Date(),
}: PhysicalDashboardModelOptions) => {
    const regionToOuMap: Record<string, string> = {};
    Object.entries(ouToRegionMap).forEach(([ou, region]) => {
        regionToOuMap[region] = ou;
    });
    const ipoMap = new Map<string, IPO>((data.ipos || []).map(ipo => [ipo.name, ipo]));
    const targetSubprojects = (data.subprojects || []).filter(isTargetRecord);
    const targetTrainings = (data.trainings || []).filter(isTargetRecord);
    const actualSubprojects = (data.subprojects || []).filter(sp =>
        isCompletedSubproject(sp) && matchesSelectedYear(sp.actualCompletionDate, selectedYear, selectedYears)
    );
    const actualTrainings = (data.trainings || []).filter(training =>
        isCompletedTraining(training) && matchesSelectedYear(training.actualDate, selectedYear, selectedYears)
    );
    const cumulativeCutoff = getSelectedAsOfCutoff(selectedYear, asOfMonth);
    const quarterBounds = getQuarterBounds(asOfMonth);

    const monthTargetSubprojects = targetSubprojects.filter(sp => getDateMonth(sp.estimatedCompletionDate) === asOfMonth);
    const monthTargetTrainings = targetTrainings.filter(training => getDateMonth(getActivityTargetDate(training)) === asOfMonth);
    const monthActualSubprojects = actualSubprojects.filter(sp => getDateMonth(sp.actualCompletionDate) === asOfMonth);
    const monthActualTrainings = actualTrainings.filter(training => getDateMonth(training.actualDate) === asOfMonth);
    const quarterTargetSubprojects = targetSubprojects.filter(sp => isDateInMonthRange(sp.estimatedCompletionDate, quarterBounds.start, quarterBounds.end));
    const quarterTargetTrainings = targetTrainings.filter(training => isDateInMonthRange(getActivityTargetDate(training), quarterBounds.start, quarterBounds.end));
    const quarterActualSubprojects = actualSubprojects.filter(sp => isDateInMonthRange(sp.actualCompletionDate, quarterBounds.start, quarterBounds.end));
    const quarterActualTrainings = actualTrainings.filter(training => isDateInMonthRange(training.actualDate, quarterBounds.start, quarterBounds.end));
    const cumulativeTargetSubprojects = targetSubprojects.filter(sp => isDueByCutoff(sp.estimatedCompletionDate, cumulativeCutoff));
    const cumulativeTargetTrainings = targetTrainings.filter(training => isDueByCutoff(getActivityTargetDate(training), cumulativeCutoff));
    const cumulativeActualSubprojects = actualSubprojects.filter(sp => isDueByCutoff(sp.actualCompletionDate, cumulativeCutoff));
    const cumulativeActualTrainings = actualTrainings.filter(training => isDueByCutoff(training.actualDate, cumulativeCutoff));

    const getIpoSetFromSubprojects = (items: Subproject[]): Set<string> =>
        new Set(items.map(sp => sp.indigenousPeopleOrganization).filter((name): name is string => !!name));
    const getIpoSetFromTrainings = (items: Training[]): Set<string> =>
        new Set(items.flatMap(training => training.participatingIpos || []).filter((name): name is string => !!name));
    const unionSets = (...sets: Set<string>[]): Set<string> => {
        const merged = new Set<string>();
        sets.forEach(set => set.forEach(value => merged.add(value)));
        return merged;
    };

    const getLinkedTargetsForIpo = (ipoName: string, subprojects: Subproject[], trainings: Training[]) => [
        ...subprojects.filter(sp => sp.indigenousPeopleOrganization === ipoName),
        ...trainings.filter(training => (training.participatingIpos || []).includes(ipoName)),
    ];

    const isLinkedTargetIncomplete = (item: Subproject | Training) => {
        if ('indigenousPeopleOrganization' in item) return !isCompletedSubproject(item);
        return !isCompletedTraining(item);
    };

    const getLinkedTargetDate = (item: Subproject | Training) =>
        'indigenousPeopleOrganization' in item ? item.estimatedCompletionDate : getActivityTargetDate(item);

    const getUnresolvedIpoReferences = (names: Array<string | undefined>) =>
        Array.from(new Set(names.filter((name): name is string => !!name && !ipoMap.has(name))));

    const formatLinkedSource = (item: Subproject | Training) => {
        const sourceType = 'indigenousPeopleOrganization' in item ? 'Subproject' : 'Training';
        return `${sourceType}: ${item.name} (ID: ${item.id}, OU: ${item.operatingUnit || 'Unknown OU'})`;
    };

    const getLinkedSourceOu = (items: Array<Subproject | Training>) => {
        const sourceOus = Array.from(new Set(items.map(item => item.operatingUnit || 'Unknown OU')));
        if (sourceOus.length === 1) return sourceOus[0];
        return sourceOus.length > 1 ? 'Multiple OUs' : 'Unknown OU';
    };

    const areAllLinkedTargetsOverdueAndIncomplete = (items: Array<Subproject | Training>) => {
        const overdueItems = items.filter(item => isMonthTargetOverdue(getLinkedTargetDate(item), now));
        return overdueItems.length > 0 && overdueItems.every(isLinkedTargetIncomplete);
    };

    const makeIpoItems = (
        names: Set<string>,
        options: {
            completedNames?: Set<string>;
            targetSubprojects?: Subproject[];
            targetTrainings?: Training[];
        } = {}
    ) => Array.from(names)
        .map(name => {
            const ipo = ipoMap.get(name);
            const linkedTargets = getLinkedTargetsForIpo(
                name,
                options.targetSubprojects || [],
                options.targetTrainings || []
            );
            const isCompleted = options.completedNames?.has(name) || false;
            if (!ipo) {
                return {
                    id: `unresolved-ipo:${name}`,
                    name: `Unresolved IPO reference: ${name.trim() || '(blank reference)'}`,
                    details: linkedTargets.length > 0
                        ? `Linked records: ${linkedTargets.map(formatLinkedSource).join('; ')}`
                        : 'No linked source record was found in this view.',
                    operatingUnit: getLinkedSourceOu(linkedTargets),
                    isCompleted,
                    isOverdue: !isCompleted && areAllLinkedTargetsOverdueAndIncomplete(linkedTargets),
                    isUnresolved: true,
                    isUnresolvedPlaceholder: true,
                    unresolvedIpoReferences: [name],
                };
            }
            return {
                id: ipo.id,
                name: ipo.name,
                details: ipo.location,
                operatingUnit: regionToOuMap[ipo.region] || 'Unknown OU',
                isCompleted,
                isOverdue: !isCompleted && areAllLinkedTargetsOverdueAndIncomplete(linkedTargets),
            };
        })
        .sort((a, b) => compareOuThenName(a.operatingUnit, b.operatingUnit, a.name, b.name));

    const makeSubprojectItems = (items: Subproject[], completedIds?: Set<number>) => items
        .map(sp => {
            const isCompleted = completedIds?.has(sp.id) ?? isCompletedSubproject(sp);
            const unresolvedIpoReferences = getUnresolvedIpoReferences([sp.indigenousPeopleOrganization]);
            const unresolvedDetails = unresolvedIpoReferences.length > 0
                ? ` | Unresolved IPO reference: ${unresolvedIpoReferences.join(', ')}`
                : '';
            return {
                id: sp.id,
                name: sp.name,
                details: `${sp.indigenousPeopleOrganization} | Target: ${formatDate(sp.estimatedCompletionDate)} | Completed: ${formatDate(sp.actualCompletionDate)}${unresolvedDetails}`,
                operatingUnit: sp.operatingUnit,
                targetDate: sp.estimatedCompletionDate,
                actualDate: sp.actualCompletionDate,
                isCompleted,
                isOverdue: !isCompleted && isMonthTargetOverdue(sp.estimatedCompletionDate, now),
                isUnresolved: unresolvedIpoReferences.length > 0,
                unresolvedIpoReferences,
            };
        })
        .sort((a, b) => compareOuThenName(a.operatingUnit, b.operatingUnit, a.name, b.name));

    const makeTrainingItems = (items: Training[], completedIds?: Set<number>) => items
        .map(training => {
            const targetDate = getActivityTargetDate(training);
            const isCompleted = completedIds?.has(training.id) ?? isCompletedTraining(training);
            const unresolvedIpoReferences = getUnresolvedIpoReferences(training.participatingIpos || []);
            const unresolvedDetails = unresolvedIpoReferences.length > 0
                ? ` | Unresolved IPO reference${unresolvedIpoReferences.length > 1 ? 's' : ''}: ${unresolvedIpoReferences.join(', ')}`
                : '';
            return {
                id: training.id,
                name: getActivityDisplayTitle(training),
                details: `${training.component} | Target: ${formatDate(targetDate)} | Conducted: ${formatDate(training.actualDate)}${unresolvedDetails}`,
                operatingUnit: training.operatingUnit,
                targetDate,
                actualDate: training.actualDate,
                isCompleted,
                isOverdue: !isCompleted && isMonthTargetOverdue(targetDate, now),
                isUnresolved: unresolvedIpoReferences.length > 0,
                unresolvedIpoReferences,
            };
        })
        .sort((a, b) => compareOuThenName(a.operatingUnit, b.operatingUnit, a.name, b.name));

    const makeAdScope = (
        ipoNames: Set<string>,
        options: {
            completedIpoNames?: Set<string>;
            targetSubprojects?: Subproject[];
            targetTrainings?: Training[];
        } = {}
    ) => {
        const completedAdNos = new Set<string>();
        options.completedIpoNames?.forEach(name => {
            const ipo = ipoMap.get(name);
            if (ipo?.ancestralDomainNo) completedAdNos.add(ipo.ancestralDomainNo);
        });
        const adMap = new Map<string, { ipoNames: string[]; ou: string; linkedTargets: Array<Subproject | Training> }>();
        ipoNames.forEach(name => {
            const ipo = ipoMap.get(name);
            if (!ipo?.ancestralDomainNo) return;
            if (!adMap.has(ipo.ancestralDomainNo)) {
                adMap.set(ipo.ancestralDomainNo, {
                    ipoNames: [],
                    ou: regionToOuMap[ipo.region] || 'Unknown OU',
                    linkedTargets: [],
                });
            }
            const adItem = adMap.get(ipo.ancestralDomainNo)!;
            adItem.ipoNames.push(ipo.name);
            adItem.linkedTargets.push(...getLinkedTargetsForIpo(
                name,
                options.targetSubprojects || [],
                options.targetTrainings || []
            ));
        });
        return Array.from(adMap.entries())
            .map(([adNo, item]) => {
                const isCompleted = completedAdNos.has(adNo);
                return {
                    id: adNo,
                    name: `AD No: ${adNo}`,
                    details: item.ipoNames.join(', '),
                    operatingUnit: item.ou,
                    isCompleted,
                    isOverdue: !isCompleted && areAllLinkedTargetsOverdueAndIncomplete(item.linkedTargets),
                };
            })
            .sort((a, b) => compareOuThenName(a.operatingUnit, b.operatingUnit, a.name, b.name));
    };

    const makeMetricScope = (
        target: number,
        actual: number,
        targets: ModalItemWithOu[],
        accomplishments: ModalItemWithOu[]
    ): MetricScope => ({ target, actual, targets, accomplishments });

    const annualTargetIposWithSp = getIpoSetFromSubprojects(targetSubprojects);
    const annualActualIposWithSp = getIpoSetFromSubprojects(actualSubprojects);
    const annualTargetIposTrained = getIpoSetFromTrainings(targetTrainings);
    const annualActualIposTrained = getIpoSetFromTrainings(actualTrainings);
    const annualTargetIpos = unionSets(annualTargetIposWithSp, annualTargetIposTrained);
    const annualActualIpos = unionSets(annualActualIposWithSp, annualActualIposTrained);

    const cumulativeTargetIposWithSp = getIpoSetFromSubprojects(cumulativeTargetSubprojects);
    const cumulativeActualIposWithSp = getIpoSetFromSubprojects(cumulativeActualSubprojects);
    const cumulativeTargetIposTrained = getIpoSetFromTrainings(cumulativeTargetTrainings);
    const cumulativeActualIposTrained = getIpoSetFromTrainings(cumulativeActualTrainings);
    const cumulativeTargetIpos = unionSets(cumulativeTargetIposWithSp, cumulativeTargetIposTrained);
    const cumulativeActualIpos = unionSets(cumulativeActualIposWithSp, cumulativeActualIposTrained);

    const monthlyTargetIposWithSp = getIpoSetFromSubprojects(monthTargetSubprojects);
    const monthlyActualIposWithSp = getIpoSetFromSubprojects(monthActualSubprojects);
    const monthlyTargetIposTrained = getIpoSetFromTrainings(monthTargetTrainings);
    const monthlyActualIposTrained = getIpoSetFromTrainings(monthActualTrainings);
    const monthlyTargetIpos = unionSets(monthlyTargetIposWithSp, monthlyTargetIposTrained);
    const monthlyActualIpos = unionSets(monthlyActualIposWithSp, monthlyActualIposTrained);

    const quarterlyTargetIposWithSp = getIpoSetFromSubprojects(quarterTargetSubprojects);
    const quarterlyActualIposWithSp = getIpoSetFromSubprojects(quarterActualSubprojects);
    const quarterlyTargetIposTrained = getIpoSetFromTrainings(quarterTargetTrainings);
    const quarterlyActualIposTrained = getIpoSetFromTrainings(quarterActualTrainings);
    const quarterlyTargetIpos = unionSets(quarterlyTargetIposWithSp, quarterlyTargetIposTrained);
    const quarterlyActualIpos = unionSets(quarterlyActualIposWithSp, quarterlyActualIposTrained);

    const annualActualSubprojectIds = new Set<number>(actualSubprojects.map(sp => sp.id));
    const monthlyActualSubprojectIds = new Set<number>(monthActualSubprojects.map(sp => sp.id));
    const quarterlyActualSubprojectIds = new Set<number>(quarterActualSubprojects.map(sp => sp.id));
    const cumulativeActualSubprojectIds = new Set<number>(cumulativeActualSubprojects.map(sp => sp.id));
    const annualActualTrainingIds = new Set<number>(actualTrainings.map(training => training.id));
    const monthlyActualTrainingIds = new Set<number>(monthActualTrainings.map(training => training.id));
    const quarterlyActualTrainingIds = new Set<number>(quarterActualTrainings.map(training => training.id));
    const cumulativeActualTrainingIds = new Set<number>(cumulativeActualTrainings.map(training => training.id));

    const metrics: Metric[] = [
        {
            id: 'ipos',
            label: 'IPOs Assisted',
            variant: 'teal',
            modalType: 'ipos',
            annual: makeMetricScope(
                annualTargetIpos.size,
                annualActualIpos.size,
                makeIpoItems(annualTargetIpos, { completedNames: annualActualIpos, targetSubprojects, targetTrainings }),
                makeIpoItems(annualActualIpos, { targetSubprojects: actualSubprojects, targetTrainings: actualTrainings })
            ),
            monthly: makeMetricScope(
                monthlyTargetIpos.size,
                monthlyActualIpos.size,
                makeIpoItems(monthlyTargetIpos, { completedNames: monthlyActualIpos, targetSubprojects: monthTargetSubprojects, targetTrainings: monthTargetTrainings }),
                makeIpoItems(monthlyActualIpos, { targetSubprojects: monthActualSubprojects, targetTrainings: monthActualTrainings })
            ),
            quarterly: makeMetricScope(
                quarterlyTargetIpos.size,
                quarterlyActualIpos.size,
                makeIpoItems(quarterlyTargetIpos, { completedNames: quarterlyActualIpos, targetSubprojects: quarterTargetSubprojects, targetTrainings: quarterTargetTrainings }),
                makeIpoItems(quarterlyActualIpos, { targetSubprojects: quarterActualSubprojects, targetTrainings: quarterActualTrainings })
            ),
            cumulative: makeMetricScope(
                cumulativeTargetIpos.size,
                cumulativeActualIpos.size,
                makeIpoItems(cumulativeTargetIpos, { completedNames: cumulativeActualIpos, targetSubprojects: cumulativeTargetSubprojects, targetTrainings: cumulativeTargetTrainings }),
                makeIpoItems(cumulativeActualIpos, { targetSubprojects: cumulativeActualSubprojects, targetTrainings: cumulativeActualTrainings })
            ),
        },
        {
            id: 'subprojects',
            label: 'Subprojects',
            variant: 'orange',
            modalType: 'subprojects',
            annual: makeMetricScope(targetSubprojects.length, actualSubprojects.length, makeSubprojectItems(targetSubprojects, annualActualSubprojectIds), makeSubprojectItems(actualSubprojects)),
            monthly: makeMetricScope(monthTargetSubprojects.length, monthActualSubprojects.length, makeSubprojectItems(monthTargetSubprojects, monthlyActualSubprojectIds), makeSubprojectItems(monthActualSubprojects)),
            quarterly: makeMetricScope(quarterTargetSubprojects.length, quarterActualSubprojects.length, makeSubprojectItems(quarterTargetSubprojects, quarterlyActualSubprojectIds), makeSubprojectItems(quarterActualSubprojects)),
            cumulative: makeMetricScope(cumulativeTargetSubprojects.length, cumulativeActualSubprojects.length, makeSubprojectItems(cumulativeTargetSubprojects, cumulativeActualSubprojectIds), makeSubprojectItems(cumulativeActualSubprojects)),
        },
        {
            id: 'iposWithSubprojects',
            label: 'IPOs with Subprojects',
            variant: 'blue',
            modalType: 'ipos',
            annual: makeMetricScope(
                annualTargetIposWithSp.size,
                annualActualIposWithSp.size,
                makeIpoItems(annualTargetIposWithSp, { completedNames: annualActualIposWithSp, targetSubprojects }),
                makeIpoItems(annualActualIposWithSp, { targetSubprojects: actualSubprojects })
            ),
            monthly: makeMetricScope(
                monthlyTargetIposWithSp.size,
                monthlyActualIposWithSp.size,
                makeIpoItems(monthlyTargetIposWithSp, { completedNames: monthlyActualIposWithSp, targetSubprojects: monthTargetSubprojects }),
                makeIpoItems(monthlyActualIposWithSp, { targetSubprojects: monthActualSubprojects })
            ),
            quarterly: makeMetricScope(
                quarterlyTargetIposWithSp.size,
                quarterlyActualIposWithSp.size,
                makeIpoItems(quarterlyTargetIposWithSp, { completedNames: quarterlyActualIposWithSp, targetSubprojects: quarterTargetSubprojects }),
                makeIpoItems(quarterlyActualIposWithSp, { targetSubprojects: quarterActualSubprojects })
            ),
            cumulative: makeMetricScope(
                cumulativeTargetIposWithSp.size,
                cumulativeActualIposWithSp.size,
                makeIpoItems(cumulativeTargetIposWithSp, { completedNames: cumulativeActualIposWithSp, targetSubprojects: cumulativeTargetSubprojects }),
                makeIpoItems(cumulativeActualIposWithSp, { targetSubprojects: cumulativeActualSubprojects })
            ),
        },
        {
            id: 'trainings',
            label: 'Trainings Conducted',
            variant: 'violet',
            modalType: 'trainings',
            annual: makeMetricScope(targetTrainings.length, actualTrainings.length, makeTrainingItems(targetTrainings, annualActualTrainingIds), makeTrainingItems(actualTrainings)),
            monthly: makeMetricScope(monthTargetTrainings.length, monthActualTrainings.length, makeTrainingItems(monthTargetTrainings, monthlyActualTrainingIds), makeTrainingItems(monthActualTrainings)),
            quarterly: makeMetricScope(quarterTargetTrainings.length, quarterActualTrainings.length, makeTrainingItems(quarterTargetTrainings, quarterlyActualTrainingIds), makeTrainingItems(quarterActualTrainings)),
            cumulative: makeMetricScope(cumulativeTargetTrainings.length, cumulativeActualTrainings.length, makeTrainingItems(cumulativeTargetTrainings, cumulativeActualTrainingIds), makeTrainingItems(cumulativeActualTrainings)),
        },
        {
            id: 'iposTrained',
            label: 'IPOs with Trainings',
            variant: 'cyan',
            modalType: 'ipos',
            annual: makeMetricScope(
                annualTargetIposTrained.size,
                annualActualIposTrained.size,
                makeIpoItems(annualTargetIposTrained, { completedNames: annualActualIposTrained, targetTrainings }),
                makeIpoItems(annualActualIposTrained, { targetTrainings: actualTrainings })
            ),
            monthly: makeMetricScope(
                monthlyTargetIposTrained.size,
                monthlyActualIposTrained.size,
                makeIpoItems(monthlyTargetIposTrained, { completedNames: monthlyActualIposTrained, targetTrainings: monthTargetTrainings }),
                makeIpoItems(monthlyActualIposTrained, { targetTrainings: monthActualTrainings })
            ),
            quarterly: makeMetricScope(
                quarterlyTargetIposTrained.size,
                quarterlyActualIposTrained.size,
                makeIpoItems(quarterlyTargetIposTrained, { completedNames: quarterlyActualIposTrained, targetTrainings: quarterTargetTrainings }),
                makeIpoItems(quarterlyActualIposTrained, { targetTrainings: quarterActualTrainings })
            ),
            cumulative: makeMetricScope(
                cumulativeTargetIposTrained.size,
                cumulativeActualIposTrained.size,
                makeIpoItems(cumulativeTargetIposTrained, { completedNames: cumulativeActualIposTrained, targetTrainings: cumulativeTargetTrainings }),
                makeIpoItems(cumulativeActualIposTrained, { targetTrainings: cumulativeActualTrainings })
            ),
        },
        {
            id: 'ads',
            label: 'Ancestral Domains Assisted',
            variant: 'green',
            modalType: 'ads',
            annual: makeMetricScope(
                makeAdScope(annualTargetIpos).length,
                makeAdScope(annualActualIpos).length,
                makeAdScope(annualTargetIpos, { completedIpoNames: annualActualIpos, targetSubprojects, targetTrainings }),
                makeAdScope(annualActualIpos)
            ),
            monthly: makeMetricScope(
                makeAdScope(monthlyTargetIpos).length,
                makeAdScope(monthlyActualIpos).length,
                makeAdScope(monthlyTargetIpos, { completedIpoNames: monthlyActualIpos, targetSubprojects: monthTargetSubprojects, targetTrainings: monthTargetTrainings }),
                makeAdScope(monthlyActualIpos)
            ),
            quarterly: makeMetricScope(
                makeAdScope(quarterlyTargetIpos).length,
                makeAdScope(quarterlyActualIpos).length,
                makeAdScope(quarterlyTargetIpos, { completedIpoNames: quarterlyActualIpos, targetSubprojects: quarterTargetSubprojects, targetTrainings: quarterTargetTrainings }),
                makeAdScope(quarterlyActualIpos)
            ),
            cumulative: makeMetricScope(
                makeAdScope(cumulativeTargetIpos).length,
                makeAdScope(cumulativeActualIpos).length,
                makeAdScope(cumulativeTargetIpos, { completedIpoNames: cumulativeActualIpos, targetSubprojects: cumulativeTargetSubprojects, targetTrainings: cumulativeTargetTrainings }),
                makeAdScope(cumulativeActualIpos)
            ),
        },
    ];

    const monthSeries = monthNames.map((month, index) => {
        const monthTargets = [
            targetSubprojects.filter(sp => getDateMonth(sp.estimatedCompletionDate) === index).length,
            targetTrainings.filter(training => getDateMonth(getActivityTargetDate(training)) === index).length,
        ].reduce((sum, value) => sum + value, 0);
        const monthActuals = [
            actualSubprojects.filter(sp => getDateMonth(sp.actualCompletionDate) === index).length,
            actualTrainings.filter(training => getDateMonth(training.actualDate) === index).length,
        ].reduce((sum, value) => sum + value, 0);
        return { month, monthShort: shortMonthNames[index], target: monthTargets, actual: monthActuals };
    });

    const cumulativeTrendSeries = monthNames.map((month, index) => {
        const targetSubprojectsToMonth = targetSubprojects.filter(sp => {
            const monthIndex = getDateMonth(sp.estimatedCompletionDate);
            return monthIndex >= 0 && monthIndex <= index;
        });
        const targetTrainingsToMonth = targetTrainings.filter(training => {
            const monthIndex = getDateMonth(getActivityTargetDate(training));
            return monthIndex >= 0 && monthIndex <= index;
        });
        const actualSubprojectsToMonth = actualSubprojects.filter(sp => {
            const monthIndex = getDateMonth(sp.actualCompletionDate);
            return monthIndex >= 0 && monthIndex <= index;
        });
        const actualTrainingsToMonth = actualTrainings.filter(training => {
            const monthIndex = getDateMonth(training.actualDate);
            return monthIndex >= 0 && monthIndex <= index;
        });

        const targetIposToMonth = unionSets(
            getIpoSetFromSubprojects(targetSubprojectsToMonth),
            getIpoSetFromTrainings(targetTrainingsToMonth)
        );
        const actualIposToMonth = unionSets(
            getIpoSetFromSubprojects(actualSubprojectsToMonth),
            getIpoSetFromTrainings(actualTrainingsToMonth)
        );
        const targetAdCount = makeAdScope(targetIposToMonth).length;
        const actualAdCount = makeAdScope(actualIposToMonth).length;
        const physicalTargetCount = targetSubprojectsToMonth.length + targetTrainingsToMonth.length;
        const physicalActualCount = actualSubprojectsToMonth.length + actualTrainingsToMonth.length;
        const physicalRate = percent(physicalActualCount, physicalTargetCount);

        return {
            month,
            monthShort: shortMonthNames[index],
            physicalPercentage: {
                month,
                monthShort: shortMonthNames[index],
                target: physicalTargetCount > 0 ? 100 : 0,
                actual: physicalRate,
                rate: physicalRate,
            },
            ipos: {
                month,
                monthShort: shortMonthNames[index],
                target: targetIposToMonth.size,
                actual: actualIposToMonth.size,
                rate: percent(actualIposToMonth.size, targetIposToMonth.size),
            },
            subprojects: {
                month,
                monthShort: shortMonthNames[index],
                target: targetSubprojectsToMonth.length,
                actual: actualSubprojectsToMonth.length,
                rate: percent(actualSubprojectsToMonth.length, targetSubprojectsToMonth.length),
            },
            trainings: {
                month,
                monthShort: shortMonthNames[index],
                target: targetTrainingsToMonth.length,
                actual: actualTrainingsToMonth.length,
                rate: percent(actualTrainingsToMonth.length, targetTrainingsToMonth.length),
            },
            ads: {
                month,
                monthShort: shortMonthNames[index],
                target: targetAdCount,
                actual: actualAdCount,
                rate: percent(actualAdCount, targetAdCount),
            },
        };
    });

    type MutableProvince = {
        ou: string;
        province: string;
        targetIpos: Set<string>;
        actualIpos: Set<string>;
        targetSubprojects: Set<number>;
        actualSubprojects: Set<number>;
        targetTrainings: Set<number>;
        actualTrainings: Set<number>;
    };

    const provinceMap = new Map<string, MutableProvince>();
    const ouMap = new Map<string, MutableProvince>();
    const ensureOu = (ou: string) => {
        const normalizedOu = ou || 'Unknown OU';
        if (!ouMap.has(normalizedOu)) {
            ouMap.set(normalizedOu, {
                ou: normalizedOu,
                province: 'All Provinces',
                targetIpos: new Set(),
                actualIpos: new Set(),
                targetSubprojects: new Set(),
                actualSubprojects: new Set(),
                targetTrainings: new Set(),
                actualTrainings: new Set(),
            });
        }
        return ouMap.get(normalizedOu)!;
    };
    (selectedOus || (selectedOu === 'All' ? operatingUnits : [selectedOu])).forEach(ou => ensureOu(ou));

    const ensureProvince = (ou: string, province: string) => {
        const key = `${ou || 'Unknown OU'}|${province || 'Unspecified Province'}`;
        if (!provinceMap.has(key)) {
            provinceMap.set(key, {
                ou: ou || 'Unknown OU',
                province: province || 'Unspecified Province',
                targetIpos: new Set(),
                actualIpos: new Set(),
                targetSubprojects: new Set(),
                actualSubprojects: new Set(),
                targetTrainings: new Set(),
                actualTrainings: new Set(),
            });
        }
        return provinceMap.get(key)!;
    };

    targetSubprojects.forEach(sp => {
        const ipo = ipoMap.get(sp.indigenousPeopleOrganization);
        const row = ensureProvince(sp.operatingUnit, getProvinceForIpo(ipo));
        row.targetSubprojects.add(sp.id);
        if (sp.indigenousPeopleOrganization) row.targetIpos.add(sp.indigenousPeopleOrganization);

        const ouRow = ensureOu(sp.operatingUnit);
        ouRow.targetSubprojects.add(sp.id);
        if (sp.indigenousPeopleOrganization) ouRow.targetIpos.add(sp.indigenousPeopleOrganization);
    });
    actualSubprojects.forEach(sp => {
        const ipo = ipoMap.get(sp.indigenousPeopleOrganization);
        const row = ensureProvince(sp.operatingUnit, getProvinceForIpo(ipo));
        row.actualSubprojects.add(sp.id);
        if (sp.indigenousPeopleOrganization) row.actualIpos.add(sp.indigenousPeopleOrganization);

        const ouRow = ensureOu(sp.operatingUnit);
        ouRow.actualSubprojects.add(sp.id);
        if (sp.indigenousPeopleOrganization) ouRow.actualIpos.add(sp.indigenousPeopleOrganization);
    });
    targetTrainings.forEach(training => {
        const ouRow = ensureOu(training.operatingUnit);
        ouRow.targetTrainings.add(training.id);
        (training.participatingIpos || []).forEach(ipoName => {
            const ipo = ipoMap.get(ipoName);
            const row = ensureProvince(training.operatingUnit, getProvinceForIpo(ipo));
            row.targetTrainings.add(training.id);
            row.targetIpos.add(ipoName);
            ouRow.targetIpos.add(ipoName);
        });
    });
    actualTrainings.forEach(training => {
        const ouRow = ensureOu(training.operatingUnit);
        ouRow.actualTrainings.add(training.id);
        (training.participatingIpos || []).forEach(ipoName => {
            const ipo = ipoMap.get(ipoName);
            const row = ensureProvince(training.operatingUnit, getProvinceForIpo(ipo));
            row.actualTrainings.add(training.id);
            row.actualIpos.add(ipoName);
            ouRow.actualIpos.add(ipoName);
        });
    });

    const provinceRows: ProvincePerformance[] = Array.from(provinceMap.entries())
        .map(([key, row]) => {
            const targetTotal = row.targetIpos.size + row.targetSubprojects.size + row.targetTrainings.size;
            const actualTotal = row.actualIpos.size + row.actualSubprojects.size + row.actualTrainings.size;
            return {
                key,
                ou: row.ou,
                province: row.province,
                targetIpos: row.targetIpos.size,
                actualIpos: row.actualIpos.size,
                targetSubprojects: row.targetSubprojects.size,
                actualSubprojects: row.actualSubprojects.size,
                targetTrainings: row.targetTrainings.size,
                actualTrainings: row.actualTrainings.size,
                rate: percent(actualTotal, targetTotal),
            };
        })
        .sort((a, b) => getOuSortIndex(a.ou) - getOuSortIndex(b.ou) || b.rate - a.rate || a.province.localeCompare(b.province));

    const ouRows: ProvincePerformance[] = Array.from(ouMap.entries())
        .map(([key, row]) => {
            const targetTotal = row.targetIpos.size + row.targetSubprojects.size + row.targetTrainings.size;
            const actualTotal = row.actualIpos.size + row.actualSubprojects.size + row.actualTrainings.size;
            return {
                key,
                ou: row.ou,
                province: row.province,
                targetIpos: row.targetIpos.size,
                actualIpos: row.actualIpos.size,
                targetSubprojects: row.targetSubprojects.size,
                actualSubprojects: row.actualSubprojects.size,
                targetTrainings: row.targetTrainings.size,
                actualTrainings: row.actualTrainings.size,
                rate: percent(actualTotal, targetTotal),
            };
        })
        .sort((a, b) => getOuSortIndex(a.ou) - getOuSortIndex(b.ou) || a.ou.localeCompare(b.ou));

    const alerts = [
        ...provinceRows
            .filter(row => row.rate < 50 && (row.targetIpos + row.targetSubprojects + row.targetTrainings) > 0)
            .slice(0, 4)
            .map(row => ({
                title: `${row.province} is below 50% overall accomplishment.`,
                details: `${row.ou} | ${row.rate}% accomplishment rate`,
                tone: 'danger',
        })),
        ...metrics
            .filter(metric => metric.cumulative.target > 0 && percent(metric.cumulative.actual, metric.cumulative.target) < 50)
            .slice(0, 2)
            .map(metric => ({
                title: `${metric.label} needs attention.`,
                details: `${metric.cumulative.actual.toLocaleString()} of ${metric.cumulative.target.toLocaleString()} targets due by ${cumulativeCutoff.label} accomplished`,
                tone: 'warning',
            })),
    ];

    const getSubmissionEditTimestamp = (item: { physical_accomplishment_submitted_at?: string | null; updated_at?: string }, completionDate?: string) => {
        if (!completionDate) return '';
        return item.physical_accomplishment_submitted_at || item.updated_at || '';
    };

    const activitySubmissions: RecentSubmission[] = [...(data.trainings || []), ...(data.otherActivities || [])]
        .filter(activity => activity.status !== 'Cancelled' && !!activity.actualDate)
        .map(activity => ({
            id: `activity-${activity.id}`,
            name: getActivityDisplayTitle(activity),
            type: activity.type === 'Training' ? 'Training' : 'Activity',
            component: activity.component || 'Activity',
            operatingUnit: activity.operatingUnit || 'Unknown OU',
            editedAt: getSubmissionEditTimestamp(activity, activity.actualDate),
            completionDate: activity.actualDate || '',
        }));

    const submissions: RecentSubmission[] = [
        ...actualSubprojects.map(sp => ({
            id: `subproject-${sp.id}`,
            name: sp.name,
            type: 'Subproject',
            component: sp.packageType || 'Subproject',
            operatingUnit: sp.operatingUnit || 'Unknown OU',
            editedAt: getSubmissionEditTimestamp(sp, sp.actualCompletionDate),
            completionDate: sp.actualCompletionDate || '',
        })),
        ...activitySubmissions,
        ...(data.staffingReqs || [])
            .filter(staff => staff.hiringStatus !== 'Unfilled' && !!(staff.actualDate || staff.actualObligationDate))
            .map(staff => {
                const completionDate = staff.actualDate || staff.actualObligationDate || '';
                return {
                    id: `staffing-${staff.id}`,
                    name: staff.personnelPosition,
                    type: 'Staff Requirement',
                    component: staff.component || 'Program Management / Staffing',
                    operatingUnit: staff.operatingUnit || 'Unknown OU',
                    editedAt: getSubmissionEditTimestamp(staff, completionDate),
                    completionDate,
                };
            }),
        ...(data.officeReqs || [])
            .filter(office => office.status !== 'Cancelled' && !!(office.actualDate || office.actualObligationDate))
            .map(office => {
                const completionDate = office.actualDate || office.actualObligationDate || '';
                return {
                    id: `office-${office.id}`,
                    name: office.equipment,
                    type: 'Office Requirement',
                    component: 'Program Management / Office Requirement',
                    operatingUnit: office.operatingUnit || 'Unknown OU',
                    editedAt: getSubmissionEditTimestamp(office, completionDate),
                    completionDate,
                };
            }),
    ].filter(item => item.editedAt && item.completionDate)
        .sort((a, b) => new Date(b.editedAt).getTime() - new Date(a.editedAt).getTime());

    return {
        metrics,
        metricMap: new Map(metrics.map(metric => [metric.id, metric])),
        cumulativeCutoff,
        monthSeries,
        cumulativeTrendSeries,
        provinceRows,
        ouRows,
        alerts,
        submissions,
    };
};

export type PhysicalDashboardModel = ReturnType<typeof buildPhysicalDashboardModel>;

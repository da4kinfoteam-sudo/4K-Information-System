import type { IPO, OfficeRequirement, OtherActivity, OtherProgramExpense, StaffingRequirement, Subproject, Training } from '../constants';
import { collectFinancialLineItems, FINANCIAL_COMPONENTS, type FinancialAggregationFilters, type FinancialLineItem } from './financialAggregation';

export interface FinancialDashboardData {
    subprojects: Subproject[];
    trainings: Training[];
    otherActivities: OtherActivity[];
    ipos: IPO[];
    officeReqs: OfficeRequirement[];
    staffingReqs: StaffingRequirement[];
    otherProgramExpenses: OtherProgramExpense[];
}

export interface FinancialDashboardModelInput {
    data: FinancialDashboardData;
    selectedYear: string;
    selectedOu: string;
    selectedTier: string;
    selectedFundType: string;
}

type AdjustmentType = 'Savings' | 'Realignment' | 'Cancelled' | 'Replaced';
type Bucket = { label: string; allocation: number; obligation: number; disbursement: number };
type AdjustmentRow = { id: string; type: AdjustmentType; component: string; source: string; amount: number; reason: string };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const COMPONENT_COLORS: Record<string, string> = {
    'Social Preparation': '#2563eb',
    'Production and Livelihood': '#16a34a',
    'Marketing and Enterprise': '#7c3aed',
    'Program Management': '#f59e0b',
};

const adjustmentType = (item: FinancialLineItem): AdjustmentType | null => {
    if (item.lineTag === 'Cancelled' || item.isCancelledLine || item.status === 'Cancelled') return 'Cancelled';
    if (item.lineTag === 'Replaced') return 'Replaced';
    if (item.lineTag === 'Realignment' || item.isRealignment) return 'Realignment';
    if (item.lineTag === 'Savings' || item.isSavings) return 'Savings';
    return null;
};

const lineLabel = (item: FinancialLineItem) => item.line.expenseParticular
    || item.line.particulars || item.line.equipment || item.line.personnelPosition
    || item.activityName || 'Financial item';

const aggregate = (items: FinancialLineItem[], labelFor: (item: FinancialLineItem) => string) => {
    const map = new Map<string, Bucket>();
    items.forEach(item => {
        const label = labelFor(item) || 'Unspecified';
        const bucket = map.get(label) || { label, allocation: 0, obligation: 0, disbursement: 0 };
        bucket.allocation += item.alloc;
        bucket.obligation += item.obli;
        bucket.disbursement += item.disb;
        map.set(label, bucket);
    });
    return Array.from(map.values());
};

const rate = (value: number, base: number) => base !== 0 ? (value / base) * 100 : 0;

export const buildFinancialDashboardModel = ({ data, selectedYear, selectedOu, selectedTier, selectedFundType }: FinancialDashboardModelInput) => {
    const filters: FinancialAggregationFilters = {
        year: selectedYear, operatingUnit: selectedOu, tier: selectedTier,
        fundType: selectedFundType, includeTaggedExclusions: true,
    };

    const items = collectFinancialLineItems({
        subprojects: data.subprojects || [],
        activities: [...(data.trainings || []), ...(data.otherActivities || [])],
        officeReqs: data.officeReqs || [], staffingReqs: data.staffingReqs || [],
        otherProgramExpenses: data.otherProgramExpenses || [],
    }, filters);

    const totals = items.reduce((sum, item) => {
        sum.allocation += item.alloc; sum.obligation += item.obli; sum.disbursement += item.disb;
        const type = adjustmentType(item); const excluded = item.excludedTargetAllocation || 0;
        if (type === 'Savings') sum.savings += excluded;
        if (type === 'Realignment') sum.realignment += excluded;
        if (type === 'Cancelled') sum.cancelled += excluded;
        return sum;
    }, { allocation: 0, obligation: 0, disbursement: 0, savings: 0, realignment: 0, cancelled: 0 });

    const componentRows = (() => {
        const map = new Map(aggregate(items, item => item.component).map(row => [row.label, row]));
        return FINANCIAL_COMPONENTS.map(label => map.get(label) || { label, allocation: 0, obligation: 0, disbursement: 0 });
    })();

    const ouRows = aggregate(items, item => item.operatingUnit || 'Unspecified')
        .filter(row => row.allocation || row.obligation || row.disbursement)
        .sort((a, b) => b.allocation - a.allocation || a.label.localeCompare(b.label));

    const monthly = (() => {
        let cumulativeObligation = 0, cumulativeDisbursement = 0;
        return MONTHS.map((month, index) => {
            const obligation = items.reduce((sum, item) => sum + item.obligationByMonth[index], 0);
            const disbursement = items.reduce((sum, item) => sum + item.disbursementByMonth[index], 0);
            cumulativeObligation += obligation; cumulativeDisbursement += disbursement;
            return { month, obligation, disbursement, cumulativeObligation, cumulativeDisbursement };
        });
    })();

    const adjustmentRows: AdjustmentRow[] = items.flatMap((item, index) => {
        const type = adjustmentType(item), amount = item.excludedTargetAllocation || 0;
        return !type || !amount ? [] : [{
            id: `${item.sourceType}-${item.recordId || index}-${item.line.id || index}`,
            type, component: item.component, source: lineLabel(item), amount,
            reason: item.line.adjustmentReason || '—',
        }];
    }).sort((a, b) => b.amount - a.amount || a.source.localeCompare(b.source));

    const adjustmentChart = (type: AdjustmentType) => FINANCIAL_COMPONENTS.map(component => ({
        label: component,
        value: items.reduce((sum, item) => adjustmentType(item) === type && item.component === component
            ? sum + (item.excludedTargetAllocation || 0) : sum, 0),
        color: COMPONENT_COLORS[component],
    }));

    const savingsChart = adjustmentChart('Savings');
    const realignmentChart = adjustmentChart('Realignment');
    const obligationRate = rate(totals.obligation, totals.allocation);
    const disbursementEfficiency = rate(totals.disbursement, totals.obligation);
    const unobligated = totals.allocation - totals.obligation;
    const undisbursed = totals.obligation - totals.disbursement;
    const totalAdjustments = totals.savings + totals.realignment + totals.cancelled;

    return {
        items, totals, componentRows, ouRows, monthly, adjustmentRows, savingsChart, realignmentChart,
        obligationRate, disbursementEfficiency, unobligated, undisbursed, totalAdjustments,
    };
};

export type FinancialDashboardModel = ReturnType<typeof buildFinancialDashboardModel>;

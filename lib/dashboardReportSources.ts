import type { Activity, IPO, MarketingPartner, OfficeRequirement, OtherProgramExpense, RefFundSource, StaffingRequirement, Subproject } from '../constants';
import { ouToRegionMap } from '../constants';
import { matchesDashboardScope, selectionValues, type DashboardScope } from './dashboardScope';
import { normalizeStaffingExpenses } from './staffingExpenseIdentity';

export interface DashboardReportSources {
    subprojects: Subproject[];
    activities: Activity[];
    ipos: IPO[];
    officeReqs: OfficeRequirement[];
    staffingReqs: StaffingRequirement[];
    otherProgramExpenses: OtherProgramExpense[];
    marketingPartners: MarketingPartner[];
}

export interface ReportFinancialRow {
    id: string | number;
    entity_type: string;
    parent_id: number;
    item_id?: string | number | null;
    obligation_date?: string;
    disbursement_date?: string;
    amount: number;
    remarks?: string;
}

// Match App's central-ledger precedence without changing parents or legacy arrays.
export function hydrateDashboardReportSources(input: DashboardReportSources, obligations: ReportFinancialRow[], disbursements: ReportFinancialRow[]): DashboardReportSources {
    const index = (rows: ReportFinancialRow[], stage: 'obligation' | 'disbursement') => {
        const grouped = new Map<string, any[]>();
        rows.forEach(row => {
            const key = `${row.entity_type}-${row.parent_id}-${row.item_id || 'null'}`;
            const entries = grouped.get(key) ?? [];
            entries.push({ id: row.id, date: row[`${stage}_date`], amount: row.amount, remarks: row.remarks });
            grouped.set(key, entries);
        });
        return grouped;
    };
    const ob = index(obligations, 'obligation'), disb = index(disbursements, 'disbursement');
    const actuals = (line: any, key: string) => ({ ...line, obligations: ob.get(key) || line.obligations || [], disbursements: disb.get(key) || line.disbursements || [] });
    return {
        ...input,
        subprojects: input.subprojects.map(parent => ({ ...parent, details: parent.details?.filter(Boolean).map(line => actuals(line, `subproject_detail-${parent.id}-${line.id || 'null'}`)) })),
        activities: input.activities.map(parent => ({ ...parent, expenses: parent.expenses?.filter(Boolean).map(line => actuals(line, `activity_expense-${parent.id}-${line.id || 'null'}`)) })),
        officeReqs: input.officeReqs.map(parent => actuals(parent, `office_requirement-${parent.id}-null`)),
        staffingReqs: input.staffingReqs.map(parent => parent.expenses?.length ? {
            ...parent, expenses: normalizeStaffingExpenses(parent.expenses.filter(Boolean)).map(line => actuals(line, `staffing_expense-${parent.id}-${line.id}`)),
        } : actuals(parent, `staffing_expense-${parent.id}-null`)),
        otherProgramExpenses: input.otherProgramExpenses.map(parent => actuals(parent, `other_program_expense-${parent.id}-null`)),
    };
}

export function prepareDashboardReportSources(input: DashboardReportSources, scope: DashboardScope, references: RefFundSource[]) {
    const matches = (row: any) => matchesDashboardScope(row, scope, references);
    const approved = (row: any) => !row.workflow_status || row.workflow_status === 'APPROVED';
    const compact = (rows: any[] | undefined) => (rows ?? []).filter(Boolean);
    const financialSourceData = {
        subprojects: input.subprojects.filter(matches).map(row => ({ ...row, details: compact(row.details) })),
        trainings: input.activities.filter(row => row.type === 'Training').filter(matches).map(row => ({ ...row, expenses: compact(row.expenses) })),
        otherActivities: input.activities.filter(row => row.type !== 'Training').filter(matches).map(row => ({ ...row, expenses: compact(row.expenses) })),
        officeReqs: input.officeReqs.filter(matches),
        staffingReqs: input.staffingReqs.filter(matches).map(row => ({ ...row, expenses: compact(row.expenses) })),
        otherProgramExpenses: input.otherProgramExpenses.filter(matches),
        ipos: input.ipos.filter(approved),
    };
    const ous = selectionValues(scope.operatingUnits);
    const regions = ous ? new Set(ous.map(ou => ouToRegionMap[ou]).filter(Boolean)) : null;
    const filteredData = {
        subprojects: financialSourceData.subprojects.filter(approved),
        trainings: financialSourceData.trainings.filter(approved),
        otherActivities: financialSourceData.otherActivities.filter(approved),
        officeReqs: financialSourceData.officeReqs.filter(approved),
        staffingReqs: financialSourceData.staffingReqs.filter(approved),
        otherProgramExpenses: financialSourceData.otherProgramExpenses.filter(approved),
        ipos: financialSourceData.ipos.filter(ipo => !regions || regions.has(ipo.region)),
    };
    return { financialSourceData, filteredData };
}

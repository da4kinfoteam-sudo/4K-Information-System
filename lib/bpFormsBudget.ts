import type { ReportData } from './reportScope';
import { getObjectTypeByCode } from '../components/reports/ReportUtils';
import { getBudgetLineAmount, isBudgetLineExcludedFromTargets } from './budgetLineAdjustments';

export type BpUacsCodes = Record<string, Record<string, Record<string, string>>>;
export type BpBudgetData = Omit<ReportData, 'ipos'>;

/** The same planned lines supply BP Forms and the presentation appropriation split. */
export function collectBpBudgetLines(data: BpBudgetData, uacsCodes: BpUacsCodes) {
    const lineItems: any[] = [];
    const addLineItem = (item: any) => {
        if (item.amount <= 0 || item.isRealignment || item.isSavings || item.isTransferTargetExcluded || item.isCancelled || item.isSuperseded) return;
        lineItems.push(item);
    };

    data.subprojects.forEach(sp => {
        sp.details.forEach(d => {
            addLineItem({
                component: 'Production and Livelihood', packageType: sp.packageType, activityName: sp.name,
                objectType: d.objectType, uacsCode: d.uacsCode, amount: getBudgetLineAmount(d),
                particularName: d.expenseParticular,
                itemParticular: d.particulars,
                isRealignment: sp.isRealignment || d.isRealignment,
                isSavings: sp.isSavings || d.isSavings,
                isTransferTargetExcluded: sp.isTransferTargetExcluded || (d as typeof d & { isTransferTargetExcluded?: boolean }).isTransferTargetExcluded,
                isCancelled: sp.status === 'Cancelled' || (sp.status === 'Ongoing' && d.isCancelled),
                isSuperseded: d.isSuperseded
            });
        });
    });

    data.trainings.forEach(t => {
        t.expenses.forEach(e => {
            if (isBudgetLineExcludedFromTargets(e)) return;
            addLineItem({
                component: t.component, packageType: t.component === 'Program Management' ? 'Activities' : undefined, activityName: t.name,
                objectType: e.objectType, uacsCode: e.uacsCode, amount: getBudgetLineAmount(e),
                isTraining: true, particularName: e.expenseParticular,
                isRealignment: t.isRealignment || e.isRealignment,
                isSavings: t.isSavings || e.isSavings,
                isTransferTargetExcluded: t.isTransferTargetExcluded || (e as typeof e & { isTransferTargetExcluded?: boolean }).isTransferTargetExcluded,
                isCancelled: t.status === 'Cancelled' || e.isCancelled
            });
        });
    });

    data.otherActivities.forEach(oa => {
        oa.expenses.forEach(e => {
            if (isBudgetLineExcludedFromTargets(e)) return;
            const packageType = oa.component === 'Program Management' ? 'Activities' : undefined;
            addLineItem({
                component: oa.component, packageType, activityName: oa.name,
                objectType: e.objectType, uacsCode: e.uacsCode, amount: getBudgetLineAmount(e),
                particularName: e.expenseParticular,
                isRealignment: oa.isRealignment || e.isRealignment,
                isSavings: oa.isSavings || e.isSavings,
                isTransferTargetExcluded: oa.isTransferTargetExcluded || (e as typeof e & { isTransferTargetExcluded?: boolean }).isTransferTargetExcluded,
                isCancelled: oa.status === 'Cancelled' || e.isCancelled
            });
        });
    });

    data.staffingReqs.forEach(sr => {
        if (sr.expenses && sr.expenses.length > 0) {
            sr.expenses.forEach(expense => {
                const objType = expense.objectType || getObjectTypeByCode(expense.uacsCode, uacsCodes);
                addLineItem({
                    component: 'Program Management',
                    packageType: 'Staff Requirements',
                    activityName: sr.personnelPosition,
                    objectType: objType,
                    uacsCode: expense.uacsCode,
                    amount: getBudgetLineAmount(expense),
                    particularName: expense.expenseParticular || 'Salaries & Wages',
                    itemParticular: expense.expenseParticular,
                    isRealignment: sr.isRealignment || expense.isRealignment,
                    isSavings: sr.isSavings || expense.isSavings,
                    isCancelled: sr.status === 'Cancelled' || expense.isCancelled
                });
            });
            return;
        }

        const objType = getObjectTypeByCode(sr.uacsCode, uacsCodes);
        addLineItem({
            component: 'Program Management',
            packageType: 'Staff Requirements',
            activityName: sr.personnelPosition,
            objectType: objType,
            uacsCode: sr.uacsCode,
            amount: sr.annualSalary,
            particularName: 'Salaries & Wages',
            isRealignment: sr.isRealignment,
            isSavings: sr.isSavings
        });
    });

    data.officeReqs.forEach(or => {
        const objType = getObjectTypeByCode(or.uacsCode, uacsCodes);
        addLineItem({
            component: 'Program Management', packageType: 'Office Requirements', activityName: or.equipment,
            objectType: objType, uacsCode: or.uacsCode, amount: or.pricePerUnit * or.numberOfUnits,
            particularName: 'Office Equipment',
            isRealignment: or.isRealignment,
            isSavings: or.isSavings
        });
    });

    data.otherProgramExpenses.forEach(ope => {
        const objType = getObjectTypeByCode(ope.uacsCode, uacsCodes);
        addLineItem({
            component: 'Program Management', packageType: 'Office Requirements', activityName: ope.particulars,
            objectType: objType, uacsCode: ope.uacsCode, amount: ope.amount,
            particularName: 'Other Expenses',
            isRealignment: ope.isRealignment,
            isSavings: ope.isSavings
        });
    });

    return lineItems;
}

export function summarizeBpAppropriation(data: BpBudgetData, uacsCodes: BpUacsCodes) {
    const lines = collectBpBudgetLines(data, uacsCodes);
    const coCodes = new Set(lines.filter(line => line.objectType === 'CO' && line.uacsCode).map(line => line.uacsCode));
    const result = { personnelServices: 0, mooe: 0, capitalOutlay: 0, totalAppropriation: 0, allotment: 0 };
    for (const line of lines) {
        const amount = Number(line.amount);
        if (!Number.isFinite(amount)) throw new Error('BP Forms contains an invalid budget amount. Review the planned budget before exporting.');
        // Reclassify the designated code only in the presentation, never in BP or stored records.
        if (String(line.uacsCode ?? '').trim() === '50211990-00') result.personnelServices += amount;
        else if (line.objectType === 'CO' || coCodes.has(line.uacsCode)) result.capitalOutlay += amount;
        else result.mooe += amount;
    }
    result.totalAppropriation = result.personnelServices + result.mooe + result.capitalOutlay;
    result.allotment = result.totalAppropriation;
    return result;
}

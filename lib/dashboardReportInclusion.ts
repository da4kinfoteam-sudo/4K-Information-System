import type { Activity, Subproject } from '../constants';
import { reportedMembershipCount } from './gadIpoMembership';
import { resolveSubprojectCompletionRollup } from './subprojectCompletion';

const categories = [
    ['PWD', 'actualPWD'], ['Senior Citizens', 'actualSenior'], ['Youth', 'actualYouth'],
    ['Muslim', 'actualMuslim'], ['LGBTQ', 'actualLGBTQ'], ['Solo Parents', 'actualSoloParent'],
] as const;

export function buildReportInclusionRows(data: { subprojects: Subproject[]; activities: Activity[] }, year: number) {
    const completed = data.subprojects.filter(row => {
        const rollup = resolveSubprojectCompletionRollup(row.details || [], row.status);
        return rollup.isComplete && rollup.actualCompletionDate && new Date(rollup.actualCompletionDate).getFullYear() === year;
    });
    const conducted = data.activities.filter(row => row.actualDate && new Date(row.actualDate).getFullYear() === year);
    const sum = (rows: Array<Subproject | Activity>, field: typeof categories[number][1]) => {
        const reported = rows.map(row => reportedMembershipCount(row[field])).filter((count): count is number => count !== null);
        return { value: reported.length ? reported.reduce((a, b) => a + b, 0) : null, reported: reported.length };
    };
    return categories.map(([label, field]) => ({ label,
        subprojects: sum(completed, field),
        trainings: sum(conducted.filter(row => row.type === 'Training'), field),
        activities: sum(conducted.filter(row => row.type !== 'Training'), field),
    }));
}

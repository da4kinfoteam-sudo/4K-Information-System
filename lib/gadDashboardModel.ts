import type { Activity, IPO, OfficeRequirement, OtherProgramExpense, StaffingRequirement, Subproject } from '../constants';
import { GAD_PIMME_CLASSIFICATIONS, type GadPimmeClassification, getGadPimmeClassification, getGadPimmeCompletedScore } from './gadPimmeScoring';
import { calculateGadAttribution, summarizeGadAttribution } from './gadAttribution';
import { collectFinancialLineItems } from './financialAggregation';
import { resolveSubprojectCompletionRollup } from './subprojectCompletion';
import { aggregateGadIpoMembership, reportedMembershipCount } from './gadIpoMembership';

export type GadFilter = 'All' | GadPimmeClassification | 'Incomplete' | 'For Assessment';
export type AssessmentState = 'Completed' | 'Incomplete' | 'For Assessment';

export interface GadAssessmentSummary {
    operating_unit: string;
    year: number;
    total_score: number | null;
    answered_count: number | null;
    status: string;
}

export interface OuDashboardRow {
    ou: string;
    state: AssessmentState;
    score: number | null;
    previousScore: number | null;
    change: number | null;
    classification: GadPimmeClassification | null;
    attributionRate: number;
    pimmeRate: number | null;
    allocation: number;
    obligation: number;
    attributableAllocation: number;
    attributableObligation: number | null;
    utilization: number | null;
    womenTargeted: number;
    womenAssisted: number;
    actualFemaleParticipants: number;
    actualMaleParticipants: number;
    femaleBeneficiaries: number;
    maleBeneficiaries: number;
    beneficiaryCoverage: number | null;
}

const CLASSIFICATION_COLORS: Record<GadPimmeClassification, string> = {
    'Gender-Responsive': '#168a55',
    'Gender-Sensitive': '#2f6fed',
    'Promising GAD Prospects': '#e99a06',
    'GAD-Invisible': '#dc3545',
};
const normalizeName = (value?: string | null) => (value || '').trim().toLocaleLowerCase();
const toNumber = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const isApproved = (item: { workflow_status?: string }) => !item.workflow_status || item.workflow_status === 'APPROVED';
const isActive = (item: { status?: string }) => item.status !== 'Cancelled';
const getYear = (date?: string) => date ? new Date(date).getFullYear() : null;
const percent = (numerator: number, denominator: number) => denominator ? (numerator / denominator) * 100 : null;

export const assessmentNumber = (value: unknown): number | null => {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && !value.trim()) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

export const normalizeAssessments = (data: unknown): GadAssessmentSummary[] => {
    if (!Array.isArray(data)) throw new Error('Invalid PIMME assessment summary response.');
    return data.map(item => {
        const year = assessmentNumber(item?.year);
        if (!item || typeof item.operating_unit !== 'string' || year === null || !Number.isInteger(year)) {
            throw new Error('Invalid PIMME assessment summary response.');
        }
        return {
            operating_unit: item.operating_unit,
            year,
            total_score: assessmentNumber(item.total_score),
            answered_count: assessmentNumber(item.answered_count),
            status: typeof item.status === 'string' ? item.status : '',
        };
    });
};

export const getAssessmentState = (assessment?: GadAssessmentSummary): AssessmentState => {
    if (!assessment) return 'For Assessment';
    return getGadPimmeCompletedScore(assessment) !== null ? 'Completed' : 'Incomplete';
};


export interface GadDashboardData {
    subprojects: Subproject[];
    trainings: Activity[];
    otherActivities: Activity[];
    officeReqs: OfficeRequirement[];
    staffingReqs: StaffingRequirement[];
    otherProgramExpenses: OtherProgramExpense[];
    ipos: IPO[];
}
export interface GadDashboardModelInput {
    data: GadDashboardData;
    assessments: GadAssessmentSummary[];
    /** Effective annual funding view; also governs existing physical actual-year rules. */
    year: string | number;
    assessmentYear?: number;
    visibleOus: string[];
    classificationFilter?: GadFilter;
    selectedTier: string;
    selectedFundType: string;
    selectedOu?: string;
}

export function buildGadDashboardModel({ data, assessments, year: fundingYear, assessmentYear = Number(fundingYear),
    visibleOus, classificationFilter = 'All', selectedTier, selectedFundType, selectedOu = 'All',
}: GadDashboardModelInput) {
    const { subprojects, trainings, otherActivities, officeReqs, staffingReqs, otherProgramExpenses, ipos } = data;
    const selectedYear = String(fundingYear), year = Number(fundingYear);
    const membership = aggregateGadIpoMembership({ ipos, subprojects, activities: [...trainings, ...otherActivities] },
        { year: selectedYear, operatingUnits: visibleOus, tier: selectedTier, fundType: selectedFundType });
    const assessmentByOuYear = (() => new Map(
        assessments.map(item => [`${item.operating_unit}:${item.year}`, item]),
    ))();

    const allFinancialLines = (() => collectFinancialLineItems({
        subprojects,
        activities: [...trainings, ...otherActivities],
        officeReqs,
        staffingReqs,
        otherProgramExpenses,
    }, {
        year: selectedYear,
        operatingUnit: selectedOu,
        tier: selectedTier,
        fundType: selectedFundType,
        includeTaggedExclusions: true,
    }))();

    const baseRows = (() => visibleOus.map(ou => {
        const assessment = assessmentByOuYear.get(`${ou}:${assessmentYear}`);
        const state = getAssessmentState(assessment);
        const completed = state === 'Completed' ? assessment : undefined;
        const previous = assessments
            .filter(item => item.operating_unit === ou && item.year < assessmentYear && getAssessmentState(item) === 'Completed')
            .sort((a, b) => b.year - a.year)[0];
        const lines = allFinancialLines.filter(line => line.operatingUnit === ou);
        const allocation = lines.reduce((sum, line) => sum + line.alloc, 0);
        const obligation = lines.reduce((sum, line) => sum + line.obli, 0);
        const score = completed?.total_score ?? null;
        const previousScore = previous?.total_score ?? null;
        const attribution = calculateGadAttribution({ allocation, obligation, pimmeScore: score });
        return {
            ou, state, score,
            previousScore,
            change: score !== null && previousScore !== null ? score - previousScore : null,
            classification: score === null ? null : getGadPimmeClassification(score),
            allocation, obligation, ...attribution,
            womenTargeted: 0,
            womenAssisted: 0,
            actualFemaleParticipants: 0,
            actualMaleParticipants: 0,
            femaleBeneficiaries: 0,
            maleBeneficiaries: 0,
            beneficiaryCoverage: null,
        };
    }))();

    const rows = (() => baseRows.filter(row => {
        if (classificationFilter === 'All') return true;
        if (classificationFilter === 'Incomplete' || classificationFilter === 'For Assessment') return row.state === classificationFilter;
        return row.classification === classificationFilter;
    }))();
    const rowOus = (() => new Set(rows.map(row => row.ou)))();
    const completedRows = rows.filter(row => row.state === 'Completed');
    const completedDenominator = completedRows.length;

    const attributionTotals = summarizeGadAttribution(rows);
    const totalAllocation = attributionTotals.allocation;
    const attributableAllocation = attributionTotals.attributableAllocation;
    const attributableObligation = attributionTotals.attributableObligation;
    const averageScore = completedRows.length ? completedRows.reduce((sum, row) => sum + (row.score || 0), 0) / completedRows.length : null;
    const averagePrevious = completedRows.filter(row => row.previousScore !== null);
    const averageChange = averagePrevious.length ? averagePrevious.reduce((sum, row) => sum + (row.change || 0), 0) / averagePrevious.length : null;

    const classificationData = GAD_PIMME_CLASSIFICATIONS.map(name => ({
        name,
        value: completedRows.filter(row => row.classification === name).length,
        color: CLASSIFICATION_COLORS[name],
    })).filter(item => item.value > 0);

    const trendData = (() => Array.from({ length: 5 }, (_, index) => assessmentYear - 4 + index).map(trendYear => {
        const values = rows.map(row => assessmentByOuYear.get(`${row.ou}:${trendYear}`))
            .filter((item): item is GadAssessmentSummary => !!item && getAssessmentState(item) === 'Completed')
            .map(item => item.total_score)
            .filter((score): score is number => score !== null);
        return { year: trendYear, average: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null, assessed: values.length };
    }))();

    const progression = completedRows.reduce((result, row) => {
        if (row.previousScore === null || row.change === null) result.noBaseline += 1;
        else if (Math.abs(row.change) < 0.01) result.maintained += 1;
        else if (row.change > 0) result.improved += 1;
        else result.declined += 1;
        return result;
    }, { improved: 0, maintained: 0, declined: 0, noBaseline: 0 });

    const quarterlyFinancial = (() => {
        const completedByOu = new Map<string, number>(completedRows.map(row => [row.ou, row.pimmeRate || 0]));
        const monthly: number[] = Array(12).fill(0);
        allFinancialLines.forEach(line => {
            if (!line.operatingUnit || !rowOus.has(line.operatingUnit)) return;
            const rate = completedByOu.get(line.operatingUnit);
            if (rate === undefined) return;
            line.obligationByMonth.forEach((amount, index) => { monthly[index] += amount * rate; });
        });
        let cumulative = 0;
        return [0, 1, 2, 3].map(quarter => {
            cumulative += monthly.slice(quarter * 3, quarter * 3 + 3).reduce((sum, value) => sum + value, 0);
            return { quarter: `Q${quarter + 1}`, obligation: cumulative, allocation: attributableAllocation };
        });
    })();

    const scopedProgramData = (() => {
        const recordMatches = (record: { fundingYear?: number; operatingUnit?: string; tier?: string; fundType?: string }) => (
            record.fundingYear?.toString() === selectedYear
            && rowOus.has(record.operatingUnit || '')
            && (selectedTier === 'All' || record.tier === selectedTier)
            && (selectedFundType === 'All' || record.fundType === selectedFundType)
        );
        return {
            subprojects: subprojects.filter(item => recordMatches(item) && isApproved(item) && isActive(item)),
            activities: [...trainings, ...otherActivities].filter(item => recordMatches(item) && isApproved(item) && isActive(item)),
        };
    })();

    const ipoLookup = (() => {
        const byId = new Map(ipos.map(ipo => [Number(ipo.id), ipo]));
        const byName = new Map(ipos.map(ipo => [normalizeName(ipo.name), ipo]));
        return { byId, byName };
    })();
    const resolveSubprojectIpos = (item: Subproject) => {
        const byId = item.ipo_id ? ipoLookup.byId.get(Number(item.ipo_id)) : undefined;
        return byId ? [byId] : [ipoLookup.byName.get(normalizeName(item.indigenousPeopleOrganization))].filter(Boolean) as IPO[];
    };
    const resolveActivityIpos = (item: Activity) => {
        const byIds = (item.participating_ipo_ids || []).map(id => ipoLookup.byId.get(Number(id))).filter(Boolean) as IPO[];
        if (byIds.length) return Array.from(new Map(byIds.map(ipo => [ipo.id, ipo])).values());
        return Array.from(new Map((item.participatingIpos || []).map(name => ipoLookup.byName.get(normalizeName(name))).filter(Boolean).map(ipo => [ipo!.id, ipo!])).values());
    };

    const physicalMetrics = (() => {
        const targetedWomen = new Set<number>();
        const assistedWomen = new Set<number>();
        let targetedWomenSubprojects = 0;
        let completedWomenSubprojects = 0;
        let womenTrainings = 0;
        scopedProgramData.subprojects.forEach(item => {
            const linked = resolveSubprojectIpos(item).filter(ipo => ipo.isWomenLed);
            if (!linked.length) return;
            if (!item.isTransferTargetExcluded) {
                targetedWomenSubprojects += 1;
                linked.forEach(ipo => targetedWomen.add(ipo.id));
            }
            const rollup = resolveSubprojectCompletionRollup(item.details || [], item.status);
            if (rollup.isComplete && getYear(rollup.actualCompletionDate || undefined) === year) {
                completedWomenSubprojects += 1;
                linked.forEach(ipo => assistedWomen.add(ipo.id));
            }
        });
        scopedProgramData.activities.forEach(item => {
            const linked = resolveActivityIpos(item).filter(ipo => ipo.isWomenLed);
            if (!item.isTransferTargetExcluded) linked.forEach(ipo => targetedWomen.add(ipo.id));
            if (item.actualDate && getYear(item.actualDate) === year) {
                linked.forEach(ipo => assistedWomen.add(ipo.id));
                if (item.type === 'Training' && linked.length) womenTrainings += 1;
            }
        });

        const trainingRows = scopedProgramData.activities.filter(item => item.type === 'Training');
        const conductedTrainings = trainingRows.filter(item => item.actualDate && getYear(item.actualDate) === year);
        const trainingTargets = trainingRows.reduce((result, item) => ({
            targetMale: result.targetMale + (item.isTransferTargetExcluded ? 0 : toNumber(item.participantsMale)),
            targetFemale: result.targetFemale + (item.isTransferTargetExcluded ? 0 : toNumber(item.participantsFemale)),
        }), { targetMale: 0, targetFemale: 0 });
        const trainingActuals = conductedTrainings.reduce((result, item) => ({
            actualMale: result.actualMale + toNumber(item.actualParticipantsMale),
            actualFemale: result.actualFemale + toNumber(item.actualParticipantsFemale),
            missingActual: result.missingActual + (item.actualParticipantsMale == null || item.actualParticipantsFemale == null ? 1 : 0),
            reportedMale: result.reportedMale + (reportedMembershipCount(item.actualParticipantsMale) !== null ? 1 : 0),
            reportedFemale: result.reportedFemale + (reportedMembershipCount(item.actualParticipantsFemale) !== null ? 1 : 0),
        }), { actualMale: 0, actualFemale: 0, missingActual: 0, reportedMale: 0, reportedFemale: 0 });
        const training = { ...trainingTargets, ...trainingActuals, conducted: conductedTrainings.length };

        const completedSubprojects = scopedProgramData.subprojects.filter(item => {
            const rollup = resolveSubprojectCompletionRollup(item.details || [], item.status);
            return rollup.isComplete && getYear(rollup.actualCompletionDate || undefined) === year;
        });
        const reportedBeneficiaries = completedSubprojects.filter(item => item.actualMaleBeneficiaries != null && item.actualFemaleBeneficiaries != null);
        const beneficiaryByOu = Array.from(rowOus).map(ou => {
            const items = reportedBeneficiaries.filter(item => item.operatingUnit === ou);
            return {
                ou,
                male: items.reduce((sum, item) => sum + toNumber(item.actualMaleBeneficiaries), 0),
                female: items.reduce((sum, item) => sum + toNumber(item.actualFemaleBeneficiaries), 0),
            };
        }).filter(item => item.male + item.female > 0);
        const beneficiaries = reportedBeneficiaries.reduce((result, item) => ({
            male: result.male + toNumber(item.actualMaleBeneficiaries),
            female: result.female + toNumber(item.actualFemaleBeneficiaries),
        }), { male: 0, female: 0 });
        const completedActivities = scopedProgramData.activities.filter(item => item.actualDate && getYear(item.actualDate) === year);
        const meetingFemaleTarget = completedActivities.filter(item => item.actualParticipantsFemale != null && toNumber(item.actualParticipantsFemale) >= toNumber(item.participantsFemale)).length;
        const belowFemaleTarget = completedActivities.filter(item => item.actualParticipantsFemale != null && toNumber(item.actualParticipantsFemale) < toNumber(item.participantsFemale)).length;
        const missingSexActual = completedActivities.filter(item => item.actualParticipantsMale == null || item.actualParticipantsFemale == null).length;
        return {
            women: { targeted: targetedWomen.size, assisted: assistedWomen.size, targetedSubprojects: targetedWomenSubprojects, completedSubprojects: completedWomenSubprojects, trainings: womenTrainings },
            training,
            beneficiaries: { ...beneficiaries, reported: reportedBeneficiaries.length, eligible: completedSubprojects.length, byOu: beneficiaryByOu },
            completion: {
                targets: scopedProgramData.activities.filter(item => !item.isTransferTargetExcluded).length,
                completed: completedActivities.length,
                meetingFemaleTarget,
                belowFemaleTarget,
                missingSexActual,
            },
        };
    })();

    const detailedRows = (() => rows.map(row => {
        const ouSubprojects = scopedProgramData.subprojects.filter(item => item.operatingUnit === row.ou);
        const ouActivities = scopedProgramData.activities.filter(item => item.operatingUnit === row.ou);
        const targetedWomen = new Set<number>();
        const assistedWomen = new Set<number>();
        ouSubprojects.forEach(item => {
            const linked = resolveSubprojectIpos(item).filter(ipo => ipo.isWomenLed);
            if (!item.isTransferTargetExcluded) linked.forEach(ipo => targetedWomen.add(ipo.id));
            const rollup = resolveSubprojectCompletionRollup(item.details || [], item.status);
            if (rollup.isComplete && getYear(rollup.actualCompletionDate || undefined) === year) linked.forEach(ipo => assistedWomen.add(ipo.id));
        });
        ouActivities.forEach(item => {
            const linked = resolveActivityIpos(item).filter(ipo => ipo.isWomenLed);
            if (!item.isTransferTargetExcluded) linked.forEach(ipo => targetedWomen.add(ipo.id));
            if (item.actualDate && getYear(item.actualDate) === year) linked.forEach(ipo => assistedWomen.add(ipo.id));
        });
        const conducted = ouActivities.filter(item => item.type === 'Training' && item.actualDate && getYear(item.actualDate) === year);
        const completedSubprojects = ouSubprojects.filter(item => {
            const rollup = resolveSubprojectCompletionRollup(item.details || [], item.status);
            return rollup.isComplete && getYear(rollup.actualCompletionDate || undefined) === year;
        });
        const reported = completedSubprojects.filter(item => item.actualMaleBeneficiaries != null && item.actualFemaleBeneficiaries != null);
        return {
            ...row,
            womenTargeted: targetedWomen.size,
            womenAssisted: assistedWomen.size,
            actualFemaleParticipants: conducted.reduce((sum, item) => sum + toNumber(item.actualParticipantsFemale), 0),
            actualMaleParticipants: conducted.reduce((sum, item) => sum + toNumber(item.actualParticipantsMale), 0),
            femaleBeneficiaries: reported.reduce((sum, item) => sum + toNumber(item.actualFemaleBeneficiaries), 0),
            maleBeneficiaries: reported.reduce((sum, item) => sum + toNumber(item.actualMaleBeneficiaries), 0),
            beneficiaryCoverage: percent(reported.length, completedSubprojects.length),
        };
    }))();

    return { year, assessmentYear, membership, assessmentByOuYear, allFinancialLines, baseRows, rows, rowOus,
        completedRows, completedDenominator, attributionTotals, totalAllocation, attributableAllocation,
        attributableObligation, averageScore, averageChange, classificationData, trendData, progression,
        quarterlyFinancial, scopedProgramData, physicalMetrics, detailedRows };
}

export type GadDashboardModel = ReturnType<typeof buildGadDashboardModel>;

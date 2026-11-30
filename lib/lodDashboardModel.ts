import type { IPO, LodAnswer, LodAssessment, LodChoice, LodLevelConfig, LodQuestion, LodQuestionnaireVersion, LodSection } from '../constants';
import { parseLocation } from '../components/LocationPicker';
import { getLodEffectiveState } from './lodScoring';
import { averageLodComponent, buildLodProgression, indexLodAssessments } from './lodDashboard';

export type ProgressionStatus = 'Improved' | 'Maintained' | 'Declined' | 'New / No Baseline' | 'Needs Assessment' | 'Incomplete' | 'Dropped';

export interface ComponentScore {
    weighted: number | null;
    normalized: number | null;
    percent: number | null;
    weight: number;
}

export interface QuestionGapScore {
    id: number;
    question: string;
    averageScore: number | null;
    maxScore: number;
    gap: number | null;
    answeredCount: number;
    isBelowHalfWeight: boolean;
}

export interface SectionGapScore {
    id: number;
    title: string;
    averageScore: number | null;
    weight: number;
    gap: number | null;
    answeredCount: number;
    questions: QuestionGapScore[];
}

export interface LodDashboardRow {
    ipo: IPO;
    region: string;
    province: string;
    currentAssessment: LodAssessment | null;
    previousAssessment: LodAssessment | null;
    currentLevel: number | null;
    previousLevel: number | null;
    change: number | null;
    componentScores: Record<number, ComponentScore>;
    previousComponentScores: Record<number, ComponentScore>;
    status: ProgressionStatus;
    isHighPerforming: boolean;
    isAtRisk: boolean;
    history: { year: number; level: number }[];
    effectiveState: ReturnType<typeof getLodEffectiveState>;
    questionnaireConfig: LodQuestionnaireVersion['config'];
}

export interface LodDashboardData {
    ipos: IPO[];
    assessments: LodAssessment[];
    answers: LodAnswer[];
    questions: LodQuestion[];
    choices: LodChoice[];
    sections: LodSection[];
    levelConfigs: LodLevelConfig[];
    versions: LodQuestionnaireVersion[];
}

export const EMPTY_LOD_DASHBOARD_DATA: LodDashboardData = {
    ipos: [],
    assessments: [],
    answers: [],
    questions: [],
    choices: [],
    sections: [],
    levelConfigs: [],
    versions: [],
};

const LEVEL_COLORS: Record<number, string> = {
    1: '#ef4444',
    2: '#f59e0b',
    3: '#3b82f6',
    4: '#16a34a',
    5: '#0f766e',
};

const FOR_ASSESSMENT_COLOR = '#94a3b8';
const INCOMPLETE_COLOR = '#f59e0b';
const DROPPED_COLOR = '#64748b';

const LEVEL_LABELS: Record<number, string> = {
    1: 'Level 1', 2: 'Level 2', 3: 'Level 3', 4: 'Level 4', 5: 'Level 5',
};

const formatScore = (value: number | null | undefined, digits = 2) => {
    if (value === null || value === undefined || Number.isNaN(value)) return 'No Data';
    return value.toFixed(digits);
};

const formatComponentScore = (value: number | null | undefined, weight: number | null | undefined) => {
    if (value === null || value === undefined || Number.isNaN(value)) return 'No Data';
    return `${value.toFixed(2)} / ${(Number(weight) || 0).toFixed(2)}`;
};

const average = (values: number[]) => {
    if (values.length === 0) return null;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
};

const percent = (part: number, total: number) => {
    if (total <= 0) return '0.0%';
    return `${((part / total) * 100).toFixed(1)}%`;
};

const getAssessmentKey = (assessmentId: number, questionId: number) => `${assessmentId}:${questionId}`;

export const buildQuestionnaireMaps = (config: LodQuestionnaireVersion['config']) => {
    const questionsBySection = new Map<number, LodQuestion[]>();
    const choicesByQuestion = new Map<number, LodChoice[]>();
    config.questions.filter(question => question.is_active !== false).forEach(question => {
        const list = questionsBySection.get(question.section_id) || [];
        list.push(question);
        questionsBySection.set(question.section_id, list);
    });
    questionsBySection.forEach(list => list.sort((a, b) => (a.order || 0) - (b.order || 0)));
    config.choices.filter(choice => choice.is_active !== false).forEach(choice => {
        const list = choicesByQuestion.get(choice.question_id) || [];
        list.push(choice);
        choicesByQuestion.set(choice.question_id, list);
    });
    choicesByQuestion.forEach(list => list.sort((a, b) => (a.order || 0) - (b.order || 0)));
    return { questionsBySection, choicesByQuestion };
};

export const getAssessmentConfig = (
    assessment: LodAssessment | null,
    versions: LodQuestionnaireVersion[],
    fallback: LodQuestionnaireVersion['config']
) => {
    if (!assessment) return fallback;
    const bound = versions.find(version => Number(version.id) === Number(assessment.questionnaire_version_id));
    if (bound?.config) return bound.config;
    return versions
        .filter(version => Number(version.effective_year) <= Number(assessment.year))
        .sort((a, b) => Number(b.effective_year) - Number(a.effective_year) || Number(b.version_number) - Number(a.version_number))[0]?.config || fallback;
};

export const getComponentScores = (
    assessment: LodAssessment | null,
    sections: LodSection[],
    questionsBySection: Map<number, LodQuestion[]>,
    choicesByQuestion: Map<number, LodChoice[]>,
    answersByAssessmentQuestion: Map<string, LodAnswer>
) => {
    const scores: Record<number, ComponentScore> = {};

    sections.forEach(section => {
        const sectionWeight = Number(section.weight) || 0;
        if (!assessment) {
            scores[section.id] = { weighted: null, normalized: null, percent: null, weight: sectionWeight };
            return;
        }

        const questions = questionsBySection.get(section.id) || [];
        let earned = 0;
        let possible = 0;
        let hasAnswer = false;

        questions.forEach(question => {
            const choices = choicesByQuestion.get(question.id) || [];
            const maxChoicePoints = choices.reduce((max, choice) => Math.max(max, Number(choice.points) || 0), 0);
            const answer = answersByAssessmentQuestion.get(getAssessmentKey(assessment.id, question.id));
            const selectedChoice = answer
                ? choices.find(choice => Number(choice.id) === Number(answer.choice_id))
                : null;
            if (selectedChoice && maxChoicePoints > 0) {
                hasAnswer = true;
                possible += maxChoicePoints;
                earned += Number(selectedChoice.points) || 0;
            }
        });

        if (hasAnswer && possible > 0) {
            const sectionPercent = Math.max(0, Math.min(1, earned / possible));
            scores[section.id] = {
                weighted: sectionPercent * sectionWeight,
                normalized: sectionPercent * 5,
                percent: sectionPercent * 100,
                weight: sectionWeight,
            };
        } else {
            scores[section.id] = { weighted: null, normalized: null, percent: null, weight: sectionWeight };
        }
    });

    return scores;
};

export const resolveIpoProvince = (ipo: IPO) => {
    const parsed = parseLocation(ipo.location || '');
    return parsed.province || ipo.location || 'Unspecified Province';
};


export function buildLodDashboardModel(data: LodDashboardData, yearFilter: string) {
    const model = (() => {
        const visibleIpoIds = new Set(data.ipos.map(ipo => Number(ipo.id)));
        const visibleAssessments = [...indexLodAssessments(data.assessments.filter(assessment => visibleIpoIds.has(Number(assessment.ipo_id)))).values()].flatMap(years=>[...years.values()]);
        const availableYears = Array.from(
            new Set(visibleAssessments.map(assessment => Number(assessment.year)).filter(year => Number.isFinite(year)))
        ).sort((a: number, b: number) => b - a);
        const assessmentYearsByIpo = new Map<number, LodAssessment[]>();
        const answersByAssessmentQuestion = new Map<string, LodAnswer>();
        const targetYear = yearFilter === 'All' ? null : Number(yearFilter);
        const fallbackConfig: LodQuestionnaireVersion['config'] = {
            sections: data.sections,
            questions: data.questions,
            choices: data.choices,
            levels: data.levelConfigs,
        };
        const sortedVersions = data.versions.slice().sort((a, b) =>
            Number(b.effective_year) - Number(a.effective_year) || Number(b.version_number) - Number(a.version_number)
        );
        const displayVersion = sortedVersions.find(version => targetYear === null || Number(version.effective_year) <= targetYear);
        const displayConfig = displayVersion?.config || fallbackConfig;
        const sections = displayConfig.sections
            .filter(section => section.is_active !== false)
            .sort((a, b) => (a.order || 0) - (b.order || 0));
        const { questionsBySection, choicesByQuestion } = buildQuestionnaireMaps(displayConfig);

        data.answers.forEach(answer => {
            answersByAssessmentQuestion.set(getAssessmentKey(answer.assessment_id, answer.question_id), answer);
        });

        visibleAssessments.forEach(assessment => {
            const ipoId = Number(assessment.ipo_id);
            const list = assessmentYearsByIpo.get(ipoId) || [];
            list.push(assessment);
            assessmentYearsByIpo.set(ipoId, list);
        });
        assessmentYearsByIpo.forEach(list => list.sort((a, b) => Number(b.year) - Number(a.year)));

        const rows = data.ipos.map(ipo => {
            const ipoAssessments = assessmentYearsByIpo.get(Number(ipo.id)) || [];
            const currentAssessment = targetYear
                ? ipoAssessments.find(assessment => Number(assessment.year) === targetYear) || null
                : ipoAssessments[0] || null;
            const previousAssessment = currentAssessment
                ? ipoAssessments.find(assessment => Number(assessment.year) < Number(currentAssessment.year)) || null
                : null;
            const effectiveState = getLodEffectiveState(currentAssessment);
            const previousEffectiveState = getLodEffectiveState(previousAssessment);
            const currentLevel = effectiveState.level;
            const previousLevel = previousEffectiveState.level;
            const change = currentLevel !== null && previousLevel !== null ? currentLevel - previousLevel : null;
            const questionnaireConfig = getAssessmentConfig(currentAssessment, sortedVersions, displayConfig);
            const previousQuestionnaireConfig = getAssessmentConfig(previousAssessment, sortedVersions, displayConfig);
            const currentMaps = buildQuestionnaireMaps(questionnaireConfig);
            const previousMaps = buildQuestionnaireMaps(previousQuestionnaireConfig);
            const currentSections = questionnaireConfig.sections.filter(section => section.is_active !== false);
            const previousSections = previousQuestionnaireConfig.sections.filter(section => section.is_active !== false);
            const componentScores = getComponentScores(currentAssessment, currentSections, currentMaps.questionsBySection, currentMaps.choicesByQuestion, answersByAssessmentQuestion);
            const previousComponentScores = getComponentScores(previousAssessment, previousSections, previousMaps.questionsBySection, previousMaps.choicesByQuestion, answersByAssessmentQuestion);
            const history = ipoAssessments
                .slice()
                .sort((a, b) => Number(a.year) - Number(b.year))
                .map(assessment => ({ year: Number(assessment.year), level: getLodEffectiveState(assessment).level }))
                .filter((entry): entry is { year: number; level: number } => entry.level !== null);

            let status: ProgressionStatus = 'Needs Assessment';
            if (effectiveState.kind === 'dropped') {
                status = 'Dropped';
            } else if (effectiveState.kind === 'incomplete') {
                status = 'Incomplete';
            } else if (currentLevel !== null && previousLevel === null) {
                status = 'New / No Baseline';
            } else if (change !== null && change > 0) {
                status = 'Improved';
            } else if (change !== null && change < 0) {
                status = 'Declined';
            } else if (change !== null) {
                status = 'Maintained';
            }

            return {
                ipo,
                region: ipo.region || 'Unspecified Region',
                province: resolveIpoProvince(ipo),
                currentAssessment,
                previousAssessment,
                currentLevel,
                previousLevel,
                change,
                componentScores,
                previousComponentScores,
                status,
                isHighPerforming: currentLevel === 5,
                isAtRisk: status === 'Declined' || (currentLevel !== null && currentLevel <= 1),
                history,
                effectiveState,
                questionnaireConfig,
            } satisfies LodDashboardRow;
        });

        return {
            rows,
            visibleAssessments,
            availableYears,
            assessmentsByIpo: assessmentYearsByIpo,
            questionsBySection,
            choicesByQuestion,
            answersByAssessmentQuestion,
            sections,
        };
    })();

    return model;
}

export type LodDashboardModel = ReturnType<typeof buildLodDashboardModel>;
export interface LodDashboardFilters {
    regionFilter?: string;
    provinceFilter?: string;
    statusFilter?: string;
    levelFilter?: string;
}

export function buildLodDashboardMetrics(model: LodDashboardModel, {
    regionFilter = 'All', provinceFilter = 'All', statusFilter = 'All', levelFilter = 'All',
}: LodDashboardFilters = {}) {
    const filteredRows = (() => {
        return model.rows.filter(row => {
            if (regionFilter !== 'All' && row.region !== regionFilter) return false;
            if (provinceFilter !== 'All' && row.province !== provinceFilter) return false;
            if (statusFilter !== 'All' && row.status !== statusFilter) return false;
            if (levelFilter !== 'All' && row.currentLevel !== Number(levelFilter)) return false;
            return true;
        });
    })();

    const assessedRows = filteredRows.filter(row => row.currentAssessment && row.currentLevel !== null);
    const forAssessmentRows = filteredRows.filter(row => row.effectiveState.kind === 'for-assessment');
    const incompleteRows = filteredRows.filter(row => row.effectiveState.kind === 'incomplete');
    const droppedRows = filteredRows.filter(row => row.effectiveState.kind === 'dropped');

    const metrics = (() => {
        const assessedTotal = assessedRows.length;
        const avgLevel = average(assessedRows.map(row => row.currentLevel).filter((value): value is number => value !== null));
        const improved = filteredRows.filter(row => row.status === 'Improved').length;
        const declined = filteredRows.filter(row => row.status === 'Declined').length;
        const maintained = filteredRows.filter(row => row.status === 'Maintained').length;
        const highPerforming = filteredRows.filter(row => row.isHighPerforming).length;
        const atRisk = filteredRows.filter(row => row.isAtRisk).length;
        return {
            assessedTotal,
            avgLevel,
            improved,
            declined,
            maintained,
            highPerforming,
            atRisk,
        };
    })();

    const levelDistribution = (() => {
        const totalRows = filteredRows.length;
        const assessedLevels = [1, 2, 3, 4, 5].map(level => {
            const count = assessedRows.filter(row => row.currentLevel === level).length;
            return {
                level,
                key: `level-${level}`,
                name: LEVEL_LABELS[level],
                count,
                color: LEVEL_COLORS[level],
                percent: totalRows > 0 ? (count / totalRows) * 100 : 0,
            };
        });

        return [
            ...assessedLevels,
            {
                level: 'for-assessment' as const,
                key: 'for-assessment',
                name: 'For Assessment',
                count: forAssessmentRows.length,
                color: FOR_ASSESSMENT_COLOR,
                percent: totalRows > 0 ? (forAssessmentRows.length / totalRows) * 100 : 0,
            },
            {
                level: 'incomplete' as const,
                key: 'incomplete',
                name: 'Incomplete',
                count: incompleteRows.length,
                color: INCOMPLETE_COLOR,
                percent: totalRows > 0 ? (incompleteRows.length / totalRows) * 100 : 0,
            },
            {
                level: 'dropped' as const,
                key: 'dropped',
                name: 'Dropped',
                count: droppedRows.length,
                color: DROPPED_COLOR,
                percent: totalRows > 0 ? (droppedRows.length / totalRows) * 100 : 0,
            },
        ];
    })();

    const progressionByYear = (() => buildLodProgression(filteredRows.map(row=>Number(row.ipo.id)),model.visibleAssessments))();
    const summaryRegistry=(()=>model.rows.map(row=>({id:Number(row.ipo.id),region:row.region,province:parseLocation(row.ipo.location||'').province||'Unspecified Province',provinceFilterValue:row.province})))();
    const componentAverages = (() => model.sections.map(section=>({
        id:section.id,component:section.title,weight:Number(section.weight)||0,
        ...averageLodComponent(assessedRows.map(row=>row.componentScores[section.id])),
    })))();

    const componentGapAnalysis = (() => {
        const componentsWithUtilization = componentAverages.map(component => ({
            ...component,
            utilization: component.score !== null && component.weight > 0 ? component.score / component.weight : null,
        }));
        const scoredComponents = componentsWithUtilization.filter(component => component.utilization !== null);
        const highest = scoredComponents.length > 0 ? Math.max(...scoredComponents.map(component => component.utilization || 0)) : null;

        return componentsWithUtilization.map(component => ({
            ...component,
            gap: component.utilization !== null && highest !== null ? highest - component.utilization : null,
        })).sort((a, b) => (b.gap || 0) - (a.gap || 0));
    })();

    const detailedGapAnalysis = (() => {
        const componentById = new Map<number, typeof componentGapAnalysis[number]>();
        componentGapAnalysis.forEach(component => {
            componentById.set(component.id, component);
        });

        return model.sections.map(section => {
            const sectionWeight = Number(section.weight) || 0;
            const questions = model.questionsBySection.get(section.id) || [];
            const questionMaxScores = new Map<number, number>();
            const sectionMaxScore = questions.reduce((total, question) => {
                const choices = model.choicesByQuestion.get(question.id) || [];
                const maxChoicePoints = choices.reduce((max, choice) => Math.max(max, Number(choice.points) || 0), 0);
                const maxScore = maxChoicePoints;
                questionMaxScores.set(question.id, maxScore);
                return total + maxScore;
            }, 0);

            const questionScores = questions.map(question => {
                const questionMaxScore = questionMaxScores.get(question.id) || 0;
                const fallbackMaxContribution = sectionMaxScore > 0 ? (questionMaxScore / sectionMaxScore) * sectionWeight : 0;
                const contributions = assessedRows
                    .map(row => {
                        if (!row.currentAssessment) return null;
                        const rowSection = row.questionnaireConfig.sections.find(candidate => Number(candidate.id) === Number(section.id));
                        const rowQuestion = row.questionnaireConfig.questions.find(candidate => Number(candidate.id) === Number(question.id));
                        if (!rowSection || !rowQuestion || rowQuestion.is_active === false) return null;
                        const rowQuestions = row.questionnaireConfig.questions.filter(candidate =>
                            Number(candidate.section_id) === Number(rowSection.id) && candidate.is_active !== false
                        );
                        const rowChoices = row.questionnaireConfig.choices.filter(choice => choice.is_active !== false);
                        const rowQuestionMax = rowChoices
                            .filter(choice => Number(choice.question_id) === Number(rowQuestion.id))
                            .reduce((max, choice) => Math.max(max, Number(choice.points) || 0), 0);
                        const rowSectionMax = rowQuestions.reduce((total, candidate) => {
                            const maxPoints = rowChoices
                                .filter(choice => Number(choice.question_id) === Number(candidate.id))
                                .reduce((max, choice) => Math.max(max, Number(choice.points) || 0), 0);
                            return total + maxPoints;
                        }, 0);
                        if (rowQuestionMax <= 0 || rowSectionMax <= 0) return null;
                        const answer = model.answersByAssessmentQuestion.get(getAssessmentKey(row.currentAssessment.id, question.id));
                        if (!answer) return null;
                        const selectedChoice = rowChoices
                            .find(choice => Number(choice.id) === Number(answer.choice_id));
                        if (!selectedChoice) return null;
                        const rowSectionWeight = Number(rowSection.weight) || 0;
                        return {
                            score: ((Number(selectedChoice.points) || 0) / rowSectionMax) * rowSectionWeight,
                            max: (rowQuestionMax / rowSectionMax) * rowSectionWeight,
                        };
                    })
                    .filter((value): value is { score: number; max: number } => value !== null);

                return {
                    id: question.id,
                    question: question.text,
                    averageScore: average(contributions.map(value => value.score)),
                    maxScore: average(contributions.map(value => value.max)) ?? fallbackMaxContribution,
                    gap: null,
                    answeredCount: contributions.length,
                    isBelowHalfWeight: false,
                } satisfies QuestionGapScore;
            });

            const questionsWithGaps = questionScores.map(question => ({
                ...question,
                gap: question.averageScore !== null ? Math.max(0, question.maxScore - question.averageScore) : null,
                isBelowHalfWeight: question.averageScore !== null && question.maxScore > 0 && question.averageScore < (question.maxScore * 0.5),
            }));

            const component = componentById.get(section.id);
            const answeredCount = assessedRows.filter(row => {
                const score = row.componentScores[section.id];
                return score?.weighted !== null && score?.weighted !== undefined;
            }).length;

            return {
                id: section.id,
                title: section.title,
                averageScore: component?.score ?? null,
                weight: sectionWeight,
                gap: component?.gap ?? null,
                answeredCount,
                questions: questionsWithGaps,
            };
        }).sort((a, b) => (b.gap || 0) - (a.gap || 0));
    })();

    const insights = (() => {
        const strongest = componentAverages
            .filter(component => component.score !== null && component.weight > 0)
            .sort((a, b) => ((b.score || 0) / b.weight) - ((a.score || 0) / a.weight))[0] || null;
        const weakest = componentAverages
            .filter(component => component.score !== null && component.weight > 0)
            .sort((a, b) => ((a.score || 0) / a.weight) - ((b.score || 0) / b.weight))[0] || null;

        const componentDeltas = model.sections.map(section => {
            const deltas = filteredRows
                .map(row => {
                    const current = row.componentScores[section.id]?.weighted;
                    const previous = row.previousComponentScores[section.id]?.weighted;
                    return current !== null && current !== undefined && previous !== null && previous !== undefined ? current - previous : null;
                })
                .filter((value): value is number => value !== null);
            return { component: section.title, delta: average(deltas), count: deltas.length };
        }).filter(item => item.delta !== null && item.count > 0).sort((a, b) => (b.delta || 0) - (a.delta || 0))[0] || null;

        return [
            {
                tone: 'green' as const,
                text: `${metrics.improved} IPOs (${percent(metrics.improved, Math.max(1, metrics.assessedTotal))}) improved from their previous assessment.`,
            },
            {
                tone: metrics.declined > 0 ? 'red' as const : 'blue' as const,
                text: `${metrics.declined} IPOs declined and may need management review.`,
            },
            strongest ? {
                tone: 'green' as const,
                text: `${strongest.component} is the strongest component with an average score of ${formatComponentScore(strongest.score, strongest.weight)}.`,
            } : null,
            weakest ? {
                tone: 'orange' as const,
                text: `${weakest.component} is the weakest component with an average score of ${formatComponentScore(weakest.score, weakest.weight)}.`,
            } : null,
            componentDeltas ? {
                tone: (componentDeltas.delta || 0) >= 0 ? 'green' as const : 'red' as const,
                text: `${componentDeltas.component} is the fastest moving component with a ${componentDeltas.delta && componentDeltas.delta >= 0 ? '+' : ''}${formatScore(componentDeltas.delta)} change.`,
            } : null,
            {
                tone: metrics.atRisk > 0 ? 'red' as const : 'gray' as const,
                text: `${metrics.atRisk} IPOs are currently tagged as at-risk.`,
            },
        ].filter((item): item is { tone: 'green' | 'blue' | 'orange' | 'red' | 'gray'; text: string } => Boolean(item));
    })();

    return { filteredRows, assessedRows, forAssessmentRows, incompleteRows, droppedRows,
        metrics, levelDistribution, progressionByYear, summaryRegistry, componentAverages,
        componentGapAnalysis, detailedGapAnalysis, insights };
}

export type LodDashboardMetrics = ReturnType<typeof buildLodDashboardMetrics>;

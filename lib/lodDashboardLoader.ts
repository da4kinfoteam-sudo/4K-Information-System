import type { IPO, LodAssessment, LodAnswer, LodQuestion, LodChoice, LodSection, LodLevelConfig, LodQuestionnaireVersion } from '../constants';
import { ouToRegionMap } from '../constants';
import { supabase } from '../supabaseClient';
import { EMPTY_LOD_DASHBOARD_DATA, type LodDashboardData } from './lodDashboardModel';
export interface LodDashboardReadClient {
    from(table: string): any;
}
export interface LodDashboardLoadOptions {
    yearFilter: string;
    visibilityScope: 'All' | 'Own OU';
    ownRegion: string;
    /** Already authorized report OU subset. Undefined retains module visibility. */
    selectedOus?: readonly string[];
    /** Additional authorized region subset, intersected with OU/Own OU restrictions. */
    regions?: readonly string[];
    signal?: AbortSignal;
}
export function resolveLodDashboardRegions({ visibilityScope, ownRegion, selectedOus, regions }: LodDashboardLoadOptions): string[] | undefined {
    if (visibilityScope === 'Own OU' && !ownRegion)
        throw new Error('Your operating unit is not mapped to an IPO region.');
    let allowed: string[] | undefined = visibilityScope === 'Own OU' ? [ownRegion] : undefined;
    const intersect = (values: readonly string[]) => { allowed = [...new Set(values)].filter(region => !allowed || allowed.includes(region)); };
    if (selectedOus) {
        const mapped = selectedOus.map(ou => {
            const region = ouToRegionMap[ou];
            if (!region)
                throw new Error('The selected operating unit is not mapped to an IPO region.');
            return region;
        });
        intersect(mapped);
    }
    if (regions)
        intersect(regions);
    return allowed;
}
const LOD_DASHBOARD_PAGE_SIZE = 500;
const LOD_DASHBOARD_ID_BATCH_SIZE = 100;
const LOD_DASHBOARD_IPO_FIELDS = 'id,name,location,region';
const LOD_DASHBOARD_ASSESSMENT_FIELDS = 'id,ipo_id,year,total_score,computed_level,manual_level,manual_override_reason,is_carried_over,is_dropped,is_complete,answered_question_count,required_question_count,questionnaire_version_id,carried_over_from_assessment_id,carried_over_from_year,carried_over_level,carried_over_total_score,assessed_by,assessor_name,updated_at';
const LOD_DASHBOARD_ANSWER_FIELDS = 'id,assessment_id,question_id,choice_id,points_earned,remarks,actual_value,total_value,specific_answer_value,updated_at';
const LOD_DASHBOARD_REFERENCE_FIELDS: Record<string, string> = {
    lod_questions: 'id,section_id,text,code,description,weight,order,is_calculation_mode,actual_label,total_label,is_specific_answer_mode,specific_answer_label,created_at,is_active',
    lod_choices: 'id,question_id,text,points,order,created_at,is_active',
    lod_sections: 'id,title,code,order,weight,created_at,is_active',
    lod_level_configs: 'id,level,min_score,max_score,updated_at',
};
const chunk = <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
const fetchPagedLodIpos = async (client: LodDashboardReadClient, regions: readonly string[] | undefined, signal?: AbortSignal): Promise<IPO[]> => {
    const rows: IPO[] = [];
    let offset = 0;
    while (true) {
        signal?.throwIfAborted();
        let query = client.from('ipos')
            .select(LOD_DASHBOARD_IPO_FIELDS)
            .order('id', { ascending: true });
        if (regions?.length === 1)
            query = query.eq('region', regions[0]);
        else if (regions)
            query = query.in('region', regions);
        const result = await query.range(offset, offset + LOD_DASHBOARD_PAGE_SIZE - 1);
        signal?.throwIfAborted();
        if (result.error)
            throw result.error;
        const page = (result.data || []) as IPO[];
        rows.push(...page);
        if (page.length < LOD_DASHBOARD_PAGE_SIZE)
            break;
        offset += LOD_DASHBOARD_PAGE_SIZE;
    }
    return rows;
};
const fetchPagedLodAssessments = async (client: LodDashboardReadClient, visibleIpoIds: number[], signal?: AbortSignal): Promise<LodAssessment[]> => {
    const assessmentsById = new Map<number, LodAssessment>();
    for (const ipoBatch of chunk(visibleIpoIds, LOD_DASHBOARD_ID_BATCH_SIZE)) {
        let offset = 0;
        while (true) {
            signal?.throwIfAborted();
            const result = await client.from('lod_assessments')
                .select(LOD_DASHBOARD_ASSESSMENT_FIELDS)
                .in('ipo_id', ipoBatch)
                .order('id', { ascending: true })
                .range(offset, offset + LOD_DASHBOARD_PAGE_SIZE - 1);
            signal?.throwIfAborted();
            if (result.error)
                throw result.error;
            const page = (result.data || []) as LodAssessment[];
            page.forEach(assessment => assessmentsById.set(Number(assessment.id), assessment));
            if (page.length < LOD_DASHBOARD_PAGE_SIZE)
                break;
            offset += LOD_DASHBOARD_PAGE_SIZE;
        }
    }
    return Array.from(assessmentsById.values()).sort((left, right) => Number(left.id) - Number(right.id));
};
const fetchPagedLodAnswers = async (client: LodDashboardReadClient, assessmentIds: number[], signal?: AbortSignal): Promise<LodAnswer[]> => {
    if (assessmentIds.length === 0)
        return [];
    const answersById = new Map<number, LodAnswer>();
    for (const assessmentBatch of chunk(assessmentIds, LOD_DASHBOARD_ID_BATCH_SIZE)) {
        let offset = 0;
        while (true) {
            signal?.throwIfAborted();
            const result = await client.from('lod_answers')
                .select(LOD_DASHBOARD_ANSWER_FIELDS)
                .in('assessment_id', assessmentBatch)
                .order('id', { ascending: true })
                .range(offset, offset + LOD_DASHBOARD_PAGE_SIZE - 1);
            signal?.throwIfAborted();
            if (result.error)
                throw result.error;
            const page = (result.data || []) as LodAnswer[];
            page.forEach(answer => answersById.set(Number(answer.id), answer));
            if (page.length < LOD_DASHBOARD_PAGE_SIZE)
                break;
            offset += LOD_DASHBOARD_PAGE_SIZE;
        }
    }
    return Array.from(answersById.values());
};
const fetchPagedLodReferenceRows = async (client: LodDashboardReadClient, signal: AbortSignal | undefined, tableName: string, fields: string, orderColumns: Array<{
    column: string;
    ascending: boolean;
}> = [{ column: 'id', ascending: true }]) => {
    const rows: any[] = [];
    let offset = 0;
    while (true) {
        signal?.throwIfAborted();
        let query = client.from(tableName).select(fields);
        orderColumns.forEach(order => {
            query = query.order(order.column, { ascending: order.ascending });
        });
        const result = await query.range(offset, offset + LOD_DASHBOARD_PAGE_SIZE - 1);
        signal?.throwIfAborted();
        if (result.error)
            throw result.error;
        const page = result.data || [];
        rows.push(...page);
        if (page.length < LOD_DASHBOARD_PAGE_SIZE)
            break;
        offset += LOD_DASHBOARD_PAGE_SIZE;
    }
    return rows;
};
export function selectLodDashboardAnswerAssessmentIds(assessments: LodAssessment[], yearFilter: string): number[] {
    const targetYear = yearFilter === 'All' ? null : Number(yearFilter);
    const assessmentsByIpo = new Map<number, LodAssessment[]>();
    assessments.forEach(assessment => {
        const list = assessmentsByIpo.get(Number(assessment.ipo_id)) || [];
        list.push(assessment);
        assessmentsByIpo.set(Number(assessment.ipo_id), list);
    });
    assessmentsByIpo.forEach(list => list.sort((left, right) => Number(right.year) - Number(left.year) || Number(right.id) - Number(left.id)));
    const requiredAnswerAssessmentIds = new Set<number>();
    assessmentsByIpo.forEach(ipoAssessments => {
        const currentAssessment = targetYear
            ? ipoAssessments.find(assessment => Number(assessment.year) === targetYear) || null
            : ipoAssessments[0] || null;
        if (!currentAssessment)
            return;
        requiredAnswerAssessmentIds.add(Number(currentAssessment.id));
        const previousAssessment = ipoAssessments.find(assessment => Number(assessment.year) < Number(currentAssessment.year));
        if (previousAssessment)
            requiredAnswerAssessmentIds.add(Number(previousAssessment.id));
    });
    return [...requiredAnswerAssessmentIds];
}
export async function loadLodDashboardData(options: LodDashboardLoadOptions, client: LodDashboardReadClient | null = supabase): Promise<LodDashboardData> {
    const regions = resolveLodDashboardRegions(options);
    const { yearFilter, signal } = options;
    signal?.throwIfAborted();
    if (regions?.length === 0)
        return { ...EMPTY_LOD_DASHBOARD_DATA };
    if (!client)
        throw new Error('LOD data is unavailable because the database connection is not ready.');
    const visibleIpos = await fetchPagedLodIpos(client, regions, signal);
    const visibleIpoIds = visibleIpos.map(ipo => Number(ipo.id)).filter(Number.isFinite);
    const [assessments, questions, choices, sections, levelConfigs, versions] = await Promise.all([
        fetchPagedLodAssessments(client, visibleIpoIds, signal),
        fetchPagedLodReferenceRows(client, signal, 'lod_questions', LOD_DASHBOARD_REFERENCE_FIELDS.lod_questions),
        fetchPagedLodReferenceRows(client, signal, 'lod_choices', LOD_DASHBOARD_REFERENCE_FIELDS.lod_choices),
        fetchPagedLodReferenceRows(client, signal, 'lod_sections', LOD_DASHBOARD_REFERENCE_FIELDS.lod_sections, [{ column: 'order', ascending: true }, { column: 'id', ascending: true }]),
        fetchPagedLodReferenceRows(client, signal, 'lod_level_configs', LOD_DASHBOARD_REFERENCE_FIELDS.lod_level_configs, [{ column: 'level', ascending: true }, { column: 'id', ascending: true }]),
        fetchPagedLodReferenceRows(client, signal, 'lod_questionnaire_versions', 'id,version_number,effective_year,label,config,created_by,created_by_name,created_at', [{ column: 'version_number', ascending: false }, { column: 'id', ascending: false }]),
    ]);
    const answers = await fetchPagedLodAnswers(client, selectLodDashboardAnswerAssessmentIds(assessments, yearFilter), signal);
    signal?.throwIfAborted();
    return {
        ipos: visibleIpos,
        assessments,
        answers,
        questions: questions.filter(question => question.is_active !== false) as LodQuestion[],
        choices: choices.filter(choice => choice.is_active !== false) as LodChoice[],
        sections: sections.filter(section => section.is_active !== false).sort((a, b) => (a.order || 0) - (b.order || 0)) as LodSection[],
        levelConfigs: levelConfigs as LodLevelConfig[],
        versions: versions as LodQuestionnaireVersion[],
    };
}

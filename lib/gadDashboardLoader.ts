import { supabase } from '../supabaseClient';
import { normalizeAssessments, type GadAssessmentSummary } from './gadDashboardModel';

export interface GadDashboardReadClient { from(table: string): any; }
const GAD_DASHBOARD_PAGE_SIZE = 500;
export interface GadDashboardAssessmentLoadOptions {
    year: string | number;
    assessmentYear?: number;
    /** The caller supplies the selected OUs intersected with both module visibility scopes. */
    visibleOus: readonly string[];
    signal?: AbortSignal;
}

export async function loadGadDashboardAssessments({ year, assessmentYear = Number(year), visibleOus, signal }: GadDashboardAssessmentLoadOptions,
    client: GadDashboardReadClient | null = supabase): Promise<GadAssessmentSummary[]> {
    signal?.throwIfAborted();
    if (!Number.isInteger(assessmentYear)) throw new Error('A valid PIMME assessment year is required.');
    if (!visibleOus.length) return [];
    if (!client) throw new Error('PIMME data is unavailable because the database connection is not ready.');
    const rows: GadAssessmentSummary[] = [];
    for (let offset = 0; ; offset += GAD_DASHBOARD_PAGE_SIZE) {
        signal?.throwIfAborted();
        let query = client.from('gad_pimme_assessments')
            .select('id,operating_unit,year,total_score,answered_count,status')
            .in('operating_unit', [...visibleOus])
            .gte('year', assessmentYear - 4)
            .lte('year', assessmentYear)
            .order('id', { ascending: true })
            .range(offset, offset + GAD_DASHBOARD_PAGE_SIZE - 1);
        if (signal && typeof query.abortSignal === 'function') query = query.abortSignal(signal);
        const result = await query;
        signal?.throwIfAborted();
        if (result.error) throw result.error;
        const page = normalizeAssessments(result.data);
        rows.push(...page);
        if (page.length < GAD_DASHBOARD_PAGE_SIZE) return rows;
    }
}

import { operatingUnits, ouToRegionMap, type RefFundSource } from '../constants';
import { dashboardDataScope, selectionValues } from './dashboardScope';
import { reportCohortScope, reportSectionScope } from './dashboardReportContext';
import type { DashboardReportSources } from './dashboardReportSources';
import { loadDashboardReportSources, loadDashboardReportUacsCodes } from './scopedDataFetch';
import { loadGadDashboardAssessments } from './gadDashboardLoader';
import { loadLodDashboardData } from './lodDashboardLoader';
import { buildConsolidatedDashboardReport } from './consolidatedDashboardReport';
import type { DashboardReportContext } from './consolidatedReportTypes';
import type { DataScope } from './scopedDataFetch';

const hasOus = (scope: ReturnType<typeof reportSectionScope>) => scope && (scope.operatingUnits.mode === 'all' || scope.operatingUnits.values.length > 0);

export async function loadConsolidatedDashboardReport(context: DashboardReportContext, references: RefFundSource[], signal?: AbortSignal) {
    signal?.throwIfAborted();
    const program = reportSectionScope(context, 'program');
    if (!hasOus(program)) throw new Error('Your Operating Unit scope is unavailable.');
    // Keep pairs exact at the database boundary; a two-year/two-type IN query leaks wrong cohorts.
    const cohorts: DashboardReportSources[] = [];
    for (const fundType of ['Current', 'Continuing'] as const) {
        const request = dashboardDataScope(reportCohortScope(context, fundType, program!), 'consolidated_dashboard_report', context.access.dashboard.allOus, context.access.actorId) as DataScope;
        cohorts.push(await loadDashboardReportSources(request, references, signal, cohorts[0]));
        signal?.throwIfAborted();
    }
    const sources = mergeReportCohortSources(cohorts);
    signal?.throwIfAborted();
    const uacsCodes = await loadDashboardReportUacsCodes(signal);
    signal?.throwIfAborted();
    const gadScope = reportSectionScope(context, 'gad');
    const gadAssessments = hasOus(gadScope) ? await loadGadDashboardAssessments({
        year: context.gad.year, assessmentYear: context.gad.year,
        visibleOus: selectionValues(gadScope!.operatingUnits) ?? [...operatingUnits], signal,
    }) : undefined;
    signal?.throwIfAborted();
    const lodScope = reportSectionScope(context, 'lod');
    const lod = hasOus(lodScope) ? await loadLodDashboardData({
        yearFilter: context.lod.year,
        visibilityScope: context.access.dashboard.allOus && context.access.lod.allOus ? 'All' : 'Own OU',
        ownRegion: ouToRegionMap[context.access.operatingUnit] ?? '',
        selectedOus: selectionValues(lodScope!.operatingUnits),
        regions: context.lod.region === 'All' ? undefined : [context.lod.region], signal,
    }) : undefined;
    signal?.throwIfAborted();
    return buildConsolidatedDashboardReport(context, { sources, references, uacsCodes, gadAssessments, lod });
}

export function mergeReportCohortSources(cohorts: DashboardReportSources[]): DashboardReportSources {
    const merge = <K extends keyof DashboardReportSources>(key: K): DashboardReportSources[K] => {
        const rows = new Map<string, DashboardReportSources[K][number]>();
        for (const cohort of cohorts) for (const row of cohort[key]) rows.set(String(row.id), row);
        return [...rows.values()] as DashboardReportSources[K];
    };
    return {
        subprojects: merge('subprojects'), activities: merge('activities'), ipos: merge('ipos'),
        officeReqs: merge('officeReqs'), staffingReqs: merge('staffingReqs'), otherProgramExpenses: merge('otherProgramExpenses'), marketingPartners: merge('marketingPartners'),
    };
}

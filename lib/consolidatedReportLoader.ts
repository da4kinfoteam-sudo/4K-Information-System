import { operatingUnits, ouToRegionMap, type RefFundSource } from '../constants';
import { dashboardDataScope, selectionValues } from './dashboardScope';
import { reportSectionScope } from './dashboardReportContext';
import { loadDashboardReportSources } from './scopedDataFetch';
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
    const request = dashboardDataScope(program!, 'consolidated_dashboard_report', context.access.dashboard.allOus, context.access.actorId) as DataScope;
    const sources = await loadDashboardReportSources(request, references, signal);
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
    return buildConsolidatedDashboardReport(context, { sources, references, gadAssessments, lod });
}

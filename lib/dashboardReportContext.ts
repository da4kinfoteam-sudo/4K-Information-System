import { fundTypes, operatingUnits, tiers, type RefFundSource } from '../constants';
import { allSelection, dashboardScopeLabels, isValidDashboardScope, selectedValues, selectionMatches, type DashboardScope } from './dashboardScope';
import type { DashboardReportContext, DashboardReportSource, ReportAccess } from './consolidatedReportTypes';

const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
    }
    return value;
};

export function reportDefaultFundingScope(access: ReportAccess, year: number): DashboardScope {
    return {
        years: selectedValues([String(year)]),
        operatingUnits: access.dashboard.allOus ? allSelection() : selectedValues([access.operatingUnit]),
        tiers: selectedValues(['Tier 1']), fundTypes: selectedValues(['Current']), fundSources: allSelection(),
    };
}

export function reportSectionScope(context: Pick<DashboardReportContext, 'scope' | 'access'>, section: 'program' | 'lod' | 'gad'): DashboardScope | null {
    const { scope, access } = context;
    const permission = section === 'program' ? access.dashboard : access[section];
    if (!access.dashboard.view || !permission.view) return null;
    if (!access.dashboard.allOus || !permission.allOus) {
        if (!operatingUnits.includes(access.operatingUnit) || !selectionMatches(scope.operatingUnits, access.operatingUnit)) {
            return { ...scope, operatingUnits: selectedValues([]) };
        }
        return { ...scope, operatingUnits: selectedValues([access.operatingUnit]) };
    }
    return scope;
}

export function captureDashboardReportContext(input: {
    source: DashboardReportSource;
    scope: DashboardScope;
    references: RefFundSource[];
    access: ReportAccess;
    buildVersion: string;
    now?: Date;
    physical?: Partial<DashboardReportContext['physical']>;
    lod?: Partial<DashboardReportContext['lod']>;
    gad?: Partial<DashboardReportContext['gad']>;
}): DashboardReportContext {
    const now = input.now ?? new Date();
    if (!input.access.actorId || !input.access.dashboard.view) throw new Error('Dashboard report access is unavailable.');
    const scope = structuredClone(input.scope);
    if (!input.access.dashboard.allOus) scope.operatingUnits = selectedValues(operatingUnits.includes(input.access.operatingUnit) ? [input.access.operatingUnit] : []);
    if (!isValidDashboardScope(scope)) throw new Error('Select at least one value in every report filter.');
    const allowed: Record<'operatingUnits' | 'tiers' | 'fundTypes', readonly string[]> = { operatingUnits, tiers, fundTypes };
    for (const field of ['operatingUnits', 'tiers', 'fundTypes'] as const) {
        const selection = scope[field];
        if (selection.mode === 'values' && selection.values.some(value => !allowed[field].includes(value))) throw new Error('A report filter is no longer available. Reopen the report.');
    }
    if (scope.years.mode === 'values' && scope.years.values.some(value => !/^\d{4}$/.test(value) || Number(value) < 1900)) throw new Error('Select a valid four-digit Fund Year.');
    const lod = { year: String(now.getFullYear()), region: 'All', province: 'All', status: 'All', level: 'All', ...input.lod };
    if (lod.year !== 'All' && (!/^\d{4}$/.test(lod.year) || Number(lod.year) < 1900)) throw new Error('Select a valid LOD assessment year.');
    const gad = { year: now.getFullYear(), classification: 'All', ...input.gad };
    if (!Number.isInteger(gad.year) || gad.year < 1900 || gad.year > 9999) throw new Error('Select a valid PIMME assessment year.');
    const physical = { viewMode: 'Annual' as const, asOfMonth: now.getMonth(), ...input.physical };
    if (!Number.isInteger(physical.asOfMonth) || physical.asOfMonth < 0 || physical.asOfMonth > 11 || !['Annual', 'Monthly'].includes(physical.viewMode)) throw new Error('Select a valid Physical reporting period.');
    return freeze({
        source: input.source, scope, labels: dashboardScopeLabels(scope, input.references),
        access: structuredClone(input.access), extractedAt: now.toISOString(), buildVersion: input.buildVersion,
        templateVersion: 'rfo-02-v1', physical, lod, gad,
    });
}

export const reportContextAccessKey = (access: ReportAccess) => JSON.stringify(access);
export const reportExtractionLabel = (iso: string) => new Intl.DateTimeFormat('en-PH', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai', hour12: false,
}).format(new Date(iso)) + ' (UTC+08:00)';

export const reportFileStem = (context: DashboardReportContext) => {
    const scope = `${context.labels.operatingUnits}_${context.labels.years}`.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').slice(0, 120);
    return `4KIS_Consolidated_Report_${scope}_${context.extractedAt.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')}`;
};

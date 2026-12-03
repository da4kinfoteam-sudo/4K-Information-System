import type { DashboardScope, DashboardScopeLabels } from './dashboardScope';

export type DashboardReportSource = 'Physical' | 'Financial' | 'IPO Level of Development' | 'GAD' | 'Farm Productivity and Income';
export type DashboardReportFormat = 'pptx' | 'pdf';

export interface DashboardReportSettings {
    physical?: Partial<DashboardReportContext['physical']>;
    lod?: Partial<DashboardReportContext['lod']>;
    gad?: Partial<DashboardReportContext['gad']>;
}

export interface ReportAccess {
    actorId: string;
    operatingUnit: string;
    dashboard: { view: boolean; allOus: boolean };
    lod: { view: boolean; allOus: boolean };
    gad: { view: boolean; allOus: boolean };
}

export interface DashboardReportContext {
    reportingYear: number;
    fundingCohorts: ReadonlyArray<{ year: number; fundType: 'Current' | 'Continuing' }>;
    source: DashboardReportSource;
    scope: DashboardScope;
    labels: DashboardScopeLabels;
    access: ReportAccess;
    extractedAt: string;
    buildVersion: string;
    templateVersion: '4kis-reporting-year-v1';
    physical: { viewMode: 'Annual' | 'Monthly'; asOfMonth: number };
    lod: { year: string; region: string; province: string; status: string; level: string };
    gad: { year: number; classification: string };
}

export interface ReportMetric {
    label: string;
    value: string;
    detail?: string;
    tone?: 'green' | 'gold' | 'neutral';
}

export interface ReportTable {
    title?: string;
    columns: Array<{ label: string; width?: number; align?: 'left' | 'center' | 'right' }>;
    rows: Array<Array<string | number>>;
    footnote?: string;
}

export interface ReportChart {
    title: string;
    type: 'bar' | 'line' | 'doughnut' | 'radar';
    categories: string[];
    series: Array<{ name: string; values: number[] }>;
    unit?: string;
    maximum?: number;
    minimum?: number;
    legend?: boolean;
    colors?: string[];
}

export interface ReportSlide {
    key: string;
    section: string;
    title: string;
    layout: 'cover' | 'overview' | 'scorecard' | 'table' | 'chart' | 'charts' | 'financial' | 'closing';
    subtitle?: string;
    metrics?: ReportMetric[];
    table?: ReportTable;
    charts?: ReportChart[];
    notes?: string[];
    template?: {
        sourceSlide: number;
        variant?: 'financial-only';
        fields: Record<string, string | string[]>;
        hideShapes?: string[];
        tables?: Array<{
            cells?: Record<string, string>;
            body?: { start: number; count: number; rows: string[][] };
            bounds?: { y: number; height: number; columnWidths: number[] };
        }>;
    };
}

export interface ConsolidatedDashboardReport {
    context: DashboardReportContext;
    title: string;
    fileName: string;
    slides: ReportSlide[];
    warnings: string[];
    overviewOnly?: boolean;
}

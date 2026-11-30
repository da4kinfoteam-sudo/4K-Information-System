import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Banknote, Building2,
    CheckCircle2, CircleDollarSign, ClipboardCheck, Download, FileSpreadsheet, Users,
} from 'lucide-react';
import {
    Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
    ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
    Activity, IPO, OfficeRequirement, OtherProgramExpense, StaffingRequirement,
    Subproject, operatingUnits,
} from '../../constants';
import { useAuth } from '../../contexts/AuthContext';
import {
    GAD_PIMME_CLASSIFICATIONS,
} from '../../lib/gadPimmeScoring';
import { buildGadPimmeDetailPath } from '../../lib/gadPimmeAccess';
import {
    GAD_HGDG_ATTRIBUTION_RATE, GAD_HGDG_MAX_SCORE,
    GAD_HGDG_SCORE,
} from '../../lib/gadAttribution';
import { downloadGadAttributionWorkbook } from '../../lib/gadAttributionExcel';
import { buildGadDashboardModel, type GadFilter, type GadAssessmentSummary, type OuDashboardRow } from '../../lib/gadDashboardModel';
import { loadGadDashboardAssessments } from '../../lib/gadDashboardLoader';
import { reportedMembershipCount } from '../../lib/gadIpoMembership';
import { supabase } from '../../supabaseClient';
import { DataTablePagination, LoadingState } from '../ui/enterprise';
import GadIpoMembershipSection from './GadIpoMembershipSection';
import { useFixedPageTableViewport } from '../../hooks/useFixedPageTableViewport';
import GadDashboardErrorBoundary from './GadDashboardErrorBoundary';
import type { DashboardReportSettings } from '../../lib/consolidatedReportTypes';


interface AssessmentLoad {
    scopeKey: string;
    rows: GadAssessmentSummary[];
    loading: boolean;
    error: string;
}

const EMPTY_ASSESSMENTS: GadAssessmentSummary[] = [];

interface GADDashboardProps {
    subprojects: Subproject[];
    trainings: Activity[];
    otherActivities: Activity[];
    officeReqs: OfficeRequirement[];
    staffingReqs: StaffingRequirement[];
    otherProgramExpenses: OtherProgramExpense[];
    ipos: IPO[];
    selectedYear: string;
    selectedOu: string;
    selectedOus?: string[];
    selectedOuLabel?: string;
    selectedTier: string;
    selectedFundType: string;
    navigateTo?: (path: string) => void;
    onSelectAssessment?: (operatingUnit: string, year: number) => void;
    onSelectIpo?: (ipo: IPO) => void;
    programDataLoading?: boolean;
    programDataError?: string | null;
    onDownloadReport?: (settings?: DashboardReportSettings) => void;
}

const STATE_COLORS: Record<string, string> = { Incomplete: '#e99a06', 'For Assessment': '#94a3b8' };
const toNumber = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const formatNumber = (value: number, digits = 0) => new Intl.NumberFormat('en-PH', { maximumFractionDigits: digits }).format(value);
const formatCurrency = (value: number) => new Intl.NumberFormat('en-PH', {
    style: 'currency', currency: 'PHP', notation: Math.abs(value) >= 1_000_000 ? 'compact' : 'standard', maximumFractionDigits: 1,
}).format(value);
const percent = (numerator: number, denominator: number) => denominator ? (numerator / denominator) * 100 : null;


const GADDashboardContent: React.FC<GADDashboardProps> = ({
    subprojects, trainings, otherActivities, officeReqs, staffingReqs, otherProgramExpenses,
    ipos, selectedYear, selectedOu, selectedOus, selectedOuLabel, selectedTier, selectedFundType, navigateTo, onSelectAssessment,
    onSelectIpo, programDataLoading, programDataError, onDownloadReport,
}) => {
    const { currentUser, hasAccess, getVisibilityScope } = useAuth();
    const [assessmentLoad, setAssessmentLoad] = useState<AssessmentLoad | null>(null);
    const [classificationFilter, setClassificationFilter] = useState<GadFilter>('All');
    const [isExporting, setIsExporting] = useState(false);
    const [exportError, setExportError] = useState('');
    const [attributionPage, setAttributionPage] = useState(1);
    const [summaryPage, setSummaryPage] = useState(1);
    const [attributionPageSize, setAttributionPageSize] = useState(10);
    const [summaryPageSize, setSummaryPageSize] = useState(10);
    const [sortKey, setSortKey] = useState<keyof OuDashboardRow>('score');
    const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
    const requestIdRef = useRef(0);
    const year = Number(selectedYear);
    const canView = hasAccess('Dashboards', 'view') && hasAccess('Gender and Development', 'view');

    const visibleOus = useMemo(() => {
        if (!currentUser) return [];
        const dashboardScope = getVisibilityScope('Dashboards');
        const gadScope = getVisibilityScope('Gender and Development');
        const ownOuOnly = dashboardScope === 'Own OU' || gadScope === 'Own OU';
        const scoped = ownOuOnly ? operatingUnits.filter(ou => ou === currentUser.operatingUnit) : [...operatingUnits];
        return scoped.filter(ou => (selectedOu === 'All' || ou === selectedOu) && (!selectedOus || selectedOus.includes(ou)));
    }, [currentUser, getVisibilityScope, selectedOu, JSON.stringify(selectedOus)]);

    // A new scope must never render or export the previous scope's assessments.
    const assessmentScopeKey = JSON.stringify([currentUser?.id, canView, year, visibleOus]);
    const currentLoad = assessmentLoad?.scopeKey === assessmentScopeKey ? assessmentLoad : null;
    const canLoadAssessments = canView && !!supabase && Number.isFinite(year) && visibleOus.length > 0;
    const assessments = currentLoad?.rows ?? EMPTY_ASSESSMENTS;
    const loading = canLoadAssessments && (!currentLoad || currentLoad.loading);
    const error = currentLoad?.error ?? '';
    const attributionViewport = useFixedPageTableViewport(!loading && canView && Number.isFinite(year));
    const summaryViewport = useFixedPageTableViewport(!loading && canView && Number.isFinite(year));


    useEffect(() => {
        let active = true;
        const load = async () => {
            const requestId = ++requestIdRef.current;
            const isCurrent = () => active && requestId === requestIdRef.current;
            if (!canLoadAssessments) {
                setAssessmentLoad({ scopeKey: assessmentScopeKey, rows: [], loading: false, error: '' });
                return;
            }
            setAssessmentLoad({ scopeKey: assessmentScopeKey, rows: [], loading: true, error: '' });
            try {
                const rows = await loadGadDashboardAssessments({ year, visibleOus });
                if (!isCurrent()) return;
                setAssessmentLoad({ scopeKey: assessmentScopeKey, rows, loading: true, error: '' });
            } catch (loadError) {
                if (!isCurrent()) return;
                const message = loadError && typeof loadError === 'object' && 'message' in loadError ? loadError.message : null;
                setAssessmentLoad({ scopeKey: assessmentScopeKey, rows: [], loading: true,
                    error: typeof message === 'string' && message ? message : 'Unable to load PIMME assessment summaries.' });
            } finally {
                if (isCurrent()) setAssessmentLoad(previous => previous?.scopeKey === assessmentScopeKey
                    ? { ...previous, loading: false } : previous);
            }
        };
        void load();
        const refresh = () => void load();
        window.addEventListener('gad-pimme-data-changed', refresh);
        window.addEventListener('app-data-refreshed', refresh);
        return () => {
            active = false;
            window.removeEventListener('gad-pimme-data-changed', refresh);
            window.removeEventListener('app-data-refreshed', refresh);
        };
    }, [assessmentScopeKey, canLoadAssessments]);

    const { membership, rows, completedRows, completedDenominator, attributionTotals, totalAllocation,
        attributableAllocation, attributableObligation, averageScore, averageChange, classificationData,
        trendData, progression, quarterlyFinancial, physicalMetrics, detailedRows,
    } = useMemo(() => buildGadDashboardModel({
        data: { subprojects, trainings, otherActivities, officeReqs, staffingReqs, otherProgramExpenses, ipos },
        assessments, year: selectedYear, visibleOus, classificationFilter, selectedTier, selectedFundType, selectedOu,
    }), [subprojects, trainings, otherActivities, officeReqs, staffingReqs, otherProgramExpenses, ipos,
        assessments, selectedYear, visibleOus, classificationFilter, selectedTier, selectedFundType, selectedOu]);

    useEffect(() => {
        setAttributionPage(1);
        setSummaryPage(1);
    }, [classificationFilter, selectedYear, selectedOu, selectedTier, selectedFundType]);

    const sortedRows = useMemo(() => [...rows].sort((a, b) => {
        const av = a[sortKey];
        const bv = b[sortKey];
        const comparison = typeof av === 'string' ? av.localeCompare(String(bv || '')) : (toNumber(av) - toNumber(bv));
        return sortDirection === 'asc' ? comparison : -comparison;
    }), [rows, sortKey, sortDirection]);
    const attributionPages = Math.max(1, Math.ceil(sortedRows.length / attributionPageSize));
    const attributionCurrentPage = Math.min(attributionPage, attributionPages);
    const attributionRows = sortedRows.slice((attributionCurrentPage - 1) * attributionPageSize, attributionCurrentPage * attributionPageSize);
    const summaryPages = Math.max(1, Math.ceil(detailedRows.length / summaryPageSize));
    const summaryCurrentPage = Math.min(summaryPage, summaryPages);
    const summaryRows = detailedRows.slice((summaryCurrentPage - 1) * summaryPageSize, summaryCurrentPage * summaryPageSize);
    useEffect(() => {
        setAttributionPage(page => Math.min(page, attributionPages));
        setSummaryPage(page => Math.min(page, summaryPages));
    }, [attributionPages, summaryPages]);
    const toggleSort = (key: keyof OuDashboardRow) => {
        if (sortKey === key) setSortDirection(value => value === 'asc' ? 'desc' : 'asc');
        else { setSortKey(key); setSortDirection('desc'); }
    };
    const openAssessment = (ou: string) => {
        if (onSelectAssessment) onSelectAssessment(ou, year);
        else navigateTo?.(buildGadPimmeDetailPath(ou, year));
    };
    const handleDownloadExcel = async () => {
        setIsExporting(true);
        setExportError('');
        try {
            await downloadGadAttributionWorkbook({
                year,
                ouScope: selectedOuLabel || (selectedOu === 'All' ? 'All OUs' : selectedOu),
                rows: sortedRows.map(row => ({
                    ou: row.ou,
                    state: row.state,
                    pimmeScore: row.score,
                    allocation: row.allocation,
                    obligation: row.obligation,
                    attributableAllocation: row.attributableAllocation,
                    attributableObligation: row.attributableObligation,
                })),
            });
        } catch (downloadError) {
            console.error('Unable to generate GAD attribution workbook:', downloadError);
            setExportError('The attribution workbook could not be generated. Please try again.');
        } finally {
            setIsExporting(false);
        }
    };

    if (!canView) return <div className="notice notice--warning"><p>You need both Dashboard and Gender and Development view access to open this dashboard.</p></div>;
    if (!Number.isFinite(year)) return <div className="gad-dashboard dashboard-view"><div className="dashboard-panel gad-dashboard-empty"><h3>Select a Fund Year</h3><p>Choose a specific Fund Year to align annual PIMME assessments and program records.</p></div></div>;

    const kpis = [
        { label: 'Average PIMME', value: averageScore === null ? 'No Data' : `${averageScore.toFixed(2)} / 20`, meta: averageChange === null ? 'No previous baseline' : `${averageChange >= 0 ? '+' : ''}${averageChange.toFixed(2)} vs previous`, icon: ClipboardCheck },
        ...GAD_PIMME_CLASSIFICATIONS.map(name => ({ label: name, value: completedRows.filter(row => row.classification === name).length.toLocaleString(), meta: completedDenominator ? `${((completedRows.filter(row => row.classification === name).length / completedDenominator) * 100).toFixed(1)}% of completed` : 'No completed assessments', icon: CheckCircle2 })),
        { label: 'Program Allocation', value: formatCurrency(totalAllocation), meta: `${rows.length} visible OUs`, icon: Banknote },
        { label: 'Attributable Allocation', value: rows.length ? formatCurrency(attributableAllocation) : 'No Data', meta: `HGDG ${GAD_HGDG_SCORE.toFixed(2)} / ${GAD_HGDG_MAX_SCORE} (${formatNumber(GAD_HGDG_ATTRIBUTION_RATE * 100, 2)}%)`, icon: CircleDollarSign },
        { label: 'Attributable Obligation', value: attributionTotals.hasAttributedObligation ? formatCurrency(attributableObligation) : 'No Data', meta: 'Actual obligation x completed PIMME rate', icon: Banknote },
        { label: 'Attribution Utilization', value: attributionTotals.utilization === null ? 'No Data' : `${formatNumber(attributionTotals.utilization, 1)}%`, meta: 'Attributed obligation / attributable allocation', icon: ArrowUp },
        { label: 'Assessed OUs', value: `${completedRows.length} / ${rows.length}`, meta: `${rows.filter(row => row.state === 'Incomplete').length} incomplete`, icon: Building2 },
    ];

    return (
        <div className="gad-dashboard dashboard-view animate-fadeIn">
            <header className="gad-dashboard-header">
                <div><h2>Gender and Development Dashboard</h2></div>
                <div className="gad-dashboard-header__actions">
                    <button className="btn btn-primary btn-responsive" type="button" onClick={handleDownloadExcel} disabled={isExporting || loading}>
                        <FileSpreadsheet aria-hidden="true" />
                        <span>{isExporting ? 'Generating...' : 'Download Excel'}</span>
                    </button>
                    <button className="btn btn-primary btn-responsive" type="button"
                        aria-label="Download Report" title="Download Report"
                        onClick={() => onDownloadReport?.({ gad: { year: Number(selectedYear), classification: classificationFilter } })}
                        disabled={loading || !!error || programDataLoading || !!programDataError || !onDownloadReport}>
                        <Download aria-hidden="true" />
                        <span>Download Report</span>
                    </button>
                    <label className="gad-dashboard-classification-filter">
                        <span>Classification</span>
                        <select className="form-control" value={classificationFilter} onChange={event => setClassificationFilter(event.target.value as GadFilter)}>
                            <option value="All">All</option>
                            {GAD_PIMME_CLASSIFICATIONS.map(item => <option value={item} key={item}>{item}</option>)}
                            <option value="Incomplete">Incomplete</option>
                            <option value="For Assessment">For Assessment</option>
                        </select>
                    </label>
                </div>
            </header>
            {error && <div className="notice notice--warning" role="alert"><p>PIMME data could not be refreshed: {error}. Program implementation metrics remain available.</p></div>}
            {exportError && <div className="notice notice--warning" role="alert"><p>{exportError}</p></div>}
            {loading ? <LoadingState title="Loading GAD dashboard" message="Preparing visible PIMME assessment summaries." /> : (
                <>
                    <section className="gad-dashboard-kpis" aria-label="GAD executive indicators">
                        {kpis.map(({ label, value, meta, icon: Icon }) => <article className="dashboard-panel gad-dashboard-kpi" key={label}>
                            <div className="gad-dashboard-kpi__heading"><span>{label}</span><Icon aria-hidden="true" /></div>
                            <strong>{value}</strong><small>{meta}</small>
                        </article>)}
                    </section>

                    <GadIpoMembershipSection data={membership}
                        scopeKey={JSON.stringify([selectedYear, visibleOus, selectedTier, selectedFundType])}
                        loading={programDataLoading} error={programDataError}
                        subprojectInclusion={{
                            female: physicalMetrics.beneficiaries.reported ? reportedMembershipCount(physicalMetrics.beneficiaries.female) : null,
                            male: physicalMetrics.beneficiaries.reported ? reportedMembershipCount(physicalMetrics.beneficiaries.male) : null,
                            context: `Actual beneficiaries from ${physicalMetrics.beneficiaries.reported} of ${physicalMetrics.beneficiaries.eligible} completed subprojects with reported sex counts. Existing annual GAD scope and actual-date rules.`,
                        }}
                        trainingInclusion={{
                            female: physicalMetrics.training.reportedFemale ? reportedMembershipCount(physicalMetrics.training.actualFemale) : null,
                            male: physicalMetrics.training.reportedMale ? reportedMembershipCount(physicalMetrics.training.actualMale) : null,
                            context: `Actual participants from ${physicalMetrics.training.conducted} conducted trainings; ${physicalMetrics.training.reportedFemale} report Female and ${physicalMetrics.training.reportedMale} report Male counts. Existing annual GAD scope and actual-date rules.`,
                        }}
                        onSelectIpo={hasAccess('IPO Management', 'view') ? onSelectIpo : undefined} />

                    <section className="gad-dashboard-grid gad-dashboard-grid--three">
                        <article className="dashboard-panel gad-dashboard-chart"><h3>PIMME Classification Distribution</h3>
                            {classificationData.length ? <div className="gad-dashboard-donut"><ResponsiveContainer width="100%" height={280}><PieChart><Pie data={classificationData} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={2}>{classificationData.map(item => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer><div className="gad-dashboard-donut__center"><strong>{completedRows.length}</strong><span>Assessed OUs</span></div></div> : <p className="dashboard-empty">No completed PIMME assessments.</p>}
                        </article>
                        <article className="dashboard-panel gad-dashboard-chart"><h3>OU PIMME Ranking</h3>
                            {completedRows.length ? <ResponsiveContainer width="100%" height={280}><BarChart data={[...completedRows].sort((a, b) => (b.score || 0) - (a.score || 0))} layout="vertical" margin={{ left: 16, right: 20 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" domain={[0, 20]} /><YAxis type="category" dataKey="ou" width={80} /><Tooltip /><ReferenceLine x={4} stroke="#e99a06" strokeDasharray="4 4" /><ReferenceLine x={8} stroke="#2f6fed" strokeDasharray="4 4" /><ReferenceLine x={15} stroke="#168a55" strokeDasharray="4 4" /><Bar dataKey="score" fill="#247a52" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer> : <p className="dashboard-empty">No ranking data.</p>}
                        </article>
                        <article className="dashboard-panel gad-dashboard-chart"><h3>Five-Year PIMME Trend</h3>
                            <ResponsiveContainer width="100%" height={230}><LineChart data={trendData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="year" /><YAxis domain={[0, 20]} /><Tooltip /><Line dataKey="average" name="Average score" stroke="#247a52" strokeWidth={3} connectNulls /></LineChart></ResponsiveContainer>
                            <div className="gad-dashboard-progression"><span><ArrowUp />Improved <b>{progression.improved}</b></span><span><ArrowRight />Maintained <b>{progression.maintained}</b></span><span><ArrowDown />Declined <b>{progression.declined}</b></span><span><AlertTriangle />No baseline <b>{progression.noBaseline}</b></span></div>
                        </article>
                    </section>

                    <section className="gad-dashboard-grid gad-dashboard-grid--two">
                        <article className="dashboard-panel gad-dashboard-financial"><h3>Financial Attribution</h3>
                            <div className="gad-dashboard-financial__flow"><div><span>Total allocation</span><strong>{formatCurrency(totalAllocation)}</strong></div><ArrowRight /><div><span>Attributable allocation</span><strong>{rows.length ? formatCurrency(attributableAllocation) : 'No Data'}</strong></div><ArrowRight /><div><span>Attributable obligation</span><strong>{attributionTotals.hasAttributedObligation ? formatCurrency(attributableObligation) : 'No Data'}</strong></div></div>
                            <div className="gad-dashboard-progress"><span style={{ width: `${Math.max(0, Math.min(100, attributionTotals.utilization || 0))}%` }} /></div>
                            <p>Attributable allocation uses the fixed HGDG score of {GAD_HGDG_SCORE.toFixed(2)} / {GAD_HGDG_MAX_SCORE}. Attributed obligation uses each OU&apos;s completed PIMME score.</p>
                        </article>
                        <article className="dashboard-panel gad-dashboard-chart"><h3>Quarterly Cumulative Attributable Obligations</h3>
                            <ResponsiveContainer width="100%" height={220}><BarChart data={quarterlyFinancial}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="quarter" /><YAxis tickFormatter={value => formatCurrency(value)} width={82} /><Tooltip formatter={(value: number) => formatCurrency(value)} /><Bar dataKey="obligation" name="Cumulative obligation" fill="#247a52" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
                        </article>
                    </section>

                    <section className="dashboard-panel gad-dashboard-table-card data-table-card--seamless"><h3>Attribution by OU</h3><div ref={attributionViewport.scrollRef} style={attributionViewport.viewportStyle} className="data-table-scroll data-table-scroll--fixed-page custom-scrollbar" tabIndex={0} role="region" aria-label="Attribution by OU table"><table className="data-table gad-dashboard-table"><thead><tr>{[
                        ['ou', 'OU'], ['score', 'PIMME'], ['classification', 'Classification'], ['attributionRate', 'HGDG Attribution'], ['allocation', 'Allocation'], ['attributableAllocation', 'Attributed Allocation'], ['obligation', 'Actual Obligation'], ['attributableObligation', 'Attributed Obligation'], ['utilization', 'Utilization'], ['change', 'Previous / Change'],
                    ].map(([key, label]) => <th key={key}><button type="button" onClick={() => toggleSort(key as keyof OuDashboardRow)}>{label}</button></th>)}</tr></thead><tbody>
                        {attributionRows.map(row => <tr key={row.ou}><td><button className="table-action-link" type="button" onClick={() => openAssessment(row.ou)}>{row.ou}</button></td><td>{row.score === null ? row.state : `${row.score.toFixed(2)} / 20`}</td><td>{row.classification || row.state}</td><td>{`${formatNumber(row.attributionRate * 100, 2)}%`}</td><td>{formatCurrency(row.allocation)}</td><td>{formatCurrency(row.attributableAllocation)}</td><td>{formatCurrency(row.obligation)}</td><td>{row.attributableObligation === null ? 'No Data' : formatCurrency(row.attributableObligation)}</td><td>{row.utilization === null ? 'No Data' : `${formatNumber(row.utilization, 1)}%`}</td><td>{row.previousScore === null ? 'No baseline' : `${row.previousScore.toFixed(2)} (${row.change === null ? '\u2014' : `${row.change >= 0 ? '+' : ''}${row.change.toFixed(2)}`})`}</td></tr>)}
                        {!attributionRows.length && <tr><td colSpan={10} className="data-table__empty-cell">No OUs match the current classification filter.</td></tr>}
                    </tbody></table></div><DataTablePagination currentPage={attributionCurrentPage} totalPages={attributionPages} totalItems={sortedRows.length} itemsPerPage={attributionPageSize} onPageChange={setAttributionPage} onItemsPerPageChange={size => { setAttributionPageSize(size); setAttributionPage(1); }} />
                    </section>

                    <section className="gad-dashboard-grid gad-dashboard-grid--three">
                        <article className="dashboard-panel gad-dashboard-metric-panel"><h3>Women-Led IPO Support</h3><div className="gad-dashboard-metric-list"><span>Targeted IPOs <b>{physicalMetrics.women.targeted}</b></span><span>Assisted IPOs <b>{physicalMetrics.women.assisted}</b></span><span>Completed subprojects <b>{physicalMetrics.women.completedSubprojects}</b></span><span>Trainings conducted <b>{physicalMetrics.women.trainings}</b></span><span>Subproject delivery rate <b>{percent(physicalMetrics.women.completedSubprojects, physicalMetrics.women.targetedSubprojects) === null ? 'No Data' : `${formatNumber(percent(physicalMetrics.women.completedSubprojects, physicalMetrics.women.targetedSubprojects)!, 1)}%`}</b></span></div><small>Women-led status uses current IPO registry metadata.</small></article>
                        <article className="dashboard-panel gad-dashboard-metric-panel"><h3>Training Participation</h3><div className="gad-dashboard-sex-bars"><div><span>Female actual / target</span><strong>{physicalMetrics.training.actualFemale} / {physicalMetrics.training.targetFemale}</strong><i><b style={{ width: `${Math.min(100, percent(physicalMetrics.training.actualFemale, physicalMetrics.training.targetFemale) || 0)}%` }} /></i></div><div><span>Male actual / target</span><strong>{physicalMetrics.training.actualMale} / {physicalMetrics.training.targetMale}</strong><i><b style={{ width: `${Math.min(100, percent(physicalMetrics.training.actualMale, physicalMetrics.training.targetMale) || 0)}%` }} /></i></div></div><small>{physicalMetrics.training.missingActual} conducted trainings have incomplete sex-disaggregated actuals.</small></article>
                        <article className="dashboard-panel gad-dashboard-metric-panel"><h3>Activity and Training Completion</h3><div className="gad-dashboard-metric-list"><span>Total targets <b>{physicalMetrics.completion.targets}</b></span><span>Completed <b>{physicalMetrics.completion.completed}</b></span><span>Completion rate <b>{percent(physicalMetrics.completion.completed, physicalMetrics.completion.targets) === null ? 'No Data' : `${formatNumber(percent(physicalMetrics.completion.completed, physicalMetrics.completion.targets)!, 1)}%`}</b></span><span>Meeting female target <b>{physicalMetrics.completion.meetingFemaleTarget}</b></span><span>Below female target <b>{physicalMetrics.completion.belowFemaleTarget}</b></span><span>Missing sex actuals <b>{physicalMetrics.completion.missingSexActual}</b></span></div></article>
                    </section>

                    <section className="dashboard-panel gad-dashboard-beneficiaries"><div><h3>Subproject Beneficiary Composition</h3><p>{physicalMetrics.beneficiaries.reported} of {physicalMetrics.beneficiaries.eligible} completed subprojects have reported recipient data.</p></div>
                        {physicalMetrics.beneficiaries.reported ? <><div className="gad-dashboard-beneficiary-kpis"><span>Total recipients <b>{physicalMetrics.beneficiaries.male + physicalMetrics.beneficiaries.female}</b></span><span>Female <b>{physicalMetrics.beneficiaries.female} ({formatNumber(percent(physicalMetrics.beneficiaries.female, physicalMetrics.beneficiaries.male + physicalMetrics.beneficiaries.female) || 0, 1)}%)</b></span><span>Male <b>{physicalMetrics.beneficiaries.male} ({formatNumber(percent(physicalMetrics.beneficiaries.male, physicalMetrics.beneficiaries.male + physicalMetrics.beneficiaries.female) || 0, 1)}%)</b></span><span>Average / reported SP <b>{formatNumber((physicalMetrics.beneficiaries.male + physicalMetrics.beneficiaries.female) / physicalMetrics.beneficiaries.reported, 1)}</b></span></div><ResponsiveContainer width="100%" height={240}><BarChart data={physicalMetrics.beneficiaries.byOu}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="ou" /><YAxis /><Tooltip /><Legend /><Bar dataKey="female" name="Female" stackId="a" fill="#168a55" /><Bar dataKey="male" name="Male" stackId="a" fill="#2f6fed" /></BarChart></ResponsiveContainer></> : <p className="dashboard-empty">No Data. Existing records remain unreported until recipient counts are entered.</p>}
                    </section>

                    <section className="dashboard-panel gad-dashboard-table-card data-table-card--seamless"><h3>Detailed OU Summary</h3><div ref={summaryViewport.scrollRef} style={summaryViewport.viewportStyle} className="data-table-scroll data-table-scroll--fixed-page custom-scrollbar" tabIndex={0} role="region" aria-label="Detailed OU summary table"><table className="data-table gad-dashboard-table"><thead><tr><th>OU</th><th>PIMME</th><th>Classification</th><th>Attributed Allocation</th><th>Attributed Obligation</th><th>Women-Led IPOs Targeted</th><th>Women-Led IPOs Assisted</th><th>Training Female</th><th>Training Male</th><th>SP Female Beneficiaries</th><th>SP Male Beneficiaries</th><th>Beneficiary Coverage</th></tr></thead><tbody>{summaryRows.map(row => <tr key={row.ou}><td><button className="table-action-link" type="button" onClick={() => openAssessment(row.ou)}>{row.ou}</button></td><td>{row.score === null ? 'No Data' : row.score.toFixed(2)}</td><td>{row.classification || row.state}</td><td>{formatCurrency(row.attributableAllocation)}</td><td>{row.attributableObligation === null ? 'No Data' : formatCurrency(row.attributableObligation)}</td><td>{row.womenTargeted}</td><td>{row.womenAssisted}</td><td>{row.actualFemaleParticipants}</td><td>{row.actualMaleParticipants}</td><td>{row.beneficiaryCoverage === null ? 'No Data' : row.femaleBeneficiaries}</td><td>{row.beneficiaryCoverage === null ? 'No Data' : row.maleBeneficiaries}</td><td>{row.beneficiaryCoverage === null ? 'No Data' : `${formatNumber(row.beneficiaryCoverage, 1)}%`}</td></tr>)}</tbody></table></div><DataTablePagination currentPage={summaryCurrentPage} totalPages={summaryPages} totalItems={detailedRows.length} itemsPerPage={summaryPageSize} onPageChange={setSummaryPage} onItemsPerPageChange={size => { setSummaryPageSize(size); setSummaryPage(1); }} />
                    </section>
                </>
            )}
        </div>
    );
};

const GADDashboard: React.FC<GADDashboardProps> = props => (
    <GadDashboardErrorBoundary><GADDashboardContent {...props} /></GadDashboardErrorBoundary>
);

export default GADDashboard;

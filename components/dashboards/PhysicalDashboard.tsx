// Author: 4K
import React, { useEffect, useMemo, useState } from 'react';
import type { DashboardScopeLabels } from '../../lib/dashboardScope';
import type { DashboardReportSettings } from '../../lib/consolidatedReportTypes';
import * as XLSX from 'xlsx';
import {
    AlertTriangle,
    ArrowLeft,
    BookOpen,
    Briefcase,
    Building2,
    ChevronDown,
    ChevronRight,
    Download,
    GraduationCap,
    Landmark,
    Search,
    Users,
} from 'lucide-react';
import type { Subproject, IPO, Training, OtherActivity } from '../../constants';
import type { ModalItem } from './DashboardComponents';
import {
    buildPhysicalDashboardModel,
    monthNames,
    shortMonthNames,
    getOuSortIndex,
    compareOuThenName,
    formatDate,
    percent,
    getStatus,
} from '../../lib/physicalDashboardModel';
import type {
    PhysicalDashboardData,
    ModalType,
    MetricId,
    TrendIndicatorId,
    ModalItemWithOu,
    Metric,
    ProvincePerformance,
    CumulativeTrendRow,
} from '../../lib/physicalDashboardModel';

interface PhysicalDashboardProps {
    data: PhysicalDashboardData;
    setModalData: (data: { title: string; items: ModalItem[] } | null) => void;
    selectedYear: string;
    selectedYears?: string[];
    selectedOus?: string[];
    scopeLabels?: DashboardScopeLabels;
    selectedOu?: string;
    isAllOuView?: boolean;
    onDownloadReport?: (settings?: DashboardReportSettings) => void;
    onSelectIpo?: (ipo: IPO) => void;
    onSelectSubproject?: (project: Subproject) => void;
    onSelectActivity?: (activity: Training | OtherActivity) => void;
    setExternalFilters?: (filters: any) => void;
    navigateTo?: (page: string) => void;
}

type ViewMode = 'Annual' | 'Monthly';
type DetailView = 'national' | 'provinces' | 'trend' | 'alerts' | 'submissions';
type SummarySortKey = 'name' | 'ipos' | 'subprojects' | 'trainings' | 'rate' | 'status';
type SortDirection = 'asc' | 'desc';

const metricIcons: Record<MetricId, React.ReactNode> = {
    ipos: <Users />,
    subprojects: <Briefcase />,
    iposWithSubprojects: <Building2 />,
    trainings: <BookOpen />,
    iposTrained: <GraduationCap />,
    ads: <Landmark />,
};

const trendIndicatorOptions: Array<{ id: TrendIndicatorId; label: string }> = [
    { id: 'physicalPercentage', label: 'Physical Percentage' },
    { id: 'ipos', label: 'IPOs Assisted' },
    { id: 'subprojects', label: 'Subprojects' },
    { id: 'trainings', label: 'Trainings' },
    { id: 'ads', label: 'ADs Assisted' },
];

const formatDateTime = (dateString?: string) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return formatDate(dateString.slice(0, 10));
    return date.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
};

const sanitizeSheetName = (name: string) => name.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report';

const PhysicalMetricCard: React.FC<{
    metric: Metric;
    viewMode: ViewMode;
    asOfMonth: number;
    cumulativeLabel: string;
    expanded: boolean;
    onToggleExpand: () => void;
    onOpen: () => void;
}> = ({ metric, viewMode, asOfMonth, cumulativeLabel, expanded, onToggleExpand, onOpen }) => {
    const active = viewMode === 'Annual' ? metric.annual : metric.monthly;
    const statusScope = viewMode === 'Annual' ? metric.cumulative : metric.monthly;
    const status = getStatus(statusScope.actual, statusScope.target, {
        notYetDue: viewMode === 'Annual' && metric.annual.target > 0 && statusScope.target === 0,
    });
    return (
        <article
            className={`physical-dashboard-kpi physical-dashboard-kpi--${metric.variant} physical-dashboard-kpi--${status.tone}`}
            onClick={onOpen}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onOpen();
                }
            }}
        >
            <div className="physical-dashboard-kpi__header">
                <span className="physical-dashboard-kpi__icon" aria-hidden="true">{metricIcons[metric.id]}</span>
                <button
                    type="button"
                    className="physical-dashboard-kpi__expand"
                    aria-label={expanded ? `Collapse ${metric.label} detail` : `Expand ${metric.label} detail`}
                    onClick={(event) => {
                        event.stopPropagation();
                        onToggleExpand();
                    }}
                >
                    <ChevronDown className={expanded ? 'is-open' : ''} aria-hidden="true" />
                </button>
            </div>
            <div className="physical-dashboard-kpi__body">
                <h4>{metric.label}</h4>
                <strong>{active.actual.toLocaleString()} / {active.target.toLocaleString()}</strong>
                <span>{percent(active.actual, active.target)}%</span>
            </div>
            <div className="physical-dashboard-kpi__status">
                <i aria-hidden="true" />
                <span>{status.label}</span>
            </div>
            {expanded && (
                <div className="physical-dashboard-kpi__detail" onClick={event => event.stopPropagation()}>
                    <div>
                        <span>Annual</span>
                        <strong>{metric.annual.actual.toLocaleString()} / {metric.annual.target.toLocaleString()}</strong>
                        <small>{percent(metric.annual.actual, metric.annual.target)}%</small>
                    </div>
                    <div>
                        <span>{monthNames[asOfMonth]}</span>
                        <strong>{metric.monthly.actual.toLocaleString()} / {metric.monthly.target.toLocaleString()}</strong>
                        <small>{percent(metric.monthly.actual, metric.monthly.target)}%</small>
                    </div>
                    <div>
                        <span>Cumulative as of {cumulativeLabel}</span>
                        <strong>{metric.cumulative.actual.toLocaleString()} / {metric.cumulative.target.toLocaleString()}</strong>
                        <small>{getStatus(metric.cumulative.actual, metric.cumulative.target, {
                            notYetDue: metric.annual.target > 0 && metric.cumulative.target === 0,
                        }).label}</small>
                    </div>
                </div>
            )}
        </article>
    );
};

const SectionHeader: React.FC<{
    title: string;
    actionLabel?: string;
    onAction?: () => void;
    meta?: string;
}> = ({ title, actionLabel, onAction, meta }) => (
    <div className="physical-dashboard-section-header">
        <div>
            <h3>{title}</h3>
            {meta && <span>{meta}</span>}
        </div>
        {actionLabel && onAction && (
            <button type="button" className="btn btn-secondary btn-responsive" onClick={onAction}>
                <span className="btn-text">{actionLabel}</span>
                <ChevronRight className="btn-symbol" aria-hidden="true" />
            </button>
        )}
    </div>
);

const ProgressPill: React.FC<{ actual: number; target: number }> = ({ actual, target }) => {
    const value = percent(actual, target);
    return (
        <div className="physical-dashboard-progress">
            <span>{value}%</span>
            <i><b style={{ width: `${Math.min(value, 100)}%` }} /></i>
        </div>
    );
};

const StatusText: React.FC<{ actual: number; target: number }> = ({ actual, target }) => {
    const status = getStatus(actual, target);
    return <span className={`physical-dashboard-status-text physical-dashboard-status-text--${status.tone}`}>{status.label}</span>;
};

const DashboardPagination: React.FC<{
    totalItems: number;
    currentPage: number;
    itemsPerPage: number;
    itemLabel: string;
    onPageChange: (page: number) => void;
    onItemsPerPageChange: (size: number) => void;
}> = ({ totalItems, currentPage, itemsPerPage, itemLabel, onPageChange, onItemsPerPageChange }) => {
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
    const safePage = Math.min(currentPage, totalPages);
    const firstItem = totalItems === 0 ? 0 : ((safePage - 1) * itemsPerPage) + 1;
    const lastItem = Math.min(totalItems, safePage * itemsPerPage);

    return (
        <div className="data-table-pagination physical-dashboard-pagination">
            <div className="data-table-pagination__page-size">
                <span>Show</span>
                <select
                    value={itemsPerPage}
                    onChange={event => onItemsPerPageChange(Number(event.target.value))}
                    aria-label={`Rows per page for ${itemLabel}`}
                >
                    {[10, 25, 50].map(size => <option key={size} value={size}>{size}</option>)}
                </select>
                <span className="data-table-pagination__entries-label">per page</span>
            </div>
            <div className="data-table-pagination__status">
                <span className="data-table-pagination__range">
                    Showing {firstItem} to {lastItem} of {totalItems} {itemLabel}
                </span>
                <span className="data-table-pagination__compact-range">
                    {firstItem}-{lastItem} of {totalItems}
                </span>
            </div>
            <div className="data-table-pagination__controls">
                <button type="button" onClick={() => onPageChange(Math.max(1, safePage - 1))} disabled={safePage <= 1}>
                    Previous
                </button>
                <span>{safePage} / {totalPages}</span>
                <button type="button" onClick={() => onPageChange(Math.min(totalPages, safePage + 1))} disabled={safePage >= totalPages}>
                    Next
                </button>
            </div>
        </div>
    );
};

const PhysicalDashboard: React.FC<PhysicalDashboardProps> = ({
    data,
    selectedYear,
    selectedYears,
    selectedOus,
    scopeLabels,
    selectedOu = 'All',
    isAllOuView,
    onDownloadReport,
    onSelectIpo,
    onSelectSubproject,
    onSelectActivity,
    setExternalFilters,
    navigateTo,
}) => {
    const displayYear = scopeLabels?.years || selectedYear;
    const currentMonth = new Date().getMonth();
    const [viewMode, setViewMode] = useState<ViewMode>('Annual');
    const [asOfMonth, setAsOfMonth] = useState(currentMonth);
    const [trendIndicator, setTrendIndicator] = useState<TrendIndicatorId>('physicalPercentage');
    const [expandedCards, setExpandedCards] = useState<Set<MetricId>>(new Set());
    const [expandedOus, setExpandedOus] = useState<Set<string>>(new Set());
    const [detailView, setDetailView] = useState<DetailView | null>(null);
    const [detailSearch, setDetailSearch] = useState('');
    const [detailPage, setDetailPage] = useState(1);
    const [detailItemsPerPage, setDetailItemsPerPage] = useState(10);
    const [submissionPage, setSubmissionPage] = useState(1);
    const [submissionItemsPerPage, setSubmissionItemsPerPage] = useState(10);
    const [summaryPage, setSummaryPage] = useState(1);
    const [summaryItemsPerPage, setSummaryItemsPerPage] = useState(10);
    const [summarySort, setSummarySort] = useState<{ key: SummarySortKey; direction: SortDirection } | null>(null);
    const [localModal, setLocalModal] = useState<{
        title: string;
        type: ModalType;
        targets: ModalItemWithOu[];
        accomplishments: ModalItemWithOu[];
    } | null>(null);
    const [modalTab, setModalTab] = useState<'targets' | 'accomplishments'>('accomplishments');

    useEffect(() => {
        setDetailPage(1);
    }, [detailView, detailSearch, detailItemsPerPage]);

    useEffect(() => {
        setSubmissionPage(1);
    }, [submissionItemsPerPage, selectedOu, selectedYear]);

    const analytics = useMemo(() => buildPhysicalDashboardModel({
        data, selectedYear, selectedYears, selectedOu, selectedOus, asOfMonth,
    }), [asOfMonth, data.ipos, data.officeReqs, data.otherActivities, data.staffingReqs, data.subprojects, data.trainings, selectedYear, selectedOu, JSON.stringify(selectedYears), JSON.stringify(selectedOus)]);

    const activeScope = (metric: Metric) => viewMode === 'Annual' ? metric.annual : metric.monthly;
    const statusScope = (metric: Metric) => viewMode === 'Annual' ? metric.cumulative : metric.monthly;
    const metricStatus = (metric: Metric) => {
        const scope = statusScope(metric);
        return getStatus(scope.actual, scope.target, {
            notYetDue: viewMode === 'Annual' && metric.annual.target > 0 && scope.target === 0,
        });
    };
    const allOuMode = isAllOuView ?? selectedOu === 'All';

    useEffect(() => {
        setSummaryPage(1);
    }, [allOuMode, summaryItemsPerPage, summarySort, selectedOu, selectedYear]);

    const getSummaryActualTotal = (row: ProvincePerformance) => row.actualIpos + row.actualSubprojects + row.actualTrainings;
    const getSummaryTargetTotal = (row: ProvincePerformance) => row.targetIpos + row.targetSubprojects + row.targetTrainings;
    const getSummaryStatusLabel = (row: ProvincePerformance) => getStatus(getSummaryActualTotal(row), getSummaryTargetTotal(row)).label;
    const summaryBaseRows = allOuMode ? analytics.ouRows : analytics.provinceRows;
    const sortedSummaryRows = useMemo(() => {
        if (!summarySort) return summaryBaseRows;
        const directionMultiplier = summarySort.direction === 'asc' ? 1 : -1;
        const compareMetric = (
            aActual: number,
            aTarget: number,
            bActual: number,
            bTarget: number
        ) => (aActual - bActual) || (aTarget - bTarget);

        return [...summaryBaseRows].sort((a, b) => {
            let comparison = 0;
            if (summarySort.key === 'name') {
                comparison = allOuMode
                    ? compareOuThenName(a.ou, b.ou)
                    : a.province.localeCompare(b.province) || compareOuThenName(a.ou, b.ou);
            } else if (summarySort.key === 'ipos') {
                comparison = compareMetric(a.actualIpos, a.targetIpos, b.actualIpos, b.targetIpos);
            } else if (summarySort.key === 'subprojects') {
                comparison = compareMetric(a.actualSubprojects, a.targetSubprojects, b.actualSubprojects, b.targetSubprojects);
            } else if (summarySort.key === 'trainings') {
                comparison = compareMetric(a.actualTrainings, a.targetTrainings, b.actualTrainings, b.targetTrainings);
            } else if (summarySort.key === 'rate') {
                comparison = a.rate - b.rate;
            } else if (summarySort.key === 'status') {
                comparison = getSummaryStatusLabel(a).localeCompare(getSummaryStatusLabel(b));
            }
            return (comparison * directionMultiplier) || compareOuThenName(a.ou, b.ou, a.province, b.province);
        });
    }, [allOuMode, summaryBaseRows, summarySort]);
    const summaryTotalPages = Math.max(1, Math.ceil(sortedSummaryRows.length / summaryItemsPerPage));
    const safeSummaryPage = Math.min(summaryPage, summaryTotalPages);
    const paginatedSummaryRows = sortedSummaryRows.slice(
        (safeSummaryPage - 1) * summaryItemsPerPage,
        safeSummaryPage * summaryItemsPerPage
    );
    const toggleSummarySort = (key: SummarySortKey) => {
        setSummarySort(prev => {
            if (!prev || prev.key !== key) {
                return {
                    key,
                    direction: key === 'name' || key === 'status' ? 'asc' : 'desc',
                };
            }
            return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
        });
    };
    const renderSummarySortHeader = (key: SummarySortKey, label: string) => {
        const isActive = summarySort?.key === key;
        return (
            <button
                type="button"
                className={`physical-dashboard-sort-button ${isActive ? 'is-active' : ''}`}
                onClick={() => toggleSummarySort(key)}
                aria-label={`Sort by ${label}`}
            >
                <span>{label}</span>
                <small aria-hidden="true">{isActive ? (summarySort.direction === 'asc' ? 'Asc' : 'Desc') : 'Sort'}</small>
            </button>
        );
    };

    const openMetricModal = (metric: Metric) => {
        const scope = activeScope(metric);
        setLocalModal({
            title: `${metric.label} ${viewMode === 'Monthly' ? `- ${monthNames[asOfMonth]}` : ''}`,
            type: metric.modalType,
            targets: scope.targets,
            accomplishments: scope.accomplishments,
        });
        setModalTab('accomplishments');
    };

    const handleDownloadModalExcel = () => {
        if (!localModal) return;
        const wb = XLSX.utils.book_new();
        const toRows = (items: ModalItemWithOu[]) => items.map(item => ({
            OU: item.operatingUnit || '',
            Name: item.name,
            Details: item.details || '',
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toRows(localModal.targets)), 'Targets');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toRows(localModal.accomplishments)), 'Accomplishments');
        XLSX.writeFile(wb, `${localModal.title.replace(/\s+/g, '_')}.xlsx`);
    };

    const handleItemClick = (item: ModalItemWithOu) => {
        if (item.isUnresolvedPlaceholder) return;
        if (localModal?.type === 'ipos') {
            const ipo = (data.ipos || []).find(i => i.id === item.id);
            if (ipo && onSelectIpo) onSelectIpo(ipo);
        } else if (localModal?.type === 'subprojects') {
            const sp = (data.subprojects || []).find(p => p.id === item.id);
            if (sp && onSelectSubproject) onSelectSubproject(sp);
        } else if (localModal?.type === 'trainings') {
            const training = (data.trainings || []).find(t => t.id === item.id);
            if (training && onSelectActivity) onSelectActivity(training);
        } else if (localModal?.type === 'ads' && setExternalFilters && navigateTo) {
            setExternalFilters({ search: item.id as string });
            navigateTo('/ipo');
        }
    };

    const openDetailView = (view: DetailView) => {
        setDetailView(view);
        setDetailSearch('');
    };

    const activeTrendRows = analytics.cumulativeTrendSeries.map(row => row[trendIndicator]) as CumulativeTrendRow[];
    const activeTrendLabel = trendIndicatorOptions.find(option => option.id === trendIndicator)?.label || 'Physical Percentage';
    const getDetailRows = () => {
        if (detailView === 'national') {
            return analytics.metrics.map(metric => {
                const scope = activeScope(metric);
                const basis = statusScope(metric);
                return {
                    Indicator: metric.label,
                    Target: scope.target,
                    Accomplishment: scope.actual,
                    Rate: `${percent(scope.actual, scope.target)}%`,
                    'Status Basis': viewMode === 'Annual'
                        ? `${basis.actual} / ${basis.target} cumulative as of ${analytics.cumulativeCutoff.label}`
                        : `${basis.actual} / ${basis.target} for ${monthNames[asOfMonth]}`,
                    Status: metricStatus(metric).label,
                };
            });
        }
        if (detailView === 'provinces') {
            const rows = allOuMode ? analytics.ouRows : analytics.provinceRows;
            return rows.map(row => ({
                OU: row.ou,
                ...(allOuMode ? {} : { Province: row.province }),
                'IPOs Target': row.targetIpos,
                'IPOs Accomplished': row.actualIpos,
                'Subprojects Target': row.targetSubprojects,
                'Subprojects Accomplished': row.actualSubprojects,
                'Trainings Target': row.targetTrainings,
                'Trainings Accomplished': row.actualTrainings,
                'Total Target': row.targetIpos + row.targetSubprojects + row.targetTrainings,
                'Total Accomplishment': row.actualIpos + row.actualSubprojects + row.actualTrainings,
                Rate: `${row.rate}%`,
                Status: getStatus(row.actualIpos + row.actualSubprojects + row.actualTrainings, row.targetIpos + row.targetSubprojects + row.targetTrainings).label,
            }));
        }
        if (detailView === 'trend') {
            return activeTrendRows.map(row => ({
                Month: row.month,
                'Cumulative Target': row.target,
                'Cumulative Accomplishment': row.actual,
                Rate: `${row.rate}%`,
            }));
        }
        if (detailView === 'alerts') {
            return analytics.alerts.map(row => ({
                Alert: row.title,
                Details: row.details,
                Type: row.tone,
            }));
        }
        if (detailView === 'submissions') {
            return analytics.submissions.map(row => ({
                'Item Name': row.name,
                Type: row.type,
                Component: row.component,
                OU: row.operatingUnit,
                Edited: formatDateTime(row.editedAt),
                'Completion Date': formatDate(row.completionDate),
            }));
        }
        return [];
    };

    const detailRows = getDetailRows();
    const filteredDetailRows = detailRows.filter(row =>
        !detailSearch.trim() || Object.values(row).some(value =>
            String(value ?? '').toLowerCase().includes(detailSearch.trim().toLowerCase())
        )
    );
    const detailTotalPages = Math.max(1, Math.ceil(filteredDetailRows.length / detailItemsPerPage));
    const safeDetailPage = Math.min(detailPage, detailTotalPages);
    const paginatedDetailRows = filteredDetailRows.slice(
        (safeDetailPage - 1) * detailItemsPerPage,
        safeDetailPage * detailItemsPerPage
    );

    const submissionTotalPages = Math.max(1, Math.ceil(analytics.submissions.length / submissionItemsPerPage));
    const safeSubmissionPage = Math.min(submissionPage, submissionTotalPages);
    const paginatedSubmissions = analytics.submissions.slice(
        (safeSubmissionPage - 1) * submissionItemsPerPage,
        safeSubmissionPage * submissionItemsPerPage
    );

    const downloadDetailView = () => {
        if (!detailView) return;
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filteredDetailRows), sanitizeSheetName(detailView));
        XLSX.writeFile(wb, `Physical_Dashboard_${detailView}_${displayYear}.xlsx`);
    };

    const chartMax = Math.max(1, ...analytics.metrics.map(metric => activeScope(metric).target));
    const trendMax = trendIndicator === 'physicalPercentage'
        ? 100
        : Math.max(1, ...activeTrendRows.flatMap(row => [row.target, row.actual]));
    const trendChartTop = 8;
    const trendChartBottom = 92;
    const trendSlotWidth = 100 / activeTrendRows.length;
    const trendY = (value: number) => trendChartBottom - ((Math.min(value, trendMax) / trendMax) * (trendChartBottom - trendChartTop));
    const trendBar = (value: number) => {
        const y = trendY(value);
        return { y, height: Math.max(0, trendChartBottom - y) };
    };
    const trendPoints = (key: 'target' | 'actual') => activeTrendRows.map((row, index) => {
        const x = (index + 0.5) * trendSlotWidth;
        const y = trendY(row[key]);
        return `${x},${y}`;
    }).join(' ');

    if (detailView) {
        const titleMap: Record<DetailView, string> = {
            national: 'National Target vs Accomplishment',
            provinces: allOuMode ? 'OU Performance Summary' : 'Province Performance Summary',
            trend: 'Cumulative Accomplishment Trend',
            alerts: 'Key Insights and Alerts',
            submissions: 'Recent Data Submissions',
        };
        const headers = Object.keys(filteredDetailRows[0] || detailRows[0] || { Notice: 'No records' });
        return (
            <div className="physical-dashboard dashboard-view">
                <section className="report-card physical-dashboard-detail-card">
                    <div className="report-card__header physical-dashboard-detail-card__header">
                        <div>
                            <button type="button" className="physical-dashboard-back-button" onClick={() => setDetailView(null)}>
                                <ArrowLeft aria-hidden="true" />
                                <span>Back to dashboard</span>
                            </button>
                            <h3 className="report-card__title">{titleMap[detailView]}</h3>
                        </div>
                        <button type="button" className="btn btn-primary btn-responsive" onClick={downloadDetailView}>
                            <Download className="btn-symbol" aria-hidden="true" />
                            <span className="btn-text">Download XLSX</span>
                        </button>
                    </div>
                    <div className="data-table-toolbar physical-dashboard-detail-toolbar">
                        <div className="data-table-search-wrap">
                            <Search aria-hidden="true" />
                            <input
                                className="data-table-search"
                                type="search"
                                value={detailSearch}
                                onChange={event => setDetailSearch(event.target.value)}
                                placeholder="Search this report..."
                            />
                        </div>
                    </div>
                    <div className="data-table-scroll custom-scrollbar">
                        <table className="data-table physical-dashboard-detail-table">
                            <thead>
                                <tr>
                                    {headers.map(header => <th key={header}>{header}</th>)}
                                </tr>
                            </thead>
                            <tbody>
                                {filteredDetailRows.length > 0 ? paginatedDetailRows.map((row, index) => (
                                    <tr key={index}>
                                        {headers.map(header => <td key={header}>{String((row as any)[header] ?? '')}</td>)}
                                    </tr>
                                )) : (
                                    <tr>
                                        <td colSpan={headers.length} className="data-table__empty-cell">
                                            No records found for the selected filters.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    <DashboardPagination
                        totalItems={filteredDetailRows.length}
                        currentPage={safeDetailPage}
                        itemsPerPage={detailItemsPerPage}
                        itemLabel="records"
                        onPageChange={setDetailPage}
                        onItemsPerPageChange={setDetailItemsPerPage}
                    />
                </section>
            </div>
        );
    }

    return (
        <div className="physical-dashboard dashboard-view">
            <section className="physical-dashboard-hero report-card">
                <div>
                    <h2 className="dashboard-module-title">Physical Accomplishment Dashboard</h2>
                </div>
                <div className="physical-dashboard-controls">
                    <button
                        type="button"
                        className="btn btn-primary btn-responsive physical-dashboard-ppt-button"
                        aria-label="Download Report" title="Download Report"
                        onClick={() => onDownloadReport?.({ physical: { viewMode, asOfMonth } })}
                        disabled={!onDownloadReport}
                    >
                        <Download className="btn-symbol" aria-hidden="true" />
                        <span className="btn-text">Download Report</span>
                    </button>
                    <label>
                        <span>View</span>
                        <select value={viewMode} onChange={event => setViewMode(event.target.value as ViewMode)} className="form-control">
                            <option value="Annual">Annual</option>
                            <option value="Monthly">Monthly</option>
                        </select>
                    </label>
                    <label>
                        <span>As of</span>
                        <select value={asOfMonth} onChange={event => setAsOfMonth(Number(event.target.value))} className="form-control">
                            {monthNames.map((month, index) => <option key={month} value={index}>{month}</option>)}
                        </select>
                    </label>
                </div>
            </section>

            <section className="dashboard-section" aria-labelledby="physical-executive-summary">
                <div className="physical-dashboard-kpi-grid">
                    {analytics.metrics.map(metric => (
                        <PhysicalMetricCard
                            key={metric.id}
                            metric={metric}
                            viewMode={viewMode}
                            asOfMonth={asOfMonth}
                            cumulativeLabel={analytics.cumulativeCutoff.label}
                            expanded={expandedCards.has(metric.id)}
                            onToggleExpand={() => {
                                setExpandedCards(prev => {
                                    const next = new Set(prev);
                                    if (next.has(metric.id)) next.delete(metric.id);
                                    else next.add(metric.id);
                                    return next;
                                });
                            }}
                            onOpen={() => openMetricModal(metric)}
                        />
                    ))}
                </div>
            </section>

            <section className="physical-dashboard-main-grid">
                <article className="report-card physical-dashboard-chart-card">
                    <SectionHeader
                        title="National Target vs Accomplishment"
                        meta={viewMode}
                    />
                    <div className="physical-dashboard-horizontal-chart">
                        {analytics.metrics.slice(0, 6).map(metric => {
                            const scope = activeScope(metric);
                            return (
                                <div key={metric.id} className="physical-dashboard-horizontal-row">
                                    <span>{metric.label}</span>
                                    <div className="physical-dashboard-horizontal-bars">
                                        <div className="physical-dashboard-horizontal-bar">
                                            <i><b className="physical-dashboard-horizontal-row__target" style={{ width: `${Math.max(scope.target > 0 ? 4 : 0, (scope.target / chartMax) * 100)}%` }} /></i>
                                        </div>
                                        <div className="physical-dashboard-horizontal-bar">
                                            <i><b className="physical-dashboard-horizontal-row__actual" style={{ width: `${Math.max(scope.actual > 0 ? 4 : 0, (scope.actual / chartMax) * 100)}%` }} /></i>
                                        </div>
                                    </div>
                                    <strong>{scope.actual.toLocaleString()} / {scope.target.toLocaleString()}</strong>
                                </div>
                            );
                        })}
                    </div>
                    <div className="physical-dashboard-legend">
                        <span><i className="physical-dashboard-legend__target" /> Target</span>
                        <span><i className="physical-dashboard-legend__actual" /> Accomplishment</span>
                    </div>
                </article>

                <article className="report-card physical-dashboard-province-card">
                    <div className="physical-dashboard-section-header physical-dashboard-province-header">
                        <div>
                            <h3>{allOuMode ? 'OU / Province Performance Summary' : 'Province Performance Summary'}</h3>
                        </div>
                        <div className="physical-dashboard-section-actions">
                            {summarySort && (
                                <button type="button" className="btn btn-secondary btn-responsive" onClick={() => setSummarySort(null)}>
                                    <span className="btn-text">Reset Sort</span>
                                </button>
                            )}
                            <button type="button" className="btn btn-secondary btn-responsive" onClick={() => openDetailView('provinces')}>
                                <span className="btn-text">{allOuMode ? 'View All OUs' : 'View All Provinces'}</span>
                                <ChevronRight className="btn-symbol" aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                    <div className="data-table-scroll custom-scrollbar">
                        <table className="data-table physical-dashboard-province-table">
                            <thead>
                                <tr>
                                    <th>{renderSummarySortHeader('name', allOuMode ? 'OU / Province' : 'Province')}</th>
                                    <th>{renderSummarySortHeader('ipos', 'IPOs')}</th>
                                    <th>{renderSummarySortHeader('subprojects', 'Subprojects')}</th>
                                    <th>{renderSummarySortHeader('trainings', 'Trainings')}</th>
                                    <th>{renderSummarySortHeader('rate', 'Rate')}</th>
                                    <th>{renderSummarySortHeader('status', 'Status')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {allOuMode ? paginatedSummaryRows.map(row => {
                                    const isExpanded = expandedOus.has(row.ou);
                                    const childRows = analytics.provinceRows.filter(province => province.ou === row.ou);
                                    return (
                                        <React.Fragment key={row.ou}>
                                            <tr className="physical-dashboard-ou-row">
                                                <td>
                                                    <button
                                                        type="button"
                                                        className="physical-dashboard-row-toggle"
                                                        onClick={() => setExpandedOus(prev => {
                                                            const next = new Set(prev);
                                                            if (next.has(row.ou)) next.delete(row.ou);
                                                            else next.add(row.ou);
                                                            return next;
                                                        })}
                                                    >
                                                        <ChevronRight className={isExpanded ? 'is-open' : ''} aria-hidden="true" />
                                                        <strong>{row.ou}</strong>
                                                    </button>
                                                </td>
                                                <td>{row.actualIpos} / {row.targetIpos}</td>
                                                <td>{row.actualSubprojects} / {row.targetSubprojects}</td>
                                                <td>{row.actualTrainings} / {row.targetTrainings}</td>
                                                <td><ProgressPill actual={row.actualIpos + row.actualSubprojects + row.actualTrainings} target={row.targetIpos + row.targetSubprojects + row.targetTrainings} /></td>
                                                <td><StatusText actual={row.actualIpos + row.actualSubprojects + row.actualTrainings} target={row.targetIpos + row.targetSubprojects + row.targetTrainings} /></td>
                                            </tr>
                                            {isExpanded && childRows.map(child => (
                                                <tr key={child.key} className="physical-dashboard-province-child-row">
                                                    <td>{child.province}</td>
                                                    <td>{child.actualIpos} / {child.targetIpos}</td>
                                                    <td>{child.actualSubprojects} / {child.targetSubprojects}</td>
                                                    <td>{child.actualTrainings} / {child.targetTrainings}</td>
                                                    <td><ProgressPill actual={child.actualIpos + child.actualSubprojects + child.actualTrainings} target={child.targetIpos + child.targetSubprojects + child.targetTrainings} /></td>
                                                    <td><StatusText actual={child.actualIpos + child.actualSubprojects + child.actualTrainings} target={child.targetIpos + child.targetSubprojects + child.targetTrainings} /></td>
                                                </tr>
                                            ))}
                                        </React.Fragment>
                                    );
                                }) : paginatedSummaryRows.map(row => (
                                    <tr key={row.key}>
                                        <td><strong>{row.province}</strong></td>
                                        <td>{row.actualIpos} / {row.targetIpos}</td>
                                        <td>{row.actualSubprojects} / {row.targetSubprojects}</td>
                                        <td>{row.actualTrainings} / {row.targetTrainings}</td>
                                        <td><ProgressPill actual={row.actualIpos + row.actualSubprojects + row.actualTrainings} target={row.targetIpos + row.targetSubprojects + row.targetTrainings} /></td>
                                        <td><StatusText actual={row.actualIpos + row.actualSubprojects + row.actualTrainings} target={row.targetIpos + row.targetSubprojects + row.targetTrainings} /></td>
                                    </tr>
                                ))}
                                {summaryBaseRows.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="data-table__empty-cell">No province data available.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    <DashboardPagination
                        totalItems={sortedSummaryRows.length}
                        currentPage={safeSummaryPage}
                        itemsPerPage={summaryItemsPerPage}
                        itemLabel={allOuMode ? 'OUs' : 'provinces'}
                        onPageChange={setSummaryPage}
                        onItemsPerPageChange={setSummaryItemsPerPage}
                    />
                </article>
            </section>

            <section className="physical-dashboard-main-grid physical-dashboard-main-grid--lower">
                <article className="report-card physical-dashboard-trend-card">
                    <div className="physical-dashboard-section-header physical-dashboard-trend-header">
                        <div>
                            <h3>Cumulative Accomplishment Trend</h3>
                            <span>{activeTrendLabel} | Jan-Dec {displayYear}</span>
                        </div>
                        <label className="physical-dashboard-trend-selector">
                            <span>Indicator</span>
                            <select
                                value={trendIndicator}
                                onChange={event => setTrendIndicator(event.target.value as TrendIndicatorId)}
                                className="form-control"
                            >
                                {trendIndicatorOptions.map(option => (
                                    <option key={option.id} value={option.id}>{option.label}</option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <div className="physical-dashboard-line-chart">
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Cumulative ${activeTrendLabel} target and accomplishment trend`}>
                            <title>{`Cumulative ${activeTrendLabel} trend for ${displayYear}`}</title>
                            {activeTrendRows.map((row, index) => {
                                const targetBar = trendBar(row.target);
                                const actualBar = trendBar(row.actual);
                                const targetWidth = trendSlotWidth * 0.58;
                                const actualWidth = trendSlotWidth * 0.32;
                                const slotLeft = index * trendSlotWidth;
                                return (
                                    <g key={row.month}>
                                        <rect
                                            className="physical-dashboard-line-chart__target-bar"
                                            x={slotLeft + (trendSlotWidth - targetWidth) / 2}
                                            y={targetBar.y}
                                            width={targetWidth}
                                            height={targetBar.height}
                                        />
                                        <rect
                                            className="physical-dashboard-line-chart__actual-bar"
                                            x={slotLeft + (trendSlotWidth - actualWidth) / 2}
                                            y={actualBar.y}
                                            width={actualWidth}
                                            height={actualBar.height}
                                        />
                                    </g>
                                );
                            })}
                            <polyline points={trendPoints('target')} className="physical-dashboard-line-chart__target" />
                            <polyline points={trendPoints('actual')} className="physical-dashboard-line-chart__actual" />
                        </svg>
                        <div className="physical-dashboard-line-chart__labels">
                            {shortMonthNames.map(month => <span key={month}>{month}</span>)}
                        </div>
                    </div>
                    <div className="physical-dashboard-legend">
                        <span><i className="physical-dashboard-legend__target-bar" /> Target bar</span>
                        <span><i className="physical-dashboard-legend__actual-bar" /> Actual bar</span>
                        <span><i className="physical-dashboard-legend__target-line" /> Target trend</span>
                        <span><i className="physical-dashboard-legend__actual-line" /> Actual trend</span>
                    </div>
                </article>

                <article className="report-card physical-dashboard-alert-card">
                    <SectionHeader title="Key Insights & Alerts" actionLabel="View All Alerts" onAction={() => openDetailView('alerts')} />
                    <div className="physical-dashboard-alert-list">
                        {(analytics.alerts.length > 0 ? analytics.alerts.slice(0, 4) : [{ title: 'No critical alerts for the selected filters.', details: 'Physical accomplishments are within available target context.', tone: 'good' }]).map((alert, index) => (
                            <div key={index} className={`physical-dashboard-alert physical-dashboard-alert--${alert.tone}`}>
                                <AlertTriangle aria-hidden="true" />
                                <div>
                                    <strong>{alert.title}</strong>
                                    <span>{alert.details}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </article>
            </section>

            <section className="physical-dashboard-footer-grid physical-dashboard-footer-grid--submissions">
                <article className="report-card physical-dashboard-list-card physical-dashboard-list-card--wide">
                    <SectionHeader title="Recent Data Submissions" actionLabel="View All Submissions" onAction={() => openDetailView('submissions')} />
                    <div className="data-table-scroll custom-scrollbar physical-dashboard-submissions-table-wrap">
                        <table className="data-table physical-dashboard-submissions-table">
                            <thead>
                                <tr>
                                    <th>Item</th>
                                    <th>Type</th>
                                    <th>Component</th>
                                    <th>OU</th>
                                    <th>Completion Date</th>
                                    <th>Submitted / Edited</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paginatedSubmissions.length > 0 ? paginatedSubmissions.map(row => (
                                    <tr key={row.id}>
                                        <td><strong>{row.name}</strong></td>
                                        <td>{row.type}</td>
                                        <td>{row.component}</td>
                                        <td>{row.operatingUnit}</td>
                                        <td>{formatDate(row.completionDate)}</td>
                                        <td>{formatDateTime(row.editedAt)}</td>
                                    </tr>
                                )) : (
                                    <tr>
                                        <td colSpan={6} className="data-table__empty-cell">
                                            No recent submissions available.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    <DashboardPagination
                        totalItems={analytics.submissions.length}
                        currentPage={safeSubmissionPage}
                        itemsPerPage={submissionItemsPerPage}
                        itemLabel="submissions"
                        onPageChange={setSubmissionPage}
                        onItemsPerPageChange={setSubmissionItemsPerPage}
                    />
                </article>
            </section>

            {localModal && (
                <div className="dashboard-modal-backdrop" onClick={() => setLocalModal(null)}>
                    <div className="dashboard-modal dashboard-modal--wide" onClick={event => event.stopPropagation()}>
                        <div className="dashboard-modal__header">
                            <div className="physical-dashboard-modal-title">
                                <h3>{localModal.title}</h3>
                                <p className="dashboard-modal__metric-subtext">{viewMode} | Year: {displayYear}</p>
                            </div>
                            <div className="dashboard-modal__actions">
                                <button type="button" onClick={handleDownloadModalExcel} className="btn btn-primary btn-responsive">
                                    <Download className="btn-symbol" aria-hidden="true" />
                                    <span className="btn-text">Excel</span>
                                </button>
                                <button type="button" onClick={() => setLocalModal(null)} className="dashboard-modal__close" aria-label="Close modal">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                        <div className="data-tabs dashboard-modal-tabs">
                            <button type="button" onClick={() => setModalTab('targets')} className={`data-tab ${modalTab === 'targets' ? 'is-active' : ''}`}>
                                Targets ({localModal.targets.length})
                            </button>
                            <button type="button" onClick={() => setModalTab('accomplishments')} className={`data-tab ${modalTab === 'accomplishments' ? 'is-active' : ''}`}>
                                Accomplishments ({localModal.accomplishments.length})
                            </button>
                        </div>
                        <div className="dashboard-modal__body custom-scrollbar">
                            {(modalTab === 'targets' ? localModal.targets : localModal.accomplishments).length > 0 ? (
                                <div className="dashboard-modal__stack">
                                    {Object.entries((modalTab === 'targets' ? localModal.targets : localModal.accomplishments).reduce((acc, item) => {
                                        const ou = item.operatingUnit || 'Unknown OU';
                                        if (!acc[ou]) acc[ou] = [];
                                        acc[ou].push(item);
                                        return acc;
                                    }, {} as Record<string, ModalItemWithOu[]>))
                                        .sort(([a], [b]) => getOuSortIndex(a) - getOuSortIndex(b) || a.localeCompare(b))
                                        .map(([ou, groupedItems]) => {
                                        const items = groupedItems as ModalItemWithOu[];
                                        return (
                                            <div key={ou} className="dashboard-modal-group">
                                                <div className="dashboard-modal-group__heading">
                                                    <span>{ou}</span>
                                                    <div />
                                                </div>
                                                <ul className="dashboard-modal__stack">
                                                    {items.map((item, index) => (
                                                        <li
                                                            key={`${item.id}-${index}`}
                                                            className={[
                                                                'dashboard-modal__event',
                                                                localModal.type !== 'provinces' && !item.isUnresolvedPlaceholder ? 'dashboard-modal__event--clickable' : '',
                                                                item.isUnresolved ? 'physical-dashboard-modal-event--unresolved' : '',
                                                                !item.isUnresolved && modalTab === 'targets' && item.isCompleted ? 'physical-dashboard-modal-event--completed' : '',
                                                                !item.isUnresolved && modalTab === 'targets' && !item.isCompleted && item.isOverdue ? 'physical-dashboard-modal-event--overdue' : '',
                                                            ].filter(Boolean).join(' ')}
                                                            onClick={() => localModal.type !== 'provinces' && !item.isUnresolvedPlaceholder && handleItemClick(item)}
                                                        >
                                                            {item.isUnresolved && <span className="physical-dashboard-modal-event__warning">Unresolved IPO reference</span>}
                                                            <p className="dashboard-modal__metric-value">{item.name}</p>
                                                            {item.details && <p className="dashboard-modal__metric-subtext">{item.details}</p>}
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="dashboard-modal__empty">
                                    <p>No records found for this view.</p>
                                </div>
                            )}
                        </div>
                        <div className="dashboard-modal__footer-note">
                            {localModal.type === 'provinces' ? 'Province entries are summary records.' : 'Tip: Click on an item to view its profile.'}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PhysicalDashboard;

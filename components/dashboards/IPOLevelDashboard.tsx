// Author: 4K
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    Award,
    BarChart3,
    ChevronDown,
    Download,
    Gauge,
    Minus,
    RefreshCw,
    Search,
    TrendingDown,
    TrendingUp,
    Users,
} from 'lucide-react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Line,
    LineChart,
    Pie,
    PieChart,
    PolarAngleAxis,
    PolarGrid,
    PolarRadiusAxis,
    Radar,
    RadarChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { IPO, ouToRegionMap } from '../../constants';
import { supabase } from '../../supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { buildLodDashboardModel, buildLodDashboardMetrics, EMPTY_LOD_DASHBOARD_DATA, type LodDashboardData, type LodDashboardRow, type ProgressionStatus, type SectionGapScore } from '../../lib/lodDashboardModel';
import { loadLodDashboardData } from '../../lib/lodDashboardLoader';
import { getLodEffectiveState } from '../../lib/lodScoring';
import { subscribeToLodDataChanges } from '../../lib/lodDataSync';
import LodMonitoringSummary from './LodMonitoringSummary';
import type { DashboardReportSettings } from '../../lib/consolidatedReportTypes';
const regionToOu=new Map(Object.entries(ouToRegionMap).map(([ou,region])=>[region,ou]));

interface IPOLevelDashboardProps {
    onSelectLodIpo?: (ipo: IPO, year?: number) => void;
    onDownloadReport?: (settings?: DashboardReportSettings) => void;
}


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


const STATUS_TEXT_CLASS: Record<ProgressionStatus, string> = {
    Improved: 'lod-status-text--green',
    Maintained: 'lod-status-text--blue',
    Declined: 'lod-status-text--red',
    'New / No Baseline': 'lod-status-text--orange',
    'Needs Assessment': 'lod-status-text--gray',
    Incomplete: 'lod-status-text--orange',
    Dropped: 'lod-status-text--gray',
};

const LEVEL_LABELS: Record<number, string> = {
    1: 'Level 1',
    2: 'Level 2',
    3: 'Level 3',
    4: 'Level 4',
    5: 'Level 5',
};

const formatScore = (value: number | null | undefined, digits = 2) => {
    if (value === null || value === undefined || Number.isNaN(value)) return 'No Data';
    return value.toFixed(digits);
};

const formatComponentScore = (value: number | null | undefined, weight: number | null | undefined) => {
    if (value === null || value === undefined || Number.isNaN(value)) return 'No Data';
    return `${value.toFixed(2)} / ${(Number(weight) || 0).toFixed(2)}`;
};

const formatPercentagePoints = (value: number | null | undefined) => {
    if (value === null || value === undefined || Number.isNaN(value)) return 'No Data';
    return `${(value * 100).toFixed(1)} pp`;
};

const percent = (part: number, total: number) => {
    if (total <= 0) return '0.0%';
    return `${((part / total) * 100).toFixed(1)}%`;
};

const wrapLabel = (value: string, maxLineLength = 16) => {
    const words = value.split(/\s+/).filter(Boolean);
    const lines: string[] = [];

    words.forEach(word => {
        const last = lines[lines.length - 1];
        if (!last || `${last} ${word}`.length > maxLineLength) {
            lines.push(word);
        } else {
            lines[lines.length - 1] = `${last} ${word}`;
        }
    });

    return lines.length > 0 ? lines : [value];
};


const buildSparklinePoints = (history: { year: number; level: number }[]) => {
    if (history.length === 0) return '';
    const width = 70;
    const height = 28;
    const maxLevel = 5;
    const minLevel = 1;
    const span = Math.max(1, history.length - 1);

    return history.map((point, index) => {
        const x = history.length === 1 ? width / 2 : (index / span) * width;
        const y = height - ((point.level - minLevel) / (maxLevel - minLevel)) * height;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
};

const getInsightToneClass = (status: 'green' | 'blue' | 'orange' | 'red' | 'gray') => `lod-insight lod-insight--${status}`;

const IPOLevelDashboardView: React.FC<IPOLevelDashboardProps> = ({ onSelectLodIpo, onDownloadReport }) => {
    const { currentUser, getVisibilityScope } = useAuth();
    const visibilityScope = getVisibilityScope('Level of Development');
    const ownRegion = currentUser?.operatingUnit ? ouToRegionMap[currentUser.operatingUnit] : '';
    const [data, setData] = useState<LodDashboardData>(EMPTY_LOD_DASHBOARD_DATA);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [yearFilter, setYearFilter] = useState(new Date().getFullYear().toString());
    const [regionFilter, setRegionFilter] = useState('All');
    const [provinceFilter, setProvinceFilter] = useState('All');
    const [statusFilter, setStatusFilter] = useState('All');
    const [levelFilter, setLevelFilter] = useState('All');
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(10);
    const [filtersOpen, setFiltersOpen] = useState(() => typeof window === 'undefined' ? true : window.innerWidth >= 768);
    const [filtersTouched, setFiltersTouched] = useState(false);
    const [selectedGapSection, setSelectedGapSection] = useState<SectionGapScore | null>(null);
    const [isCompactChartViewport, setIsCompactChartViewport] = useState(() => typeof window !== 'undefined' && window.innerWidth < 760);
    const loadSequence = useRef(0);

    useEffect(() => {
        const handleResize = () => {
            setIsCompactChartViewport(window.innerWidth < 760);
            if (!filtersTouched) {
                setFiltersOpen(window.innerWidth >= 768);
            }
        };

        window.addEventListener('resize', handleResize);
        handleResize();

        return () => window.removeEventListener('resize', handleResize);
    }, [filtersTouched]);

    useEffect(() => {
        const fetchDashboardData = async () => {
            const sequence = ++loadSequence.current;
            if (!supabase || !currentUser) {
                if (sequence === loadSequence.current) {
                    setFetchError('LOD data is unavailable because the database or user session is not ready.');
                    setLoading(false);
                }
                return;
            }

            setLoading(true);
            setFetchError(null);

            try {
                const nextData = await loadLodDashboardData({ yearFilter, visibilityScope, ownRegion });
                if (sequence !== loadSequence.current) return;
                setData(nextData);
            } catch (error: any) {
                if (sequence !== loadSequence.current) return;
                console.error('Error fetching LOD dashboard data:', error);
                setFetchError(error?.message || 'Unable to load LOD dashboard data.');
            } finally {
                if (sequence === loadSequence.current) setLoading(false);
            }
        };

        fetchDashboardData();
        const unsubscribe = subscribeToLodDataChanges(() => fetchDashboardData());
        const refreshOnFocus = () => fetchDashboardData();
        window.addEventListener('focus', refreshOnFocus);
        return () => {
            unsubscribe();
            window.removeEventListener('focus', refreshOnFocus);
        };
    }, [currentUser, ownRegion, visibilityScope, yearFilter]);

    useEffect(() => {
        if (loading || yearFilter === 'All' || data.assessments.length === 0) return;
        const availableYears = Array.from(new Set<number>(data.assessments.map(assessment => Number(assessment.year)).filter((year): year is number => Number.isFinite(year))));
        if (availableYears.length > 0 && !availableYears.includes(Number(yearFilter))) {
            setYearFilter(String(Math.max(...availableYears)));
        }
    }, [data.assessments, loading, yearFilter]);

    const model = useMemo(() => buildLodDashboardModel(data, yearFilter), [data, yearFilter]);

    const regionOptions = useMemo(() => {
        return Array.from(new Set(model.rows.map(row => row.region).filter(Boolean))).sort();
    }, [model.rows]);

    const provinceOptions = useMemo(() => {
        return Array.from(new Set(model.rows
            .filter(row => regionFilter === 'All' || row.region === regionFilter)
            .map(row => row.province)
            .filter(Boolean)
        )).sort();
    }, [model.rows, regionFilter]);

    useEffect(() => {
        if (provinceFilter !== 'All' && !provinceOptions.includes(provinceFilter)) {
            setProvinceFilter('All');
        }
    }, [provinceFilter, provinceOptions]);

    const { filteredRows, assessedRows, forAssessmentRows, incompleteRows, droppedRows, metrics,
        levelDistribution, progressionByYear, summaryRegistry, componentAverages, detailedGapAnalysis, insights,
    } = useMemo(() => buildLodDashboardMetrics(model, { regionFilter, provinceFilter, statusFilter, levelFilter }),
        [model, regionFilter, provinceFilter, statusFilter, levelFilter]);

    const searchedRows = useMemo(() => {
        const query = searchTerm.trim().toLowerCase();
        if (!query) return filteredRows;
        return filteredRows.filter(row => [
            row.ipo.name,
            row.region,
            row.province,
            row.status,
            row.currentAssessment?.year?.toString(),
        ].some(value => (value || '').toLowerCase().includes(query)));
    }, [filteredRows, searchTerm]);

    useEffect(() => {
        setCurrentPage(1);
    }, [yearFilter, regionFilter, provinceFilter, statusFilter, levelFilter, searchTerm, itemsPerPage]);

    const paginatedRows = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return searchedRows.slice(start, start + itemsPerPage);
    }, [currentPage, itemsPerPage, searchedRows]);

    const pageCount = Math.max(1, Math.ceil(searchedRows.length / itemsPerPage));

    const handleResetFilters = () => {
        setYearFilter(new Date().getFullYear().toString());
        setRegionFilter('All');
        setProvinceFilter('All');
        setStatusFilter('All');
        setLevelFilter('All');
        setSearchTerm('');
    };

    const handleExport = () => {
        const headers = [
            'IPO Name',
            'Region',
            'Province',
            'Assessment Year',
            'Current LOD',
            'Previous LOD',
            'Change',
            ...model.sections.map(section => section.title),
            'Status',
        ];
        const rows = searchedRows.map(row => [
            row.ipo.name,
            row.region,
            row.province,
            row.currentAssessment?.year || '',
            row.effectiveState.label,
            getLodEffectiveState(row.previousAssessment).label,
            row.change ?? '',
            ...model.sections.map(section => {
                const score = row.componentScores[section.id];
                return score?.weighted !== null && score?.weighted !== undefined ? formatComponentScore(score.weighted, score.weight) : '';
            }),
            row.status,
        ]);
        const csv = [headers, ...rows]
            .map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(','))
            .join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `lod-dashboard-${yearFilter.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const renderMetricCard = (
        title: string,
        value: React.ReactNode,
        detail: string,
        icon: React.ReactNode,
        tone: 'green' | 'blue' | 'orange' | 'red' | 'gray' | 'purple' = 'blue'
    ) => (
        <article className={`lod-kpi-card lod-kpi-card--${tone}`}>
            <div className="lod-kpi-card__icon">{icon}</div>
            <div className="lod-kpi-card__body">
                <p>{title}</p>
                <strong>{value}</strong>
                <span>{detail}</span>
            </div>
        </article>
    );

    const radarChartMargin = isCompactChartViewport
        ? { top: 34, right: 54, bottom: 34, left: 54 }
        : { top: 34, right: 76, bottom: 34, left: 76 };

    const componentTickLabels = new Map<string, { lines: string[]; score: string }>();
    componentAverages.forEach(component => {
        componentTickLabels.set(component.component, {
            lines: wrapLabel(component.component, 15),
            score: component.percent===null?'':`${component.percent.toFixed(1)}%`,
        });
    });

    const renderComponentRadarTick = (props: any) => {
        const { x, y, cx, cy, payload } = props;
        const value = String(payload?.value || '');
        const label = componentTickLabels.get(value) || { lines: wrapLabel(value, 15), score: '' };
        const anchor = x > cx + 8 ? 'start' : x < cx - 8 ? 'end' : 'middle';
        const offsetX = x > cx + 8 ? 8 : x < cx - 8 ? -8 : 0;
        const offsetY = y > cy + 8 ? 10 : y < cy - 8 ? -10 : 0;
        const lineHeight = 12;
        const totalLines = label.lines.length + (label.score ? 1 : 0);
        const startY = y + offsetY - ((totalLines - 1) * lineHeight) / 2;

        return (
            <text x={x + offsetX} y={startY} textAnchor={anchor} className="lod-radar-label">
                {label.lines.map((line, index) => (
                    <tspan key={`${value}-${line}-${index}`} x={x + offsetX} dy={index === 0 ? 0 : lineHeight}>
                        {line}
                    </tspan>
                ))}
                {label.score && (
                    <tspan x={x + offsetX} dy={lineHeight} className="lod-radar-label__score">
                        {label.score}
                    </tspan>
                )}
            </text>
        );
    };

    const renderSectionIcon = (title: string, index: number) => {
        const normalizedTitle = title.toLowerCase();
        let icon: React.ReactNode = <BarChart3 />;
        if (normalizedTitle.includes('organization') || normalizedTitle.includes('maturity')) {
            icon = <Award />;
        } else if (normalizedTitle.includes('farm') || normalizedTitle.includes('income') || normalizedTitle.includes('productivity')) {
            icon = <TrendingUp />;
        } else if (normalizedTitle.includes('gender') || normalizedTitle.includes('gad')) {
            icon = <Users />;
        } else if (normalizedTitle.includes('social') || normalizedTitle.includes('service')) {
            icon = <Gauge />;
        }

        return (
            <span className={`lod-gap-section__icon lod-gap-section__icon--${(index % 5) + 1}`} aria-hidden="true">
                {icon}
            </span>
        );
    };

    const handleToggleFilters = () => {
        setFiltersTouched(true);
        setFiltersOpen(open => !open);
    };

    const handleOpenLodDetails = (row: LodDashboardRow) => {
        if (!onSelectLodIpo) return;
        const selectedDashboardYear = yearFilter !== 'All' && Number.isFinite(Number(yearFilter))
            ? Number(yearFilter)
            : row.currentAssessment?.year ? Number(row.currentAssessment.year) : undefined;
        onSelectLodIpo(row.ipo, selectedDashboardYear);
    };

    const activeFilterLabels = [
        yearFilter === 'All' ? 'Latest' : yearFilter,
        regionFilter === 'All' ? 'All Regions' : regionFilter,
        provinceFilter === 'All' ? 'All Provinces' : provinceFilter,
        statusFilter === 'All' ? 'All Statuses' : statusFilter,
        levelFilter === 'All' ? 'All Levels' : LEVEL_LABELS[Number(levelFilter)] || 'All Levels',
    ];

    const hasLoadedData = data.ipos.length > 0 || data.assessments.length > 0;

    if (loading && !hasLoadedData) {
        return <div className="dashboard-empty dashboard-empty--center">Loading LOD dashboard data...</div>;
    }

    if (fetchError && !hasLoadedData) {
        return (
            <div className="dashboard-panel">
                <p className="dashboard-empty dashboard-empty--center">{fetchError}</p>
            </div>
        );
    }

    return (
        <div className="lod-dashboard dashboard-view animate-fadeIn">
            {fetchError && (
                <div className="dashboard-panel dashboard-panel--warning" role="status">
                    {fetchError} Showing the last successfully loaded LOD data.
                </div>
            )}
            <section className="lod-dashboard-hero" aria-labelledby="lod-dashboard-title">
                <div>
                    <p className="lod-dashboard-eyebrow">IPO Level of Development</p>
                    <h3 id="lod-dashboard-title" className="dashboard-module-title">LOD Dashboard</h3>
                </div>
                <div className="lod-dashboard-hero__meta">
                    <span>{metrics.assessedTotal} assessed IPOs</span>
                    <span>{yearFilter === 'All' ? 'Latest assessments' : `Assessment year ${yearFilter}`}</span>
                    <button type="button" className="btn btn-primary"
                        aria-label="Download Report" title="Download Report"
                        onClick={() => onDownloadReport?.({ lod: { year: yearFilter, region: regionFilter, province: provinceFilter, status: statusFilter, level: levelFilter } })}
                        disabled={loading || !!fetchError || !onDownloadReport}>
                        <Download size={16} aria-hidden="true" />
                        Download Report
                    </button>
                </div>
            </section>

            <section className={`lod-filter-shell ${filtersOpen ? 'is-open' : 'is-collapsed'}`} aria-label="LOD dashboard filters">
                <button type="button" className="lod-filter-toggle" onClick={handleToggleFilters} aria-expanded={filtersOpen}>
                    <span>
                        <strong>Filters</strong>
                        <small>{activeFilterLabels.join(' / ')}</small>
                    </span>
                    <ChevronDown aria-hidden="true" />
                </button>
                {filtersOpen && (
                    <div className="lod-filter-panel">
                        <div className="dashboard-filter">
                            <label htmlFor="lod-year-filter">Year</label>
                            <select id="lod-year-filter" value={yearFilter} onChange={event => setYearFilter(event.target.value)}>
                                <option value="All">All / Latest</option>
                                {model.availableYears.map(year => (
                                    <option key={year} value={year}>{year}</option>
                                ))}
                            </select>
                        </div>
                        <div className="dashboard-filter">
                            <label htmlFor="lod-region-filter">Region</label>
                            <select id="lod-region-filter" value={regionFilter} onChange={event => setRegionFilter(event.target.value)}>
                                <option value="All">All Regions</option>
                                {regionOptions.map(region => (
                                    <option key={region} value={region}>{region}</option>
                                ))}
                            </select>
                        </div>
                        <div className="dashboard-filter">
                            <label htmlFor="lod-province-filter">Province</label>
                            <select id="lod-province-filter" value={provinceFilter} onChange={event => setProvinceFilter(event.target.value)}>
                                <option value="All">All Provinces</option>
                                {provinceOptions.map(province => (
                                    <option key={province} value={province}>{province}</option>
                                ))}
                            </select>
                        </div>
                        <div className="dashboard-filter">
                            <label htmlFor="lod-status-filter">Status</label>
                            <select id="lod-status-filter" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
                                <option value="All">All Statuses</option>
                                {(['Improved', 'Maintained', 'Declined', 'New / No Baseline', 'Incomplete', 'Dropped', 'Needs Assessment'] as ProgressionStatus[]).map(status => (
                                    <option key={status} value={status}>{status}</option>
                                ))}
                            </select>
                        </div>
                        <div className="dashboard-filter">
                            <label htmlFor="lod-level-filter">LOD Level</label>
                            <select id="lod-level-filter" value={levelFilter} onChange={event => setLevelFilter(event.target.value)}>
                                <option value="All">All Levels</option>
                                {[1, 2, 3, 4, 5].map(level => (
                                    <option key={level} value={level}>{LEVEL_LABELS[level]}</option>
                                ))}
                            </select>
                        </div>
                        <button type="button" className="btn btn-secondary lod-reset-button" onClick={handleResetFilters}>
                            <RefreshCw size={16} />
                            Reset
                        </button>
                    </div>
                )}
            </section>

            <section className="lod-kpi-grid" aria-label="Executive KPI cards">
                {renderMetricCard('Total IPOs Assessed', metrics.assessedTotal.toLocaleString(), `Out of ${filteredRows.length.toLocaleString()} IPOs`, <Users />, 'blue')}
                {renderMetricCard('Average LOD Score', formatScore(metrics.avgLevel), 'Primary score uses LOD level', <BarChart3 />, 'green')}
                {renderMetricCard('IPOs Improved', metrics.improved.toLocaleString(), `${percent(metrics.improved, metrics.assessedTotal)} of assessed`, <TrendingUp />, 'green')}
                {renderMetricCard('IPOs Declined', metrics.declined.toLocaleString(), `${percent(metrics.declined, metrics.assessedTotal)} of assessed`, <TrendingDown />, 'red')}
                {renderMetricCard('IPOs Maintained', metrics.maintained.toLocaleString(), `${percent(metrics.maintained, metrics.assessedTotal)} of assessed`, <Minus />, 'blue')}
                {renderMetricCard('High-Performing IPOs', metrics.highPerforming.toLocaleString(), 'At Level 5', <Award />, 'purple')}
                {renderMetricCard('At-Risk IPOs', metrics.atRisk.toLocaleString(), 'Level 1 or declining', <AlertTriangle />, 'orange')}
            </section>

            <section className="lod-dashboard-grid lod-dashboard-grid--three">
                <article className="dashboard-panel lod-chart-card">
                    <div className="dashboard-panel__header">
                        <h4 className="dashboard-panel__title">LOD Level Distribution</h4>
                    </div>
                    {filteredRows.length > 0 ? (
                        <div className="lod-donut-layout">
                            <div className="lod-donut-chart-shell">
                                <ResponsiveContainer width="100%" height={240}>
                                    <PieChart>
                                    <Pie data={levelDistribution.filter(item => item.count > 0)} dataKey="count" nameKey="name" innerRadius={62} outerRadius={94} paddingAngle={2}>
                                        {levelDistribution.filter(item => item.count > 0).map(item => (
                                            <Cell key={item.key} fill={item.color} />
                                        ))}
                                    </Pie>
                                    <Tooltip formatter={(value: number, name: string) => [`${value} IPOs`, name]} />
                                    </PieChart>
                                </ResponsiveContainer>
                                <div className="lod-donut-center">
                                    <strong>{filteredRows.length.toLocaleString()}</strong>
                                    <span>Total IPOs</span>
                                </div>
                            </div>
                            <div className="lod-chart-legend">
                                {levelDistribution.map(item => (
                                    <div key={item.key} className="lod-legend-row">
                                        <span style={{ background: item.color }}></span>
                                        <p>{item.name}</p>
                                        <strong>{item.count} ({item.percent.toFixed(1)}%)</strong>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <p className="dashboard-empty dashboard-empty--center">No Data</p>
                    )}
                </article>

                <article className="dashboard-panel lod-chart-card lod-chart-card--wide">
                    <div className="dashboard-panel__header">
                        <h4 className="dashboard-panel__title">LOD Progression Over Time</h4>
                    </div>
                    {progressionByYear.length > 0 ? (
                        <div className="lod-progression-stack">
                            <ResponsiveContainer width="100%" height={130}>
                                <LineChart data={progressionByYear} margin={{ top: 14, right: 18, bottom: 4, left: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                                    <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                                    <YAxis domain={[1, 5]} tick={{ fontSize: 11 }} width={28} />
                                    <Tooltip formatter={(value: number) => [formatScore(value), 'Average LOD Score']} />
                                    <Line type="monotone" dataKey="average" name="Average LOD Score" stroke="#0f766e" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                                </LineChart>
                            </ResponsiveContainer>
                            <ResponsiveContainer width="100%" height={220}>
                                <BarChart data={progressionByYear} margin={{ top: 10, right: 18, bottom: 4, left: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                                    <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={32} />
                                    <Tooltip />
                                    {[1, 2, 3, 4, 5].map(level => (
                                        <Bar key={level} stackId="levels" dataKey={`level${level}`} name={LEVEL_LABELS[level]} fill={LEVEL_COLORS[level]} />
                                    ))}
                                </BarChart>
                            </ResponsiveContainer>
                            <div className="lod-chart-legend lod-chart-legend--inline">
                                {levelDistribution.filter(item=>typeof item.level==='number').map(item => (
                                    <div key={item.key} className="lod-legend-row">
                                        <span style={{ background: item.color }}></span>
                                        <p>{item.name}</p>
                                    </div>
                                ))}
                                <div className="lod-legend-row">
                                    <span className="lod-line-marker"></span>
                                    <p>Average LOD Score</p>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <p className="dashboard-empty dashboard-empty--center">No Data</p>
                    )}
                </article>

                <article className="dashboard-panel lod-chart-card">
                    <div className="dashboard-panel__header">
                        <h4 className="dashboard-panel__title">LOD Component Average Scores</h4>
                    </div>
                    {componentAverages.some(component => component.percent !== null) ? (
                        <div className="lod-component-score-layout">
                            <div className="lod-radar-chart-shell" role="img" aria-label={`Component attainment: ${componentAverages.filter(component=>component.percent!==null).map(component=>`${component.component} ${component.percent!.toFixed(2)}%`).join(', ')}`}>
                                <ResponsiveContainer width="100%" height={390}>
                                    <RadarChart
                                        data={componentAverages.filter(component=>component.percent!==null).map(component => ({
                                            component: component.component,
                                            fullName: component.component,
                                            score: component.percent,
                                            label: `${component.percent!.toFixed(2)}% (${component.minWeight===component.maxWeight?formatComponentScore(component.score,component.minWeight):`Average Earned ${formatScore(component.score)}; Maximum Weights ${component.minWeight}-${component.maxWeight}`})`,
                                        }))}
                                        margin={radarChartMargin}
                                        outerRadius={isCompactChartViewport ? '58%' : '64%'}
                                    >
                                        <PolarGrid />
                                        <PolarAngleAxis dataKey="component" tick={renderComponentRadarTick} />
                                        <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
                                        <Radar name="Component Attainment (%)" dataKey="score" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.22} />
                                        <Tooltip formatter={(_value: number, _name: string, props: any) => [props.payload.label, props.payload.fullName]} />
                                    </RadarChart>
                                </ResponsiveContainer>
                            </div>
                        </div>
                    ) : (
                        <p className="dashboard-empty dashboard-empty--center">No Data</p>
                    )}
                </article>
            </section>

            <section className="lod-dashboard-grid lod-dashboard-grid--two">
                <article className="dashboard-panel lod-chart-card">
                    <div className="dashboard-panel__header">
                        <h4 className="dashboard-panel__title">LOD Component Gap Analysis</h4>
                    </div>
                    {detailedGapAnalysis.some(section => section.averageScore !== null) ? (
                        <div className="lod-gap-analysis">
                            {detailedGapAnalysis.map((section, index) => (
                                <button
                                    key={section.id}
                                    type="button"
                                    className="lod-gap-section"
                                    onClick={() => setSelectedGapSection(section)}
                                >
                                    <span className="lod-gap-section__summary">
                                        {renderSectionIcon(section.title, index)}
                                        <span className="lod-gap-section__name">
                                            <strong>{section.title}</strong>
                                        </span>
                                    </span>
                                    <span className="lod-gap-section__metrics">
                                        <span className="lod-gap-section__metric">
                                            <small>Average</small>
                                            <strong>{formatComponentScore(section.averageScore, section.weight)}</strong>
                                        </span>
                                        <span className="lod-gap-section__metric">
                                            <small>Gap</small>
                                            <strong>{formatPercentagePoints(section.gap)}</strong>
                                        </span>
                                    </span>
                                </button>
                            ))}
                        </div>
                    ) : (
                        <p className="dashboard-empty dashboard-empty--center">No answered LOD question data. Manual override assessments can still appear in the dashboard, but detailed component gaps need saved answers.</p>
                    )}
                </article>

                <article className="dashboard-panel lod-chart-card">
                    <div className="dashboard-panel__header">
                        <h4 className="dashboard-panel__title">Development Gap Analysis</h4>
                    </div>
                    <div className="lod-insight-list">
                        {insights.map((insight, index) => (
                            <div key={`${insight.text}-${index}`} className={getInsightToneClass(insight.tone)}>
                                <span></span>
                                <p>{insight.text}</p>
                            </div>
                        ))}
                    </div>
                </article>
            </section>

            <LodMonitoringSummary registry={summaryRegistry} assessments={model.visibleAssessments} availableYears={model.availableYears} ownOu={visibilityScope==='Own OU'} ownRegion={ownRegion} regionToOu={regionToOu} region={regionFilter} province={provinceFilter} disabled={loading||!!fetchError}/>

            <section className="data-table-card lod-monitoring-card" aria-labelledby="lod-monitoring-table-title">
                <div className="data-table-toolbar">
                    <div className="data-toolbar-row">
                        <div className="data-toolbar-group">
                            <h4 id="lod-monitoring-table-title" className="dashboard-panel__title">IPO Level of Development Monitoring Table</h4>
                        </div>
                        <div className="data-toolbar-group data-toolbar-group--actions">
                            <div className="data-table-search-wrap">
                                <Search aria-hidden="true" />
                                <input
                                    type="search"
                                    className="data-table-search"
                                    placeholder="Search IPO..."
                                    value={searchTerm}
                                    onChange={event => setSearchTerm(event.target.value)}
                                />
                            </div>
                            <button type="button" className="btn btn-secondary" onClick={handleExport}>
                                <Download size={16} />
                                Export
                            </button>
                        </div>
                    </div>
                </div>

                <div className="data-table-scroll custom-scrollbar lod-monitoring-table-scroll">
                    <table className="data-table lod-monitoring-table">
                        <thead>
                            <tr>
                                <th>IPO Name</th>
                                <th>Region</th>
                                <th>Province</th>
                                <th className="data-table__numeric">Year</th>
                                <th className="data-table__numeric">Current LOD</th>
                                <th className="data-table__numeric">Previous LOD</th>
                                <th className="data-table__numeric">Change</th>
                                {model.sections.map(section => (
                                    <th key={section.id} className="data-table__numeric" title={section.title}>{section.title}</th>
                                ))}
                                <th>Status</th>
                                <th>Trend</th>
                            </tr>
                        </thead>
                        <tbody>
                            {paginatedRows.length > 0 ? paginatedRows.map(row => (
                                <tr key={row.ipo.id} className={onSelectLodIpo ? 'lod-monitoring-row--clickable' : undefined} onClick={() => handleOpenLodDetails(row)}>
                                    <td>
                                        {onSelectLodIpo ? (
                                            <button type="button" className="table-link lod-ipo-link" onClick={(event) => { event.stopPropagation(); handleOpenLodDetails(row); }}>
                                                {row.ipo.name}
                                            </button>
                                        ) : (
                                            <strong>{row.ipo.name}</strong>
                                        )}
                                    </td>
                                    <td>{row.region}</td>
                                    <td>{row.province}</td>
                                    <td className="data-table__numeric">{row.currentAssessment?.year || 'No Data'}</td>
                                    <td className={`data-table__numeric lod-table-state--${row.effectiveState.kind}`}>{row.effectiveState.label}</td>
                                    <td className="data-table__numeric">{getLodEffectiveState(row.previousAssessment).label}</td>
                                    <td className={`data-table__numeric ${row.change !== null && row.change < 0 ? 'lod-negative' : row.change !== null && row.change > 0 ? 'lod-positive' : ''}`}>
                                        {row.change === null ? 'No Data' : `${row.change > 0 ? '+' : ''}${formatScore(row.change)}`}
                                    </td>
                                    {model.sections.map(section => (
                                        <td key={section.id} className="data-table__numeric">{formatComponentScore(row.componentScores[section.id]?.weighted, row.componentScores[section.id]?.weight)}</td>
                                    ))}
                                    <td>
                                        <span className={`lod-status-text ${STATUS_TEXT_CLASS[row.status]}`}>{row.status}</span>
                                    </td>
                                    <td>
                                        {row.history.length > 0 ? (
                                            <svg className="lod-sparkline" viewBox="0 0 70 28" role="img" aria-label={`${row.ipo.name} LOD trend`}>
                                                <polyline points={buildSparklinePoints(row.history)} fill="none" stroke={row.status === 'Declined' ? '#dc2626' : '#16a34a'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                                            </svg>
                                        ) : (
                                            <span className="detail-empty">No Data</span>
                                        )}
                                    </td>
                                </tr>
                            )) : (
                                <tr>
                                    <td colSpan={10 + model.sections.length}>
                                        <p className="dashboard-empty dashboard-empty--center">No Data</p>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                <div className="data-table-pagination">
                    <div className="data-table-pagination__page-size">
                        <span className="data-table-pagination__entries-label">Show</span>
                        <select value={itemsPerPage} onChange={event => setItemsPerPage(Number(event.target.value))}>
                            {[10, 25, 50].map(size => <option key={size} value={size}>{size}</option>)}
                        </select>
                        <span className="data-table-pagination__entries-label">per page</span>
                    </div>
                    <div className="data-table-pagination__status">
                        <span className="data-table-pagination__range">
                            Showing {searchedRows.length === 0 ? 0 : ((currentPage - 1) * itemsPerPage) + 1} to {Math.min(currentPage * itemsPerPage, searchedRows.length)} of {searchedRows.length} IPOs
                        </span>
                        <span className="data-table-pagination__compact-range">
                            {searchedRows.length === 0 ? '0 IPOs' : `${((currentPage - 1) * itemsPerPage) + 1}-${Math.min(currentPage * itemsPerPage, searchedRows.length)} of ${searchedRows.length}`}
                        </span>
                    </div>
                    <div className="data-table-pagination__controls">
                        <button type="button" disabled={currentPage <= 1} onClick={() => setCurrentPage(page => Math.max(1, page - 1))}>Previous</button>
                        <span>{currentPage} / {pageCount}</span>
                        <button type="button" disabled={currentPage >= pageCount} onClick={() => setCurrentPage(page => Math.min(pageCount, page + 1))}>Next</button>
                    </div>
                </div>
            </section>

            {selectedGapSection && (
                <div className="dashboard-modal-backdrop" onClick={() => setSelectedGapSection(null)} role="presentation">
                    <div
                        className="dashboard-modal dashboard-modal--wide lod-gap-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="lod-gap-modal-title"
                        onClick={event => event.stopPropagation()}
                    >
                        <div className="dashboard-modal__header">
                            <div>
                                <h3 id="lod-gap-modal-title">{selectedGapSection.title}</h3>
                                <p className="dashboard-modal__metric-subtext">
                                    Average {formatComponentScore(selectedGapSection.averageScore, selectedGapSection.weight)} &middot; Gap {formatPercentagePoints(selectedGapSection.gap)}
                                </p>
                            </div>
                            <button type="button" className="dashboard-modal__close" onClick={() => setSelectedGapSection(null)} aria-label="Close LOD component questions">
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                        <div className="dashboard-modal__body custom-scrollbar">
                            {selectedGapSection.questions.some(question => question.averageScore !== null) ? (
                                <div className="data-table-scroll custom-scrollbar">
                                    <table className="data-table lod-gap-question-table">
                                        <thead>
                                            <tr>
                                                <th>Question</th>
                                                <th className="data-table__numeric">Average</th>
                                                <th className="data-table__numeric">Weight</th>
                                                <th className="data-table__numeric">Gap</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {selectedGapSection.questions.map(question => (
                                                <tr key={question.id} className={question.isBelowHalfWeight ? 'lod-gap-question-row--warning' : undefined}>
                                                    <td>{question.question}</td>
                                                    <td className="data-table__numeric">{formatScore(question.averageScore)}</td>
                                                    <td className="data-table__numeric">{formatScore(question.maxScore)}</td>
                                                    <td className="data-table__numeric">{formatScore(question.gap)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <p className="dashboard-empty dashboard-empty--center">No answered question records for this section. Manual override assessments are excluded from question-level averages.</p>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default function IPOLevelDashboard(props:IPOLevelDashboardProps){
    const {currentUser,getVisibilityScope}=useAuth();
    return <IPOLevelDashboardView key={JSON.stringify([currentUser?.id,currentUser?.operatingUnit,getVisibilityScope('Level of Development')])} {...props}/>;
}

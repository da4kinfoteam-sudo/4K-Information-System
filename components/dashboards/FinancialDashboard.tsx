// Author: 4K
import React, { useEffect, useMemo, useState } from 'react';
import {
    ArrowLeftRight, ArrowRight, Banknote, Ban, ChevronDown, ChevronLeft, ChevronRight,
    CirclePercent, ClipboardCheck, Download, Gauge, PiggyBank, Scale, Wallet,
} from 'lucide-react';
import {
    Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart,
    ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
    IPO, OfficeRequirement, OtherActivity, OtherProgramExpense,
    StaffingRequirement, Subproject, Training,
} from '../../constants';
import { useAuth } from '../../contexts/AuthContext';
import {
    buildFinancialGeographicHierarchy, FinancialGeographicLevel,
    flattenFinancialHierarchy,
} from '../../lib/financialBreakdownHierarchy';
import { buildFinancialDashboardModel, COMPONENT_COLORS } from '../../lib/financialDashboardModel';
import type { DashboardScopeLabels } from '../../lib/dashboardScope';
import type { DashboardReportSettings } from '../../lib/consolidatedReportTypes';

interface FinancialDashboardProps {
    data: {
        subprojects: Subproject[];
        trainings: Training[];
        otherActivities: OtherActivity[];
        ipos: IPO[];
        officeReqs: OfficeRequirement[];
        staffingReqs: StaffingRequirement[];
        otherProgramExpenses: OtherProgramExpense[];
    };
    selectedYearProp?: string;
    scopeLabels?: DashboardScopeLabels;
    selectedOuProp?: string;
    selectedTierProp?: string;
    selectedFundTypeProp?: string;
    onDownloadReport?: (settings?: DashboardReportSettings) => void;
}

type BreakdownView = 'component' | 'operatingUnit' | FinancialGeographicLevel;
type Bucket = { label: string; allocation: number; obligation: number; disbursement: number };

const PAGE_SIZE = 8;
const money = (amount: number) => new Intl.NumberFormat('en-PH', {
    style: 'currency', currency: 'PHP', minimumFractionDigits: 0, maximumFractionDigits: 0,
}).format(Math.ceil(amount));

const compactMoney = (amount: number) => {
    const absolute = Math.abs(amount);
    if (absolute >= 1e9) return `₱${(amount / 1e9).toFixed(1)}B`;
    if (absolute >= 1e6) return `₱${(amount / 1e6).toFixed(1)}M`;
    if (absolute >= 1e3) return `₱${(amount / 1e3).toFixed(0)}K`;
    return `₱${Math.ceil(amount).toLocaleString('en-PH')}`;
};

const rate = (value: number, base: number) => base !== 0 ? (value / base) * 100 : 0;
const percent = (value: number) => `${value.toFixed(1)}%`;

const SectionHeader = ({ title, action }: { title: string; action?: React.ReactNode }) => (
    <div className="fd-section-header"><h3>{title}</h3>{action}</div>
);

const Kpi = ({ label, value, meta, icon, tone }: {
    label: string; value: string; meta: string; icon: React.ReactNode; tone: string;
}) => (
    <article className={`fd-kpi fd-kpi--${tone}`}>
        <div className="fd-kpi__top"><span className="fd-kpi__icon">{icon}</span><span>{label}</span></div>
        <strong title={value}>{value}</strong><small>{meta}</small>
    </article>
);

const Pager = ({ page, pages, setPage }: { page: number; pages: number; setPage: (page: number) => void }) => (
    <div className="fd-pager">
        <span>Page {page} of {pages}</span>
        <div>
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft /></button>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight /></button>
        </div>
    </div>
);

const ChartTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return <div className="fd-tooltip">
        <strong>{label || payload[0]?.name}</strong>
        {payload.map((entry: any) => <div key={entry.dataKey || entry.name}>
            <i style={{ background: entry.color || entry.payload?.fill }} />{entry.name}: {money(Number(entry.value) || 0)}
        </div>)}
    </div>;
};

const Donut = ({ title, total, data }: {
    title: string; total: number; data: Array<{ label: string; value: number; color: string }>;
}) => {
    const visible = data.filter(item => item.value > 0);
    return <article className="fd-donut-card">
        <h4>{title}</h4>
        {visible.length === 0 ? <div className="fd-empty">No tagged amounts</div> : <div className="fd-donut-layout">
            <div className="fd-donut-chart">
                <ResponsiveContainer width="100%" height={180}>
                    <PieChart><Pie data={visible} dataKey="value" nameKey="label" innerRadius={51} outerRadius={74} paddingAngle={2} stroke="none">
                        {visible.map(item => <Cell key={item.label} fill={item.color} />)}
                    </Pie><Tooltip content={<ChartTooltip />} /></PieChart>
                </ResponsiveContainer>
                <div><strong>{compactMoney(total)}</strong><span>Total</span></div>
            </div>
            <div className="fd-donut-legend">{visible.map(item => <div key={item.label}>
                <i style={{ background: item.color }} /><span>{item.label}</span><strong>{compactMoney(item.value)}</strong>
            </div>)}</div>
        </div>}
    </article>;
};

const FinancialDashboard: React.FC<FinancialDashboardProps> = ({
    data, selectedYearProp, selectedOuProp, selectedTierProp, selectedFundTypeProp, onDownloadReport,
}) => {
    const { currentUser } = useAuth();
    const canViewMatrix = currentUser?.role === 'Super Admin'
        || currentUser?.role === 'Administrator'
        || currentUser?.role === 'Management';
    const selectedYear = selectedYearProp || new Date().getFullYear().toString();
    const selectedOu = selectedOuProp || (canViewMatrix ? 'All' : (currentUser?.operatingUnit || 'All'));
    const selectedTier = selectedTierProp || 'Tier 1';
    const selectedFundType = selectedFundTypeProp || 'Current';
    const [view, setView] = useState<BreakdownView>('component');
    const [breakdownPage, setBreakdownPage] = useState(1);
    const [expandedBreakdownRows, setExpandedBreakdownRows] = useState<Set<string>>(new Set());
    const [adjustmentPage, setAdjustmentPage] = useState(1);

    const {
        items, totals, componentRows, ouRows, monthly, adjustmentRows, savingsChart, realignmentChart,
        obligationRate, disbursementEfficiency, unobligated, undisbursed, totalAdjustments,
    } = useMemo(() => buildFinancialDashboardModel({
        data, selectedYear, selectedOu, selectedTier, selectedFundType,
    }), [data, selectedYear, selectedOu, selectedTier, selectedFundType]);

    const isGeographicView = view !== 'component' && view !== 'operatingUnit';
    const geographicRows = useMemo(() => isGeographicView
        ? buildFinancialGeographicHierarchy(items, data.ipos || [], view)
        : [], [data.ipos, isGeographicView, items, view]);

    const breakdownRows = view === 'component' ? componentRows : view === 'operatingUnit' ? ouRows : geographicRows;
    const breakdownPages = Math.max(1, Math.ceil(breakdownRows.length / PAGE_SIZE));
    const adjustmentPages = Math.max(1, Math.ceil(adjustmentRows.length / PAGE_SIZE));
    const shownBreakdown = breakdownRows.slice((breakdownPage - 1) * PAGE_SIZE, breakdownPage * PAGE_SIZE);
    const shownGeographicRows = useMemo(() => isGeographicView
        ? flattenFinancialHierarchy(shownBreakdown as typeof geographicRows, expandedBreakdownRows)
        : [], [expandedBreakdownRows, geographicRows, isGeographicView, shownBreakdown]);
    const shownAdjustments = adjustmentRows.slice((adjustmentPage - 1) * PAGE_SIZE, adjustmentPage * PAGE_SIZE);

    useEffect(() => setBreakdownPage(1), [view, selectedYear, selectedOu, selectedTier, selectedFundType]);
    useEffect(() => setExpandedBreakdownRows(new Set()), [view, selectedYear, selectedOu, selectedTier, selectedFundType]);
    useEffect(() => setBreakdownPage(page => Math.min(page, breakdownPages)), [breakdownPages]);
    useEffect(() => setAdjustmentPage(page => Math.min(page, adjustmentPages)), [adjustmentPages]);

    const toggleBreakdownRow = (key: string) => {
        setExpandedBreakdownRows(current => {
            const next = new Set(current);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    return <div className="fd-dashboard dashboard-view animate-fadeIn">
        <header className="fd-page-header"><h1>Financial Performance</h1>
            <div className="fd-export-group">
                <button type="button" className="btn btn-primary fd-export" aria-label="Download Report" title="Download Report" disabled={!onDownloadReport} onClick={() => onDownloadReport?.()}>
                    <Download aria-hidden="true" /><span>Download Report</span>
                </button>
            </div>
        </header>

        <section><SectionHeader title="Financial Summary" /><div className="fd-kpi-grid">
            <Kpi label="Target Allocation" value={money(totals.allocation)} meta="After tagged exclusions" icon={<Wallet />} tone="allocation" />
            <Kpi label="Actual Obligated" value={money(totals.obligation)} meta={`${percent(obligationRate)} of Allocation`} icon={<ClipboardCheck />} tone="obligation" />
            <Kpi label="Actual Disbursed" value={money(totals.disbursement)} meta={`${percent(disbursementEfficiency)} of Obligations`} icon={<Banknote />} tone="disbursement" />
            <Kpi label="Obligation Rate" value={percent(obligationRate)} meta="Obligated / Allocation" icon={<Gauge />} tone="rate" />
            <Kpi label="Disbursement Efficiency" value={percent(disbursementEfficiency)} meta="Disbursed / Obligated" icon={<CirclePercent />} tone="efficiency" />
            <Kpi label={unobligated < 0 ? 'Over-obligated' : 'Unobligated Balance'} value={money(Math.abs(unobligated))} meta="Allocation − Obligation" icon={<Scale />} tone={unobligated < 0 ? 'warning' : 'balance'} />
        </div></section>

        <section className="fd-panel"><SectionHeader title="Budget Utilization" /><div className="fd-pipeline">
            <div className="fd-stage"><span>Active Allocation</span><strong>{money(totals.allocation)}</strong><small>100%</small></div>
            <div className="fd-arrow"><span>{percent(obligationRate)}</span><ArrowRight /></div>
            <div className="fd-stage fd-stage--blue"><span>Obligated</span><strong>{money(totals.obligation)}</strong><small>{percent(obligationRate)} of allocation</small></div>
            <div className="fd-arrow"><span>{percent(disbursementEfficiency)}</span><ArrowRight /></div>
            <div className="fd-stage fd-stage--green"><span>Disbursed</span><strong>{money(totals.disbursement)}</strong><small>{percent(disbursementEfficiency)} of obligations</small></div>
        </div><div className="fd-gaps">
            <div><span>Unobligated</span><strong className={unobligated < 0 ? 'fd-negative' : ''}>{money(unobligated)}</strong></div>
            <div><span>Undisbursed Obligations</span><strong className={undisbursed < 0 ? 'fd-negative' : ''}>{money(undisbursed)}</strong></div>
        </div></section>

        <section className="fd-panel"><SectionHeader title="Financial Performance by Component" /><div className="fd-table-scroll">
            <table className="fd-table fd-component-table"><thead><tr><th>Component</th><th>Performance</th><th>Allocation</th><th>Obligated</th><th>Disbursed</th><th>Obligation Rate</th><th>Disbursement Efficiency</th></tr></thead>
                <tbody>{componentRows.map(row => { const max = Math.max(row.allocation, row.obligation, row.disbursement, 1); return <tr key={row.label}>
                    <td><span className="fd-component"><i style={{ background: COMPONENT_COLORS[row.label] }} /><strong>{row.label}</strong></span></td>
                    <td><span className="fd-inline-bars"><i style={{ width: `${Math.max(row.allocation, 0) / max * 100}%` }} /><i style={{ width: `${Math.max(row.obligation, 0) / max * 100}%` }} /><i style={{ width: `${Math.max(row.disbursement, 0) / max * 100}%` }} /></span></td>
                    <td>{money(row.allocation)}</td><td>{money(row.obligation)}</td><td>{money(row.disbursement)}</td>
                    <td className="fd-rate">{percent(rate(row.obligation, row.allocation))}</td><td className="fd-rate">{percent(rate(row.disbursement, row.obligation))}</td>
                </tr>; })}</tbody>
                <tfoot><tr><td colSpan={2}>Total</td><td>{money(totals.allocation)}</td><td>{money(totals.obligation)}</td><td>{money(totals.disbursement)}</td><td>{percent(obligationRate)}</td><td>{percent(disbursementEfficiency)}</td></tr></tfoot>
            </table></div></section>

        <section><SectionHeader title="Budget Adjustments" /><div className="fd-adjustment-kpis">
            <article><PiggyBank /><span><small>Tagged Savings</small><strong>{money(totals.savings)}</strong></span></article>
            <article><ArrowLeftRight /><span><small>Realigned Amount</small><strong>{money(totals.realignment)}</strong></span></article>
            <article><Ban /><span><small>Cancelled Amount</small><strong>{money(totals.cancelled)}</strong></span></article>
            <article><Scale /><span><small>Total Adjustments</small><strong>{money(totalAdjustments)}</strong></span></article>
        </div><div className="fd-donut-grid"><Donut title="Savings by Component" total={totals.savings} data={savingsChart} /><Donut title="Realignment by Component" total={totals.realignment} data={realignmentChart} /></div></section>

        <section className="fd-panel fd-chart-panel"><SectionHeader title="Monthly Financial Trend" action={<span className="fd-muted">Amounts in PHP</span>} />
            <div className="fd-chart-legend"><span><i className="bar-blue" />Obligation</span><span><i className="bar-green" />Disbursement</span><span><i className="line-blue" />Cumulative Obligation</span><span><i className="line-green" />Cumulative Disbursement</span></div>
            <div className="fd-monthly-chart"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={monthly} margin={{ top: 18, right: 18, bottom: 0, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--fd-grid)" /><XAxis dataKey="month" tickLine={false} axisLine={false} /><YAxis tickFormatter={compactMoney} tickLine={false} axisLine={false} width={66} />
                <Tooltip content={<ChartTooltip />} /><Bar dataKey="obligation" name="Obligation" fill="#60a5fa" radius={[3, 3, 0, 0]} maxBarSize={18} /><Bar dataKey="disbursement" name="Disbursement" fill="#22c55e" radius={[3, 3, 0, 0]} maxBarSize={18} />
                <Line type="monotone" dataKey="cumulativeObligation" name="Cumulative Obligation" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 2.5 }} /><Line type="monotone" dataKey="cumulativeDisbursement" name="Cumulative Disbursement" stroke="#15803d" strokeWidth={2.5} dot={{ r: 2.5 }} />
            </ComposedChart></ResponsiveContainer></div>
        </section>

        <section className="fd-panel fd-fixed-table"><SectionHeader title="Financial Breakdown" action={<div className="fd-segmented fd-segmented--breakdown" aria-label="Financial breakdown view">
            <button type="button" className={view === 'component' ? 'active' : ''} onClick={() => setView('component')}>Component</button>
            {canViewMatrix && <button type="button" className={view === 'operatingUnit' ? 'active' : ''} onClick={() => setView('operatingUnit')}>Operating Unit</button>}
            <button type="button" className={view === 'province' ? 'active' : ''} onClick={() => setView('province')}>Province</button>
            <button type="button" className={view === 'municipality' ? 'active' : ''} onClick={() => setView('municipality')}>Municipality</button>
            <button type="button" className={view === 'ancestralDomain' ? 'active' : ''} onClick={() => setView('ancestralDomain')}>Ancestral Domain</button>
            <button type="button" className={view === 'ipo' ? 'active' : ''} onClick={() => setView('ipo')}>IPO</button>
        </div>} /><div className="fd-table-scroll fd-table-scroll--fixed"><table className={`fd-table fd-breakdown-table${isGeographicView ? ' fd-breakdown-table--geographic' : ''}`}><thead><tr>
            {isGeographicView
                ? <><th>OU</th><th>{view === 'ancestralDomain' ? 'Ancestral Domain' : view === 'ipo' ? 'IPO' : view[0].toUpperCase() + view.slice(1)}</th></>
                : <th>{view === 'component' ? 'Component' : 'Operating Unit'}</th>}
            <th>Allocation</th><th>Obligated</th><th>Disbursed</th><th>Obligation Rate</th><th>Disbursement Efficiency</th></tr></thead>
            <tbody>{isGeographicView
                ? (shownGeographicRows.length ? shownGeographicRows.map(({ node, depth }) => {
                    const isExpanded = expandedBreakdownRows.has(node.key);
                    const hasChildren = node.children.length > 0;
                    return <tr key={node.key} className={depth > 0 ? 'fd-hierarchy-row fd-hierarchy-row--child' : 'fd-hierarchy-row'}>
                        <td><strong>{node.operatingUnit}</strong></td>
                        <td>
                            <span className="fd-hierarchy-label" style={{ '--fd-hierarchy-depth': depth } as React.CSSProperties}>
                                {hasChildren ? <button type="button" className="fd-hierarchy-toggle" onClick={() => toggleBreakdownRow(node.key)} aria-expanded={isExpanded} aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.label}`}>
                                    {isExpanded ? <ChevronDown /> : <ChevronRight />}
                                </button> : <span className="fd-hierarchy-toggle-spacer" />}
                                <span><strong>{node.label}</strong>{depth > 0 && <small>{node.level === 'ancestralDomain' ? 'Ancestral Domain' : node.level === 'ipo' ? 'IPO' : node.level[0].toUpperCase() + node.level.slice(1)}</small>}</span>
                            </span>
                        </td>
                        <td>{money(node.allocation)}</td><td>{money(node.obligation)}</td><td>{money(node.disbursement)}</td>
                        <td className="fd-rate">{percent(rate(node.obligation, node.allocation))}</td><td className="fd-rate">{percent(rate(node.disbursement, node.obligation))}</td>
                    </tr>;
                }) : <tr><td colSpan={7}><div className="fd-empty">No financial records for this view</div></td></tr>)
                : (shownBreakdown.length ? (shownBreakdown as Bucket[]).map(row => <tr key={row.label}><td><strong>{row.label}</strong></td><td>{money(row.allocation)}</td><td>{money(row.obligation)}</td><td>{money(row.disbursement)}</td><td className="fd-rate">{percent(rate(row.obligation, row.allocation))}</td><td className="fd-rate">{percent(rate(row.disbursement, row.obligation))}</td></tr>) : <tr><td colSpan={6}><div className="fd-empty">No financial records for this view</div></td></tr>)}</tbody>
        </table></div><Pager page={breakdownPage} pages={breakdownPages} setPage={setBreakdownPage} /></section>

        <section className="fd-panel fd-fixed-table"><SectionHeader title="Budget Adjustment Register" action={<span className="fd-muted">{adjustmentRows.length} items</span>} /><div className="fd-table-scroll fd-table-scroll--fixed"><table className="fd-table fd-adjustment-table"><thead><tr><th>Type</th><th>Component</th><th>Financial Item</th><th>Amount</th><th>Reason</th></tr></thead>
            <tbody>{shownAdjustments.length ? shownAdjustments.map(row => <tr key={row.id}><td><span className={`fd-tag fd-tag--${row.type.toLowerCase()}`}>{row.type}</span></td><td>{row.component}</td><td><strong>{row.source}</strong></td><td>{money(row.amount)}</td><td title={row.reason}>{row.reason}</td></tr>) : <tr><td colSpan={5}><div className="fd-empty">No tagged budget adjustments</div></td></tr>}</tbody>
        </table></div><Pager page={adjustmentPage} pages={adjustmentPages} setPage={setAdjustmentPage} /></section>
    </div>;
};

export default FinancialDashboard;

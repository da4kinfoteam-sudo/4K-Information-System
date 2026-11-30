// Author: 4K
import React, { useMemo } from 'react';
import {
    BarChart3,
    Download,
    Leaf,
    LineChart,
    PackageSearch,
    Sprout,
    Store,
    TrendingUp,
    UsersRound,
    WalletCards,
} from 'lucide-react';
import { IPO, MarketingPartner, Subproject } from '../../constants';
import { buildFarmProductivityModel, type CommoditySummary } from '../../lib/farmProductivityModel';
import type { DashboardScopeLabels } from '../../lib/dashboardScope';
import type { DashboardReportSettings } from '../../lib/consolidatedReportTypes';
import { formatMarketQuantityTotals } from '../../lib/marketSalesAggregation';
import { XLSX } from '../reports/ReportUtils';

interface Props {
    subprojects: Subproject[];
    ipos: IPO[];
    marketingPartners: MarketingPartner[];
    selectedYear: string;
    selectedYears?: string[];
    scopeLabels?: DashboardScopeLabels;
    selectedOu: string;
    selectedTier: string;
    selectedFundType: string;
    onSelectSubproject?: (project: Subproject) => void;
    onSelectIpo?: (ipo: IPO) => void;
    onSelectMarketingPartner?: (partner: MarketingPartner) => void;
    onDownloadReport?: (settings?: DashboardReportSettings) => void;
}

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const numberFormatter = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1 });
const integerFormatter = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 });
const currencyFormatter = new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0,
});
const compactCurrencyFormatter = new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    notation: 'compact',
    maximumFractionDigits: 1,
});

const formatCurrency = (value: number) => currencyFormatter.format(Math.round(value || 0));
const formatCompactCurrency = (value: number) => compactCurrencyFormatter.format(value || 0);
const formatNumber = (value: number) => numberFormatter.format(value || 0);
const formatInteger = (value: number) => integerFormatter.format(value || 0);
const percent = (actual: number, target: number) => target > 0 ? (actual / target) * 100 : 0;
const ratio = (numerator: number, denominator: number) => denominator > 0 ? numerator / denominator : 0;
const kgToMt = (value: number) => value / 1000;
const getStatusTone = (value: number, good = 80, warning = 50) => {
    if (value >= good) return 'good';
    if (value >= warning) return 'warning';
    return 'danger';
};

const SimpleDonut = ({ value, label, tone = 'green' }: { value: number; label: string; tone?: 'green' | 'blue' }) => {
    const safeValue = Math.max(0, Math.min(100, value));
    const color = tone === 'blue' ? '#2563eb' : '#16a34a';
    return (
        <div className="farm-impact-donut" style={{ background: `conic-gradient(${color} ${safeValue}%, #e2e8f0 0)` }}>
            <div>
                <strong>{formatNumber(value)}%</strong>
                <span>{label}</span>
            </div>
        </div>
    );
};

const MetricCard = ({
    label,
    value,
    detail,
    icon,
    tone = 'green',
}: {
    label: string;
    value: string;
    detail: string;
    icon: React.ReactNode;
    tone?: string;
}) => (
    <article className={`farm-impact-kpi farm-impact-kpi--${tone}`}>
        <div className="farm-impact-kpi__icon">{icon}</div>
        <div className="farm-impact-kpi__body">
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{detail}</small>
        </div>
    </article>
);

const ProgressBar = ({ value, tone = 'green' }: { value: number; tone?: 'green' | 'blue' | 'orange' }) => (
    <div className={`farm-impact-progress farm-impact-progress--${tone}`}>
        <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
);

const ScatterChart = ({ items }: { items: CommoditySummary[] }) => {
    const chartItems = items
        .filter(item => item.investment > 0 || item.subprojectIncome + item.marketingIncome > 0)
        .sort((a, b) => (b.subprojectIncome + b.marketingIncome) - (a.subprojectIncome + a.marketingIncome))
        .slice(0, 12);
    const maxInvestment = Math.max(1, ...chartItems.map(item => item.investment));
    const maxIncome = Math.max(1, ...chartItems.map(item => item.subprojectIncome + item.marketingIncome));

    return (
        <div className="farm-impact-scatter">
            <svg viewBox="0 0 420 240" role="img" aria-label="Income versus investment by commodity">
                <line x1="44" y1="205" x2="390" y2="205" />
                <line x1="44" y1="24" x2="44" y2="205" />
                <line className="farm-impact-scatter__median" x1="44" y1="115" x2="390" y2="115" />
                <line className="farm-impact-scatter__median" x1="217" y1="24" x2="217" y2="205" />
                {chartItems.map((item, index) => {
                    const x = 44 + (item.investment / maxInvestment) * 330;
                    const y = 205 - ((item.subprojectIncome + item.marketingIncome) / maxIncome) * 170;
                    const radius = Math.max(7, Math.min(18, 7 + (item.area / Math.max(1, ...chartItems.map(i => i.area))) * 11));
                    return (
                        <g key={item.key}>
                            <circle cx={x} cy={y} r={radius} className={`farm-impact-scatter__point farm-impact-scatter__point--${index % 4}`} />
                            <title>{`${item.name}: ${formatCurrency(item.investment)} investment, ${formatCurrency(item.subprojectIncome + item.marketingIncome)} income`}</title>
                            <text x={x + radius + 4} y={y + 4}>{item.name}</text>
                        </g>
                    );
                })}
            </svg>
            {chartItems.length === 0 && <p className="dashboard-empty dashboard-empty--center">No commodity income or investment data found.</p>}
        </div>
    );
};

const TrendChart = ({
    title,
    incomeValues,
    rateValues,
}: {
    title: string;
    incomeValues: number[];
    rateValues: number[];
}) => {
    const maxIncome = Math.max(1, ...incomeValues);
    const points = rateValues.map((value, index) => {
        const x = 35 + index * 36;
        const y = 145 - Math.max(0, Math.min(120, value)) * 1.08;
        return `${x},${y}`;
    }).join(' ');

    return (
        <div className="farm-impact-trend">
            <h4 className="report-card__title">{title}</h4>
            <svg viewBox="0 0 440 185" role="img" aria-label={title}>
                <line x1="30" y1="150" x2="420" y2="150" />
                <line x1="30" y1="25" x2="30" y2="150" />
                {incomeValues.map((value, index) => {
                    const height = (value / maxIncome) * 90;
                    const x = 25 + index * 36;
                    return <rect key={monthNames[index]} x={x} y={150 - height} width="18" height={height} rx="3" />;
                })}
                <polyline points={points} />
                {rateValues.map((value, index) => (
                    <circle key={monthNames[index]} cx={35 + index * 36} cy={145 - Math.max(0, Math.min(120, value)) * 1.08} r="3.5" />
                ))}
                {monthNames.map((month, index) => (
                    <text key={month} x={35 + index * 36} y="174">{month}</text>
                ))}
            </svg>
            <div className="physical-dashboard-legend">
                <span><i className="farm-impact-legend__income" /> Income</span>
                <span><i className="farm-impact-legend__yield" /> Yield achievement</span>
            </div>
        </div>
    );
};

const YieldUseMix = ({
    marketedYieldKg,
    foodSecurityYieldKg,
    unspecifiedYieldKg,
    actualYieldKg,
}: {
    marketedYieldKg: number;
    foodSecurityYieldKg: number;
    unspecifiedYieldKg: number;
    actualYieldKg: number;
}) => {
    const segments = [
        { label: 'Marketed Yield', value: marketedYieldKg, percent: percent(marketedYieldKg, actualYieldKg), className: 'farm-impact-yield-mix__segment--marketed' },
        { label: 'Food Security Yield', value: foodSecurityYieldKg, percent: percent(foodSecurityYieldKg, actualYieldKg), className: 'farm-impact-yield-mix__segment--food' },
        { label: 'Unspecified Use', value: unspecifiedYieldKg, percent: percent(unspecifiedYieldKg, actualYieldKg), className: 'farm-impact-yield-mix__segment--other' },
    ];

    return (
        <div className="farm-impact-yield-mix">
            <div className="farm-impact-yield-mix__bar" aria-label="Actual yield utilization mix">
                {segments.map(segment => (
                    <span
                        key={segment.label}
                        className={segment.className}
                        style={{ width: `${Math.max(0, Math.min(100, segment.percent))}%` }}
                        title={`${segment.label}: ${formatNumber(kgToMt(segment.value))} MT (${formatNumber(segment.percent)}%)`}
                    />
                ))}
            </div>
            <div className="farm-impact-yield-mix__legend">
                {segments.map(segment => (
                    <div key={segment.label}>
                        <i className={segment.className} />
                        <span>{segment.label}</span>
                        <strong>{formatNumber(kgToMt(segment.value))} MT</strong>
                        <small>{formatNumber(segment.percent)}%</small>
                    </div>
                ))}
            </div>
        </div>
    );
};

const FarmProductivityDashboard: React.FC<Props> = ({
    subprojects,
    ipos,
    marketingPartners,
    selectedYear,
    selectedYears,
    scopeLabels,
    selectedOu,
    selectedTier,
    selectedFundType,
    onSelectSubproject,
    onSelectIpo,
    onSelectMarketingPartner,
    onDownloadReport,
}) => {
    const analytics = useMemo(() => buildFarmProductivityModel({
        subprojects, ipos, marketingPartners, selectedYear, selectedYears, selectedOu, selectedTier, selectedFundType,
    }), [ipos, marketingPartners, selectedFundType, selectedOu, selectedTier, selectedYear, JSON.stringify(selectedYears), subprojects]);

    const hasAnyData = analytics.commodityRows.length > 0 || analytics.marketingRows.length > 0;
    const maxMarketSales = Math.max(1, ...analytics.topMarkets.map(item => item.sales));
    const maxCommodityIncome = Math.max(1, ...analytics.commoditySummaries.map(item => item.subprojectIncome + item.marketingIncome));

    const insights = [
        analytics.commoditySummaries[0]
            ? `${analytics.commoditySummaries[0].name} generated the highest total income at ${formatCurrency(analytics.commoditySummaries[0].subprojectIncome + analytics.commoditySummaries[0].marketingIncome)}.`
            : 'No commodity income has been encoded yet.',
        analytics.stats.incomePerPeso > 0
            ? `The current income per peso invested is ${formatNumber(analytics.stats.incomePerPeso)}x.`
            : 'No subproject budget reference is available for income-per-peso comparison.',
        analytics.stats.actualYieldKg > 0
            ? `${formatNumber(analytics.stats.commercializationRate)}% of actual crop yield was marked for sales and ${formatNumber(analytics.stats.foodSecurityContributionRate)}% was retained for food security or sustenance.`
            : 'No actual crop yield utilization split has been encoded yet.',
        analytics.stats.cropCommodityCount > 0
            ? `${analytics.stats.commoditiesMeetingTarget} of ${analytics.stats.cropCommodityCount} crop commodities met or exceeded target yield.`
            : 'No crop yield target data is available for the selected filters.',
        analytics.stats.marketingIncome > 0
            ? `Marketing sales contributed ${formatNumber(percent(analytics.stats.marketingIncome, analytics.stats.totalIncome))}% of total generated income.`
            : 'No agreed or contract-signed marketing sales are available for this filter.',
    ];

    const handleDownloadExcel = () => {
        if (!XLSX) {
            alert('XLSX library is not available.');
            return;
        }
        if (!hasAnyData) {
            alert('No farm productivity data to download.');
            return;
        }

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{
            'Budget for Subprojects': analytics.stats.totalInvestment,
            'Subproject Income': analytics.stats.subprojectIncome,
            'Marketing Sales': analytics.stats.marketingIncome,
            'Total Income': analytics.stats.totalIncome,
            'Income per Peso Invested': analytics.stats.incomePerPeso,
            'Net Income Gain': analytics.stats.netIncomeGain,
            'Total Hectares': analytics.stats.totalHectares,
            'Livestock Heads': analytics.stats.livestockHeads,
            'Target Yield MT': kgToMt(analytics.stats.targetYieldKg),
            'Actual Yield MT': kgToMt(analytics.stats.actualYieldKg),
            'Marketed Yield MT': kgToMt(analytics.stats.marketedYieldKg),
            'Food Security Yield MT': kgToMt(analytics.stats.foodSecurityYieldKg),
            'Unspecified Yield MT': kgToMt(analytics.stats.unspecifiedYieldKg),
            'Yield Achievement %': analytics.stats.yieldRate,
            'Commercialization Rate %': analytics.stats.commercializationRate,
            'Food Security Contribution %': analytics.stats.foodSecurityContributionRate,
        }]), 'Summary');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analytics.commoditySummaries.map(item => ({
            Commodity: item.name,
            Type: item.type,
            Unit: item.unit,
            Hectares: item.unit === 'crop' ? item.area : 0,
            Heads: item.unit === 'livestock' ? item.area : 0,
            'Target Yield MT': kgToMt(item.targetYieldKg),
            'Actual Yield MT': kgToMt(item.actualYieldKg),
            'Marketed Yield MT': kgToMt(item.marketedYieldKg),
            'Food Security Yield MT': kgToMt(item.foodSecurityYieldKg),
            'Unspecified Yield MT': kgToMt(item.unspecifiedYieldKg),
            'Yield Achievement %': percent(item.actualYieldKg, item.targetYieldKg),
            'Subproject Budget': item.investment,
            'Subproject Income': item.subprojectIncome,
            'Marketing Income': item.marketingIncome,
            'Total Income': item.subprojectIncome + item.marketingIncome,
            IPOs: item.ipos.size,
            Subprojects: item.subprojects.size,
        }))), 'Commodity Impact');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analytics.subprojectImpactRows.map(row => ({
            Subproject: row.name,
            Commodity: row.commodity,
            IPO: row.ipo,
            Province: row.province,
            'Subproject Budget': row.investment,
            Income: row.income,
            'Income per Peso': row.roi,
            'Yield Achievement %': row.yieldRate,
        }))), 'Subproject Impact');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analytics.marketingRows.map(row => ({
            Market: row.marketName,
            IPO: row.ipoName,
            Commodity: row.commodityName,
            'Commodity Status': row.isCommodityAssigned ? 'Assigned' : 'Unassigned / legacy fallback',
            'Quantity': row.quantity,
            'Unit': row.unitOfMeasure,
            Sales: row.salesValue,
            'Agreement Date': row.agreementDate || '',
        }))), 'Marketing Sales');
        XLSX.writeFile(wb, `Farm_Productivity_Income_${(scopeLabels?.years || selectedYear).replace(/[^a-z0-9-]+/gi, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    return (
        <div className="farm-productivity-dashboard dashboard-view animate-fadeIn">
            <section className="dashboard-section farm-impact-hero" aria-labelledby="farm-impact-title">
                <div>
                    <div id="farm-impact-title" className="dashboard-section__title">Farm Productivity, Income & Investment Impact Dashboard</div>
                </div>
                <div className="report-card__actions">
                    <button type="button" onClick={() => onDownloadReport?.()} className="btn btn-primary btn-responsive" aria-label="Download Report" title="Download Report" disabled={!onDownloadReport}>
                        <Download className="btn-symbol" aria-hidden="true" />
                        <span className="btn-text">Download Report</span>
                    </button>
                    <button type="button" onClick={handleDownloadExcel} className="btn btn-primary btn-responsive">
                        <Download className="btn-symbol" aria-hidden="true" />
                        <span className="btn-text">Download XLSX</span>
                    </button>
                </div>
            </section>

            {!hasAnyData && (
                <section className="report-card farm-impact-empty">
                    <Leaf aria-hidden="true" />
                    <h3>No productivity or income data found.</h3>
                    <p>Add subproject commodity actual yield/income or agreed marketing linkages for the active filters to populate this dashboard.</p>
                </section>
            )}

            <section className="farm-impact-section" aria-labelledby="farm-income-summary">
                <div className="farm-impact-section__header">
                    <h3 id="farm-income-summary">Income & Investment Summary</h3>
                    <span>Subproject budget, generated income, and income-to-budget comparison</span>
                </div>
                <div className="farm-impact-kpi-grid" aria-label="Income and investment summary">
                <MetricCard label="Budget for Subprojects" value={formatCompactCurrency(analytics.stats.totalInvestment)} detail={formatCurrency(analytics.stats.totalInvestment)} icon={<WalletCards aria-hidden="true" />} tone="blue" />
                <MetricCard label="Subproject Income" value={formatCompactCurrency(analytics.stats.subprojectIncome)} detail="From subproject actuals" icon={<Sprout aria-hidden="true" />} tone="green" />
                <MetricCard label="Marketing Sales" value={formatCompactCurrency(analytics.stats.marketingIncome)} detail={`${formatInteger(analytics.marketingRows.length)} committed linkage${analytics.marketingRows.length === 1 ? '' : 's'}`} icon={<Store aria-hidden="true" />} tone="violet" />
                <MetricCard label="Total Income" value={formatCompactCurrency(analytics.stats.totalIncome)} detail="Subproject + marketing" icon={<TrendingUp aria-hidden="true" />} tone="green" />
                <MetricCard label="Income per Peso" value={`${formatNumber(analytics.stats.incomePerPeso)}x`} detail="IPO income vs subproject budget" icon={<LineChart aria-hidden="true" />} tone="orange" />
                <MetricCard label="Net Income Gain" value={formatCompactCurrency(analytics.stats.netIncomeGain)} detail="Income less subproject budget" icon={<BarChart3 aria-hidden="true" />} tone={analytics.stats.netIncomeGain >= 0 ? 'green' : 'red'} />
                <MetricCard label="High Impact Subprojects" value={formatInteger(analytics.stats.highImpactCount)} detail="Income exceeds budget" icon={<PackageSearch aria-hidden="true" />} tone="blue" />
                </div>
            </section>

            <section className="farm-impact-section" aria-labelledby="farm-productivity-overview">
                <div className="farm-impact-section__header">
                    <h3 id="farm-productivity-overview">Productivity Overview</h3>
                    <span>Area coverage, target yield, actual yield, and commodity target achievement</span>
                </div>
                <div className="farm-impact-kpi-grid farm-impact-kpi-grid--productivity" aria-label="Productivity overview">
                <MetricCard label="Total Hectares" value={`${formatNumber(analytics.stats.totalHectares)} ha`} detail={analytics.stats.livestockHeads > 0 ? `${formatNumber(analytics.stats.livestockHeads)} livestock heads tracked separately` : 'Crop commodity area'} icon={<Leaf aria-hidden="true" />} tone="green" />
                <MetricCard label="Target Yield" value={`${formatNumber(kgToMt(analytics.stats.targetYieldKg))} MT`} detail="Crop commodities only" icon={<Sprout aria-hidden="true" />} tone="blue" />
                <MetricCard label="Actual Yield" value={`${formatNumber(kgToMt(analytics.stats.actualYieldKg))} MT`} detail="Crop commodities only" icon={<Sprout aria-hidden="true" />} tone="green" />
                <MetricCard label="Marketed Yield" value={`${formatNumber(kgToMt(analytics.stats.marketedYieldKg))} MT`} detail={`${formatNumber(analytics.stats.commercializationRate)}% of actual yield`} icon={<Store aria-hidden="true" />} tone="blue" />
                <MetricCard label="Food Security Yield" value={`${formatNumber(kgToMt(analytics.stats.foodSecurityYieldKg))} MT`} detail={`${formatNumber(analytics.stats.foodSecurityContributionRate)}% retained for IPO use`} icon={<UsersRound aria-hidden="true" />} tone="orange" />
                <MetricCard label="Yield Achievement" value={`${formatNumber(analytics.stats.yieldRate)}%`} detail="Actual vs target yield" icon={<TrendingUp aria-hidden="true" />} tone={getStatusTone(analytics.stats.yieldRate)} />
                <MetricCard label="Market Output Subprojects" value={formatInteger(analytics.stats.marketedSubprojectCount)} detail="With yield marked for sales" icon={<PackageSearch aria-hidden="true" />} tone="violet" />
                <MetricCard label="Food Security Subprojects" value={formatInteger(analytics.stats.foodSecuritySubprojectCount)} detail="With yield retained for sustenance" icon={<Leaf aria-hidden="true" />} tone="green" />
                <MetricCard label="Avg Yield per Hectare" value={`${formatNumber(analytics.stats.averageYieldPerHa)} MT/ha`} detail="Actual yield over hectares" icon={<LineChart aria-hidden="true" />} tone="violet" />
                <MetricCard label="Commodities Meeting Target" value={`${analytics.stats.commoditiesMeetingTarget} of ${analytics.stats.cropCommodityCount}`} detail="Crop commodities" icon={<PackageSearch aria-hidden="true" />} tone="orange" />
                </div>
            </section>

            <section className="farm-impact-analytics-grid">
                <article className="report-card farm-impact-card farm-impact-card--wide">
                    <div className="report-card__header">
                        <h4 className="report-card__title">Income vs Investment Analysis</h4>
                        <span className="dashboard-section__note">By commodity</span>
                    </div>
                    <ScatterChart items={analytics.commoditySummaries} />
                </article>

                <article className="report-card farm-impact-card">
                    <div className="report-card__header">
                        <h4 className="report-card__title">Investment Impact Summary</h4>
                    </div>
                    <div className="farm-impact-summary">
                        <SimpleDonut value={Math.min(100, analytics.stats.incomePerPeso * 50)} label={`${formatNumber(analytics.stats.incomePerPeso)}x income/budget`} />
                        <div className="farm-impact-summary__list">
                            <div><span>Income Generated</span><strong>{formatCurrency(analytics.stats.totalIncome)}</strong></div>
                            <div><span>Budget for Subprojects</span><strong>{formatCurrency(analytics.stats.totalInvestment)}</strong></div>
                            <div><span>Net Income Gain</span><strong>{formatCurrency(analytics.stats.netIncomeGain)}</strong></div>
                            <div><span>High Impact</span><strong>{formatInteger(analytics.stats.highImpactCount)}</strong></div>
                            <div><span>Break-even</span><strong>{formatInteger(analytics.stats.breakEvenCount)}</strong></div>
                            <div><span>Underperforming</span><strong>{formatInteger(analytics.stats.underperformingCount)}</strong></div>
                        </div>
                    </div>
                </article>

                <article className="report-card farm-impact-card">
                    <div className="report-card__header">
                        <h4 className="report-card__title">Income Sources Breakdown</h4>
                    </div>
                    <div className="farm-impact-summary">
                        <SimpleDonut value={percent(analytics.stats.subprojectIncome, analytics.stats.totalIncome)} label="Subproject Share" tone="blue" />
                        <div className="farm-impact-source-list">
                            <div>
                                <span className="farm-impact-source-list__marker farm-impact-source-list__marker--green" />
                                <span>Subproject Income</span>
                                <strong>{formatCurrency(analytics.stats.subprojectIncome)}</strong>
                            </div>
                            <div>
                                <span className="farm-impact-source-list__marker farm-impact-source-list__marker--blue" />
                                <span>Marketing Sales</span>
                                <strong>{formatCurrency(analytics.stats.marketingIncome)}</strong>
                            </div>
                        </div>
                    </div>
                </article>
            </section>

            <section className="report-card farm-impact-card">
                <div className="report-card__header">
                    <h4 className="report-card__title">Yield Utilization Impact</h4>
                    <span className="dashboard-section__note">Sales, food security, and unspecified use</span>
                </div>
                <YieldUseMix
                    marketedYieldKg={analytics.stats.marketedYieldKg}
                    foodSecurityYieldKg={analytics.stats.foodSecurityYieldKg}
                    unspecifiedYieldKg={analytics.stats.unspecifiedYieldKg}
                    actualYieldKg={analytics.stats.actualYieldKg}
                />
            </section>

            <section className="farm-impact-analytics-grid farm-impact-analytics-grid--two">
                <article className="report-card farm-impact-card">
                    <div className="report-card__header">
                        <h4 className="report-card__title">OU / Province Performance</h4>
                    </div>
                    <div className="data-table-scroll custom-scrollbar">
                        <table className="data-table farm-impact-table">
                            <thead>
                                <tr>
                                    <th>OU / Province</th>
                                    <th className="data-table__numeric">Investment</th>
                                    <th className="data-table__numeric">Income</th>
                                    <th className="data-table__numeric">Income/Peso</th>
                                    <th className="data-table__numeric">Yield</th>
                                    <th className="data-table__numeric">IPOs</th>
                                </tr>
                            </thead>
                            <tbody>
                                {analytics.performanceRows.slice(0, 12).map(row => (
                                    <tr key={row.key}>
                                        <td><strong>{row.operatingUnit}</strong><span>{row.province}</span></td>
                                        <td className="data-table__numeric">{formatCurrency(row.investment)}</td>
                                        <td className="data-table__numeric">{formatCurrency(row.income)}</td>
                                        <td className="data-table__numeric">{formatNumber(ratio(row.income, row.investment))}x</td>
                                        <td className="data-table__numeric">{formatNumber(percent(row.actualYieldKg, row.targetYieldKg))}%</td>
                                        <td className="data-table__numeric">{row.ipos.size}</td>
                                    </tr>
                                ))}
                                {analytics.performanceRows.length === 0 && (
                                    <tr><td colSpan={6}><p className="dashboard-empty dashboard-empty--center">No regional performance data available.</p></td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </article>

                <article className="report-card farm-impact-card">
                    <div className="report-card__header">
                        <h4 className="report-card__title">Marketing Performance Overview</h4>
                    </div>
                    <div className="farm-impact-market-metrics">
                        <div><span>Total Sales</span><strong>{formatCurrency(analytics.stats.marketingIncome)}</strong></div>
                        <div><span>Volume Sold</span><strong>{formatMarketQuantityTotals(analytics.stats.totalMarketingQuantityByUnit)}</strong></div>
                        <div><span>Average Sale</span><strong>{formatCurrency(analytics.stats.averageSaleValue)}</strong></div>
                        <div><span>Active Markets</span><strong>{formatInteger(analytics.stats.activeMarkets)}</strong></div>
                    </div>
                    <div className="commodity-bar-list farm-impact-market-list">
                        {analytics.topMarkets.map(item => (
                            <button
                                type="button"
                                key={item.partner.id}
                                className="commodity-bar-row farm-impact-market-row"
                                onClick={() => onSelectMarketingPartner?.(item.partner)}
                                disabled={!onSelectMarketingPartner}
                            >
                                <span className="commodity-bar-row__label">{item.partner.companyName}</span>
                                <div className="commodity-bar-row__track"><span style={{ width: `${(item.sales / maxMarketSales) * 100}%` }} /></div>
                                <span className="commodity-bar-row__value">{formatCurrency(item.sales)}</span>
                            </button>
                        ))}
                        {analytics.topMarkets.length === 0 && <p className="dashboard-empty dashboard-empty--center">No agreed or contract-signed marketing sales.</p>}
                    </div>
                </article>
            </section>

            <section className="report-card farm-impact-card">
                <div className="report-card__header">
                    <h4 className="report-card__title">Commodity Impact Summary</h4>
                </div>
                <div className="data-table-scroll custom-scrollbar">
                    <table className="data-table farm-impact-table farm-impact-table--wide">
                        <thead>
                            <tr>
                                <th>Commodity</th>
                                <th>Type</th>
                                <th className="data-table__numeric">Hectares / Heads</th>
                                <th className="data-table__numeric">Target MT</th>
                                <th className="data-table__numeric">Actual MT</th>
                                <th className="data-table__numeric">Marketed MT</th>
                                <th className="data-table__numeric">Food Security MT</th>
                                <th className="data-table__numeric">Yield Rate</th>
                                <th className="data-table__numeric">Investment</th>
                                <th className="data-table__numeric">Subproject Income</th>
                                <th className="data-table__numeric">Marketing Income</th>
                                <th className="data-table__numeric">Total Income</th>
                            </tr>
                        </thead>
                        <tbody>
                            {analytics.commoditySummaries.map(item => {
                                const totalIncome = item.subprojectIncome + item.marketingIncome;
                                return (
                                    <tr key={item.key}>
                                        <td><strong>{item.name}</strong><span>{item.subprojects.size} subproject link{item.subprojects.size === 1 ? '' : 's'}</span></td>
                                        <td><span className="status-badge status-badge--compact status-badge--cyan">{item.type}</span></td>
                                        <td className="data-table__numeric">{formatNumber(item.area)} {item.unit === 'livestock' ? 'heads' : 'ha'}</td>
                                        <td className="data-table__numeric">{item.unit === 'crop' ? formatNumber(kgToMt(item.targetYieldKg)) : '-'}</td>
                                        <td className="data-table__numeric">{item.unit === 'crop' ? formatNumber(kgToMt(item.actualYieldKg)) : '-'}</td>
                                        <td className="data-table__numeric">{item.unit === 'crop' ? formatNumber(kgToMt(item.marketedYieldKg)) : '-'}</td>
                                        <td className="data-table__numeric">{item.unit === 'crop' ? formatNumber(kgToMt(item.foodSecurityYieldKg)) : '-'}</td>
                                        <td className="data-table__numeric">
                                            {item.unit === 'crop' ? (
                                                <div className="farm-impact-rate-cell">
                                                    <span>{formatNumber(percent(item.actualYieldKg, item.targetYieldKg))}%</span>
                                                    <ProgressBar value={percent(item.actualYieldKg, item.targetYieldKg)} />
                                                </div>
                                            ) : '-'}
                                        </td>
                                        <td className="data-table__numeric">{formatCurrency(item.investment)}</td>
                                        <td className="data-table__numeric">{formatCurrency(item.subprojectIncome)}</td>
                                        <td className="data-table__numeric">{formatCurrency(item.marketingIncome)}</td>
                                        <td className="data-table__numeric"><strong>{formatCurrency(totalIncome)}</strong></td>
                                    </tr>
                                );
                            })}
                            {analytics.commoditySummaries.length === 0 && (
                                <tr><td colSpan={12}><p className="dashboard-empty dashboard-empty--center">No commodity impact records found.</p></td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </section>

            <section className="farm-impact-analytics-grid farm-impact-analytics-grid--two">
                <article className="report-card farm-impact-card">
                    <div className="report-card__header">
                        <h4 className="report-card__title">Investment Impact by Subproject</h4>
                    </div>
                    <div className="data-table-scroll custom-scrollbar">
                        <table className="data-table farm-impact-table farm-impact-table--wide">
                            <thead>
                                <tr>
                                    <th>Subproject</th>
                                    <th>Commodity</th>
                                    <th>IPO</th>
                                    <th className="data-table__numeric">Investment</th>
                                    <th className="data-table__numeric">Income</th>
                                    <th className="data-table__numeric">Income/Peso</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {analytics.subprojectImpactRows.slice(0, 12).map(row => (
                                    <tr key={row.key}>
                                        <td>
                                            <button
                                                type="button"
                                                className="commodity-subproject-link"
                                                onClick={() => onSelectSubproject?.(row.subproject)}
                                                disabled={!onSelectSubproject}
                                            >
                                                {row.name}
                                            </button>
                                        </td>
                                        <td>{row.commodity}</td>
                                        <td>{row.ipo}</td>
                                        <td className="data-table__numeric">{formatCurrency(row.investment)}</td>
                                        <td className="data-table__numeric">{formatCurrency(row.income)}</td>
                                        <td className="data-table__numeric">{formatNumber(row.roi)}x</td>
                                        <td><span className={`physical-dashboard-status physical-dashboard-status--${row.roi >= 1 ? 'good' : row.roi >= 0.5 ? 'warning' : 'danger'}`}>{row.roi >= 1 ? 'High Impact' : row.roi >= 0.5 ? 'Developing' : 'Low Income'}</span></td>
                                    </tr>
                                ))}
                                {analytics.subprojectImpactRows.length === 0 && (
                                    <tr><td colSpan={7}><p className="dashboard-empty dashboard-empty--center">No subproject impact records found.</p></td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </article>

                <article className="report-card farm-impact-card">
                    <div className="report-card__header">
                        <h4 className="report-card__title">Productivity & Income Insights</h4>
                    </div>
                    <div className="physical-dashboard-alert-list">
                        {insights.map((item, index) => (
                            <div key={item} className={`physical-dashboard-alert physical-dashboard-alert--${index === 0 ? 'good' : index === 2 ? 'warning' : 'good'}`}>
                                <TrendingUp aria-hidden="true" />
                                <strong>{item}</strong>
                            </div>
                        ))}
                    </div>
                </article>
            </section>

            <section className="farm-impact-analytics-grid farm-impact-analytics-grid--two">
                <article className="report-card farm-impact-card">
                    <TrendChart title="Income Over Time" incomeValues={analytics.monthlyIncome} rateValues={analytics.monthlyYieldRate} />
                </article>
                <article className="report-card farm-impact-card">
                    <div className="report-card__header">
                        <h4 className="report-card__title">Top Commodities by Income</h4>
                    </div>
                    <div className="commodity-bar-list">
                        {analytics.commoditySummaries.slice(0, 10).map(item => {
                            const income = item.subprojectIncome + item.marketingIncome;
                            return (
                                <div key={item.key} className="commodity-bar-row">
                                    <span className="commodity-bar-row__label" title={item.name}>{item.name}</span>
                                    <div className="commodity-bar-row__track"><span style={{ width: `${(income / maxCommodityIncome) * 100}%` }} /></div>
                                    <span className="commodity-bar-row__value">{formatCurrency(income)}</span>
                                </div>
                            );
                        })}
                        {analytics.commoditySummaries.length === 0 && <p className="dashboard-empty dashboard-empty--center">No commodity income found.</p>}
                    </div>
                </article>
            </section>
        </div>
    );
};

export default FarmProductivityDashboard;

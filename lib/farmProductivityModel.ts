import { ouToRegionMap, type IPO, type MarketingPartner, type Subproject, type MarketLinkageUnit } from '../constants';
import { collectFinancialLineItems, type FinancialAggregationFilters } from './financialAggregation';
import { isTransferAccomplishmentActive } from './budgetItemTransferRules';
import { isParentExcludedFromTargets } from './budgetLineAdjustments';
import { calculateMarketLinkageSales, createEmptyMarketQuantityTotals } from './marketSalesAggregation';
import { parseLocation } from '../components/LocationPicker';

export interface FarmProductivityModelInput {
    subprojects: Subproject[];
    ipos: IPO[];
    marketingPartners: MarketingPartner[];
    selectedYear: string;
    selectedYears?: string[];
    selectedOu: string;
    selectedTier: string;
    selectedFundType: string;
}

export type CommodityUnit = 'crop' | 'livestock';

export interface CommodityRow {
    key: string;
    commodityName: string;
    commodityType: string;
    unit: CommodityUnit;
    area: number;
    targetYieldKg: number;
    actualYieldKg: number;
    marketedYieldKg: number;
    foodSecurityYieldKg: number;
    unspecifiedYieldKg: number;
    marketingPercentage: number;
    foodSecurityPercentage: number;
    subprojectIncome: number;
    investment: number;
    subproject: Subproject;
    subprojectName: string;
    ipoName: string;
    operatingUnit: string;
    province: string;
    completionDate?: string;
    estimatedDate?: string;
}

export interface MarketingSaleRow {
    key: string;
    commodityName: string;
    commodityType: string;
    isCommodityAssigned: boolean;
    ipoName: string;
    marketName: string;
    operatingUnit: string;
    quantity: number;
    unitOfMeasure: MarketLinkageUnit;
    salesValue: number;
    agreementDate?: string;
    partner: MarketingPartner;
    ipo?: IPO;
}

export interface CommoditySummary {
    key: string;
    name: string;
    type: string;
    unit: CommodityUnit;
    area: number;
    targetYieldKg: number;
    actualYieldKg: number;
    marketedYieldKg: number;
    foodSecurityYieldKg: number;
    unspecifiedYieldKg: number;
    investment: number;
    subprojectIncome: number;
    marketingIncome: number;
    subprojects: Set<string>;
    ipos: Set<string>;
}

export interface SubprojectImpactRow {
    key: string;
    subproject: Subproject;
    name: string;
    commodity: string;
    ipo: string;
    province: string;
    investment: number;
    income: number;
    roi: number;
    yieldRate: number;
}

const toNumber = (value: unknown) => {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeText = (value: unknown) => String(value || '').trim();
const normalizeKey = (value: unknown) => normalizeText(value).toLowerCase();
const percent = (actual: number, target: number) => target > 0 ? (actual / target) * 100 : 0;
const ratio = (numerator: number, denominator: number) => denominator > 0 ? numerator / denominator : 0;
const kgToMt = (value: number) => value / 1000;
const clampPercent = (value: unknown) => Math.max(0, Math.min(100, toNumber(value)));

const getDateYear = (dateString?: string) => {
    if (!dateString) return '';
    const date = new Date(dateString.includes('T') ? dateString : `${dateString}T00:00:00`);
    return Number.isNaN(date.getTime()) ? '' : date.getFullYear().toString();
};

const getMonthIndex = (dateString?: string) => {
    if (!dateString) return -1;
    const date = new Date(dateString.includes('T') ? dateString : `${dateString}T00:00:00`);
    return Number.isNaN(date.getTime()) ? -1 : date.getMonth();
};

const matchesYear = (dateString: string | undefined, selectedYear: string, selectedYears?: string[]) => (
    selectedYears ? selectedYears.includes(getDateYear(dateString)) : selectedYear === 'All' || getDateYear(dateString) === selectedYear
);

const getCommodityKey = (type: string, name: string) => `${normalizeKey(type || 'Unspecified')}::${normalizeKey(name || 'Unspecified')}`;

const getIpoKey = (ipoName: string) => normalizeKey(ipoName);

const getSubprojectIpoName = (subproject: Subproject) => normalizeText(subproject.indigenousPeopleOrganization) || 'Unspecified IPO';

const getMatchingIpo = (subproject: Subproject, ipoByName: Map<string, IPO>, ipoById: Map<string, IPO>) => {
    const byId = subproject.ipo_id ? ipoById.get(String(subproject.ipo_id)) : undefined;
    return byId || ipoByName.get(getIpoKey(getSubprojectIpoName(subproject)));
};

const getFallbackTargetYield = (commodity: { name: string; area: number }, ipo?: IPO) => {
    if (!ipo) return 0;
    const ipoCommodity = (ipo.commodities || []).find(item => normalizeKey(item.particular) === normalizeKey(commodity.name));
    if (!ipoCommodity?.yield) return 0;
    return toNumber(commodity.area) * toNumber(ipoCommodity.yield);
};

export const buildFarmProductivityModel = ({ subprojects, ipos, marketingPartners, selectedYear, selectedYears, selectedOu, selectedTier, selectedFundType }: FarmProductivityModelInput) => {
    const ipoByName = new Map<string, IPO>();
    const ipoById = new Map<string, IPO>();
    (ipos || []).forEach(ipo => {
        ipoByName.set(getIpoKey(ipo.name), ipo);
        ipoById.set(String(ipo.id), ipo);
    });

    const filters: FinancialAggregationFilters = {
        year: selectedYear,
        operatingUnit: selectedOu,
        tier: selectedTier,
        fundType: selectedFundType,
    };

    const investmentBySubproject = new Map<string, number>();
    collectFinancialLineItems({
        subprojects: subprojects || [],
        activities: [],
        officeReqs: [],
        staffingReqs: [],
        otherProgramExpenses: [],
    }, filters).forEach(item => {
        if (item.sourceType !== 'subproject') return;
        const key = String(item.recordId ?? '');
        investmentBySubproject.set(key, (investmentBySubproject.get(key) || 0) + item.alloc);
    });

    const commodityRows: CommodityRow[] = [];
    const subprojectImpacts = new Map<string, SubprojectImpactRow>();
    const monthlyIncome = Array(12).fill(0);
    const monthlyTargetYield = Array(12).fill(0);
    const monthlyActualYield = Array(12).fill(0);

    (subprojects || [])
        .filter(subproject => isTransferAccomplishmentActive(subproject) && subproject.status !== 'Cancelled')
        .forEach(subproject => {
            const commodities = (subproject.subprojectCommodities || [])
                .map((commodity, index) => ({
                    index,
                    typeName: normalizeText(commodity.typeName || 'Unspecified'),
                    name: normalizeText(commodity.name || 'Unspecified'),
                    area: Math.max(0, toNumber(commodity.area)),
                    averageYield: Math.max(0, toNumber(commodity.averageYield)),
                    actualYield: Math.max(0, toNumber(commodity.actualYield)),
                    marketingPercentage: clampPercent((commodity as any).marketingPercentage),
                    foodSecurityPercentage: clampPercent((commodity as any).foodSecurityPercentage),
                    income: Math.max(0, toNumber(commodity.income)),
                }))
                .filter(commodity => commodity.name);

            if (commodities.length === 0) return;

            const subprojectKey = String(subproject.id ?? subproject.uid ?? subproject.name);
            const subprojectInvestment = investmentBySubproject.get(String(subproject.id)) || 0;
            const totalQuantity = commodities.reduce((sum, commodity) => sum + commodity.area, 0);
            const equalShare = commodities.length > 0 ? 1 / commodities.length : 0;
            const ipoName = getSubprojectIpoName(subproject);
            const ipo = getMatchingIpo(subproject, ipoByName, ipoById);
            const province = parseLocation(subproject.location || '').province || 'Unspecified Province';

            let subIncome = 0;
            let subTargetYield = 0;
            let subActualYield = 0;
            let primaryCommodity = commodities[0]?.name || 'Unspecified';

            commodities.forEach(commodity => {
                const unit: CommodityUnit = commodity.typeName.toLowerCase() === 'livestock' ? 'livestock' : 'crop';
                const targetYieldKg = unit === 'crop' && !isParentExcludedFromTargets(subproject)
                    ? (commodity.averageYield || getFallbackTargetYield(commodity, ipo))
                    : 0;
                const actualYieldKg = unit === 'crop' ? commodity.actualYield : 0;
                const marketingShare = actualYieldKg * (commodity.marketingPercentage / 100);
                const remainingAfterMarketing = Math.max(0, actualYieldKg - marketingShare);
                const requestedFoodSecurityYield = actualYieldKg * (commodity.foodSecurityPercentage / 100);
                const foodSecurityYieldKg = Math.min(remainingAfterMarketing, requestedFoodSecurityYield);
                const marketedYieldKg = Math.min(actualYieldKg, marketingShare);
                const unspecifiedYieldKg = Math.max(0, actualYieldKg - marketedYieldKg - foodSecurityYieldKg);
                const share = totalQuantity > 0 ? commodity.area / totalQuantity : equalShare;
                const investment = subprojectInvestment * share;
                const key = `${subprojectKey}-${commodity.index}-${getCommodityKey(commodity.typeName, commodity.name)}`;

                commodityRows.push({
                    key,
                    commodityName: commodity.name,
                    commodityType: commodity.typeName,
                    unit,
                    area: commodity.area,
                    targetYieldKg,
                    actualYieldKg,
                    marketedYieldKg,
                    foodSecurityYieldKg,
                    unspecifiedYieldKg,
                    marketingPercentage: commodity.marketingPercentage,
                    foodSecurityPercentage: commodity.foodSecurityPercentage,
                    subprojectIncome: commodity.income,
                    investment,
                    subproject,
                    subprojectName: subproject.name || 'Untitled subproject',
                    ipoName,
                    operatingUnit: subproject.operatingUnit || 'Unspecified OU',
                    province,
                    completionDate: subproject.actualCompletionDate,
                    estimatedDate: subproject.estimatedCompletionDate,
                });

                subIncome += commodity.income;
                subTargetYield += targetYieldKg;
                subActualYield += actualYieldKg;
            });

            const incomeMonth = getMonthIndex(subproject.actualCompletionDate || subproject.estimatedCompletionDate);
            if (incomeMonth >= 0) monthlyIncome[incomeMonth] += subIncome;
            const targetMonth = getMonthIndex(subproject.estimatedCompletionDate);
            if (targetMonth >= 0) monthlyTargetYield[targetMonth] += subTargetYield;
            const actualMonth = getMonthIndex(subproject.actualCompletionDate);
            if (actualMonth >= 0) monthlyActualYield[actualMonth] += subActualYield;

            subprojectImpacts.set(subprojectKey, {
                key: subprojectKey,
                subproject,
                name: subproject.name || 'Untitled subproject',
                commodity: primaryCommodity,
                ipo: ipoName,
                province,
                investment: subprojectInvestment,
                income: subIncome,
                roi: ratio(subIncome, subprojectInvestment),
                yieldRate: percent(subActualYield, subTargetYield),
            });
        });

    const marketingRows: MarketingSaleRow[] = [];
    const allowedStatuses = new Set(['Agreed', 'Contract Signed']);
    (marketingPartners || []).forEach(partner => {
        (partner.marketingLinkages || []).forEach((link, index) => {
            if (!allowedStatuses.has(link.negotiationStatus)) return;
            if (!matchesYear(link.agreementDate, selectedYear, selectedYears)) return;

            const sales = calculateMarketLinkageSales(link);
            if (sales.salesValue <= 0 && sales.quantity <= 0) return;

            const ipo = ipoByName.get(getIpoKey(link.ipoName));
            const assignedCommodityName = normalizeText(link.commodityName);
            if (assignedCommodityName) {
                marketingRows.push({
                    key: `${partner.id}-${index}-assigned`,
                    commodityName: assignedCommodityName,
                    commodityType: normalizeText(link.commodityType) || 'Unspecified',
                    isCommodityAssigned: true,
                    ipoName: link.ipoName || 'Unspecified IPO',
                    marketName: partner.companyName || 'Unspecified Market',
                    operatingUnit: 'Unspecified OU',
                    quantity: sales.quantity,
                    unitOfMeasure: sales.unitOfMeasure,
                    salesValue: sales.salesValue,
                    agreementDate: link.agreementDate,
                    partner,
                    ipo,
                });

                const month = getMonthIndex(link.agreementDate);
                if (month >= 0) monthlyIncome[month] += sales.salesValue;
                return;
            }

            const partnerNeeds = new Set((partner.commodityNeeds || []).map(need => normalizeKey(need.name)));
            const matchedCommodities = (ipo?.commodities || [])
                .filter(commodity => partnerNeeds.size === 0 || partnerNeeds.has(normalizeKey(commodity.particular)));
            const targets = matchedCommodities.length > 0
                ? matchedCommodities
                : [{ type: 'Unspecified', particular: 'Unspecified Commodity' }];
            const share = targets.length > 0 ? 1 / targets.length : 1;

            targets.forEach((commodity, targetIndex) => {
                marketingRows.push({
                    key: `${partner.id}-${index}-${targetIndex}`,
                    commodityName: normalizeText((commodity as any).particular) || 'Unspecified Commodity',
                    commodityType: normalizeText((commodity as any).type) || 'Unspecified',
                    isCommodityAssigned: false,
                    ipoName: link.ipoName || 'Unspecified IPO',
                    marketName: partner.companyName || 'Unspecified Market',
                    operatingUnit: 'Unspecified OU',
                    quantity: sales.quantity * share,
                    unitOfMeasure: sales.unitOfMeasure,
                    salesValue: sales.salesValue * share,
                    agreementDate: link.agreementDate,
                    partner,
                    ipo,
                });
            });

            const month = getMonthIndex(link.agreementDate);
            if (month >= 0) monthlyIncome[month] += sales.salesValue;
        });
    });

    const regionToOu = new Map<string, string>();
    Object.entries(ouToRegionMap).forEach(([ou, region]) => {
        regionToOu.set(region, ou);
    });
    marketingRows.forEach(row => {
        if (row.ipo?.region) row.operatingUnit = regionToOu.get(row.ipo.region) || row.ipo.region;
        else row.operatingUnit = row.partner.region || 'Unspecified OU';
    });

    const commoditySummaryMap = new Map<string, CommoditySummary>();
    const ensureSummary = (type: string, name: string, unit: CommodityUnit): CommoditySummary => {
        const key = getCommodityKey(type, name);
        if (!commoditySummaryMap.has(key)) {
            commoditySummaryMap.set(key, {
                key,
                name: name || 'Unspecified Commodity',
                type: type || 'Unspecified',
                unit,
                area: 0,
                targetYieldKg: 0,
                actualYieldKg: 0,
                marketedYieldKg: 0,
                foodSecurityYieldKg: 0,
                unspecifiedYieldKg: 0,
                investment: 0,
                subprojectIncome: 0,
                marketingIncome: 0,
                subprojects: new Set(),
                ipos: new Set(),
            });
        }
        return commoditySummaryMap.get(key)!;
    };

    commodityRows.forEach(row => {
        const summary = ensureSummary(row.commodityType, row.commodityName, row.unit);
        summary.area += row.area;
        summary.targetYieldKg += row.targetYieldKg;
        summary.actualYieldKg += row.actualYieldKg;
        summary.marketedYieldKg += row.marketedYieldKg;
        summary.foodSecurityYieldKg += row.foodSecurityYieldKg;
        summary.unspecifiedYieldKg += row.unspecifiedYieldKg;
        summary.investment += row.investment;
        summary.subprojectIncome += row.subprojectIncome;
        summary.subprojects.add(String(row.subproject.id ?? row.subproject.uid ?? row.subprojectName));
        summary.ipos.add(row.ipoName);
    });

    marketingRows.forEach(row => {
        const summary = ensureSummary(row.commodityType, row.commodityName, 'crop');
        summary.marketingIncome += row.salesValue;
        summary.ipos.add(row.ipoName);
    });

    const commoditySummaries = Array.from(commoditySummaryMap.values())
        .sort((a, b) => (b.subprojectIncome + b.marketingIncome) - (a.subprojectIncome + a.marketingIncome) || a.name.localeCompare(b.name));

    const subprojectImpactRows = Array.from(subprojectImpacts.values())
        .sort((a, b) => b.roi - a.roi || b.income - a.income);

    const performanceMap = new Map<string, {
        key: string;
        operatingUnit: string;
        province: string;
        investment: number;
        income: number;
        targetYieldKg: number;
        actualYieldKg: number;
        hectares: number;
        subprojects: Set<string>;
        ipos: Set<string>;
    }>();

    commodityRows.forEach(row => {
        const key = `${row.operatingUnit}::${row.province}`;
        if (!performanceMap.has(key)) {
            performanceMap.set(key, {
                key,
                operatingUnit: row.operatingUnit,
                province: row.province,
                investment: 0,
                income: 0,
                targetYieldKg: 0,
                actualYieldKg: 0,
                hectares: 0,
                subprojects: new Set(),
                ipos: new Set(),
            });
        }
        const item = performanceMap.get(key)!;
        item.investment += row.investment;
        item.income += row.subprojectIncome;
        item.targetYieldKg += row.targetYieldKg;
        item.actualYieldKg += row.actualYieldKg;
        if (row.unit === 'crop') item.hectares += row.area;
        item.subprojects.add(String(row.subproject.id ?? row.subproject.uid ?? row.subprojectName));
        item.ipos.add(row.ipoName);
    });

    marketingRows.forEach(row => {
        const province = parseLocation(row.ipo?.location || '').province || 'Marketing Linkage';
        const key = `${row.operatingUnit}::${province}`;
        if (!performanceMap.has(key)) {
            performanceMap.set(key, {
                key,
                operatingUnit: row.operatingUnit,
                province,
                investment: 0,
                income: 0,
                targetYieldKg: 0,
                actualYieldKg: 0,
                hectares: 0,
                subprojects: new Set(),
                ipos: new Set(),
            });
        }
        const item = performanceMap.get(key)!;
        item.income += row.salesValue;
        item.ipos.add(row.ipoName);
    });

    const performanceRows = Array.from(performanceMap.values())
        .sort((a, b) => b.income - a.income || a.operatingUnit.localeCompare(b.operatingUnit));

    const marketMap = new Map<string, { partner: MarketingPartner; sales: number; volumeByUnit: Record<MarketLinkageUnit, number>; linkages: number }>();
    marketingRows.forEach(row => {
        const key = String(row.partner.id ?? row.marketName);
        if (!marketMap.has(key)) marketMap.set(key, { partner: row.partner, sales: 0, volumeByUnit: createEmptyMarketQuantityTotals(), linkages: 0 });
        const item = marketMap.get(key)!;
        item.sales += row.salesValue;
        item.volumeByUnit[row.unitOfMeasure] += row.quantity;
        item.linkages += 1;
    });
    const topMarkets = Array.from(marketMap.values()).sort((a, b) => b.sales - a.sales).slice(0, 10);

    const totalInvestment = commodityRows.reduce((sum, row) => sum + row.investment, 0);
    const subprojectIncome = commodityRows.reduce((sum, row) => sum + row.subprojectIncome, 0);
    const marketingIncome = marketingRows.reduce((sum, row) => sum + row.salesValue, 0);
    const totalIncome = subprojectIncome + marketingIncome;
    const cropRows = commodityRows.filter(row => row.unit === 'crop');
    const livestockRows = commodityRows.filter(row => row.unit === 'livestock');
    const totalHectares = cropRows.reduce((sum, row) => sum + row.area, 0);
    const livestockHeads = livestockRows.reduce((sum, row) => sum + row.area, 0);
    const targetYieldKg = cropRows.reduce((sum, row) => sum + row.targetYieldKg, 0);
    const actualYieldKg = cropRows.reduce((sum, row) => sum + row.actualYieldKg, 0);
    const marketedYieldKg = cropRows.reduce((sum, row) => sum + row.marketedYieldKg, 0);
    const foodSecurityYieldKg = cropRows.reduce((sum, row) => sum + row.foodSecurityYieldKg, 0);
    const unspecifiedYieldKg = cropRows.reduce((sum, row) => sum + row.unspecifiedYieldKg, 0);
    const yieldRate = percent(actualYieldKg, targetYieldKg);
    const marketedSubprojects = new Set(cropRows.filter(row => row.marketedYieldKg > 0).map(row => String(row.subproject.id ?? row.subproject.uid ?? row.subprojectName)));
    const foodSecuritySubprojects = new Set(cropRows.filter(row => row.foodSecurityYieldKg > 0).map(row => String(row.subproject.id ?? row.subproject.uid ?? row.subprojectName)));
    const commoditiesMeetingTarget = commoditySummaries.filter(item => item.unit === 'crop' && item.targetYieldKg > 0 && item.actualYieldKg >= item.targetYieldKg).length;
    const cropCommodityCount = commoditySummaries.filter(item => item.unit === 'crop').length;
    const highImpactCount = subprojectImpactRows.filter(row => row.income > row.investment && row.investment > 0).length;
    const breakEvenCount = subprojectImpactRows.filter(row => row.investment > 0 && row.income >= row.investment * 0.9 && row.income <= row.investment).length;
    const underperformingCount = subprojectImpactRows.filter(row => row.investment > 0 && row.income < row.investment * 0.9).length;
    const monthlyYieldRate = monthlyActualYield.map((actual, index) => percent(actual, monthlyTargetYield[index]));

    return {
        commodityRows,
        marketingRows,
        commoditySummaries,
        subprojectImpactRows,
        performanceRows,
        topMarkets,
        monthlyIncome,
        monthlyYieldRate,
        stats: {
            totalInvestment,
            subprojectIncome,
            marketingIncome,
            totalIncome,
            totalHectares,
            livestockHeads,
            targetYieldKg,
            actualYieldKg,
            marketedYieldKg,
            foodSecurityYieldKg,
            unspecifiedYieldKg,
            yieldRate,
            commercializationRate: percent(marketedYieldKg, actualYieldKg),
            foodSecurityContributionRate: percent(foodSecurityYieldKg, actualYieldKg),
            averageYieldPerHa: totalHectares > 0 ? kgToMt(actualYieldKg) / totalHectares : 0,
            incomePerPeso: ratio(totalIncome, totalInvestment),
            netIncomeGain: totalIncome - totalInvestment,
            marketedSubprojectCount: marketedSubprojects.size,
            foodSecuritySubprojectCount: foodSecuritySubprojects.size,
            highImpactCount,
            breakEvenCount,
            underperformingCount,
            commoditiesMeetingTarget,
            cropCommodityCount,
            activeMarkets: marketMap.size,
            totalMarketingQuantityByUnit: marketingRows.reduce((totals, row) => ({
                ...totals,
                [row.unitOfMeasure]: totals[row.unitOfMeasure] + row.quantity,
            }), createEmptyMarketQuantityTotals()),
            averageSaleValue: marketingRows.length > 0 ? marketingIncome / marketingRows.length : 0,
        },
    };
};

export type FarmProductivityModel = ReturnType<typeof buildFarmProductivityModel>;

import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import type { ConsolidatedDashboardReport, ReportChart, ReportMetric, ReportSlide, ReportTable } from './consolidatedReportTypes';

const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const W = 13.333333, M = 0.6, BODY_BOTTOM = 6.96;
const C = { green: '0D5035', medium: '207846', gold: 'F2AF00', pale: 'EBF4ED', ink: '20382B', muted: '59665F', border: 'CFDDD3' };
const BODY_FONT = 'Arial', TITLE_FONT = 'Georgia';
type Slide = ReturnType<PptxGenJS['addSlide']>;
type Box = { x: number; y: number; w: number; h: number };
type Assets = { motif: string; logo: string };
type TableFragment = { cells: string[]; height: number; sourceRow: number; continued: boolean };
type ChartSource = { chart: ReportChart; offset: number; alias: boolean; plotLabels: string[] };

// Invalid XML controls cannot be represented in OOXML. Keep Unicode and signed values.
const text = (value: unknown): string => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
const charWidth = (ch: string) => /[\u2E80-\uFFFF]/u.test(ch) ? 1.05 : /[MW@%]/.test(ch) ? 0.98 : /[ilI.,' :;!|]/.test(ch) ? 0.32 : /[A-Z0-9]/.test(ch) ? 0.73 : 0.61;

// Explicit conservative wrapping makes table geometry independent of the host's fonts.
function wrap(value: unknown, inches: number, fontSize: number): string[] {
    const capacity = Math.max(1, inches * 72 / fontSize);
    return text(value).split(/\r\n|\r|\n/).flatMap(paragraph => {
        if (!paragraph) return [''];
        const result: string[] = [];
        let rest = Array.from(paragraph);
        while (rest.length) {
            let width = 0, count = 0, lastSpace = -1;
            while (count < rest.length && (width + charWidth(rest[count]) <= capacity || count === 0)) {
                width += charWidth(rest[count]);
                if (/[\s-]/.test(rest[count])) lastSpace = count;
                count++;
            }
            if (count < rest.length && lastSpace > 0) count = lastSpace + 1;
            result.push(rest.slice(0, count).join(''));
            rest = rest.slice(count);
        }
        return result;
    });
}

function label(slide: Slide, value: unknown, box: Box, options: PptxGenJS.TextPropsOptions = {}) {
    slide.addText(text(value), {
        ...box, fontFace: BODY_FONT, fontSize: 14, color: C.ink, margin: 0,
        breakLine: false, valign: 'middle', ...options,
    });
}

async function assetData(path: string): Promise<string> {
    const base = import.meta.env?.BASE_URL || '/';
    const response = await fetch(`${base}${path}`);
    if (!response.ok) throw new Error(`Report branding could not be loaded (${path}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let start = 0; start < bytes.length; start += 8192) binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
    return `data:image/${path.endsWith('.png') ? 'png' : 'jpeg'};base64,${btoa(binary)}`;
}

function header(pptx: PptxGenJS, source: ReportSlide, assets: Assets, continuation: number) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addImage({ data: assets.motif, x: 0, y: 0, w: W, h: 0.75 });
    slide.addShape(pptx.ShapeType.rect, { x: 0.02, y: 0.01, w: 0.73, h: 0.73, line: { transparency: 100 }, fill: { color: 'FFFFFF' } });
    slide.addImage({ data: assets.logo, x: 0.055, y: 0.045, w: 0.66, h: 0.66 });
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0.75, w: W, h: 0.035, line: { transparency: 100 }, fill: { color: C.gold } });
    const section = text(source.section).toUpperCase();
    const sectionLines = wrap(section, W - 1.1, 25);
    label(slide, sectionLines.join('\n'), { x: 0.85, y: 0.08, w: W - 1.1, h: 0.6 }, {
        fontFace: 'Arial Narrow', fontSize: sectionLines.length > 1 ? 18 : 25, bold: true, color: 'FFFFFF',
    });
    const title = `${source.title}${continuation ? ` (continued ${continuation + 1})` : ''}`;
    const titleLines = wrap(title, W - M * 2, 28);
    const titleHeight = titleLines.length * 0.49;
    if (titleHeight > 1.4) throw new Error(`Report slide title is too long: ${source.key}`);
    label(slide, titleLines.join('\n'), { x: M, y: 0.94, w: W - 2 * M, h: titleHeight }, {
        fontFace: TITLE_FONT, fontSize: 28, bold: true, color: C.green, align: 'center',
    });
    let top = 0.94 + titleHeight + 0.15;
    if (source.subtitle) {
        const lines = wrap(source.subtitle, W - M * 2, 13);
        const height = lines.length * 0.23;
        if (height > 1.2) throw new Error(`Report slide subtitle is too long: ${source.key}`);
        label(slide, lines.join('\n'), { x: M, y: top, w: W - M * 2, h: height }, { fontSize: 13, color: C.muted });
        top += height + 0.2;
    }
    return { slide, top: top + 0.12 };
}

function metricHeight(metric: ReportMetric, width: number, compact: boolean) {
    return Math.max(compact ? 1.2 : 1.5,
        wrap(metric.label, width - 0.38, 13).length * 0.23 +
        wrap(metric.value, width - 0.38, compact ? 24 : 29).length * (compact ? 0.39 : 0.48) +
        (metric.detail ? wrap(metric.detail, width - 0.38, 11).length * 0.2 : 0) + 0.4);
}

function metrics(pptx: PptxGenJS, slide: Slide, values: ReportMetric[], box: Box, columns: number, dark: boolean) {
    const gap = 0.2, width = (box.w - gap * (columns - 1)) / columns;
    let top = box.y;
    for (let start = 0; start < values.length; start += columns) {
        const row = values.slice(start, start + columns);
        const height = Math.max(...row.map(value => metricHeight(value, width, true)));
        row.forEach((value, index) => {
            const x = box.x + index * (width + gap), inner = width - 0.38;
            const fill = dark ? C.green : C.pale;
            slide.addShape(pptx.ShapeType.rect, { x, y: top, w: width, h: height, line: { transparency: 100 }, fill: { color: fill } });
            let y = top + 0.15;
            const lines = wrap(value.label, inner, 13), labelH = lines.length * 0.23;
            label(slide, lines.join('\n'), { x: x + 0.19, y, w: inner, h: labelH }, { fontSize: 13, bold: true, color: dark ? C.gold : C.medium });
            y += labelH + 0.06;
            const valueLines = wrap(value.value, inner, 24), valueH = valueLines.length * 0.39;
            label(slide, valueLines.join('\n'), { x: x + 0.19, y, w: inner, h: valueH }, { fontFace: TITLE_FONT, fontSize: 24, bold: true, color: dark ? 'FFFFFF' : C.green });
            y += valueH + 0.06;
            if (value.detail) label(slide, wrap(value.detail, inner, 11).join('\n'), { x: x + 0.19, y, w: inner, h: height - (y - top) - 0.13 }, { fontSize: 11, color: dark ? 'E4EEE6' : C.muted });
        });
        top += height + gap;
    }
    return top - box.y;
}

function columnPanels(table: ReportTable, width: number): number[][] {
    const count = table.columns.length;
    if (!count) throw new Error('A report table needs at least one column.');
    const max = Math.max(2, Math.min(7, Math.floor(width / 1.1)));
    if (count <= max) return [table.columns.map((_, index) => index)];
    const panels: number[][] = [];
    for (let start = 1; start < count; start += max - 1) panels.push([0, ...Array.from({ length: Math.min(max - 1, count - start) }, (_, index) => start + index)]);
    return panels;
}

function columnWidths(table: ReportTable, panel: number[], width: number) {
    const minima = panel.map((_, index) => index === 0 && panel.length > 2 ? 1.8 : 0.9);
    const weights = panel.map(index => {
        const weight = table.columns[index].width;
        return weight && Number.isFinite(weight) && weight > 0 ? weight : index === 0 ? 2 : 1;
    });
    const free = width - minima.reduce((sum, value) => sum + value, 0);
    const total = weights.reduce((sum, value) => sum + value, 0);
    return weights.map((weight, index) => minima[index] + Math.max(0, free) * weight / total);
}

function tableFragments(table: ReportTable, panel: number[], widths: number[], maxHeight: number) {
    const font = 12, step = 0.23, padding = 0.18;
    const headers = panel.map((index, i) => wrap(table.columns[index].label, widths[i] - 0.18, font));
    const headerHeight = Math.max(0.4, ...headers.map(lines => lines.length * step + padding));
    const maxLines = Math.floor((maxHeight - headerHeight - padding) / step);
    if (maxLines < 1) throw new Error('Report table headers do not fit in the available slide area.');
    const fragments: TableFragment[] = [];
    table.rows.forEach((row, sourceRow) => {
        if (row.length > table.columns.length) throw new Error('Report table row has more cells than its columns.');
        const cells = panel.map((index, i) => wrap(row[index], widths[i] - 0.18, font));
        const lineCount = Math.max(1, ...cells.map(lines => lines.length));
        for (let start = 0; start < lineCount; start += maxLines) {
            const sliced = cells.map(lines => lines.slice(start, start + maxLines));
            fragments.push({ cells: sliced.map(lines => lines.join('\n')), height: Math.max(0.39, Math.max(...sliced.map(lines => lines.length)) * step + padding), sourceRow, continued: start > 0 });
        }
    });
    return { headers: headers.map(lines => lines.join('\n')), headerHeight, fragments };
}

function addTable(slide: Slide, table: ReportTable, panel: number[], widths: number[], headers: string[], headerHeight: number, rows: TableFragment[], box: Box) {
    const cells: PptxGenJS.TableRow[] = [headers.map(value => ({ text: value, options: { bold: true, color: 'FFFFFF', fill: { color: C.green }, align: 'center' } }))];
    rows.forEach(row => {
        const total = /^(total|grand total)\b/i.test(text(table.rows[row.sourceRow]?.[0]).trim());
        cells.push(row.cells.map((value, index) => ({ text: value, options: {
            align: table.columns[panel[index]].align || (panel[index] === 0 ? 'left' : 'center'),
            bold: total || panel[index] === 0, color: total ? 'FFFFFF' : panel[index] === 0 ? C.green : C.ink,
            fill: { color: total ? C.medium : row.sourceRow % 2 === 0 ? C.pale : 'FFFFFF' },
        } })));
    });
    slide.addTable(cells, {
        x: box.x, y: box.y, w: box.w, h: headerHeight + rows.reduce((sum, row) => sum + row.height, 0),
        colW: widths, rowH: [headerHeight, ...rows.map(row => row.height)],
        autoPage: false, fontFace: BODY_FONT, fontSize: 12, margin: [4, 6, 4, 6],
        border: { type: 'solid', pt: 0.5, color: C.border }, valign: 'middle',
    });
}

function chartParts(chart: ReportChart): Array<{ part: ReportChart; offset: number }> {
    if (chart.series.some(series => series.values.length !== chart.categories.length || series.values.some(value => !Number.isFinite(value)))) {
        throw new Error(`Chart "${chart.title}" has missing or non-finite values.`);
    }
    if (chart.type === 'doughnut' && chart.series.some(series => series.values.some(value => value < 0))) {
        throw new Error(`Doughnut chart "${chart.title}" cannot represent negative values. Use a bar chart.`);
    }
    const parts: Array<{ part: ReportChart; offset: number }> = [];
    // Radar axes and doughnut denominators must stay together to preserve meaning.
    const shortLabels = chart.categories.every(category => text(category).length <= 12);
    const categoryLimit = chart.type === 'radar' || chart.type === 'doughnut' ? Math.max(1, chart.categories.length) : chart.type === 'line' || shortLabels ? 16 : 10;
    const seriesLimit = chart.type === 'line' ? 6 : 4;
    const values = chart.series.flatMap(series => series.values);
    const minimum = Math.min(chart.minimum ?? 0, 0, ...values), maximum = Math.max(chart.maximum ?? 0, 0, ...values);
    for (let start = 0; start < Math.max(1, chart.categories.length); start += categoryLimit) {
        for (let seriesStart = 0; seriesStart < Math.max(1, chart.series.length); seriesStart += seriesLimit) {
            const range = chart.categories.length > categoryLimit ? ` - categories ${start + 1}-${Math.min(chart.categories.length, start + categoryLimit)} of ${chart.categories.length}` : '';
            parts.push({ offset: start, part: { ...chart, title: chart.title + range, minimum, maximum: maximum > minimum ? maximum : undefined, categories: chart.categories.slice(start, start + categoryLimit), series: chart.series.slice(seriesStart, seriesStart + seriesLimit).map(series => ({ ...series, values: series.values.slice(start, start + categoryLimit) })) } });
        }
    }
    return parts;
}

function needsChartKey(chart: ReportChart) {
    return chart.categories.some(category => text(category).length > 42) || chart.categories.length > 16 || chart.categories.length > 6 && chart.categories.some(category => text(category).length > 24) || chart.type === 'doughnut' && chart.categories.length > 6;
}

function addChart(slide: Slide, chart: ReportChart, box: Box, categoryOffset: number, sources: ChartSource[], overviewOnly = false) {
    const titleLines = wrap(`${chart.title}${chart.unit ? ` (${chart.unit})` : ''}`, box.w, 15);
    const titleH = titleLines.length * 0.26;
    label(slide, titleLines.join('\n'), { x: box.x, y: box.y, w: box.w, h: titleH }, { fontFace: TITLE_FONT, fontSize: 15, color: C.green, align: 'center' });
    if (!chart.categories.length || !chart.series.length) {
        label(slide, 'No data available', { x: box.x, y: box.y + titleH + 0.3, w: box.w, h: 0.4 }, { align: 'center', color: C.muted });
        return;
    }
    const legendColumns = Math.min(2, chart.series.length), legendW = box.w / legendColumns;
    const legendRows: Array<{ start: number; height: number }> = [];
    let legendH = 0;
    for (let start = 0; start < chart.series.length; start += legendColumns) {
        const height = Math.max(...chart.series.slice(start, start + legendColumns).map(series => wrap(series.name, legendW - 0.25, 11).length * 0.2)) + 0.08;
        legendRows.push({ start, height }); legendH += height;
    }
    const chartH = box.h - titleH - legendH - 0.16;
    if (chartH < 1.65) throw new Error(`Chart "${chart.title}" needs a larger slide area.`);
    const colors = [C.medium, C.gold, '9FC5AA', '526B63', '8B5D39', '68A7AC', 'AF808D', 'CFCA7B', '426E99', '935F83'];
    const alias = !overviewOnly && needsChartKey(chart);
    const categories = chart.categories.map((category, index) => {
        const visible = overviewOnly && text(category).length > 42 ? `${text(category).slice(0, 39)}...` : text(category);
        return alias ? String(categoryOffset + index + 1) : visible.length > 16 && chart.type !== 'doughnut' ? wrap(visible, Math.max(1.2, box.w / chart.categories.length - 0.12), 11).join('\n') : visible;
    });
    const values = chart.series.flatMap(series => series.values);
    if (chart.type === 'doughnut' && values.every(value => value === 0)) {
        label(slide, 'No recorded values', { x: box.x, y: box.y + titleH + 0.3, w: box.w, h: 0.4 }, { align: 'center', color: C.muted });
        return;
    }
    const lowest = Math.min(0, ...values), highest = Math.max(0, ...values);
    const minimum = Math.min(chart.minimum ?? 0, lowest), maximum = Math.max(chart.maximum ?? 0, highest);
    const axisRange = maximum - minimum || 1;
    const power = 10 ** Math.floor(Math.log10(axisRange / 5));
    const step = ([1, 2, 2.5, 5, 10].find(value => value * power >= axisRange / 5) || 10) * power;
    sources.push({ chart, offset: categoryOffset, alias: alias || categories.some((category, index) => category !== text(chart.categories[index])), plotLabels: categories });
    slide.addChart(chart.type, chart.series.map(series => ({ name: text(series.name), labels: categories, values: [...series.values] })), {
        x: box.x, y: box.y + titleH + 0.06, w: box.w, h: chartH,
        showLegend: chart.type === 'doughnut' && chart.categories.length <= 10,
        legendPos: 'b', legendFontFace: BODY_FONT, legendFontSize: 11,
        chartColors: chart.type === 'doughnut' ? chart.categories.map((_, index) => colors[index % colors.length]) : colors.slice(0, chart.series.length), showTitle: false,
        showValue: false, showPercent: chart.type === 'doughnut' && chart.categories.length <= 6 && values.every(value => value > 0),
        showLabel: false, holeSize: 60,
        dataLabelColor: C.ink, dataLabelFontFace: BODY_FONT, dataLabelFontSize: 11,
        catAxisLabelFontFace: BODY_FONT, catAxisLabelFontSize: 11, catAxisLabelColor: C.muted,
        valAxisLabelFontFace: BODY_FONT, valAxisLabelFontSize: 11, valAxisLabelColor: C.muted,
        valAxisLabelFormatCode: chart.unit === 'PHP' ? Math.max(Math.abs(lowest), Math.abs(highest)) >= 1_000_000 ? '#,##0.00,,"M"' : '#,##0.00' : chart.unit === '%' ? '0.0"%"' : '0.##',
        valAxisMinVal: Math.floor(minimum / step) * step, valAxisMaxVal: Math.ceil(maximum / step) * step || step, valAxisMajorUnit: step,
        valAxisLineShow: false, catAxisLineColor: C.border,
        valGridLine: { color: 'E0E7E2', size: 0.5 },
        barDir: 'col', barGrouping: 'clustered', barGapWidthPct: 90,
        lineSize: 2.5, lineDataSymbol: 'circle', lineDataSymbolSize: 5,
        radarStyle: 'marker',
        chartArea: { fill: { color: 'FFFFFF' }, border: { color: 'FFFFFF', pt: 0 } },
        plotArea: { fill: { color: 'FFFFFF' }, border: { color: 'FFFFFF', pt: 0 } },
        altText: text(chart.title),
    });
    let y = box.y + box.h - legendH;
    legendRows.forEach(row => {
        chart.series.slice(row.start, row.start + legendColumns).forEach((series, index) => {
            label(slide, wrap(series.name, legendW - 0.25, 11).join('\n'), { x: box.x + index * legendW + 0.2, y, w: legendW - 0.25, h: row.height }, { fontSize: 11, color: colors[row.start + index] });
        });
        y += row.height;
    });
}

// PptxGenJS 3.12 can emit an override for a nonexistent default master. Remove only
// that dangling override; never remove chart relationships or embedded workbooks.
async function compatibleBlob(blob: Blob, sources: ChartSource[]): Promise<Blob> {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const part = zip.file('[Content_Types].xml');
    if (!part) throw new Error('PowerPoint package has no content types.');
    const xml = await part.async('string');
    const cleaned = xml.replace(/<Override\b[^>]*\bPartName="(\/ppt\/slideMasters\/[^"<>]+)"[^>]*\/?\s*>/g,
        (element, name: string) => zip.file(name.slice(1)) ? element : '');
    let changed = cleaned !== xml;
    if (changed) zip.file('[Content_Types].xml', cleaned);
    if (sources.some(source => source.alias)) {
        const { default: ExcelJS } = await import('exceljs');
        const workbooks = Object.keys(zip.files).filter(name => /^ppt\/embeddings\/Microsoft_Excel_Worksheet\d+\.xlsx$/.test(name))
            .sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
        if (workbooks.length !== sources.length) throw new Error('PowerPoint chart workbook inventory is incomplete.');
        for (let index = 0; index < sources.length; index++) {
            const { chart, alias, plotLabels } = sources[index];
            if (!alias) continue;
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(await zip.file(workbooks[index])!.async('arraybuffer'));
            // The linked chart sheet stays untouched. A second sheet keeps full source
            // labels and exact values when numbered plot labels are needed for legibility.
            const key = workbook.addWorksheet('Full Source Labels');
            key.addRow(['Plot label', 'Full category', ...chart.series.map(series => text(series.name))]);
            chart.categories.forEach((category, i) => key.addRow([plotLabels[i], text(category), ...chart.series.map(series => series.values[i])]));
            key.columns.forEach(column => { column.width = 28; });
            zip.file(workbooks[index], await workbook.xlsx.writeBuffer());
            changed = true;
        }
    }
    if (!changed) return blob;
    return new Blob([await zip.generateAsync({ type: 'arraybuffer' })], { type: MIME });
}

/** Pure artifact boundary: consumes the caller's frozen model; never queries or downloads. */
export async function buildConsolidatedReportPowerPoint(report: ConsolidatedDashboardReport): Promise<Blob> {
    if (!report.slides.length) throw new Error('The consolidated report has no slides.');
    if (report.overviewOnly && report.slides.some(slide => slide.table || slide.layout === 'table')) throw new Error('Overview reports must not contain detailed tables.');
    const assets: Assets = { motif: await assetData('report-template/header-motif.jpg'), logo: await assetData('assets/4klogo.png') };
    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE';
    pptx.author = '4K Information System';
    pptx.company = 'Department of Agriculture - 4K Program';
    pptx.title = text(report.title);
    pptx.subject = `Consolidated dashboard report | ${text(report.context.templateVersion)} | ${text(report.context.buildVersion)}`;
    pptx.theme = { headFontFace: TITLE_FONT, bodyFontFace: BODY_FONT };
    const stamp = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(report.context.extractedAt));
    const pages: Slide[] = [];
    const chartSources: ChartSource[] = [];
    const makePage = (source: ReportSlide, continuation: number) => {
        const page = header(pptx, source, assets, continuation);
        pages.push(page.slide);
        page.slide.addNotes([`Section: ${text(source.key)}`, `Template: ${report.context.templateVersion}; build: ${text(report.context.buildVersion)}`, `Extracted: ${stamp} Asia/Shanghai`, ...source.notes || []].map(text).join('\n'));
        const hasEvidence = !!source.table || !!source.charts?.length || !!source.metrics?.length;
        const noteLines = hasEvidence ? (source.notes || []).flatMap(note => wrap(note, W - 2 * M, 10)) : [];
        const noteHeight = noteLines.length * 0.18;
        if (noteHeight > 1.35) throw new Error(`Report section notes need a separate slide: ${source.key}`);
        const bottom = noteHeight ? BODY_BOTTOM - noteHeight - 0.15 : BODY_BOTTOM;
        if (noteHeight) label(page.slide, noteLines.join('\n'), { x: M, y: bottom + 0.15, w: W - 2 * M, h: noteHeight }, { fontSize: 10, color: C.muted, valign: 'top' });
        return { ...page, bottom };
    };
    for (const source of report.slides) {
        let continuation = 0;
        const next = () => makePage(source, continuation++);
        let page = next(), y = page.top;
        const hasEvidence = !!source.table || !!source.charts?.length || !!source.metrics?.length;
        if ((source.layout === 'cover' || source.layout === 'closing') && !hasEvidence) {
            page.slide.addImage({ data: assets.logo, x: W / 2 - 0.85, y: y + 0.1, w: 1.7, h: 1.7 });
            const message = source.layout === 'closing' ? report.title : 'Department of Agriculture - 4K Program';
            const lines = wrap(message, 10, 25);
            label(page.slide, lines.join('\n'), { x: 1.65, y: y + 2.1, w: 10, h: lines.length * 0.45 }, { fontFace: TITLE_FONT, fontSize: 25, color: C.green, align: 'center', bold: true });
            const scopeLines = (source.notes || []).flatMap(note => wrap(note, 11.2, 12));
            const noteTop = y + 2.1 + lines.length * 0.45 + 0.28;
            if (noteTop + scopeLines.length * 0.23 > BODY_BOTTOM) throw new Error(`Report cover context is too long: ${source.key}`);
            if (scopeLines.length) label(page.slide, scopeLines.join('\n'), { x: (W - 11.2) / 2, y: noteTop, w: 11.2, h: scopeLines.length * 0.23 }, { fontSize: 12, align: 'center', color: C.muted });
            continue;
        }
        const remainingMetrics = [...source.metrics || []];
        const columns = source.layout === 'scorecard' ? 2 : source.layout === 'overview' ? report.overviewOnly && remainingMetrics.length === 5 ? 5 : 4 : 3;
        const metricWidth = (W - M * 2 - 0.2 * (columns - 1)) / columns;
        while (remainingMetrics.length) {
            const row = remainingMetrics.splice(0, columns), height = Math.max(...row.map(value => metricHeight(value, metricWidth, true))) + 0.2;
            if (y + height > page.bottom) { page = next(); y = page.top; }
            if (y + height > page.bottom) throw new Error(`Metric text exceeds a slide: ${source.key}`);
            y += metrics(pptx, page.slide, row, { x: M, y, w: W - M * 2, h: height }, columns, source.layout === 'overview' || source.layout === 'financial');
        }
        const parts = (source.charts || []).flatMap(chart => chartParts(chart));
        const chartKeys = report.overviewOnly ? [] : (source.charts || []).filter(chart => needsChartKey(chart));
        let tablePlaced = false;
        const renderTable = (table: ReportTable, firstBox?: Box) => {
            const panels = columnPanels(table, firstBox?.w || W - 2 * M);
            let first = true;
            panels.forEach((panel, panelIndex) => {
                let box = first && firstBox ? { ...firstBox } : { x: M, y: page.top, w: W - M * 2, h: page.bottom - page.top };
                if (!(first && firstBox)) { page = next(); box.y = page.top; box.h = page.bottom - box.y; }
                const widths = columnWidths(table, panel, box.w);
                const tableTitle = `${table.title || ''}${panels.length > 1 ? ` (columns ${panelIndex + 1}/${panels.length})` : ''}`;
                const headingLines = tableTitle ? wrap(tableTitle, box.w, 13) : [];
                const headingH = headingLines.length * 0.23 + (headingLines.length ? 0.1 : 0);
                const footLines = table.footnote ? wrap(table.footnote, box.w, 10) : [];
                const footH = footLines.length * 0.18 + (footLines.length ? 0.12 : 0);
                const usable = box.h - headingH - footH;
                const prepared = tableFragments(table, panel, widths, usable);
                let offset = 0;
                do {
                    if (offset) { page = next(); box = { x: M, y: page.top, w: box.w, h: page.bottom - page.top }; }
                    const capacity = Math.min(usable, box.h - headingH - footH);
                    let used = prepared.headerHeight;
                    const rows: TableFragment[] = [];
                    while (offset < prepared.fragments.length && used + prepared.fragments[offset].height <= capacity + 0.001) {
                        rows.push(prepared.fragments[offset++]); used += rows[rows.length - 1].height;
                    }
                    if (!rows.length && offset < prepared.fragments.length) throw new Error(`Table row cannot fit: ${source.key}`);
                    if (headingLines.length) label(page.slide, headingLines.join('\n'), { x: box.x, y: box.y, w: box.w, h: headingH - 0.1 }, { fontSize: 13, bold: true, color: C.green });
                    addTable(page.slide, table, panel, widths, prepared.headers, prepared.headerHeight, rows, { ...box, y: box.y + headingH });
                    if (footLines.length) label(page.slide, footLines.join('\n'), { x: box.x, y: box.y + headingH + used + 0.08, w: box.w, h: footH - 0.12 }, { fontSize: 10, color: C.muted });
                    y = box.y + headingH + used + footH;
                } while (offset < prepared.fragments.length);
                first = false;
            });
        };
        if (parts.length) {
            if (page.bottom - y < 2.8) { page = next(); y = page.top; }
            if (source.table && source.table.columns.length <= 5 && parts.length === 1 && page.bottom - y >= 3.2) {
                const chartBox = { x: M, y, w: 6.05, h: page.bottom - y };
                addChart(page.slide, parts[0].part, chartBox, parts[0].offset, chartSources, report.overviewOnly);
                renderTable(source.table, { x: 6.9, y, w: W - 6.9 - M, h: page.bottom - y });
                tablePlaced = true;
            } else {
                const chartsPerRow = report.overviewOnly && parts.length === 3 && parts.every(({ part }) => part.type === 'doughnut' && part.categories.length <= 2) ? 3 : 2;
                for (let start = 0; start < parts.length; start += chartsPerRow) {
                    if (start) { page = next(); y = page.top; }
                    const batch = parts.slice(start, start + chartsPerRow), width = (W - 2 * M - (batch.length - 1) * 0.3) / batch.length;
                    batch.forEach(({ part, offset }, index) => addChart(page.slide, part, { x: M + index * (width + 0.3), y, w: width, h: page.bottom - y }, offset, chartSources, report.overviewOnly));
                }
                y = page.bottom;
            }
        }
        if (source.table && !tablePlaced) {
            if (page.bottom - y < 1.7) { page = next(); y = page.top; }
            renderTable(source.table, { x: M, y, w: W - M * 2, h: page.bottom - y });
        }
        for (const chart of chartKeys) {
            renderTable({ title: `${chart.title} - category key`, columns: [{ label: 'Category', width: 1 }, { label: 'Description', width: 5 }, ...chart.series.map(series => ({ label: series.name, width: 2 }))], rows: chart.categories.map((category, index) => [index + 1, category, ...chart.series.map(series => chart.unit === 'PHP' ? series.values[index].toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : series.values[index])]) });
        }
        if (!hasEvidence && source.notes?.length) {
            if (report.overviewOnly) label(page.slide, source.notes.join('\n'), { x: M, y, w: W - 2 * M, h: page.bottom - y }, { fontSize: 16 });
            else renderTable({ columns: [{ label: source.section }], rows: source.notes.map(note => [note]) }, { x: M, y, w: W - 2 * M, h: page.bottom - y });
        }
    }
    pages.forEach((slide, index) => {
        label(slide, `Department of Agriculture | 4K Program | ${stamp} Asia/Shanghai`, { x: M, y: 7.16, w: 11.4, h: 0.18 }, { fontSize: 9, color: C.muted });
        label(slide, `${index + 1} / ${pages.length}`, { x: W - M - 0.75, y: 7.15, w: 0.75, h: 0.2 }, { fontSize: 9, color: C.muted, align: 'right' });
    });
    const blob = await pptx.write({ outputType: 'blob' });
    return compatibleBlob(blob as Blob, chartSources);
}

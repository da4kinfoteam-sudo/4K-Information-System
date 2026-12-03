import JSZip from 'jszip';
import type { ConsolidatedDashboardReport, ReportChart } from './consolidatedReportTypes';
import { reportExtractionLabel } from './dashboardReportContext';

const NS = {
    a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
    c: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
    r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
    ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
    x: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
};
const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const parse = (text: string) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('The report template contains invalid XML.');
    return doc;
};
const xml = (node: Node) => new XMLSerializer().serializeToString(node);
const children = (node: Element | Document, ns: string, name: string) => [...node.getElementsByTagNameNS(ns, name)];
const first = (node: Element | Document, ns: string, name: string) => children(node, ns, name)[0];
const element = (doc: Document, ns: string, name: string, value?: string) => {
    const node = doc.createElementNS(ns, name); if (value !== undefined) node.textContent = value; return node;
};
const clean = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
const dirname = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
const filename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const relPath = (path: string) => `${dirname(path)}/_rels/${filename(path)}.rels`;
const resolve = (base: string, target: string) => {
    const parts: string[] = [];
    for (const part of `${target.startsWith('/') ? '' : dirname(base)}/${target}`.split('/')) { if (part === '..') parts.pop(); else if (part && part !== '.') parts.push(part); }
    return parts.join('/');
};
const relative = (from: string, to: string) => {
    const left = dirname(from).split('/'), right = to.split('/');
    while (left[0] === right[0] && left.length && right.length) { left.shift(); right.shift(); }
    return [...left.map(() => '..'), ...right].join('/');
};
async function read(zip: JSZip, path: string) {
    const part = zip.file(path); if (!part) throw new Error(`A required report template part is missing: ${path}`);
    return part.async('string');
}

/** Three-card geometry from the user's reviewed slide 15, retaining native template styles. */
function financialOnlyLayout(doc: Document) {
    const lefts = { obl: 502920, disb: 4292498, variance: 8082076 };
    const varianceY = { var_obligation_label: 2519080, var_obligation: 2701960, var_disbursement_label: 3195736, var_disbursement: 3378615 };
    for (const shape of children(doc, NS.p, 'sp')) {
        const name = first(shape, NS.p, 'cNvPr')?.getAttribute('name') ?? '';
        if (name === 'Card PI 1' || name.startsWith('FIELD pi') || name.startsWith('FIELD var_physical')) { shape.remove(); continue; }
        const card = /^Card (obl|disb|variance)$/.exec(name);
        const field = /^FIELD (obl_|disb_|var_)/.exec(name);
        if (!card && !field) continue;
        const group = card?.[1] ?? (field![1] === 'var_' ? 'variance' : field![1].slice(0, -1));
        const transform = first(shape, NS.a, 'xfrm'), offset = transform && first(transform, NS.a, 'off'), extent = transform && first(transform, NS.a, 'ext');
        if (!offset || !extent) throw new Error('The financial-only report layout is incomplete.');
        offset.setAttribute('x', String(lefts[group] + (card ? 0 : 228600)));
        extent.setAttribute('cx', String(card ? 3606698 : 3149498));
        const y = varianceY[name.replace(/^FIELD /, '')];
        if (y !== undefined) offset.setAttribute('y', String(y));
    }
}

function fitFinancialAmount(shape: Element, value: string, defaults: { size: number; minorFont: string; majorFont: string }) {
    // Office extension metadata also uses a:ext; geometry must come from the transform.
    const transform = first(shape, NS.a, 'xfrm');
    const properties = first(shape, NS.a, 'rPr'), extent = transform && first(transform, NS.a, 'ext'), body = first(shape, NS.a, 'bodyPr');
    const context = document.createElement('canvas').getContext('2d');
    if (!properties || !extent || !context) return;
    const points = (Number(properties.getAttribute('sz')) || defaults.size) / 100;
    const width = (Number(extent.getAttribute('cx')) - Number(body?.getAttribute('lIns') ?? 91440) - Number(body?.getAttribute('rIns') ?? 91440)) / 12700;
    if (!points || width <= 0) return;
    const typeface = first(properties, NS.a, 'latin')?.getAttribute('typeface');
    const family = !typeface || typeface === '+mn-lt' ? defaults.minorFont : typeface === '+mj-lt' ? defaults.majorFont : typeface;
    context.font = `${properties.getAttribute('b') === '1' ? 'bold ' : ''}${points * 96 / 72}px "${family}"`;
    const measured = context.measureText(value).width * 72 / 96;
    // Full peso values keep their signs and decimals instead of overflowing or losing digits.
    const fitted = Math.floor(Math.min(points, points * width * 0.9 / measured) * 2) / 2;
    if (fitted > 0 && fitted < points) for (const run of children(shape, NS.a, 'rPr')) run.setAttribute('sz', String(fitted * 100));
}

function setText(container: Element, value: string) {
    const body = first(container, NS.p, 'txBody') ?? first(container, NS.a, 'txBody');
    if (!body) return;
    const doc = container.ownerDocument;
    const oldParagraph = first(body, NS.a, 'p');
    const style = oldParagraph?.querySelector('rPr') ?? first(body, NS.a, 'rPr') ?? first(body, NS.a, 'endParaRPr');
    const paragraphStyle = oldParagraph && first(oldParagraph, NS.a, 'pPr');
    for (const paragraph of children(body, NS.a, 'p')) paragraph.remove();
    for (const line of clean(value).split('\n')) {
        const paragraph = element(doc, NS.a, 'a:p');
        if (paragraphStyle) paragraph.appendChild(paragraphStyle.cloneNode(true));
        const run = element(doc, NS.a, 'a:r');
        if (style) {
            const properties = element(doc, NS.a, 'a:rPr');
            for (const attribute of [...style.attributes]) properties.setAttribute(attribute.name, attribute.value);
            for (const child of [...style.childNodes]) properties.appendChild(child.cloneNode(true));
            run.appendChild(properties);
        }
        run.appendChild(element(doc, NS.a, 'a:t', line)); paragraph.appendChild(run); body.appendChild(paragraph);
    }
    const bodyProperties = first(body, NS.a, 'bodyPr');
    if (bodyProperties) {
        for (const name of ['noAutofit', 'spAutoFit', 'normAutofit']) for (const node of children(bodyProperties, NS.a, name)) node.remove();
        bodyProperties.appendChild(element(doc, NS.a, 'a:normAutofit'));
    }
}

const spreadsheetColumn = (index: number) => {
    let value = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) value = String.fromCharCode(65 + (n - 1) % 26) + value;
    return value;
};

async function chartWorkbook(chart: ReportChart, source: string): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    zip.file('_rels/.rels', `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${NS.r}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    zip.file('xl/workbook.xml', `<workbook xmlns="${NS.x}" xmlns:r="${NS.r}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`);
    zip.file('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${NS.r}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS.r}/styles" Target="styles.xml"/></Relationships>`);
    zip.file('xl/styles.xml', `<styleSheet xmlns="${NS.x}"><fonts count="1"><font><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`);
    const sheet = parse(`<worksheet xmlns="${NS.x}"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetData/></worksheet>`);
    const data = first(sheet, NS.x, 'sheetData');
    const rows: Array<Array<string | number>> = [
        [`${chart.title}${chart.unit ? ` (${chart.unit})` : ''}`, ...chart.series.map(series => series.name)],
        ...chart.categories.map((category, index) => [category, ...chart.series.map(series => series.values[index])]),
        [], [`Source: ${source}`],
    ];
    rows.forEach((values, rowIndex) => {
        const row = element(sheet, NS.x, 'row'); row.setAttribute('r', String(rowIndex + 1));
        values.forEach((value, column) => {
            const cell = element(sheet, NS.x, 'c'); cell.setAttribute('r', `${spreadsheetColumn(column)}${rowIndex + 1}`);
            if (typeof value === 'number') cell.appendChild(element(sheet, NS.x, 'v', String(value)));
            else { cell.setAttribute('t', 'inlineStr'); const content = element(sheet, NS.x, 'is'); content.appendChild(element(sheet, NS.x, 't', clean(value))); cell.appendChild(content); }
            row.appendChild(cell);
        }); data.appendChild(row);
    });
    zip.file('xl/worksheets/sheet1.xml', xml(sheet));
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function chartReference(doc: Document, name: string, formula: string, values: Array<string | number>, numeric: boolean) {
    const node = element(doc, NS.c, `c:${name}`);
    const reference = element(doc, NS.c, numeric ? 'c:numRef' : 'c:strRef');
    reference.appendChild(element(doc, NS.c, 'c:f', formula));
    const cache = element(doc, NS.c, numeric ? 'c:numCache' : 'c:strCache');
    if (numeric) cache.appendChild(element(doc, NS.c, 'c:formatCode', 'General'));
    const count = element(doc, NS.c, 'c:ptCount'); count.setAttribute('val', String(values.length)); cache.appendChild(count);
    values.forEach((value, index) => { const point = element(doc, NS.c, 'c:pt'); point.setAttribute('idx', String(index)); point.appendChild(element(doc, NS.c, 'c:v', String(value))); cache.appendChild(point); });
    reference.appendChild(cache); node.appendChild(reference); return node;
}

async function populateChart(zip: JSZip, path: string, chart: ReportChart, source: string) {
    if (!chart.series.length || chart.series.some(series => series.values.length !== chart.categories.length || series.values.some(value => !Number.isFinite(value)))) throw new Error(`Invalid chart data: ${chart.title}`);
    const doc = parse(await read(zip, path)), series = children(doc, NS.c, 'ser');
    const prototype = series[0]; if (!prototype) throw new Error('The report chart layout is missing its series.');
    const parent = prototype.parentElement!;
    const copies = chart.series.map((row, index) => {
        const next = (series[index] ?? prototype).cloneNode(true) as Element;
        for (const name of ['idx', 'order']) { const entry = first(next, NS.c, name); if (entry) entry.setAttribute('val', String(index)); }
        for (const name of ['tx', 'cat', 'val']) for (const entry of children(next, NS.c, name)) entry.remove();
        const column = spreadsheetColumn(index + 1), last = chart.categories.length + 1;
        const tx = chartReference(doc, 'tx', `Sheet1!$${column}$1`, [row.name], false);
        const cat = chartReference(doc, 'cat', `Sheet1!$A$2:$A$${last}`, chart.categories, false);
        const val = chartReference(doc, 'val', `Sheet1!$${column}$2:$${column}$${last}`, row.values, true);
        const properties = [...next.children].find(node => node.namespaceURI === NS.c && node.localName === 'spPr');
        next.insertBefore(tx, properties ?? next.childNodes[2] ?? null);
        // Category/value references precede optional shape/extension metadata at the tail.
        const tail = [...next.children].find(node => ['smooth', 'extLst'].includes(node.localName));
        next.insertBefore(cat, tail ?? null); next.insertBefore(val, tail ?? null);
        if (chart.colors) {
            const prototypePoint = first(next, NS.c, 'dPt');
            if (!prototypePoint || chart.colors.length !== chart.categories.length) throw new Error('The chart category colors are unavailable.');
            const points = chart.colors.map((color, index) => {
                const rgb = color.replace(/^#/, ''); if (!/^[0-9a-f]{6}$/i.test(rgb)) throw new Error('Invalid report chart color.');
                const point = prototypePoint.cloneNode(true) as Element;
                first(point, NS.c, 'idx').setAttribute('val', String(index));
                first(point, NS.a, 'srgbClr').setAttribute('val', rgb.toUpperCase());
                return point;
            });
            for (const point of children(next, NS.c, 'dPt')) point.remove();
            const before = [...next.children].find(node => ['dLbls', 'cat', 'val', 'extLst'].includes(node.localName)) ?? null;
            for (const point of points) next.insertBefore(point, before);
        }
        if (chart.type === 'line' && chart.categories.length <= 2) {
            const marker = [...next.children].find(node => node.localName === 'marker') ?? element(doc, NS.c, 'c:marker');
            marker.replaceChildren();
            const symbol = element(doc, NS.c, 'c:symbol'); symbol.setAttribute('val', 'circle'); marker.appendChild(symbol);
            const size = element(doc, NS.c, 'c:size'); size.setAttribute('val', '5'); marker.appendChild(size);
            if (!marker.parentNode) next.insertBefore(marker, [...next.children].find(node => ['dPt', 'dLbls', 'trendline', 'errBars', 'cat', 'val', 'smooth'].includes(node.localName)) ?? null);
        }
        return next;
    });
    const insertion = [...parent.childNodes].find(node => !series.includes(node as Element) && node.compareDocumentPosition(prototype) & Node.DOCUMENT_POSITION_PRECEDING) ?? null;
    for (const entry of series) entry.remove();
    for (const copy of copies) parent.insertBefore(copy, insertion);
    // Sample decks often pin national-scale axes. Recompute them for this export's scope.
    for (const name of ['min', 'max', 'majorUnit', 'minorUnit']) {
        for (const axis of children(doc, NS.c, 'valAx')) for (const node of children(axis, NS.c, name)) node.remove();
    }
    const magnitude = Math.max(0, ...chart.series.flatMap(series => series.values.map(Math.abs)));
    const format = chart.unit === 'PHP million' ? (magnitude < 1 ? '0.000' : '0.0')
        : chart.unit === 'PHP' ? (magnitude >= 1_000_000 ? '#,##0.0,,"M"' : '#,##0')
        : chart.unit?.includes('%') ? '0.0"%"' : '#,##0.##';
    for (const formatting of children(doc, NS.c, 'numFmt')) {
        const owner = formatting.parentElement;
        const percentLabel = chart.type === 'doughnut' && owner && first(owner, NS.c, 'showPercent')?.getAttribute('val') === '1';
        formatting.setAttribute('formatCode', percentLabel ? '0.0%' : format); formatting.setAttribute('sourceLinked', '0');
    }
    for (const units of children(doc, NS.c, 'dispUnits')) units.remove();
    if (chart.legend === false) for (const legend of children(doc, NS.c, 'legend')) legend.remove();
    if ((chart.legend === true || chart.legend !== false && chart.series.length > 1) && !first(doc, NS.c, 'legend')) {
        const owner = first(doc, NS.c, 'chart'), legend = element(doc, NS.c, 'c:legend');
        const position = element(doc, NS.c, 'c:legendPos'); position.setAttribute('val', 'b'); legend.appendChild(position);
        const overlay = element(doc, NS.c, 'c:overlay'); overlay.setAttribute('val', '0'); legend.appendChild(overlay);
        owner.insertBefore(legend, [...owner.children].find(node => ['plotVisOnly', 'dispBlanksAs', 'showDLblsOverMax', 'extLst'].includes(node.localName)) ?? null);
    }
    if (chart.legend === true && chart.type === 'doughnut') {
        // The sample plot fills the whole frame and only its first two slice labels
        // override category names. Reflow for a complete four-class legend.
        for (const plot of children(doc, NS.c, 'plotArea')) for (const layout of [...plot.children].filter(node => node.localName === 'layout')) layout.remove();
        for (const labels of children(doc, NS.c, 'dLbls')) {
            for (const name of ['showCatName', 'showVal', 'showSerName', 'showLegendKey']) for (const flag of children(labels, NS.c, name)) flag.setAttribute('val', '0');
            for (const properties of children(labels, NS.a, 'defRPr')) properties.setAttribute('sz', '900');
        }
        const legend = first(doc, NS.c, 'legend');
        const properties = element(doc, NS.c, 'c:txPr');
        properties.appendChild(element(doc, NS.a, 'a:bodyPr')); properties.appendChild(element(doc, NS.a, 'a:lstStyle'));
        const paragraph = element(doc, NS.a, 'a:p'), paragraphProperties = element(doc, NS.a, 'a:pPr'), run = element(doc, NS.a, 'a:defRPr');
        run.setAttribute('sz', '900'); paragraphProperties.appendChild(run); paragraph.appendChild(paragraphProperties); properties.appendChild(paragraph); legend.appendChild(properties);
    }
    for (const limit of ['min', 'max'] as const) {
        const value = limit === 'min' ? chart.minimum : chart.maximum;
        if (value === undefined) continue;
        for (const axis of children(doc, NS.c, 'valAx')) {
            const scaling = first(axis, NS.c, 'scaling'); if (!scaling) continue;
            const current = first(scaling, NS.c, limit) ?? element(doc, NS.c, `c:${limit}`);
            current.setAttribute('val', String(value)); if (!current.parentNode) scaling.appendChild(current);
        }
    }
    zip.file(path, xml(doc));
    const relationshipsPath = relPath(path);
    const relationships = parse(await read(zip, relationshipsPath));
    const workbook = children(relationships, NS.rel, 'Relationship').find(row => row.getAttribute('Type')?.endsWith('/package'));
    if (!workbook) throw new Error('The editable chart workbook is missing.');
    zip.file(resolve(path, workbook.getAttribute('Target')!), await chartWorkbook(chart, source));
}

/** Populate the supplied native OOXML layout rather than recreating its design. */
export async function buildTemplateReportPowerPoint(report: ConsolidatedDashboardReport, templateBytes?: ArrayBuffer): Promise<Blob> {
    const bytes = templateBytes ?? await (async () => {
        const response = await fetch(`${import.meta.env?.BASE_URL || '/'}assets/report-template-4kis-v1.pptx`, { cache: 'no-store' });
        if (!response.ok) throw new Error('The presentation template could not be loaded. Retry the download.');
        return response.arrayBuffer();
    })();
    const source = await JSZip.loadAsync(bytes), output = await JSZip.loadAsync(bytes);
    const rootRelationships = parse(await read(output, '_rels/.rels'));
    // Office add-in/session metadata and stale thumbnails are not report content.
    const rootTypes = new Set([`${NS.r}/officeDocument`, `${NS.r}/extended-properties`, 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties']);
    for (const relation of children(rootRelationships, NS.rel, 'Relationship')) if (!rootTypes.has(relation.getAttribute('Type') ?? '')) relation.remove();
    output.file('_rels/.rels', xml(rootRelationships));
    const types = parse(await read(source, '[Content_Types].xml'));
    const overrides = new Map(children(types, NS.ct, 'Override').map(row => [row.getAttribute('PartName')!.slice(1), row.getAttribute('ContentType')!]));
    const dynamic = (path: string) => /^ppt\/(slides|notesSlides|charts|embeddings)\//.test(path);
    for (const path of Object.keys(output.files)) if (dynamic(path)) output.remove(path);
    for (const row of children(types, NS.ct, 'Override')) if (dynamic(row.getAttribute('PartName')!.slice(1))) row.remove();
    let unique = 0;
    const declare = (from: string, to: string) => {
        const contentType = overrides.get(from); if (!contentType) return;
        const row = element(types, NS.ct, 'Override'); row.setAttribute('PartName', `/${to}`); row.setAttribute('ContentType', contentType); types.documentElement.appendChild(row);
    };
    const clone = async (from: string, to: string, seen: Map<string, string>, ownerSlide?: string) => {
        seen.set(from, to); const part = source.file(from); if (!part) throw new Error(`Missing template dependency: ${from}`);
        output.file(to, await part.async('uint8array')); declare(from, to);
        if (!source.file(relPath(from))) return;
        const relationships = parse(await read(source, relPath(from)));
        for (const relation of children(relationships, NS.rel, 'Relationship')) {
            if (relation.getAttribute('TargetMode') === 'External') continue;
            const dependency = resolve(from, relation.getAttribute('Target')!);
            if (from.startsWith('ppt/notesSlides/') && relation.getAttribute('Type')?.endsWith('/slide') && ownerSlide) {
                relation.setAttribute('Target', relative(to, ownerSlide)); continue;
            }
            let destination = dependency;
            if (dynamic(dependency)) {
                destination = seen.get(dependency) ?? `${dirname(dependency)}/report-${++unique}-${filename(dependency)}`;
                if (!seen.has(dependency)) await clone(dependency, destination, seen, ownerSlide);
            }
            relation.setAttribute('Target', relative(to, destination));
        }
        output.file(relPath(to), xml(relationships));
    };
    const presentation = parse(await read(source, 'ppt/presentation.xml'));
    const defaultText = first(presentation, NS.p, 'defaultTextStyle');
    const theme = parse(await read(source, 'ppt/theme/theme1.xml'));
    const fontName = (kind: string) => { const fonts = first(theme, NS.a, kind); return fonts && first(fonts, NS.a, 'latin')?.getAttribute('typeface') || 'Arial'; };
    const textDefaults = { size: Number(defaultText && first(defaultText, NS.a, 'defRPr')?.getAttribute('sz')) || 1800, minorFont: fontName('minorFont'), majorFont: fontName('majorFont') };
    const list = first(presentation, NS.p, 'sldIdLst'); list.replaceChildren();
    const presentationRels = parse(await read(source, 'ppt/_rels/presentation.xml.rels'));
    for (const relation of children(presentationRels, NS.rel, 'Relationship')) if (relation.getAttribute('Type')?.endsWith('/slide')) relation.remove();
    for (const stale of ['custShowLst', 'sectionLst']) for (const node of children(presentation, NS.p, stale)) node.remove();
    for (let index = 0; index < report.slides.length; index++) {
        const slide = report.slides[index], specification = slide.template;
        if (!specification) throw new Error(`No template layout is defined for ${slide.key}.`);
        const path = `ppt/slides/slide${index + 1}.xml`;
        await clone(`ppt/slides/slide${specification.sourceSlide}.xml`, path, new Map(), path);
        const doc = parse(await read(output, path));
        if (specification.variant === 'financial-only') financialOnlyLayout(doc);
        const fields = { ...specification.fields, 'FIELD page_number': `${index + 1} / ${report.slides.length}` };
        const peakValueLength = Math.max(...['TextBox 32', 'TextBox 34'].map(name => String(fields[name] ?? '').length), 9);
        const occurrences = new Map<string, number>();
        for (const shape of children(doc, NS.p, 'sp')) {
            const name = first(shape, NS.p, 'cNvPr')?.getAttribute('name') ?? '';
            const occurrence = occurrences.get(name) ?? 0; occurrences.set(name, occurrence + 1);
            if (specification.hideShapes?.includes(name)) { shape.remove(); continue; }
            const configured = fields[name], value = Array.isArray(configured) ? configured[occurrence] ?? '' : configured;
            if (value !== undefined) setText(shape, value);
            if ([9, 17, 26, 30].includes(specification.sourceSlide) && name === 'FIELD pi1_pct') {
                const properties = first(shape, NS.p, 'spPr'), transform = properties && first(properties, NS.a, 'xfrm');
                const extent = transform && first(transform, NS.a, 'ext'); extent?.setAttribute('cy', '914400');
                for (const properties of children(shape, NS.a, 'rPr')) properties.setAttribute('sz', '4400');
            }
            if (specification.sourceSlide === 42 && name === 'TextBox 22') for (const properties of children(shape, NS.a, 'rPr')) properties.setAttribute('sz', '900');
            if (specification.sourceSlide === 48 && name === 'Text 14' && value === 'Not Reported') for (const properties of children(shape, NS.a, 'rPr')) properties.setAttribute('sz', '1800');
            if (specification.sourceSlide === 8 && ['TextBox 32', 'TextBox 34'].includes(name)) for (const properties of children(shape, NS.a, 'rPr')) properties.setAttribute('sz', String(Math.floor(Math.min(2400, 2400 * 9 / peakValueLength) / 50) * 50));
            if (specification.sourceSlide === 48 && name === 'TextBox 37' && typeof value === 'string' && value.length > 30) for (const properties of children(shape, NS.a, 'rPr')) properties.setAttribute('sz', '900');
            if (specification.sourceSlide >= 9 && specification.sourceSlide <= 38 && /^FIELD (?:(?:obl|disb)_(?:target|accomplishment)|var_(?:obligation|disbursement))$/.test(name) && typeof value === 'string' && value.startsWith('\u20b1')) fitFinancialAmount(shape, value, textDefaults);
        }
        const tables = children(doc, NS.a, 'tbl');
        specification.tables?.forEach((patch, tableIndex) => {
            const table = tables[tableIndex]; if (!table) throw new Error(`Missing native table in ${slide.key}.`);
            if (patch.body) {
                const rows = [...table.children].filter(row => row.localName === 'tr'), prototype = rows[patch.body.start];
                if (!prototype) throw new Error('The table body layout is unavailable.');
                const originalHeight = rows.reduce((sum, row) => sum + Number(row.getAttribute('h')), 0);
                const next = rows[patch.body.start + patch.body.count] ?? null;
                const fresh = patch.body.rows.map(values => {
                    const row = prototype.cloneNode(true) as Element;
                    [...row.children].filter(cell => cell.localName === 'tc').forEach((cell, column) => setText(cell, values[column] ?? ''));
                    return row;
                });
                rows.slice(patch.body.start, patch.body.start + patch.body.count).forEach(row => row.remove());
                fresh.forEach(row => table.insertBefore(row, next));
                const allRows = [...table.children].filter(row => row.localName === 'tr');
                const height = allRows.reduce((sum, row) => sum + Number(row.getAttribute('h')), 0);
                allRows.forEach(row => row.setAttribute('h', String(Math.round(Number(row.getAttribute('h')) * originalHeight / height))));
            }
            for (const [address, value] of Object.entries(patch.cells ?? {})) {
                const [r, c] = address.split(':').map(Number);
                const row = [...table.children].filter(node => node.localName === 'tr')[r];
                const cell = row && [...row.children].filter(node => node.localName === 'tc')[c];
                if (!cell) throw new Error(`Invalid table address ${address} in ${slide.key}.`);
                setText(cell, value);
            }
            if (patch.bounds) {
                const frame = table.closest('graphicFrame') ?? table.parentElement?.parentElement?.parentElement;
                const transform = frame && first(frame, NS.p, 'xfrm');
                const offset = transform && first(transform, NS.a, 'off'), extent = transform && first(transform, NS.a, 'ext');
                offset?.setAttribute('y', String(Math.round(patch.bounds.y * 914400)));
                extent?.setAttribute('cy', String(Math.round(patch.bounds.height * 914400)));
                const grid = children(table, NS.a, 'gridCol');
                const width = Number(extent?.getAttribute('cx'));
                const relativeWidth = patch.bounds.columnWidths.reduce((sum, value) => sum + value, 0);
                grid.forEach((column, index) => column.setAttribute('w', String(Math.round(width * patch.bounds!.columnWidths[index] / relativeWidth))));
                const rows = [...table.children].filter(node => node.localName === 'tr');
                rows.forEach(row => row.setAttribute('h', String(Math.round(patch.bounds!.height * 914400 / rows.length))));
            }
        });
        const relationships = parse(await read(output, relPath(path)));
        const charts = children(doc, NS.c, 'chart');
        for (let chartIndex = 0; chartIndex < charts.length; chartIndex++) {
            const node = charts[chartIndex], id = node.getAttributeNS(NS.r, 'id');
            const relation = children(relationships, NS.rel, 'Relationship').find(row => row.getAttribute('Id') === id);
            if (!relation) throw new Error('A native chart relationship is missing.');
            const chart = slide.charts?.[chartIndex];
            if (!chart || !chart.categories.length) {
                let frame: Element | null = node;
                while (frame && !(frame.namespaceURI === NS.p && frame.localName === 'graphicFrame')) frame = frame.parentElement;
                frame?.remove(); relation.remove(); continue;
            }
            await populateChart(output, resolve(path, relation.getAttribute('Target')!), chart, `4KIS, Reporting Year ${report.context.reportingYear}, extracted ${reportExtractionLabel(report.context.extractedAt)}`);
        }
        let notesRelationship = children(relationships, NS.rel, 'Relationship').find(row => row.getAttribute('Type')?.endsWith('/notesSlide'));
        if (!notesRelationship) {
            const notesPath = `ppt/notesSlides/report-${++unique}-notesSlide.xml`;
            await clone('ppt/notesSlides/notesSlide1.xml', notesPath, new Map([['ppt/slides/slide1.xml', path]]), path);
            notesRelationship = element(relationships, NS.rel, 'Relationship');
            notesRelationship.setAttribute('Id', `reportNotes${index + 1}`); notesRelationship.setAttribute('Type', `${NS.r}/notesSlide`);
            notesRelationship.setAttribute('Target', relative(path, notesPath)); relationships.documentElement.appendChild(notesRelationship);
        }
        if (notesRelationship) {
            const notesPath = resolve(path, notesRelationship.getAttribute('Target')!);
            const notes = parse(await read(output, notesPath));
            for (const shape of children(notes, NS.p, 'sp')) {
                const type = first(shape, NS.p, 'ph')?.getAttribute('type');
                if (type === 'body') {
                    setText(shape, `Sources\n4KIS Reporting Year ${report.context.reportingYear}\n${slide.section}: ${slide.title}\nExtracted ${reportExtractionLabel(report.context.extractedAt)}\nTemplate ${report.context.templateVersion}, build ${report.context.buildVersion}\n${(slide.notes ?? []).join('\n')}`);
                    const heading = first(shape, NS.a, 'p'), properties = heading && first(heading, NS.a, 'rPr'); properties?.setAttribute('b', '1');
                }
                else if (type === 'sldNum') setText(shape, String(index + 1));
                else if (type === 'dt') setText(shape, reportExtractionLabel(report.context.extractedAt));
            }
            output.file(notesPath, xml(notes));
        }
        output.file(path, xml(doc)); output.file(relPath(path), xml(relationships));
        const id = `reportSlide${index + 1}`;
        const entry = element(presentation, NS.p, 'p:sldId'); entry.setAttribute('id', String(256 + index)); entry.setAttributeNS(NS.r, 'r:id', id); list.appendChild(entry);
        const relationship = element(presentationRels, NS.rel, 'Relationship'); relationship.setAttribute('Id', id); relationship.setAttribute('Type', `${NS.r}/slide`); relationship.setAttribute('Target', `slides/slide${index + 1}.xml`); presentationRels.documentElement.appendChild(relationship);
    }
    output.file('ppt/presentation.xml', xml(presentation)); output.file('ppt/_rels/presentation.xml.rels', xml(presentationRels));
    if (output.file('docProps/app.xml')) {
        const app = parse(await read(output, 'docProps/app.xml'));
        const count = [...app.getElementsByTagName('*')].find(node => node.localName === 'Slides'); if (count) count.textContent = String(report.slides.length);
        for (const stale of ['TitlesOfParts', 'HeadingPairs']) for (const node of [...app.getElementsByTagName('*')].filter(node => node.localName === stale)) node.remove();
        output.file('docProps/app.xml', xml(app));
    }
    if (output.file('docProps/core.xml')) {
        const core = parse(await read(output, 'docProps/core.xml'));
        for (const node of [...core.documentElement.children]) {
            if (node.localName === 'title') node.textContent = report.title;
            else if (['creator', 'lastModifiedBy'].includes(node.localName)) node.textContent = '4K Information System';
            else if (['created', 'modified'].includes(node.localName)) node.textContent = report.context.extractedAt;
        }
        output.file('docProps/core.xml', xml(core));
    }
    // Remove unreferenced template exhibits too, so omitted slides cannot carry hidden sample data.
    const reachable = new Set<string>(['[Content_Types].xml', '_rels/.rels']);
    const visit = async (part: string, relationshipsPath: string) => {
        if (!output.file(relationshipsPath)) return;
        reachable.add(relationshipsPath);
        const relations = parse(await read(output, relationshipsPath));
        for (const relation of children(relations, NS.rel, 'Relationship')) {
            if (relation.getAttribute('TargetMode') === 'External') continue;
            const target = resolve(part, relation.getAttribute('Target')!);
            if (reachable.has(target)) continue;
            if (!output.file(target)) throw new Error(`The generated report has a missing dependency: ${target}`);
            reachable.add(target); await visit(target, relPath(target));
        }
    };
    await visit('root.xml', '_rels/.rels');
    for (const path of Object.keys(output.files)) if (!output.files[path].dir && !reachable.has(path)) output.remove(path);
    for (const path of Object.keys(output.files)) if (output.files[path].dir && !Object.keys(output.files).some(child => !output.files[child].dir && child.startsWith(path))) output.remove(path);
    for (const row of children(types, NS.ct, 'Override')) if (!output.file(row.getAttribute('PartName')!.slice(1))) row.remove();
    output.file('[Content_Types].xml', xml(types));
    return output.generateAsync({ type: 'blob', mimeType: MIME, compression: 'DEFLATE' });
}

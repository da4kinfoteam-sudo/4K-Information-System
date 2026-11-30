import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import ts from 'typescript';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

const require = createRequire(import.meta.url);
const { SaxesParser } = require('saxes');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = await mkdtemp(path.join(tmpdir(), '4kis-native-ppt-'));
const source = await readFile(path.join(root, 'lib/consolidatedReportPowerPoint.ts'), 'utf8');
const moduleSource = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
    .replace(/from 'pptxgenjs'/g, `from '${pathToFileURL(require.resolve('pptxgenjs')).href}'`)
    .replace(/from 'jszip'/g, `from '${pathToFileURL(require.resolve('jszip')).href}'`)
    .replace(/import\('exceljs'\)/g, `import('${pathToFileURL(require.resolve('exceljs')).href}')`);
await writeFile(path.join(output, 'renderer.mjs'), moduleSource);
const { buildConsolidatedReportPowerPoint } = await import(pathToFileURL(path.join(output, 'renderer.mjs')).href);
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
    assert.match(String(url), /^\/(report-template\/header-(brand|motif)\.jpg|assets\/4klogo\.png)$/);
    return new Response(await readFile(path.join(root, 'public', String(url).slice(1))));
};
function parse(xml) {
    const parser = new SaxesParser({ xmlns: false }), document = { name: '#document', attrs: {}, children: [], text: '' }, stack = [document];
    parser.on('opentag', node => { const item = { name: node.name, attrs: node.attributes, children: [], text: '' }; stack.at(-1).children.push(item); stack.push(item); });
    parser.on('text', value => { stack.at(-1).text += value; });
    parser.on('closetag', () => stack.pop());
    parser.write(xml).close();
    return document;
}
const nodes = (node, name) => [...(node.name === name ? [node] : []), ...node.children.flatMap(child => nodes(child, name))];
const contents = node => node.text + node.children.map(contents).join('');
const all = () => ({ mode: 'all' });
const context = {
    source: 'Physical', scope: { years: all(), operatingUnits: all(), tiers: all(), fundTypes: all(), fundSources: all() },
    labels: { years: 'All Fund Years', operatingUnits: 'Authorized scope', tiers: 'All Tiers', fundTypes: 'All Fund Types', fundSources: 'All Fund Sources' },
    access: { actorId: 'synthetic', operatingUnit: '', dashboard: { view: true, allOus: true }, lod: { view: true, allOus: true }, gad: { view: true, allOus: true } },
    extractedAt: '2026-11-30T01:02:03Z', buildVersion: 'test-only', templateVersion: 'rfo-02-v1',
    physical: { viewMode: 'Annual', asOfMonth: 10 }, lod: { year: '2026', region: 'All', province: 'All', status: 'All', level: 'All' }, gad: { year: 2026, classification: 'All' },
};
const chart = type => ({ title: `Native ${type}`, type, categories: ['First', 'Second', 'Third'], series: [{ name: 'Editable series', values: [12.25, type === 'doughnut' ? 0 : -3.5, 120.75] }], maximum: 100, minimum: 0, unit: 'Test units' });
const slides = [
    { key: 'cover', section: '4K Program', title: 'Synthetic Renderer Verification', layout: 'cover' },
    { key: 'overview', section: 'Overview', title: 'Highlights at a Glance', layout: 'overview', metrics: Array.from({ length: 7 }, (_, i) => ({ label: `Metric ${i}`, value: String(i), detail: 'Synthetic verification' })) },
    { key: 'scorecard', section: 'Physical Performance', title: 'Physical Performance Scorecard', layout: 'scorecard', metrics: Array.from({ length: 6 }, (_, i) => ({ label: `Indicator ${i}`, value: `${i} / ${i + 1}`, detail: 'No unsupported success claim' })) },
    { key: 'mixed', section: 'Financial Performance', title: 'Mixed Native Evidence', layout: 'financial', metrics: [{ label: 'Synthetic allocation', value: 'PHP 123,456.78', detail: 'Exact value' }], charts: [chart('bar')], table: { title: 'Mixed table', columns: [{ label: 'Indicator' }, { label: 'Exact amount', align: 'right' }], rows: [['Coexisting table value', '123,456.78']] } },
    { key: 'long', section: 'Physical Performance', title: 'Complete Table', layout: 'table', table: { title: 'All rows', columns: [{ label: 'Stable row identifier', width: 2 }, { label: 'Operating unit / organization', width: 3 }, { label: 'Signed exact amount', align: 'right' }], rows: Array.from({ length: 137 }, (_, i) => [`ROW_${String(i).padStart(3, '0')}`, `Organization ${i} with a deliberately long label that needs wrapping and must not be dropped`, i - 60.125]), footnote: 'All synthetic rows must survive pagination.' } },
    { key: 'wide', section: 'GAD', title: 'Wide Table', layout: 'table', table: { columns: Array.from({ length: 15 }, (_, i) => ({ label: `COLUMN_${i}` })), rows: Array.from({ length: 9 }, (_, i) => Array.from({ length: 15 }, (_, j) => `CELL_${i}_${j}`)) } },
    { key: 'oversize', section: 'LOD', title: 'Oversized Text Row', layout: 'table', table: { columns: [{ label: 'Identifier' }, { label: 'Long narrative', width: 5 }], rows: [['TALL_ROW', Array.from({ length: 1200 }, (_, i) => `word${String(i).padStart(4, '0')}`).join(' ')]] } },
    { key: 'charts', section: 'Financial Performance', title: 'Monthly Financial Trends', layout: 'charts', charts: [chart('line'), chart('doughnut')] },
    { key: 'radar', section: 'IPO Level of Development', title: 'Normalized Component Percentages', layout: 'chart', charts: [chart('radar')] },
    { key: 'dense', section: 'FPI', title: 'Dense Chart Labels', layout: 'chart', charts: [{ ...chart('bar'), categories: Array.from({ length: 23 }, (_, i) => `COMMODITY_${i} with a long unit-aware category label`), series: Array.from({ length: 6 }, (_, i) => ({ name: `LONG_SERIES_${i} with explanatory units`, values: Array.from({ length: 23 }, (_, j) => i + j + 0.25) })) }] },
    { key: 'empty', section: 'GAD', title: 'Unavailable Evidence', layout: 'chart', charts: [{ title: 'Empty', type: 'bar', categories: [], series: [] }] },
    { key: 'three-pies', section: 'GAD', title: 'Three Distributions With Six Metrics And Wide Table', subtitle: 'Mixed evidence should continue without shrinking text.', layout: 'financial', metrics: Array.from({ length: 6 }, (_, i) => ({ label: `Combined metric ${i}`, value: String(i), detail: 'Synthetic value' })), charts: [0, 1, 2].map(i => ({ ...chart('doughnut'), title: `Distribution ${i}`, categories: Array.from({ length: 11 }, (_, j) => `Distribution category ${j}`), series: [{ name: `Distribution series ${i}`, values: Array.from({ length: 11 }, (_, j) => j + i) }] })), table: { columns: Array.from({ length: 10 }, (_, i) => ({ label: `COMBINED_HEADER_${i}` })), rows: Array.from({ length: 17 }, (_, i) => Array.from({ length: 10 }, (_, j) => `COMBINED_${i}_${j}`)) } },
    { key: 'closing', section: '4K Program', title: 'Agyaman!', layout: 'closing' },
];
const report = { context, title: 'Synthetic renderer verification', fileName: 'ignored.pptx', slides, warnings: [] };
const frozen = JSON.stringify(report);
let passed = 0;
const check = async (name, fn) => { await fn(); console.log(`PASS ${name}`); passed++; };
try {
    const blob = await buildConsolidatedReportPowerPoint(report);
    const buffer = Buffer.from(await blob.arrayBuffer());
    await writeFile(path.join(output, 'native-report.pptx'), buffer);
    const zip = await JSZip.loadAsync(buffer), slideNames = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const xmlSlides = await Promise.all(slideNames.map(async name => ({ name, xml: await zip.file(name).async('string') })));
    const parsedSlides = xmlSlides.map(item => ({ ...item, tree: parse(item.xml) }));
    const strings = parsedSlides.flatMap(item => nodes(item.tree, 'a:t').map(contents));
    const tableCells = parsedSlides.flatMap(item => nodes(item.tree, 'a:tc').map(cell => nodes(cell, 'a:t').map(contents).join('')));
    const allText = strings.join('\n');
    await check('every slide uses the unchanged official UI logo, not the white reference crop', async () => {
        const logo = await readFile(path.join(root, 'public/assets/4klogo.png'));
        const oldBrand = await readFile(path.join(root, 'public/report-template/header-brand.jpg'));
        const officialMedia = new Set();
        for (const name of Object.keys(zip.files).filter(name => name.startsWith('ppt/media/') && !zip.files[name].dir)) {
            const bytes = await zip.file(name).async('nodebuffer');
            if (bytes.equals(logo)) officialMedia.add(name);
            assert(!bytes.equals(oldBrand), 'Reference white logo must not enter the deck');
        }
        assert(officialMedia.size > 0);
        for (const item of parsedSlides) {
            const relPath = item.name.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
            const rels = nodes(parse(await zip.file(relPath).async('string')), 'Relationship');
            assert(rels.some(rel => officialMedia.has(path.posix.normalize(path.posix.join('ppt/slides', rel.attrs.Target)))), item.name);
        }
    });
    await check('returns a PowerPoint Blob without DOM/download access and does not mutate input', () => {
        assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
        assert.equal(JSON.stringify(report), frozen);
        assert.equal(globalThis.document, undefined);
        assert(!/createObjectURL|downloadBlob|\bdocument\.(?:body|createElement)/.test(source));
        assert(slideNames.length > slides.length + 10);
    });
    await check('all 137 rows and exact signed amounts survive with repeated native table headers', () => {
        for (let i = 0; i < 137; i++) {
            assert.equal(strings.filter(value => value === `ROW_${String(i).padStart(3, '0')}`).length, 1);
            assert(strings.includes(String(i - 60.125)));
        }
        const pages = parsedSlides.filter(item => item.xml.includes('ROW_'));
        assert(pages.length > 4);
        for (const page of pages) {
            assert.equal(nodes(page.tree, 'a:tbl').length, 1);
            assert(page.xml.includes('Stable row identifier'));
            assert(page.xml.includes('Signed exact amount'));
            assert(page.xml.includes('All synthetic rows must survive pagination.'));
        }
    });
    await check('wide tables retain every cell and repeat identifier columns', () => {
        for (let i = 0; i < 9; i++) for (let j = 0; j < 15; j++) assert(strings.includes(`CELL_${i}_${j}`), `CELL_${i}_${j}`);
        for (let j = 0; j < 15; j++) assert(strings.includes(`COLUMN_${j}`));
    });
    await check('oversized cells continue without truncating a word', () => {
        for (let i = 0; i < 1200; i++) assert(allText.includes(`word${String(i).padStart(4, '0')}`));
    });
    await check('metrics, native table, and native chart coexist on one slide', () => {
        assert(parsedSlides.some(item => item.xml.includes('Synthetic allocation') && item.xml.includes('Coexisting table value') && nodes(item.tree, 'c:chart').length === 1 && nodes(item.tree, 'a:tbl').length === 1));
    });
    const chartNames = Object.keys(zip.files).filter(name => /^ppt\/charts\/chart\d+\.xml$/.test(name));
    const charts = await Promise.all(chartNames.map(async name => ({ name, xml: await zip.file(name).async('string') })));
    await check('bar, line, doughnut and radar are native charts, not pictures', () => {
        for (const type of ['bar', 'line', 'doughnut', 'radar']) assert(charts.some(item => item.xml.includes(`<c:${type}Chart>`)));
        assert.equal(parsedSlides.reduce((sum, item) => sum + nodes(item.tree, 'c:chart').length, 0), charts.length);
        const bar = charts.find(item => item.xml.includes('<c:barChart>'));
        assert(bar.xml.includes('-3.5'));
        assert(bar.xml.includes('120.75'));
        assert(!bar.xml.includes('<c:max val="100"'));
    });
    await check('every native chart retains its editable XLSX relationship and workbook', async () => {
        let labelSheets = 0;
        for (const item of charts) {
            const relPath = item.name.replace('ppt/charts/', 'ppt/charts/_rels/') + '.rels';
            const rels = parse(await zip.file(relPath).async('string'));
            const external = nodes(parse(item.xml), 'c:externalData')[0];
            assert(external, item.name);
            const relationship = nodes(rels, 'Relationship').find(node => node.attrs.Id === external.attrs['r:id']);
            assert(relationship?.attrs.Type.endsWith('/package'));
            const target = path.posix.normalize(path.posix.join(path.posix.dirname(item.name), relationship.attrs.Target));
            const workbookFile = zip.file(target); assert(workbookFile, target);
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(await workbookFile.async('nodebuffer'));
            assert(workbook.worksheets[0].rowCount >= 4);
            const sourceLabels = workbook.getWorksheet('Full Source Labels');
            if (sourceLabels) {
                labelSheets++;
                assert.equal(sourceLabels.getCell('B1').value, 'Full category');
                assert(sourceLabels.rowCount > 1);
                assert.equal(typeof sourceLabels.getCell('C2').value, 'number');
            }
        }
        assert(labelSheets >= 6);
    });
    await check('all package XML parses; all internal relationships and content-type parts exist', async () => {
        for (const [name, entry] of Object.entries(zip.files)) {
            if (name.endsWith('.xml') || name.endsWith('.rels')) parse(await entry.async('string'));
            if (!name.endsWith('.rels')) continue;
            const rels = parse(await entry.async('string'));
            const base = name === '_rels/.rels' ? '' : path.posix.dirname(path.posix.dirname(name));
            for (const rel of nodes(rels, 'Relationship')) {
                if (rel.attrs.TargetMode === 'External') continue;
                const target = rel.attrs.Target.startsWith('/') ? rel.attrs.Target.slice(1) : path.posix.normalize(path.posix.join(base, rel.attrs.Target));
                assert(zip.file(target), `${name} -> ${target}`);
            }
        }
        for (const part of nodes(parse(await zip.file('[Content_Types].xml').async('string')), 'Override')) assert(zip.file(part.attrs.PartName.slice(1)), part.attrs.PartName);
    });
    await check('all evidence frames and native table rows stay inside 16:9 slide bounds', () => {
        const E = 914400;
        for (const page of parsedSlides) {
            for (const frame of [...nodes(page.tree, 'p:graphicFrame'), ...nodes(page.tree, 'p:sp'), ...nodes(page.tree, 'p:pic')]) {
                const xfrm = nodes(frame, 'p:xfrm')[0] || nodes(frame, 'a:xfrm')[0];
                if (!xfrm) continue;
                const off = nodes(xfrm, 'a:off')[0]?.attrs, ext = nodes(xfrm, 'a:ext')[0]?.attrs;
                if (!off || !ext) continue;
                assert(Number(off.x) >= -2 && Number(off.y) >= -2, page.name);
                assert(Number(off.x) + Number(ext.cx) <= 13.333334 * E + 2, page.name);
                assert(Number(off.y) + Number(ext.cy) <= 7.5 * E + 2, page.name);
                const table = nodes(frame, 'a:tbl')[0];
                if (table) {
                    const height = nodes(table, 'a:tr').reduce((sum, row) => sum + Number(row.attrs.h), 0);
                    assert(Number(off.y) + height <= 6.96 * E + 10, page.name);
                    for (const run of nodes(table, 'a:rPr')) assert(Number(run.attrs.sz) >= 1200);
                }
            }
        }
    });
    await check('all dense chart categories and series names remain in the deck', () => {
        for (let i = 0; i < 23; i++) assert(allText.includes(`COMMODITY_${i}`));
        for (let i = 0; i < 6; i++) assert(allText.includes(`LONG_SERIES_${i}`));
    });
    await check('three doughnuts, six KPIs and ten columns continue without losing data or changing denominators', () => {
        for (let i = 0; i < 6; i++) assert(strings.includes(`Combined metric ${i}`));
        for (let i = 0; i < 17; i++) for (let j = 0; j < 10; j++) assert(tableCells.includes(`COMBINED_${i}_${j}`), `COMBINED_${i}_${j}`);
        for (let i = 0; i < 3; i++) {
            const pie = charts.filter(item => item.xml.includes(`<c:v>Distribution series ${i}</c:v>`));
            assert.equal(pie.length, 1);
            assert(pie[0].xml.includes('<c:ptCount val="11"/>'));
        }
        for (const page of parsedSlides) {
            const frames = nodes(page.tree, 'p:graphicFrame').map(frame => {
                const xfrm = nodes(frame, 'p:xfrm')[0], off = nodes(xfrm, 'a:off')[0].attrs, ext = nodes(xfrm, 'a:ext')[0].attrs;
                return { x: Number(off.x), y: Number(off.y), w: Number(ext.cx), h: Number(ext.cy) };
            });
            for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) {
                const a = frames[i], b = frames[j];
                assert(a.x + a.w <= b.x + 2 || b.x + b.w <= a.x + 2 || a.y + a.h <= b.y + 2 || b.y + b.h <= a.y + 2, `Overlapping evidence frames: ${page.name}`);
            }
        }
    });
    await check('overview charts retain source labels without creating category-key tables', async () => {
        const overview = await buildConsolidatedReportPowerPoint({ ...report, overviewOnly: true, slides: [slides.find(slide => slide.key === 'dense')] });
        const overviewZip = await JSZip.loadAsync(await overview.arrayBuffer());
        const names = Object.keys(overviewZip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
        for (const name of names) assert(!(await overviewZip.file(name).async('string')).includes('<a:tbl>'));
        const workbooks = Object.keys(overviewZip.files).filter(name => /^ppt\/embeddings\/.*\.xlsx$/.test(name));
        const labels = [];
        for (const name of workbooks) {
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(await overviewZip.file(name).async('nodebuffer'));
            workbook.getWorksheet('Full Source Labels')?.eachRow((row, index) => { if (index > 1) labels.push(row.getCell(2).value); });
        }
        for (const category of slides.find(slide => slide.key === 'dense').charts[0].categories) assert(labels.includes(category));
        await assert.rejects(() => buildConsolidatedReportPowerPoint({ ...report, overviewOnly: true }), /must not contain detailed tables/);
    });
    await check('invalid charts and impossible data fail visibly instead of inventing zeros', async () => {
        const invalid = { ...report, slides: [{ ...slides[7], charts: [{ ...chart('line'), series: [{ name: 'Invalid', values: [NaN] }] }] }] };
        await assert.rejects(() => buildConsolidatedReportPowerPoint(invalid), /missing or non-finite/);
        await assert.rejects(() => buildConsolidatedReportPowerPoint({ ...report, slides: [{ ...slides[7], charts: [{ ...chart('doughnut'), series: [{ name: 'Signed', values: [1, -1, 2] }] }] }] }), /cannot represent negative/);
        await assert.rejects(() => buildConsolidatedReportPowerPoint({ ...report, slides: [] }), /no slides/);
    });
    console.log(`${passed} native PowerPoint checks passed. ${slideNames.length} slides; ${charts.length} native charts. Artifact: ${path.join(output, 'native-report.pptx')}`);
} finally {
    globalThis.fetch = originalFetch;
}

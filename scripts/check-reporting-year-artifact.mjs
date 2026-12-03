import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

const require = createRequire(import.meta.url), { SaxesParser } = require('saxes');
const [modelPath, presentationPath] = process.argv.slice(2);
if (!modelPath || !presentationPath) throw new Error('Provide model JSON and generated PPTX paths.');
const report = JSON.parse(await readFile(modelPath, 'utf8'));
const zip = await JSZip.loadAsync(await readFile(presentationPath));
const parse = source => {
    const root = { name: '#document', attrs: {}, children: [], text: '' }, stack = [root];
    const parser = new SaxesParser({ xmlns: false });
    parser.on('opentag', tag => { const item = { name: tag.name, attrs: tag.attributes, children: [], text: '' }; stack.at(-1).children.push(item); stack.push(item); });
    parser.on('text', value => { stack.at(-1).text += value; }); parser.on('closetag', () => stack.pop());
    parser.write(source).close(); return root;
};
const nodes = (node, name) => [...(node.name === name ? [node] : []), ...node.children.flatMap(child => nodes(child, name))];
const first = (node, name) => nodes(node, name)[0];
const text = node => node ? node.text + node.children.map(text).join('') : '';
const bodyText = node => {
    const body = first(node, 'p:txBody') ?? first(node, 'a:txBody');
    return body ? nodes(body, 'a:p').map(paragraph => nodes(paragraph, 'a:t').map(text).join('')).join('\n') : '';
};
const file = async name => { assert(zip.file(name), `Missing package part ${name}`); return parse(await zip.file(name).async('string')); };
const part = (base, target) => path.posix.normalize(path.posix.join(path.posix.dirname(base), target));
let fieldCount = 0, cellCount = 0, chartCount = 0, dataPoints = 0;
const slideNames = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
assert.equal(slideNames.length, report.slides.length);
for (const [index, model] of report.slides.entries()) {
    const slidePath = `ppt/slides/slide${index + 1}.xml`, slide = await file(slidePath);
    const shapes = new Map();
    for (const shape of nodes(slide, 'p:sp')) {
        const name = first(shape, 'p:cNvPr')?.attrs.name;
        const rows = shapes.get(name) ?? []; rows.push(shape); shapes.set(name, rows);
    }
    assert.equal(bodyText(shapes.get('FIELD page_number')[0]), `${index + 1} / ${report.slides.length}`);
    for (const name of model.template.hideShapes ?? []) assert(!shapes.has(name), `Retired shape ${name} must be removed`);
    for (const [name, expected] of Object.entries(model.template.fields)) {
        if (model.template.hideShapes?.includes(name)) continue;
        const instances = shapes.get(name) ?? [];
        instances.forEach((shape, occurrence) => {
            const value = Array.isArray(expected) ? expected[occurrence] ?? '' : expected;
            assert.equal(bodyText(shape), value, `${model.key}: ${name}`); fieldCount++;
        });
    }
    const allText = nodes(slide, 'a:t').map(text);
    assert(!allText.some(value => /\[Value\]|NaN|Infinity/.test(value)), `${model.key}: unfilled or invalid values`);
    const tables = nodes(slide, 'a:tbl');
    const tableRows = table => table.children.filter(node => node.name === 'a:tr').map(row => row.children.filter(node => node.name === 'a:tc').map(bodyText));
    for (const [tableIndex, patch] of (model.template.tables ?? []).entries()) {
        const rows = tableRows(tables[tableIndex]);
        for (const [address, expected] of Object.entries(patch.cells ?? {})) {
            const [r, c] = address.split(':').map(Number); assert.equal(rows[r]?.[c], expected, `${model.key}: table ${tableIndex}, ${address}`); cellCount++;
        }
        if (patch.body) patch.body.rows.forEach((row, offset) => row.forEach((expected, column) => {
            assert.equal(rows[patch.body.start + offset]?.[column], expected); cellCount++;
        }));
    }
    const relationships = new Map(nodes(await file(`ppt/slides/_rels/slide${index + 1}.xml.rels`), 'Relationship').map(node => [node.attrs.Id, node.attrs.Target]));
    const charts = nodes(slide, 'c:chart'), expectedCharts = (model.charts ?? []).filter(chart => chart.categories.length);
    assert.equal(charts.length, expectedCharts.length, model.key);
    for (const [chartIndex, instance] of charts.entries()) {
        const expected = expectedCharts[chartIndex], chartPath = part(slidePath, relationships.get(instance.attrs['r:id']));
        const chart = await file(chartPath), series = nodes(chart, 'c:ser'); chartCount++;
        assert.equal(series.length, expected.series.length);
        for (const [seriesIndex, item] of series.entries()) {
            const category = nodes(first(item, 'c:cat'), 'c:pt').map(point => text(first(point, 'c:v')));
            const values = nodes(first(item, 'c:val'), 'c:pt').map(point => Number(text(first(point, 'c:v'))));
            assert.deepEqual(category, expected.categories, `${model.key}: native categories`);
            assert.deepEqual(values, expected.series[seriesIndex].values, `${model.key}: native values`); dataPoints += values.length;
            assert.equal(text(first(first(item, 'c:tx'), 'c:v')), expected.series[seriesIndex].name);
        }
        if (expected.type === 'doughnut') for (const labels of nodes(chart, 'c:dLbls')) {
            if (first(labels, 'c:showPercent')?.attrs.val === '1') for (const format of nodes(labels, 'c:numFmt')) assert.equal(format.attrs.formatCode, '0.0%', 'Pie percentages require the real percentage number format');
            if (expected.legend === true) for (const flag of nodes(labels, 'c:showCatName')) assert.equal(flag.attrs.val, '0', 'Classification names belong in the legend, not overlapping slices');
        }
        if (expected.colors) assert.deepEqual(nodes(series[0], 'c:dPt').map(point => first(point, 'a:srgbClr').attrs.val), expected.colors.map(color => color.replace(/^#/, '').toUpperCase()));
        if (expected.type === 'line' && expected.categories.length <= 2) for (const item of series) assert.equal(first(first(item, 'c:marker'), 'c:symbol')?.attrs.val, 'circle');
        const chartRelations = await file(`${path.posix.dirname(chartPath)}/_rels/${path.posix.basename(chartPath)}.rels`);
        const packageRelation = nodes(chartRelations, 'Relationship').find(node => node.attrs.Type.endsWith('/package'));
        const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await zip.file(part(chartPath, packageRelation.attrs.Target)).async('nodebuffer'));
        const sheet = workbook.worksheets[0];
        expected.series.forEach((series, column) => {
            assert.equal(sheet.getCell(1, column + 2).value, series.name);
            series.values.forEach((value, row) => assert.equal(sheet.getCell(row + 2, column + 2).value, value));
        });
        expected.categories.forEach((value, row) => assert.equal(sheet.getCell(row + 2, 1).value, value));
        assert(String(sheet.getCell(expected.categories.length + 3, 1).value).startsWith('Source: 4KIS'));
    }
}
assert(!Object.keys(zip.files).some(name => /^docMetadata\/|ppt\/webextensions\//.test(name)));
const receipt = { model: modelPath, presentation: presentationPath, slides: slideNames.length, fields: fieldCount, cells: cellCount, charts: chartCount, dataPoints, status: 'passed' };
await writeFile(`${presentationPath}.check.json`, JSON.stringify(receipt, null, 2));
console.log(JSON.stringify(receipt));

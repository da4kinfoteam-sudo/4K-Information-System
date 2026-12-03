import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.PLAYWRIGHT_NODE_MODULES || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-1169-0_26.1130.1169.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules', 'playwright'));
const output = await mkdtemp(path.join(tmpdir(), '4kis-report-template-package-'));
const template = path.resolve('public/assets/report-template-4kis-v1.pptx');
const bytes = await readFile(template);
const server = await createServer({ configFile: false, root: process.cwd(), appType: 'custom', server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { noDiscovery: true, include: ['jszip', 'react', 'react/jsx-runtime', 'react/jsx-dev-runtime'], entries: [] } });
server.middlewares.use('/fixture', (_req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Native template package verification</title><main>Local synthetic verification</main>'); });
await server.listen();
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };
try {
    const page = await browser.newPage();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    await page.goto(`${origin}/fixture`);
    const result = await page.evaluate(async base64 => {
        const { buildTemplateReportPowerPoint } = await import('/lib/reportTemplatePowerPoint.ts');
        const chart = (title, values) => ({ title, type: 'bar', categories: ['First', 'Second', 'Third'], series: [{ name: 'Original', values }, { name: 'Second series', values: values.map(n => n * 2) }], unit: 'PHP' });
        const context = { reportingYear: 2026, extractedAt: '2026-12-02T02:00:00Z', templateVersion: '4kis-reporting-year-v1', buildVersion: 'synthetic-only' };
        const fields = { Title: 'Native Layout Verification', 'FIELD pi1_name': 'Native physical indicator', 'FIELD pi1_target': '137', 'FIELD pi1_accomplishment': '112', 'FIELD pi1_pct': '81.8%', 'FIELD obl_target': '1,234.56' };
        const slides = [
            { key: 'one', section: 'Current', title: 'Current', template: { sourceSlide: 10, fields } },
            { key: 'three', section: 'Current', title: 'Three Indicators', template: { sourceSlide: 11, fields: { ...fields, 'FIELD pi2_name': 'Second physical indicator', 'FIELD pi3_name': 'Third physical indicator' } } },
            { key: 'two', section: 'Continuing', title: 'Continuing', template: { sourceSlide: 12, fields: { ...fields, 'FIELD pi1_target': '999' } } },
            { key: 'native-chart', section: 'Current', title: 'Native Chart', charts: [chart('Fresh chart values', [12.25, -3.5, 120.75])], template: { sourceSlide: 5, fields: {} } },
            { key: 'repeated-chart', section: 'Continuing', title: 'Independent Chart', charts: [chart('Independent chart values', [91, 92, 93])], template: { sourceSlide: 5, fields: {} } },
            { key: 'table', section: 'Physical', title: 'Native Table', template: { sourceSlide: 4, fields: {}, tables: [{ cells: { '1:1': '112', '1:2': '137', '1:3': '81.8%' } }] } },
            { key: 'absent-chart', section: 'Unavailable', title: 'No Chart', charts: [], template: { sourceSlide: 5, fields: { Title: 'No Available Chart Data' } } },
            { key: 'financial-only', section: 'Program Management', title: 'Other Expenses', template: { sourceSlide: 10, variant: 'financial-only', fields: { Title: 'Other Expenses', 'FIELD obl_target': '123.45', 'FIELD disb_target': '67.89' } } },
        ].map(slide => ({ ...slide, layout: 'overview' }));
        const report = { context, title: 'Synthetic Template Package', slides, fileName: 'fixture', warnings: [] };
        const before = JSON.stringify(report);
        const { default: JSZip } = await import('/node_modules/.vite/deps/jszip.js');
        const testTemplate = await JSZip.loadAsync(Uint8Array.from(atob(base64), c => c.charCodeAt(0)));
        const roots = new DOMParser().parseFromString(await testTemplate.file('_rels/.rels').async('string'), 'application/xml');
        const tracking = roots.createElementNS('http://schemas.openxmlformats.org/package/2006/relationships', 'Relationship');
        tracking.setAttribute('Id', 'synthetic-session'); tracking.setAttribute('Type', 'https://example.invalid/relationships/docMark'); tracking.setAttribute('Target', 'docMetadata/private.xml');
        roots.documentElement.appendChild(tracking);
        testTemplate.file('_rels/.rels', new XMLSerializer().serializeToString(roots)); testTemplate.file('docMetadata/private.xml', '<private>DO_NOT_EXPORT_SESSION_METADATA</private>');
        const blob = await buildTemplateReportPowerPoint(report, await testTemplate.generateAsync({ type: 'arraybuffer' }));
        const buffer = new Uint8Array(await blob.arrayBuffer());
        let binary = ''; for (let i = 0; i < buffer.length; i += 8192) binary += String.fromCharCode(...buffer.subarray(i, i + 8192));
        return { base64: btoa(binary), immutable: JSON.stringify(report) === before, type: blob.type };
    }, bytes.toString('base64'));
    const generated = Buffer.from(result.base64, 'base64');
    await writeFile(path.join(output, 'native-template-report.pptx'), generated);
    const zip = await JSZip.loadAsync(generated);
    const xmlParts = {};
    for (const name of Object.keys(zip.files).filter(name => /\.xml$|\.rels$/.test(name))) xmlParts[name] = await zip.file(name).async('string');
    await check('native template generation preserves input and creates eight slides', () => {
        assert(result.immutable); assert.equal(result.type, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
        assert.equal(Object.keys(xmlParts).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length, 8);
    });
    await check('named editable fields and cohort-specific copies remain independent', () => {
        assert(xmlParts['ppt/slides/slide1.xml'].includes('137'));
        assert(xmlParts['ppt/slides/slide3.xml'].includes('999'));
        assert(!xmlParts['ppt/slides/slide1.xml'].includes('999'));
        assert(xmlParts['ppt/slides/slide2.xml'].includes('Third physical indicator'));
        assert(xmlParts['ppt/slides/slide6.xml'].includes('81.8%'));
    });
    await check('page totals and fresh notes replace stale source metadata', () => {
        for (let i = 1; i <= 8; i++) assert(xmlParts[`ppt/slides/slide${i}.xml`].includes(`${i} / 8`));
        const notes = Object.entries(xmlParts).filter(([name]) => /^ppt\/notesSlides\/[^/]+\.xml$/.test(name));
        assert.equal(notes.length, 8); assert(notes.every(([, text]) => text.includes('synthetic-only') && !text.includes('rfo-02-v1')));
        assert(xmlParts['docProps/app.xml'].includes('>8</Slides>'));
    });
    await check('all package relationships point to existing local parts', () => {
        for (const [name, content] of Object.entries(xmlParts).filter(([name]) => name.endsWith('.rels'))) {
            const refs = [...content.matchAll(/<Relationship\b[^>]+\/>/g)];
            for (const [tag] of refs) {
                if (tag.includes('TargetMode="External"')) continue;
                const target = tag.match(/Target="([^"]+)"/)?.[1]; assert(target);
                const folder = name === '_rels/.rels' ? '' : path.posix.dirname(name).replace(/\/_rels$/, '');
                assert(zip.file(path.posix.normalize(path.posix.join(folder, target))), `${name}: ${target}`);
            }
        }
    });
    await check('duplicated native charts have isolated data and editable workbooks', async () => {
        const charts = Object.entries(xmlParts).filter(([name]) => /^ppt\/charts\/[^/]+\.xml$/.test(name) && /<c:chartSpace/.test(xmlParts[name]));
        assert.equal(charts.length, 2);
        assert(charts.some(([, text]) => text.includes('120.75') && text.includes('-3.5')));
        assert(charts.some(([, text]) => text.includes('>93<') && !text.includes('120.75')));
        const workbooks = Object.keys(zip.files).filter(name => name.startsWith('ppt/embeddings/') && name.endsWith('.xlsx'));
        assert.equal(workbooks.length, 2);
        for (const name of workbooks) {
            const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await zip.file(name).async('nodebuffer'));
            const sheet = workbook.worksheets[0]; assert.equal(sheet.getCell('B1').value, 'Original');
            assert.equal(sheet.getCell('C1').value, 'Second series'); assert(String(sheet.getCell('A6').value).includes('Source: 4KIS'));
        }
    });
    await check('empty charts and unused template slide data are removed', () => {
        assert(!xmlParts['ppt/slides/slide7.xml'].includes('<c:chart'));
        assert(!xmlParts['ppt/presentation.xml'].includes('id="307"'));
        assert(!Object.keys(zip.files).some(name => /^ppt\/slides\/slide(?:9|51)\.xml$/.test(name)));
        assert(!Object.keys(zip.files).some(name => /^docMetadata\/|ppt\/webextensions\//.test(name)));
        assert(!Object.values(xmlParts).some(value => value.includes('DO_NOT_EXPORT_SESSION_METADATA')));
    });
    await check('financial-only cards match the reviewed slide 15 geometry and omit all physical shapes', async () => {
        const shapes = await page.evaluate(text => {
            const doc = new DOMParser().parseFromString(text, 'application/xml');
            const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
            return Object.fromEntries(all(doc, 'sp').map(shape => {
                const name = all(shape, 'cNvPr')[0].getAttribute('name'), offset = all(shape, 'off')[0], extent = all(shape, 'ext')[0];
                return [name, { x: Number(offset.getAttribute('x')), y: Number(offset.getAttribute('y')), width: Number(extent.getAttribute('cx')), height: Number(extent.getAttribute('cy')) }];
            }));
        }, xmlParts['ppt/slides/slide8.xml']);
        for (const [name, x] of [['obl', 502920], ['disb', 4292498], ['variance', 8082076]]) assert.deepEqual(shapes[`Card ${name}`], { x, y: 1874519, width: 3606698, height: 2834640 });
        assert.equal(shapes['FIELD obl_target'].x, 731520); assert.equal(shapes['FIELD obl_target'].width, 3149498);
        assert.equal(shapes['FIELD var_obligation'].y, 2701960); assert.equal(shapes['FIELD var_disbursement'].y, 3378615);
        assert(!Object.keys(shapes).some(name => /^FIELD pi|^Card PI|^FIELD var_physical/.test(name)));
        assert(xmlParts['ppt/slides/slide8.xml'].includes('123.45'));
    });
    console.log(`${passed} native template package checks passed; artifacts=${output}`);
} finally { await browser.close(); await server.close(); }

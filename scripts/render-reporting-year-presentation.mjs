import { createRequire } from 'node:module';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const input = process.argv[2];
if (!input) throw new Error('Provide the verified synthetic report-model JSON path.');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.PLAYWRIGHT_NODE_MODULES || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-1169-0_26.1130.1169.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules', 'playwright'));
const report = JSON.parse(await readFile(input, 'utf8'));
const bytes = await readFile('public/assets/report-template-4kis-v1.pptx');
const output = await mkdtemp(path.join(tmpdir(), '4kis-reporting-year-render-'));
const server = await createServer({ configFile: false, root: process.cwd(), appType: 'custom', server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { noDiscovery: true, include: ['jszip', 'react', 'react/jsx-runtime', 'react/jsx-dev-runtime'], entries: [] } });
server.middlewares.use('/fixture', (_req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Annual presentation render</title>'); });
await server.listen();
let browser;
try {
    browser = await chromium.launch({ headless: true, channel: 'msedge' });
    const page = await browser.newPage();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    await page.goto(`${origin}/fixture`);
    const result = await page.evaluate(async ({ report, base64 }) => {
        const { buildTemplateReportPowerPoint } = await import('/lib/reportTemplatePowerPoint.ts');
        const blob = await buildTemplateReportPowerPoint(report, Uint8Array.from(atob(base64), value => value.charCodeAt(0)).buffer);
        const data = new Uint8Array(await blob.arrayBuffer()); let binary = '';
        for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
        return btoa(binary);
    }, { report, base64: bytes.toString('base64') });
    const file = path.join(output, 'annual-report.pptx');
    await writeFile(file, Buffer.from(result, 'base64'));
    console.log(JSON.stringify({ file, slides: report.slides.length, report: input }));
} finally { await browser?.close(); await server.close(); }

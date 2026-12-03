import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, transformWithEsbuild } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import JSZip from 'jszip';
import { build as bundle } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { createReleaseBuild } from './helpers/release-build.mjs';

const require = createRequire(import.meta.url);
const { SaxesParser } = require('saxes');
const tableRows = xml => {
    const parser = new SaxesParser({ xmlns: false }), rows = [];
    let row, cell, inText = false;
    parser.on('opentag', tag => { if (tag.name === 'a:tr') row = []; if (tag.name === 'a:tc') cell = ''; if (tag.name === 'a:t') inText = true; });
    parser.on('text', value => { if (inText && cell !== undefined) cell += value; });
    parser.on('closetag', tag => { if (tag.name === 'a:t') inText = false; if (tag.name === 'a:tc') { row.push(cell); cell = undefined; } if (tag.name === 'a:tr') { rows.push(row); row = undefined; } });
    parser.write(xml).close(); return rows;
};
const { chromium } = require(path.join(process.env.PLAYWRIGHT_NODE_MODULES || 'C:/Users/joelm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const artifacts = await mkdtemp(path.join(tmpdir(), '4kis-consolidated-ui-'));
const release = createReleaseBuild({ root: process.cwd(), env: {} });
const serve = process.argv.includes('--serve');
const pdfBundle = path.join(artifacts, 'private-pdf-handler.mjs');
await bundle({ entryPoints: ['supabase/functions/_shared/dashboardReportPdf.ts'], bundle: true, platform: 'node', format: 'esm', outfile: pdfBundle,
    banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" },
    plugins: [{ name: 'deno-npm-for-isolated-test', setup(build) { build.onResolve({ filter: /^npm:/ }, args => ({ path: require.resolve(args.path.replace(/^npm:/, '').replace(/@\d[^/]*$/, '')) })); } }],
});
const { createDashboardReportPdfHandler } = await import(pathToFileURL(pdfBundle).href);
let pdfHandler, converterCalls = 0;
const pdfDependencies = { origins: [], converterUrl: undefined, converterToken: 'synthetic-private-token',
    rpc: async (_name, args) => {
        if (String(args.p_id) !== '1' || args.p_password !== 'synthetic-only') throw { code: '42501' };
        return { id: 1, role: 'Super Admin' };
    }, readRole: async () => ({ can_view: true }),
    fetch: async (url, init) => {
        assert.equal(url, 'https://synthetic-private-converter.test/forms/libreoffice/convert');
        assert.deepEqual([...init.body.keys()], ['files']);
        const input = Buffer.from(await init.body.get('files').arrayBuffer());
        await writeFile(path.join(artifacts, 'private-pdf-input.pptx'), input);
        assert((await JSZip.loadAsync(input)).file('ppt/presentation.xml'));
        converterCalls++;
        return new Response('%PDF-1.7\nSynthetic protocol fixture\n%%EOF', { headers: { 'content-type': 'application/pdf' } });
    },
};
const harness = `import React,{useState}from'react';import{createRoot}from'react-dom/client';import DashboardsPage from'/components/DashboardsPage.tsx';import{ouToRegionMap}from'/constants';import'/index.css';import'/styles/main.css';
const year=new Date().getFullYear();
const references=[{id:1,uid:'FS-1',label:'4K Fund',is_active:true},{id:2,uid:'FS-2',label:'Rice',is_active:true}];
const ipos=Array.from({length:21},(_,i)=>({id:i+1,name:'Synthetic IPO '+(i+1),region:ouToRegionMap[i%2?'RPMO 2':'RPMO 1'],location:'Barangay, Municipality, Province '+(i%3+1),ancestralDomainNo:'AD-'+(i%3+1),totalMembers:20,totalFemaleMembers:12,totalMaleMembers:8,isWomenLed:i%2===0,commodities:[]}));
const subprojects=Array.from({length:12},(_,i)=>({id:i+1,uid:'SP-TEST-'+i,name:'Synthetic Subproject '+(i+1),fundingYear:year,operatingUnit:i%2?'RPMO 2':'RPMO 1',tier:'Tier 1',fundType:'Current',fundSourceUid:i%3?'FS-1':'FS-2',status:'Completed',workflow_status:'APPROVED',ipo_id:i+1,indigenousPeopleOrganization:ipos[i].name,estimatedCompletionDate:year+'-08-01',actualCompletionDate:year+'-08-14',actualFemaleBeneficiaries:3,actualMaleBeneficiaries:2,commodities:[{name:'Synthetic Rice',typeName:'Crop',area:2,averageYield:500,actualYield:400,income:200,marketingPercentage:50,foodSecurityPercentage:20}],details:[{id:101+i,type:'Equipment',particulars:'Synthetic Equipment',expenseParticular:'Equipment',uacsCode:'50299030-00',unitOfMeasure:'unit',numberOfUnits:1,pricePerUnit:1000.25,obligationMonth:year+'-07',disbursementMonth:year+'-08',deliveryDate:year+'-08-01',actualDeliveryDate:year+'-08-14',actualNumberOfUnits:1,isCompleted:true,obligations:[{id:i+1,date:year+'-07-01',amount:300.25}],disbursements:[{id:i+101,date:year+'-08-01',amount:200.15}]}]}));
const activities=[{id:101,uid:'ACT-TEST-1',type:'Training',name:'Synthetic Training',fundingYear:year,operatingUnit:'RPMO 1',tier:'Tier 1',fundType:'Current',fundSourceUid:'FS-1',status:'Completed',workflow_status:'APPROVED',participatingIpos:[ipos[0].name],participatingIpoIds:[1],date:year+'-08-01',endDate:year+'-08-01',actualDate:year+'-08-01',targetMaleParticipants:10,targetFemaleParticipants:10,actualMaleParticipants:7,actualFemaleParticipants:8,expenses:[]}];
activities.forEach(row=>{row.component='Social Preparation'});
subprojects.forEach(row=>{row.subprojectCommodities=row.commodities;delete row.commodities;row.actualPWD=0;row.actualYouth=2});
activities.forEach(row=>{row.participating_ipo_ids=row.participatingIpoIds;row.participantsMale=10;row.participantsFemale=10;row.actualParticipantsMale=7;row.actualParticipantsFemale=8;row.actualYouth=3;row.actualPWD=1});
const assessments=ipos.map((ipo,i)=>({id:i+1,ipo_id:ipo.id,year,total_score:100,computed_level:5,is_complete:true,answered_question_count:1,required_question_count:1}));
window.reportFixture={actor:{id:1,password:'synthetic-only',role:'Super Admin',operatingUnit:'RPMO 1'},own:false,denyGad:false,denyLod:false,requests:[],scopeCalls:[],failTable:'',delay:0,pdfAvailable:false};
window.reportTables={subprojects,activities,ipos,lod_assessments:assessments,lod_sections:[{id:1,title:'Synthetic Configured Component',weight:100,order:1,is_active:true}],lod_questions:[{id:1,section_id:1,text:'Synthetic Question',weight:100,order:1,is_active:true}],lod_choices:[{id:1,question_id:1,text:'Synthetic Choice',points:100,order:1,is_active:true}],lod_answers:assessments.map(a=>({id:a.id,assessment_id:a.id,question_id:1,choice_id:1,points_earned:100})),lod_level_configs:[1,2,3,4,5].map(level=>({id:level,level,min_score:(level-1)*20,max_score:level*20})),lod_questionnaire_versions:[],gad_pimme_assessments:[{id:1,operating_unit:'RPMO 1',year,total_score:17,answered_count:22,status:'Completed'},{id:2,operating_unit:'RPMO 2',year,total_score:0,answered_count:22,status:'Completed'}]};
const onDataScopeChange=scope=>{window.reportFixture.scopeCalls.push(scope);return Promise.resolve({ok:true})};
function Harness(){const[activePage,setPage]=useState('Physical'),[tick,setTick]=useState(0);window.reportSet=(patch)=>{Object.assign(window.reportFixture,patch);setTick(t=>t+1)};window.reportPage=setPage;return <main className="app-main" data-tick={tick} style={{padding:16}}><DashboardsPage activePage={activePage} subprojects={subprojects} ipos={ipos} trainings={activities} otherActivities={[]} officeReqs={[]} staffingReqs={[]} otherProgramExpenses={[]} marketingPartners={[]} fundSources={references} onDataScopeChange={onDataScopeChange} /></main>};createRoot(document.getElementById('root')).render(<Harness/>);`;
const auth = `const hasAccess=(module)=>{const f=window.reportFixture;return module==='Gender and Development'?!f.denyGad:module==='Level of Development'?!f.denyLod:true};const getVisibilityScope=()=>window.reportFixture.own?'Own OU':'All';export const useAuth=()=>({currentUser:window.reportFixture.actor,hasAccess,getVisibilityScope});`;
const queryClient = `export const supabase={from(table){const filters=[];let orders=[];const run=async(start=0,end=999999)=>{const f=window.reportFixture;f.requests.push({table,filters:structuredClone(filters)});if(f.delay)await new Promise(r=>setTimeout(r,f.delay));if(f.failTable===table)return{data:null,error:{message:'Synthetic read failure'}};let data=(window.reportTables[table]||[]).filter(row=>filters.every(x=>x.kind==='legacy'?row.fundSourceUid==null||row.fundSourceUid==='':x.kind==='in'?x.value.includes(row[x.field]):x.kind==='gte'?row[x.field]>=x.value:x.kind==='lte'?row[x.field]<=x.value:row[x.field]===x.value));for(const x of [...orders].reverse())data=[...data].sort((a,b)=>(a[x.field]>b[x.field]?1:a[x.field]<b[x.field]?-1:0)*(x.ascending?-1:1)*-1);return{data:data.slice(start,end+1),error:null}};const q={select(){return q},order(field,{ascending=true}={}){orders.push({field,ascending});return q},eq(field,value){filters.push({kind:'eq',field,value});return q},in(field,value){filters.push({kind:'in',field,value});return q},gte(field,value){filters.push({kind:'gte',field,value});return q},lte(field,value){filters.push({kind:'lte',field,value});return q},or(){filters.push({kind:'legacy'});return q},abortSignal(){return q},range(start,end){return run(start,end)},then(resolve,reject){return run().then(resolve,reject)}};return q}};`;
const irrelevant = new Set(['NutritionDashboard', 'SCADDashboard', 'AgriculturalInterventionsDashboard', 'CommodityDashboard', 'AwardsRankingsDashboard']);
const server = await createServer({ configFile: false, root: process.cwd(), cacheDir: path.join(artifacts, 'node_modules/.vite'), appType: 'custom',
    server: { host: '127.0.0.1', port: serve ? Number(process.env.FOURKIS_PREVIEW_PORT || 3046) : 0, strictPort: serve },
    define: { __FOURKIS_BUILD__: JSON.stringify(release.manifest), __FOURKIS_RELEASES__: JSON.stringify(release.catalog), 'import.meta.env.VITE_SUPABASE_URL': 'window.location.origin', 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic-anon-key') },
    resolve: { alias: { '@': process.cwd() } },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'lucide-react', 'recharts', 'date-fns', 'pptxgenjs', 'jszip', 'exceljs'], entries: [] },
    plugins: [{ name: 'isolated-consolidated-report', enforce: 'pre',
        resolveId(id) {
            if (id === '/report-harness.tsx') return '\0report-harness.tsx';
            const normalized = id.replace(/\\/g, '/');
            if (normalized.endsWith('/contexts/AuthContext')) return '\0report-auth';
            if (normalized.endsWith('/supabaseClient')) return '\0report-db';
            if (irrelevant.has(path.posix.basename(normalized))) return '\0report-unused.tsx';
        },
        load(id) {
            if (id === '\0report-harness.tsx') return transformWithEsbuild(harness, 'report-harness.tsx', { loader: 'tsx', jsx: 'automatic' });
            if (id === '\0report-auth') return auth;
            if (id === '\0report-db') return queryClient;
            if (id === '\0report-unused.tsx') return 'export default()=>null;';
        },
        configureServer(vite) { vite.middlewares.use(async (req, res, next) => {
            if (req.url === '/functions/v1/dashboard-report-pdf') {
                try {
                    const chunks = []; for await (const chunk of req) chunks.push(chunk);
                    const request = new Request('http://' + req.headers.host + req.url, { method: req.method, headers: req.headers, body: Buffer.concat(chunks) });
                    const response = await pdfHandler(request);
                    res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
                } catch (error) { res.statusCode = 500; res.end('Synthetic endpoint failure'); console.error(error); }
                return;
            }
            if (req.url !== '/fixture') return next();
            res.setHeader('Content-Type', 'text/html');
            res.end(await vite.transformIndexHtml('/fixture', '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>4KIS Consolidated Report Local Verification</title></head><body><div id="root"></div><script type="module" src="/report-harness.tsx"></script></body></html>'));
        }); },
    }, react(), tailwindcss()],
});
let browser;
try {
    await server.listen();
    const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
    pdfDependencies.origins = [origin]; pdfHandler = createDashboardReportPdfHandler(pdfDependencies);
    if (serve) { console.log(`Synthetic consolidated report preview: ${origin}/fixture`); await new Promise(() => {}); }
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const errors = [], network = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!request.url().startsWith(origin) && !request.url().startsWith('data:') && !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(request.url())) network.push(request.url()); });
    await page.goto(origin + '/fixture');
    await page.waitForFunction(() => typeof window.reportPage === 'function');
    const open = async () => { await page.getByRole('button', { name: 'Download Report', exact: true }).click(); await page.getByRole('dialog', { name: 'Download Report' }).waitFor(); };
    const close = async () => { await page.getByRole('button', { name: 'Close report download' }).click(); await page.getByRole('dialog', { name: 'Download Report' }).waitFor({ state: 'detached' }); };
    const generated = [];
    for (const source of ['Physical', 'Financial', 'GAD', 'IPO Level of Development', 'Farm Productivity and Income']) {
        await page.evaluate(source => window.reportPage(source), source);
        await page.getByRole('button', { name: 'Download Report', exact: true }).waitFor();
        await page.waitForFunction(() => !document.querySelector('button[disabled] .btn-text')?.textContent?.includes('Download Report'));
        await open();
        const exportDialog = page.getByRole('dialog', { name: 'Download Report' });
        assert.equal(await exportDialog.getByLabel('Reporting Year', { exact: true }).count(), 1);
        for (const label of ['Operating Unit', 'Tier', 'Fund Source']) assert.equal(await exportDialog.getByRole('button', { name: label, exact: true }).count(), 1);
        assert.equal(await exportDialog.getByText('Physical Reporting Month', { exact: true }).count(), 0);
        const pendingDownload = page.waitForEvent('download', { timeout: 120_000 });
        await page.getByRole('button', { name: 'Download', exact: true }).click();
        const download = await pendingDownload;
        const target = path.join(artifacts, source.replaceAll(' ', '-') + '.pptx');
        await download.saveAs(target);
        const zip = await JSZip.loadAsync(await readFile(target));
        const slideFiles = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
        const xml = (await Promise.all(slideFiles.map(name => zip.file(name).async('string')))).join('\n');
        for (const text of ['Physical Performance', 'Financial Performance', 'GAD Financial Attribution', 'Level of Development', 'Production and Food Security']) assert(xml.includes(text), `${source}:${text}`);
        assert(!xml.includes('synthetic-only'), 'Account proof must not enter report');
        assert(!xml.includes('Synthetic Rice'), 'Commodity detail rows stay in the dashboard, not the overview deck');
        assert(xml.includes('4.80 MT'), 'FPI overview retains aggregated actual crop yield');
        assert(xml.includes('Training Actual Participants'), 'GAD includes the recorded training sex distribution');
        assert(xml.includes('<a:tbl>'), 'Annual presentation retains native template summary tables');
        assert(slideFiles.length > 17 && slideFiles.length < 70, 'Conditional annual slides follow the template instead of item-level detail lists');
        assert(!xml.includes('Synthetic IPO '), 'Per-IPO monitoring and membership records are not exported');
        assert(!xml.includes('Cagayan Valley Region'), 'Sample regional title must not carry over');
        generated.push({ source, slides: slideFiles.length, path: target });
        await close();
    }
    assert(generated.every(row => row.slides === generated[0].slides), 'same scope yields same slide inventory');
    await open();
    await page.getByLabel('PDF (.pdf)', { exact: true }).check();
    await page.getByRole('alert').filter({ hasText: 'PDF export is unavailable' }).waitFor();
    assert(await page.getByRole('button', { name: 'Download', exact: true }).isDisabled(), 'unconfigured PDF cannot upload data');
    await close();
    pdfDependencies.converterUrl = 'https://synthetic-private-converter.test';
    await open();
    await page.getByLabel('PDF (.pdf)', { exact: true }).check();
    await page.waitForFunction(() => !document.querySelector('.dashboard-report-dialog button[type="submit"]')?.disabled);
    const pdfDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    const pdf = await pdfDownload; await pdf.saveAs(path.join(artifacts, 'protocol-output.pdf'));
    assert.equal(converterCalls, 1, 'UI uses authenticated private endpoint with native generated PPTX');
    await close();
    await open();
    await page.evaluate(() => window.reportSet({ failTable: 'subprojects' }));
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: /report could not be generated|Synthetic read failure/i }).waitFor();
    await page.evaluate(() => window.reportSet({ failTable: '' }));
    await close();
    await open();
    await page.evaluate(() => window.reportSet({ delay: 300 }));
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    await page.evaluate(() => window.reportSet({ denyGad: true }));
    await page.getByRole('alert').filter({ hasText: 'Your filters or access changed' }).waitFor();
    assert(await page.getByRole('button', { name: 'Generating...', exact: true }).isDisabled());
    await close();
    await page.evaluate(() => window.reportSet({ delay: 0, denyGad: false }));
    await page.getByRole('button', { name: 'Operating Unit', exact: true }).click();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByRole('checkbox', { name: 'RPMO 1', exact: true }).check();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.evaluate(() => window.reportPage('Financial'));
    await open();
    const singleDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    const single = await singleDownload;
    const singlePath = path.join(artifacts, 'Single-OU-Financial.pptx'); await single.saveAs(singlePath);
    const singleZip = await JSZip.loadAsync(await readFile(singlePath));
    const singleText = (await Promise.all(Object.keys(singleZip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).map(name => singleZip.file(name).async('string')))).join('\n');
    assert(singleText.includes('6,001.50'), 'single-OU financial allocation uses exactly six scoped subprojects');
    const rows = tableRows(await singleZip.file('ppt/slides/slide4.xml').async('string'));
    assert.deepEqual(rows.find(row => row[0] === 'Subprojects')?.slice(1, 3), ['6', '6'], 'single-OU financial entry point also scopes physical accomplishments');
    assert(!singleText.includes('RPMO 2'), 'other OU data must not appear in shared sections');
    await close();
    for (const width of [1440, 820, 390, 320]) {
        await page.setViewportSize({ width, height: width < 600 ? 667 : 900 });
        await open();
        const dialog = page.getByRole('dialog', { name: 'Download Report' });
        const bounds = await dialog.boundingBox();
        assert(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
        assert(bounds.y >= 0 && bounds.y + bounds.height <= (width < 600 ? 667 : 900) + 1);
        await page.getByRole('button', { name: 'Download', exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(artifacts, `dialog-${width}.png`) });
        await close();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(network, [], 'no production/business requests; existing static font requests are allowed');
    await writeFile(path.join(artifacts, 'receipt.json'), JSON.stringify({ generated, errors, network }, null, 2));
    console.log(`PASS all five real dashboard entry points, full PPTX downloads, private PDF protocol, empty configuration, error, access change and four responsive layouts. Artifacts: ${artifacts}`);
} catch (failure) {
    const page = browser?.contexts()[0]?.pages()[0];
    if (page) {
        await page.screenshot({ path: path.join(artifacts, 'failure.png') }).catch(() => {});
        console.error('Visible alerts:', await page.getByRole('alert').allTextContents());
    }
    console.error(`UI artifacts: ${artifacts}`);
    throw failure;
} finally { await browser?.close(); await server.close(); }

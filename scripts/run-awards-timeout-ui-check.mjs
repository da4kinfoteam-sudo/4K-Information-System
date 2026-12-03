import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createAwardsBrowserFixture} from './awards-browser-fixture.mjs';

const require=createRequire(import.meta.url),{chromium}=require(path.join(process.env.PLAYWRIGHT_NODE_MODULES||'C:/Users/joelm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const output=await mkdtemp(path.join(tmpdir(),'4kis-awards-timeout-ui-')),fixture=await createAwardsBrowserFixture(output),results=[];
let browser,page,mode='timeout',release,previewRequests=0;
const timeout={error:'The request took too long to complete. Retry without changing your request.',code:'TIMEOUT'},capacity={error:'This selection exceeds the supported processing limit. Choose a smaller selection.',code:'CAPACITY_LIMIT'};
const check=async(name,run)=>{await run();results.push({name,status:'PASS'});console.log('PASS '+name);};
try{
    browser=await chromium.launch({channel:'msedge',headless:true});page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[],external=[];
    page.on('pageerror',error=>errors.push(error.message));await page.route('https://**',route=>{external.push(route.request().url());return route.abort();});
    await page.route('**/functions/v1/resources',async route=>{
        const body=route.request().postDataJSON();if(body.action!=='awards'||body.operation!=='preview')return route.continue();previewRequests++;
        if(mode==='timeout'||mode==='capacity')return route.fulfill({status:mode==='timeout'?504:413,contentType:'application/json',body:JSON.stringify(mode==='timeout'?timeout:capacity)});
        if(mode==='slow')await new Promise(resolve=>{release=resolve;});
        return route.continue();
    });
    await page.goto(fixture.url);
    await check('timeout keeps successful controller/history usable and never substitutes zero results',async()=>{
        await page.getByRole('alert').getByText(timeout.error,{exact:true}).waitFor();assert(await page.getByRole('button',{name:'Awards Controller',exact:true}).isEnabled());assert(await page.getByRole('button',{name:'Download XLSX',exact:true}).isDisabled());assert.equal(await page.locator('.award-result-table,.award-summary-card').count(),0);
        await page.getByRole('button',{name:'Awards Controller',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Awards Controller',exact:true});await dialog.getByRole('tab',{name:'Result History',exact:true}).click();await dialog.locator('footer').getByRole('button',{name:'Close',exact:true}).click();
        assert.equal((await fixture.db.query('select count(*)::int n from award_calculation_captures')).rows[0].n,0);
        for(const width of [1440,390]){await page.setViewportSize({width,height:850});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(output,'timeout-'+width+'.png')});}
    });
    await check('manual retry suppresses overlapping refresh clicks and recovers the complete real result',async()=>{
        mode='slow';const count=previewRequests;await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('status').filter({hasText:'Loading Awards results'}).waitFor();const refresh=page.getByRole('button',{name:'Refresh Preview',exact:true});assert(await refresh.isDisabled());
        const box=await refresh.boundingBox();for(let i=0;i<3;i++)await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
        assert.equal(previewRequests,count+1);assert.equal(await page.locator('.award-summary-card').count(),0);assert(await page.getByRole('button',{name:'Download XLSX',exact:true}).isDisabled());
        assert.equal(typeof release,'function');mode='healthy';release();await page.locator('.award-summary-card').first().waitFor();assert.equal(await page.locator('.award-summary-card').count(),3);assert(await refresh.isEnabled());assert(await page.getByRole('button',{name:'Download XLSX',exact:true}).isEnabled());assert.equal(previewRequests,count+1);
    });
    await check('capacity failures and year changes cannot reuse an old scope or export stale results',async()=>{
        mode='capacity';await page.getByRole('button',{name:'Refresh Preview',exact:true}).click();await page.getByRole('alert').getByText(capacity.error,{exact:true}).waitFor();assert.equal(await page.locator('.award-result-table,.award-summary-card').count(),0);
        mode='timeout';await page.evaluate(()=>window.year('2025'));await page.getByRole('alert').getByText(timeout.error,{exact:true}).waitFor();assert.equal(await page.locator('.award-result-table,.award-summary-card').count(),0);assert(await page.getByRole('button',{name:'Download XLSX',exact:true}).isDisabled());
        mode='healthy';await page.evaluate(()=>window.year('2024'));await page.locator('.award-summary-card').first().waitFor();assert.equal(await page.getByRole('alert').count(),0);
        assert.equal((await fixture.db.query('select count(*)::int n from award_result_versions')).rows[0].n,0);assert.equal((await fixture.db.query('select count(*)::int n from award_mutation_requests')).rows[0].n,0);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    });
    await writeFile(path.join(output,'results.json'),JSON.stringify({results,previewRequests,errors,external,limitations:['Loopback real gateway/SQL fixture; fault responses injected only for preview. No hosted operations.']},null,2));
    console.log(`${results.length} Awards timeout/recovery UI checks passed. ${output}`);
}catch(error){if(page)await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});console.error(output);throw error;}
finally{release?.();await browser?.close();await fixture.close();}

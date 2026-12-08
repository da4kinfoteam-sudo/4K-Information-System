import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createHttpFixture, harnessImports, finish, state, browserCall } from './helpers/dcf-revision-http-fixture.mjs';
import { insertParent, domains, fingerprints } from './helpers/dcf-revision-fixture.mjs';

// Reuse the exact App route JSX and deletion callback, not a hand-wired component substitute.
const source = await readFile('App.tsx', 'utf8');
const ast = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declarations = new Map(), routes = new Map();
function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) declarations.set(node.name.text, node.getText(ast));
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(ast) === 'ActivitiesComponent') {
        let clause = node.parent; while (clause && !ts.isCaseClause(clause)) clause = clause.parent;
        assert(clause); routes.set(clause.expression.text, node.getText(ast));
        assert(node.attributes.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.getText(ast) === 'onActivitiesDeleted'));
    }
    ts.forEachChild(node, visit);
}
visit(ast); assert.equal(routes.size, 3);
const activityAst = ts.createSourceFile('Activities.tsx', await readFile('components/Activities.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let single;
function findSingle(node) { if (ts.isVariableDeclaration(node) && node.name.getText(activityAst) === 'confirmDelete') single = node.getText(activityAst); ts.forEachChild(node, findSingle); }
findSingle(activityAst); assert(single);
const harness = `${harnessImports}
import {ActivitiesComponent} from './components/Activities';
import {supabase} from './supabaseClient';
import {deleteDcfRecord} from './lib/dcfMutation';
import {removeCachedActivities,writeScopedCache,readScopedCache} from './lib/localScopedCache';
function Harness(){const[records,setRecords]=useState({activities:[]}),[route,setRoute]=useState('/activities'),[epoch,setEpoch]=useState(0),[selectedActivity,setSelectedActivity]=useState(null);
 const currentUser=window.session, activities=records.activities, ipos=[], derivedUacsCodes={},referenceActivities=[],fundSources=[],externalFilters=null;
 const clearExternalFilters=()=>{},ensureDataScope=()=>{},handleSelectIpo=()=>{},handleSelectActivity=()=>{},handleCreateActivity=()=>{},syncResolvedTransferActuals=()=>{};
 const visibleActivities=activities.filter(row=>row.operatingUnit!=='HIDDEN');
 const financialRowsRef=useRef({obligations:[],disbursements:[]}),directRouteCacheRef=useRef(new Map()),ipoLinkedDcfCacheRef=useRef(new Map());
 const setIpoLinkedDcfState=()=>{},setActivityLinkRevision=()=>{};
 const activitiesSync={setLocalData:update=>setRecords(old=>({...old,activities:typeof update==='function'?update(old.activities):update})),upsertLocalData:()=>{throw Error('Unexpected upsert')}};
 const financialObligationsSync={replaceLocalData:rows=>{window.localFinancial.obligations=rows}},financialDisbursementsSync={replaceLocalData:rows=>{window.localFinancial.disbursements=rows}};
 const setActivities=()=>{throw Error('Unexpected database-writing setter')};
 const ${declarations.get('handleActivitiesDeleted')};
 const onActivitiesDeleted=ids=>{window.fixture.confirmations.push(ids);handleActivitiesDeleted(ids)};
 const deleteInFlight=useRef(false),requests=useRef(new Map());
 window.singleDelete=async id=>{const itemToDelete=records.activities.find(row=>row.id===id),canDeleteActivityByPolicy=()=>({allowed:window.session.role!=='Guest'}),ensureDecisionAllowed=async d=>d.allowed;
 const getLastOverrideReason=()=> 'Synthetic single delete',setIsDeleteModalOpen=()=>{},setItemToDelete=()=>{};
 const requestFor=key=>{if(!requests.current.has(key))requests.current.set(key,{});return requests.current.get(key)};
 const ${single};await confirmDelete()};
 // Route props reference the production callback name; intercept confirmations without changing its implementation.
 window.localState=()=>({activities:records.activities,selectedActivity,financial:financialRowsRef.current});
 window.openDelete=async(path='/activities')=>{const rows=await fetch('/records').then(r=>r.json());setRecords(rows);setRoute(path);setEpoch(n=>n+1);financialRowsRef.current=window.seedFinancial||{obligations:[],disbursements:[]};window.localFinancial={...financialRowsRef.current};setSelectedActivity(rows.activities[0]||null)};
 window.cacheApi={writeScopedCache,readScopedCache,removeCachedActivities};
 window.addConcurrentRow=row=>activitiesSync.setLocalData(previous=>[...previous,row]);
 return <main key={epoch}>{(()=>{switch(route){${[...routes].map(([path,jsx])=>`case '${path}':return ${jsx.replace('onActivitiesDeleted={handleActivitiesDeleted}','onActivitiesDeleted={onActivitiesDeleted}')};`).join('')}}})()}</main>;
}createRoot(document.getElementById('root')).render(<Harness/>);`;
const policy = `export const useDcfPolicyGuard=()=>({getDeleteDecision:()=>({allowed:window.session.role!=='Guest'}),ensureDecisionAllowed:async d=>d.allowed,getLastOverrideReason:()=> 'Synthetic deletion verification'});`;
const f = await createHttpFixture({ harness, name: 'activity-delete-sync', componentMocks: { 'hooks/useDcfPolicyGuard': policy } });
const { db, page, test } = f;
// Match PostgREST date-only serialization instead of the driver's Date objects.
await page.route('**/records', async route => {
    const data = {};
    for (const domain of domains) data[domain.table] = (await db.query(`select to_jsonb(t) value from ${domain.table} t order by id`)).rows.map(row => row.value);
    await route.fulfill({ json: data });
});
const alerts=[]; page.removeAllListeners('dialog');page.on('dialog',async dialog=>{alerts.push(dialog.message());console.log('Fixture alert: '+dialog.message());await dialog.accept()});
const seed = async (name, type='Activity', extra={}) => {
    // Model historical Completed records which predate automatic budget snapshots.
    // Only synthetic insertion bypasses snapshot creation; the DELETE guard stays enabled.
    await db.exec('alter table activities disable trigger guard_activity_budget_separation');
    try { return await insertParent(db,domains[1],{name,type,isRealignment:true,status:'Completed',actualDate:'2026-12-01',fundingYear:2026,...extra}); }
    finally { await db.exec('alter table activities enable trigger guard_activity_budget_separation'); }
};
const open=async route=>{await page.evaluate(route=>{localStorage.clear();return window.openDelete(route)},route);await page.waitForLoadState('networkidle')};
const select=async names=>{await page.getByRole('button',{name:'Delete multiple activities',exact:true}).click();for(const name of names)await page.getByLabel('Select '+name,{exact:true}).check();await page.getByRole('button',{name:/^Delete \(\d+\)$/}).click();};
const deleted=async id=>Number((await db.query('select count(*) n from activities where id=$1',[id])).rows[0].n)===0;
try{
    const hidden=await seed('Hidden retained record','Activity',{operatingUnit:'HIDDEN'});
    for(const [route,type]of [['/activities','Activity'],['/trainings','Training'],['/other-activities','Activity']])await test(route+': real App wiring deletes Completed Realignment once and preserves hidden/concurrent rows',async()=>{
        const row=await seed('Delete '+route,type);await open(route);
        await select([row.name]);
        await page.evaluate(()=>window.addConcurrentRow({id:987654,name:'Concurrent local row',operatingUnit:'HIDDEN'}));
        const calls=f.calls.filter(c=>c.name==='delete_dcf_record').length;
        const confirmation=page.getByRole('alertdialog').getByRole('button',{name:'Delete',exact:true});
        await confirmation.evaluate(button=>{button.click();button.click()});
        await page.waitForFunction(id=>!window.localState().activities.some(row=>row.id===id),row.id);
        assert(await deleted(row.id));assert.equal(f.calls.filter(c=>c.name==='delete_dcf_record').length,calls+1);
        const local=await page.evaluate(()=>window.localState());assert(local.activities.some(r=>r.id===hidden.id));assert(local.activities.some(r=>r.id===987654));
    });
    await test('failed database delete keeps the local row, then a retry succeeds without extra database writers',async()=>{
        const row=await seed('Failed then retry');await open('/activities');await select([row.name]);
        await db.exec(`create function fixture_delete_failure() returns trigger language plpgsql as $$ begin if old.id=${row.id} then raise exception 'Synthetic delete failure';end if;return old;end $$;create trigger fixture_delete_failure before delete on activities for each row execute function fixture_delete_failure()`);
        const before=await fingerprints(db),count=alerts.length;
        try{await page.getByRole('alertdialog').getByRole('button',{name:'Delete',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[role="alertdialog"]')===null);assert(alerts.length>count);assert.deepEqual(await fingerprints(db),before);assert((await page.evaluate(()=>window.localState().activities)).some(r=>r.id===row.id));}
        finally{await db.exec('drop trigger fixture_delete_failure on activities;drop function fixture_delete_failure()')}
        await select([row.name]);await page.getByRole('alertdialog').getByRole('button',{name:'Delete',exact:true}).click();await page.waitForFunction(id=>!window.localState().activities.some(r=>r.id===id),row.id);assert(await deleted(row.id));
    });
    await test('partial bulk failure reconciles only confirmed IDs',async()=>{
        const a=await seed('Partial A'),b=await seed('Partial B');await open('/activities');await select([a.name,b.name]);
        await db.exec(`create function fixture_partial_failure() returns trigger language plpgsql as $$ begin if old.id=${b.id} then raise exception 'Synthetic partial failure';end if;return old;end $$;create trigger fixture_partial_failure before delete on activities for each row execute function fixture_partial_failure()`);
        try{await page.getByRole('alertdialog').getByRole('button',{name:'Delete',exact:true}).click();await page.waitForFunction(id=>!window.localState().activities.some(r=>r.id===id),a.id);assert(await deleted(a.id));assert(!(await deleted(b.id)));assert((await page.evaluate(()=>window.localState().activities)).some(r=>r.id===b.id));}
        finally{await db.exec('drop trigger fixture_partial_failure on activities;drop function fixture_partial_failure()')}
    });
    await test('confirmed callback removes only matching financial ownership and invalidates only affected user scopes',async()=>{
        const row=await seed('Ledger cache deletion');
        const scope={year:2026,operatingUnit:'All',tier:'All',fundType:'All',canViewAllOus:true,requestedBy:1};
        await page.evaluate(async({row,scope})=>{
            const obligations=[{id:600,parent_id:row.id,entity_type:'activity_expense',amount:10},{id:601,parent_id:row.id,entity_type:'staffing_expense',amount:20}];
            window.seedFinancial={obligations,disbursements:[{id:602,parent_id:row.id,entity_type:'activity_expense',amount:5}]};
            const data={activities:[row],financialObligations:obligations,financialDisbursements:window.seedFinancial.disbursements};
            await window.cacheApi.writeScopedCache(scope,data);await window.cacheApi.writeScopedCache({...scope,requestedBy:2},data);
        },{row,scope});
        await open('/activities');await select([row.name]);await page.getByRole('alertdialog').getByRole('button',{name:'Delete',exact:true}).click();await page.waitForFunction(id=>!window.localState().activities.some(r=>r.id===id),row.id);
        const financial=await page.evaluate(()=>window.localState().financial);assert.deepEqual(financial.obligations.map(r=>r.id),[601]);assert.deepEqual(financial.disbursements,[]);
        await page.waitForFunction(async scope=>(await window.cacheApi.readScopedCache(scope))===null,scope);
        assert(await page.evaluate(scope=>window.cacheApi.readScopedCache({...scope,requestedBy:2}),scope));
    });
    await test('protected budget-history behavior remains intact',async()=>{
        const row=await seed('Protected supplemental history','Activity',{history:[{event:'Supplemental funding approved'}]});await open('/activities');await select([row.name]);
        const count=f.calls.filter(c=>c.name==='delete_dcf_record').length;await page.getByRole('alertdialog').getByRole('button',{name:'Delete',exact:true}).click();await page.waitForLoadState('networkidle');
        assert(!(await deleted(row.id)));assert.equal(f.calls.filter(c=>c.name==='delete_dcf_record').length,count);
    });
    await test('single-delete handler uses the same confirmed App reconciliation',async()=>{
        const row=await seed('Single deletion');await open('/activities');
        await page.evaluate(id=>window.singleDelete(id),row.id);
        assert(await deleted(row.id));assert(!(await page.evaluate(()=>window.localState().activities)).some(item=>item.id===row.id));
    });
    await test('database still rejects frozen records and Guest deletion without modifying stored state',async()=>{
        const frozen=await insertParent(db,domains[1],{name:'Frozen budget',status:'Completed',fundingYear:2026});
        const ordinary=await seed('Guest denial');
        for(const [row,actor,pattern]of [[frozen,1,/Frozen|supplemental/],[ordinary,4,/Guest|permission/]]){
            const base=await state(db,'activities',row.id),before=await fingerprints(db);
            const result=await browserCall(page,'deleteDcfRecord',[{entityType:'activities',parentId:row.id,base,actor:{id:actor,password:'fixture-password'},source:'activities-delete',reason:'Synthetic permission check',request:{}}]);
            assert.match(result.error||'',pattern);assert.deepEqual(await fingerprints(db),before);
        }
    });
    await test('no unexpected runtime errors or external requests',async()=>{assert.deepEqual(f.errors,[]);assert.deepEqual(f.external,[])});
}finally{await f.close()}
finish(f);

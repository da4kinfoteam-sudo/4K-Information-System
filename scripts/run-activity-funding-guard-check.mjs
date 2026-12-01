import assert from 'node:assert/strict';
import { createServer } from 'vite';

const fixture={calls:[],rows:[],recovered:null};
globalThis.activityFundingFixture=fixture;
const server=await createServer({configFile:false,appType:'custom',server:{middlewareMode:true},optimizeDeps:{noDiscovery:true,entries:[]},plugins:[{
    name:'funding-no-hosted-client',enforce:'pre',resolveId(id){if(id.endsWith('/supabaseClient'))return '\0funding-client'},
    load(id){if(id==='\0funding-client')return `export const supabase={rpc:async(name,args)=>{
      const f=globalThis.activityFundingFixture;f.calls.push({name,args});if(name==='budget_target_schedule_capability')return{data:2,error:null};
      const record=f.recovered||{...args.p_changes,id:100+f.rows.length};f.rows.push(record);return{data:{record,financial:{obligations:[],disbursements:[],stages:{}},revisionId:1},error:null};
    },from(){const q={select(){return q},eq(){return q},maybeSingle(){return q},then(resolve){const f=globalThis.activityFundingFixture;f.calls.push({name:'recovery-read'});return Promise.resolve({data:f.recovered,error:null}).then(resolve)}};return q;}};`;},
}]});
try{
    const {getNewActivityFundingError:validate,getActivityBudgetSummary}=await server.ssrLoadModule('/lib/activitySupplementalBudget.ts');
    const {buildRepeatingActivityPayload:build,emptyRepeatingActivityEntry}=await server.ssrLoadModule('/lib/activityRepeatingEntries.ts');
    const {persistRepeatingActivity}=await server.ssrLoadModule('/lib/activityRepeatingPersistence.ts');
    const {persistDcfImportRows,dcfImportBusinessChanges}=await server.ssrLoadModule('/lib/dcfImportPersistence.ts');
    const {buildActivityClonePayload}=await server.ssrLoadModule('/lib/recordCloning.ts');
    const line={id:10,objectType:'MOOE',expenseParticular:'Travel',uacsCode:'502',amount:100,obligationMonth:'2026-01-01',disbursementMonth:'2026-02-01'};
    const actor={id:1,password:'fixture-password'},base={id:1,uid:'FUNDING-FIXTURE',type:'Activity',status:'Proposed',operatingUnit:'NPMO',isSavings:true,expenses:[],participatingIpos:[],participantsMale:0,participantsFemale:0};
    for(const flag of ['isSavings','isRealignment'])for(const type of ['Activity','Training']){
        const parent={...base,isSavings:false,[flag]:true,type};
        for(const expenses of [[],null,undefined,[{...line,amount:0}],[{...line,amount:-1}],[{...line,amount:Infinity}],[{...line,isCancelled:true}],[{...line,fundingOrigin:'SupplementalDraft',supplementStatus:'DRAFT'}],[{...line,fundingOrigin:'Supplemental',supplementUid:'pending',supplementStatus:'PENDING'}]])assert.match(validate({...parent,expenses}),/active expense/);
        assert.equal(validate({...parent,expenses:[line]}),null);
        assert.equal(validate({...parent,expenses:[{...line,amount:'100.50'}]}),null);
        assert.equal(validate({...parent,isSavings:false,isRealignment:false,expenses:[]}),null,'Ordinary unfunded records remain allowed');
    }
    assert.equal(getActivityBudgetSummary(base).supplemental,0);
    const entry={...emptyRepeatingActivityEntry(),date:'2026-01-02'};
    assert.throws(()=>build(base,entry,[],{userName:'Fixture',requiresApprover:false,reservedExpenseIds:new Set()}),/active expense/);
    const full={...base,expenses:[line]},snapshot=JSON.stringify(full),options={userName:'Fixture',requiresApprover:true,reservedExpenseIds:new Set()};
    const a=build(full,entry,[],options),b=build(full,{...entry,key:'second'},[],options);
    assert.equal(validate(a),null);assert.equal(validate(b),null);assert.notEqual(a.expenses[0].id,b.expenses[0].id);assert.equal(a.workflow_status,'PENDING');assert.equal(JSON.stringify(full),snapshot);
    fixture.calls=[];
    await assert.rejects(()=>persistRepeatingActivity({payload:base,uncertain:false},actor),/active expense/);assert.deepEqual(fixture.calls,[]);
    fixture.recovered={...base,id:8};
    assert.equal((await persistRepeatingActivity({payload:base,uncertain:true},actor)).id,8);assert.deepEqual(fixture.calls.map(call=>call.name),['recovery-read'],'An older uncertain save must be reconciled without another INSERT or new validation');
    fixture.recovered=null;
    const clone=buildActivityClonePayload(base,{createdAt:'2026-12-01',encodedBy:'Fixture',requiresApprover:false});
    assert.equal(clone.isSavings,false);assert.equal(clone.isRealignment,false);assert.equal(validate(clone),null,'Clones are independent regular Proposed records, not whole-origin supplemental creates');
    const storage=()=>{const data=new Map();return{data,getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}};
    const importArgs=(store,row)=>({entityType:'activities',fileIdentity:'fixture-file',actor,reason:'Fixture import',storage:store,rows:[row],onConfirmed:()=>{}});
    fixture.calls=[];await assert.rejects(()=>persistDcfImportRows(importArgs(storage(),base)),/active expense/);assert.deepEqual(fixture.calls,[]);
    const result=await persistDcfImportRows(importArgs(storage(),full));assert.equal(result[0].isSavings,true);assert.equal(result[0].expenses[0].amount,100);
    assert.equal(dcfImportBusinessChanges('activities',{...full,isSavings:undefined,isRealignment:undefined}).isSavings,undefined,'Older templates do not invent funding flags');
    const journal=storage(),changes=dcfImportBusinessChanges('activities',base),reason='Fixture import',key=crypto.randomUUID();
    const signature=JSON.stringify({p_entity_type:'activities',p_parent_id:null,p_base:{},p_changes:changes,p_financial:[],p_source:'spreadsheet-import',p_reason:reason,actorId:1});
    journal.setItem('4kis:dcf-import:v1:1:activities:'+encodeURIComponent(base.uid),JSON.stringify({version:1,operation:JSON.stringify(['fixture-file','file-import']),changes,reason,request:{key,signature}}));
    fixture.calls=[];fixture.recovered={...base,id:9};
    assert.equal((await persistDcfImportRows(importArgs(journal,base)))[0].id,9);
    assert.equal(fixture.calls[0].args.p_request_key,key,'Preexisting import journals retain their exact receipt identity');
    console.log('PASS: new Activity/Training Savings/Realignment active-funding guard, zero/nonfinite/cancelled/pending exclusions, ordinary zero budgets, repeating payloads, no-write rejection, uncertain recovery, clone classification, import flag persistence and old-journal replay. Synthetic only.');
}finally{await server.close();delete globalThis.activityFundingFixture;}

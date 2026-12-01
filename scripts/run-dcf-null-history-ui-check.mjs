import assert from 'node:assert/strict';
import { createHttpFixture, harnessImports, state, finish } from './helpers/dcf-revision-http-fixture.mjs';
import { domains, insertParent, fingerprints } from './helpers/dcf-revision-fixture.mjs';

const harness = `${harnessImports}
import {ActivityDetail} from './components/ActivityDetail';
import SubprojectDetail from './components/SubprojectDetail';
import ActivityEdit from './components/ActivityEdit';
const funds=[{uid:'FS-000001',label:'4K Fund',is_active:true}],uacs={MOOE:{Travel:{'502':'Travel expenses'}}};
function Harness(){const[record,setRecord]=useState(null),[type,setType]=useState('activities'),[edit,setEdit]=useState('none'),[key,setKey]=useState(0),[variant,setVariant]=useState('null');
window.openNullHistory=async(next,history='null',funded=false,generic=false)=>{
 const rows=await fetch('/null-history-records').then(r=>r.json());const source=rows[next].find(row=>row.uid===(funded?'FUNDED-':'EMPTY-')+next+(generic?'-Activity':''));
 if(history==='undefined')delete source.history;
 else if(history==='empty')source.history=[];
 else if(history==='valid')source.history=[{date:'2026-01-02',event:'Recorded legacy event',user:'Recorded legacy actor'}];
 else if(history==='mixed')source.history=[null,42,{}, {date:12}, {date:'2026-01-02',event:'Retained valid event',user:'Recorded actor'}];
 else if(history==='object')source.history={event:'Unexpected non-array'};
 else if(history==='crash'){const entry={event:'Recovered legacy event',user:'Recorded actor'};Object.defineProperty(entry,'date',{get(){if(window.crashHistory)throw Error('Synthetic History render failure');return '2026-01-02'}});source.history=[entry];}
 setRecord(source);setType(next);setEdit('none');setVariant(history);setKey(n=>n+1);
};
window.visibleNullRecord=record;
const updated=(row)=>{window.fixture.confirmations.push(row);setRecord(row);setEdit('none')};
return <main data-case={type+':'+variant} style={{padding:16,minWidth:0}} key={key}><style>{'*,*::before,*::after{box-sizing:border-box}'}</style>{record&&(type==='activities'?
 edit==='none'?<ActivityDetail activity={record} ipos={[]} fundSources={funds} uacsCodes={uacs} onUpdateActivity={()=>{}} onSelectIpo={()=>{}} onEdit={setEdit}/>
 :<ActivityEdit mode={edit} activity={record} ipos={[]} fundSources={funds} uacsCodes={uacs} onUpdateActivity={updated} onBack={()=>setEdit('none')} referenceActivities={[{id:1,activity_name:'Subproject Monitoring',component:'Program Management',type:'Activity'}]}/>
 :<SubprojectDetail subproject={record} ipos={[]} onUpdateSubproject={updated} particularTypes={{}} uacsCodes={uacs} commodityCategories={{}} refCommodities={[]} refLivestock={[]} fundSources={funds}/>)}</main>}
createRoot(document.getElementById('root')).render(<Harness/>);`;
const media = `export const getGoogleDriveStatus=async()=>({connected:false});
export const listActivityDriveFiles=async()=>[],listSubprojectDriveFiles=async()=>[];
export const getActivityDriveImageUrl=()=>'',getSubprojectDriveImageUrl=()=>'',formatFileSize=()=>'',getDriveFileDisplayName=file=>file.file_name;
export const deleteActivityDriveFile=()=>{throw Error('Unexpected file write')},deleteSubprojectDriveFile=deleteActivityDriveFile,uploadActivityDriveFile=deleteActivityDriveFile,uploadSubprojectDriveFile=deleteActivityDriveFile,updateActivityDriveFileMetadata=deleteActivityDriveFile,updateSubprojectDriveFileMetadata=deleteActivityDriveFile;
export const DRIVE_GALLERY_IMAGE_ACCEPT='',IPO_DRIVE_FILE_ACCEPT='',isAllowedDriveGalleryImage=()=>false,isAllowedIpoDriveFile=()=>false;`;
const f = await createHttpFixture({name:'null-history-ui',harness,componentMocks:{
    'lib/googleDriveStorage':media,
    'lib/activitySupplementalPersistence':`export const readActivitySupplements=async()=>({activity:window.visibleNullRecord,supplements:[],revisions:[]});export const saveActivitySupplement=()=>{throw Error('Unexpected supplemental write')};`,
    'lib/financialObligationSync':`export const fetchFinancialObligationsForParent=async()=>[];`,
    'hooks/useIpoHistory':`export const useIpoHistory=()=>({addIpoHistory:async()=>{}});`,
    LocationPicker:`import React from 'react';export const parseLocation=()=>({region:'',province:'',municipality:'',barangay:''});export default function LocationPicker({value,onChange}){return React.createElement('input',{'aria-label':'Fixture location',value,onChange:e=>onChange(e.target.value)});}`,
}}),{db,page,test}=f;
await page.route('**/null-history-records',async route=>{
    const data={};for(const type of ['activities','subprojects'])data[type]=(await db.query(`select to_jsonb(t) value from ${type} t order by id`)).rows.map(row=>row.value);
    await route.fulfill({json:data});
});
const open=async(type,variant='null',funded=false,generic=false)=>{
    await page.evaluate(async args=>window.openNullHistory(...args),[type,variant,funded,generic]);
    await page.locator(`main[data-case="${type}:${variant}"]`).waitFor();
    await page.getByRole('button',{name:variant==='crash'?'Retry History':'History',exact:true}).waitFor();
};
const reads=()=>f.calls.filter(call=>call.name==='list_dcf_revisions').length;
try{
    for(const type of ['activities','subprojects'])for(const funded of [false,true]){
        const d=domains.find(domain=>domain.table===type),line=type==='activities'?{id:10,objectType:'MOOE',expenseParticular:'Travel',uacsCode:'502',amount:100,obligationMonth:'2026-01-01',disbursementMonth:'2026-02-01'}
            :{id:10,type:'Input',particulars:'Recorded seed',unitOfMeasure:'pcs',numberOfUnits:2,pricePerUnit:50,deliveryDate:'2026-02-01',obligationMonth:'2026-01-01',disbursementMonth:'2026-02-01'};
        await insertParent(db,d,{uid:(funded?'FUNDED-':'EMPTY-')+type,operatingUnit:'NPMO',history:null,[d.lines]:funded?[line]:[],[d.label]:'Synthetic '+(funded?'funded ':'empty ')+type,location:'Fixture location',status:'Proposed',
            ...(type==='activities'?{type:'Training',fundingYear:2026,date:'2026-01-01',endDate:'2026-01-01',isSavings:true,participantsMale:0,participantsFemale:0,participatingIpos:[],participating_ipo_ids:[],component:'Program Management'}
                :{fundingYear:2026,startDate:'2026-01-01',estimatedCompletionDate:'2026-12-01',subprojectCommodities:[],packageType:'Package 1'})});
    }
    for(const funded of [false,true]){
        const uid=(funded?'FUNDED-':'EMPTY-')+'activities';
        const template=(await db.query('select to_jsonb(t) value from activities t where uid=$1',[uid])).rows[0].value;
        const {id,created_at,updated_at,...metadata}=template;
        await insertParent(db,domains.find(domain=>domain.table==='activities'),{...metadata,uid:uid+'-Activity',type:'Activity'});
    }
    const before=await fingerprints(db);
    for(const type of ['activities','subprojects'])for(const funded of [false,true])for(const variant of ['null','undefined','empty','valid','mixed','object'])await test(`${type} ${funded?'funded':'empty'} ${variant}: real detail stays readable and canonical History remains available`,async()=>{
        const count=reads();await open(type,variant,funded);
        assert.equal(await page.getByRole('button',{name:'History',exact:true}).getAttribute('aria-expanded'),'false');
        assert.equal(reads(),count,'Collapsed History must not fetch');
        assert.equal(await page.getByRole('button',{name:'Edit Details',exact:true}).isEnabled(),true);
        await page.getByRole('button',{name:'History',exact:true}).click();
        await page.getByTitle('View version',{exact:true}).first().waitFor();
        assert.equal(reads(),count+1);
        if(['mixed','object'].includes(variant))await page.getByRole('alert').filter({hasText:'legacy history'}).waitFor();
        if(variant==='mixed')assert.match(await page.getByRole('region',{name:'Revision history',exact:true}).innerText(),/Retained valid event/);
        await page.getByTitle('View version',{exact:true}).first().click();
        await page.getByRole('dialog').getByRole('heading',{name:type==='activities'?'Activity Details':'Project Details',exact:true}).waitFor();
        await page.getByRole('button',{name:'Close version',exact:true}).click();
    });
    for(const funded of [false,true])await test(`generic Activity ${funded?'funded':'empty'}: NULL history does not prevent detail or revision viewing`,async()=>{
        await open('activities','null',funded,true);
        await page.getByRole('button',{name:'History',exact:true}).click();
        await page.getByTitle('View version',{exact:true}).first().waitFor();
        assert.equal(await page.getByRole('button',{name:'Edit Expenses',exact:true}).isEnabled(),true);
    });
    await test('read-only detail/History scenarios preserve every stored record, actual and revision',async()=>assert.deepEqual(await fingerprints(db),before));

    await test('existing empty Savings Training can open Expenses and save unrelated details without new-create restrictions',async()=>{
        await open('activities');
        await page.getByRole('button',{name:'Edit Expenses',exact:true}).click();
        await page.getByRole('button',{name:'Add Expense',exact:true}).waitFor();
        await page.getByRole('button',{name:'Cancel',exact:true}).last().click();
        await page.getByRole('button',{name:'Edit Details',exact:true}).click();
        await page.locator('[name="description"]').fill('Updated unrelated description');
        const current=await page.evaluate(()=>window.visibleNullRecord),original=await state(db,'activities',current.id),c=await page.evaluate(()=>window.fixture.confirmations.length);
        const rawHistory=(await db.query('select history from activities where id=$1',[current.id])).rows[0].history;
        await page.getByRole('button',{name:'Save Changes',exact:true}).click();
        await page.waitForFunction(n=>window.fixture.confirmations.length===n+1,c);
        const saved=await state(db,'activities',current.id);
        assert.equal(saved.record.description,'Updated unrelated description');assert.deepEqual(saved.record.history,original.record.history);assert.deepEqual(saved.record.expenses,[]);assert.deepEqual(saved.financial,original.financial);
        assert.equal((await db.query('select history from activities where id=$1',[current.id])).rows[0].history,rawHistory,'The SQL read view may normalize history; the stored NULL must remain unchanged');
        await page.getByRole('button',{name:'History',exact:true}).waitFor();
    });
    await test('existing empty Savings record accepts a funded expense through its normal Proposed budget editor',async()=>{
        await open('activities');const current=await page.evaluate(()=>window.visibleNullRecord),original=await state(db,'activities',current.id);
        await page.getByRole('button',{name:'Edit Expenses',exact:true}).click();await page.getByRole('button',{name:'Add Expense',exact:true}).click();
        await page.getByRole('combobox',{name:'Expense Particular',exact:true}).fill('Travel');await page.getByRole('option',{name:'Travel',exact:true}).click();
        await page.getByRole('combobox',{name:'UACS Code',exact:true}).fill('502');await page.getByRole('option',{name:'502 - Travel expenses',exact:true}).click();
        const draft=page.locator('.subproject-budget-editor__draft');await draft.getByRole('spinbutton').fill('100');
        for(const stage of ['Obligation','Disbursement']){
            await draft.getByRole('button',{name:'Add '+stage+' Target',exact:true}).click();
            await draft.getByRole('button',{name:new RegExp(stage+' target month')}).click();
            await page.getByRole('button',{name:'Jan 2026',exact:true}).click();
            await draft.getByLabel(new RegExp(stage+' target amount')).fill('100');
        }
        await page.getByRole('button',{name:'Apply',exact:true}).click();
        const callbacks=await page.evaluate(()=>window.fixture.confirmations.length);
        await page.getByRole('button',{name:'Save Changes',exact:true}).click();await page.waitForFunction(n=>window.fixture.confirmations.length===n+1,callbacks);
        const saved=await state(db,'activities',current.id);
        assert.equal(saved.record.id,current.id);assert.equal(saved.record.uid,current.uid);assert.equal(saved.record.isSavings,true);
        assert.equal(saved.record.expenses.length,1);assert.equal(saved.record.expenses[0].amount,100);
        assert.deepEqual(saved.financial.obligations,original.financial.obligations);assert.deepEqual(saved.financial.disbursements,original.financial.disbursements);
        assert.equal((await db.query('select history from activities where id=$1',[current.id])).rows[0].history,null);
    });
    await test('History render boundary contains unexpected failure, retries and keeps permitted edit actions available',async()=>{
        await page.evaluate(()=>window.crashHistory=true);await open('activities','crash');
        await page.getByRole('alert').filter({hasText:'Other record details are still available'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Edit Expenses',exact:true}).isEnabled(),true);
        assert.equal(await page.getByRole('button',{name:'Edit Details',exact:true}).isEnabled(),true);
        await page.evaluate(()=>window.crashHistory=false);
        const count=reads();await page.getByRole('button',{name:'Retry History',exact:true}).click();
        await page.getByRole('button',{name:'History',exact:true}).waitFor();assert.equal(reads(),count);
    });
    await test('responsive detail and History diagnostics remain contained',async()=>{
        for(const width of [1440,390]){
            await page.setViewportSize({width,height:900});await open('activities','mixed');
            await page.getByRole('button',{name:'History',exact:true}).click();
            await page.getByRole('alert').filter({hasText:'Some legacy history'}).waitFor();
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
            await page.screenshot({path:`${f.artifacts}/history-${width}.png`,fullPage:true});
        }
    });
    await test('no external requests, direct business writes or unhandled render errors',async()=>{assert.deepEqual(f.external,[]);assert.deepEqual(f.errors,[])});
}finally{await f.close();}
finish(f);

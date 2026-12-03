import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHmac,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createNativePostgresFixture} from './helpers/dcf-native-postgres-fixture.mjs';
import {createDcfRevisionFixture,domains,insertParent,securityFingerprint} from './helpers/dcf-revision-fixture.mjs';
import {defaultAnnualPolicy} from '../lib/awardAnnualPolicy.ts';
import {bundleAwardsCalculator} from './helpers/awards-calculator-bundle.mjs';

const runtime=path.join(tmpdir(),'4kis-resources-native-driver');
const native=await createNativePostgresFixture({driverRuntime:runtime,postgresRuntime:runtime}),db=native.primary;
const results=[],evidence={server:native.server,results,limitations:['Synthetic national fixture and modeled legacy DDL; no production operations.']};
const migration='202612010001_awards_source_capture_performance.sql';
const apiOnly=process.argv.includes('--api-only');
let rest,restOutput='',restExit;
const sqlCall=async(name,args)=>(await db.query(`select public.${name}(${Object.keys(args).map((key,i)=>`${key}=>$${i+1}`).join(',')}) value`,Object.values(args).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v))).rows[0].value;
const check=async(name,run)=>{await run();results.push({name,status:'PASS'});console.log('PASS '+name);};
const scope={ous:null,tiers:['Tier 1'],fundTypes:['Current'],fundSources:null,sourceFundYears:['2026']};
const normalize=selection=>sqlCall('award_normalize_scope',{p_actor:{visibility:'All OUs'},p_scope:selection});
const document=selection=>sqlCall('award_source_document',{p_year:2026,p_scope:selection});
const businessFingerprint=async()=> (await db.query(`select jsonb_object_agg(name,value) value from (
 ${[...domains.map(d=>d.table),'financial_obligations','financial_disbursements','award_manual_scores','award_ranking_settings','budget_item_transfers','repository_entries','reportorial_periods'].map(name=>`select '${name}' name,md5(coalesce((select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text from ${name} t),'[]')) value`).join(' union all ')}
 ) tables`)).rows[0].value;
async function freePort(){const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
try{
    console.log('Native fixture '+native.artifacts);
    await createDcfRevisionFixture({seed:false,database:db});
    for(const file of ['202611030002_dcf_revision_mutations.sql','202611200001_resources_foundation.sql','202611200002_resources_workflows.sql','202611200003_resources_reads.sql','202606290001_award_rankings.sql','202611250002_awards_versioned_results.sql','202611250003_awards_source_capture.sql','202611260001_awards_controller_privacy.sql'])await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
    await db.exec("set statement_timeout='60s';set work_mem='4MB';");
    let checkHeadroom=async()=>{};
    if(!apiOnly){
    const ous=['NPMO','RPMO CAR',...Array.from({length:13},(_,i)=>'RPMO '+(i+1))].filter(ou=>ou!=='RPMO 4');ous.push('RPMO 4A','RPMO 4B','RPMO NIR');
    const wide=JSON.stringify([{date:'2026-01-01',event:'Historical display-only note '+ 'fixture '.repeat(8192),user:'Fixture'}]);
    // 1,962 approved parents across all five DCF types, with wide legacy history,
    // independent schedules and central/embedded actuals. No external data input.
    for(const [domain,count] of [[domains[0],473],[domains[1],1128],[domains[2],120],[domains[3],120],[domains[4],121]]){
        console.log('Seeding '+domain.table+' '+count);
        const item={id:10,amount:100,numberOfUnits:1,pricePerUnit:100,expenseParticular:'Travel',objectType:'MOOE',uacsCode:'502',deliveryDate:'2026-10-01',obligationMonth:'2026-09-01',disbursementMonth:'2026-10-01',targetScheduleVersion:2,targetObligationSchedules:[{id:'o1',month:'2026-09-01',amount:100}],targetDisbursementSchedules:[{id:'d1',month:'2026-10-01',amount:100}],obligations:[{id:'same-o',date:'2026-09-01',amount:100}],disbursements:[{id:'same-d',date:'2026-10-01',amount:50}]};
        const extra=domain.table==='activities'?{type:'Training',component:'Social Preparation',date:'2026-10-01',actualDate:'2026-10-01',participating_ipo_ids:[1],expenses:[item,{...item,id:11}]}
            :domain.table==='subprojects'?{ipo_id:1,details:[item,{...item,id:11}],estimatedCompletionDate:'2026-10-01',actualCompletionDate:'2026-10-01'}
            :domain.table==='staffing_requirements'?{annualSalary:100,expenses:[item],physicalDeliveryDate:'2026-10-01',actualDate:'2026-10-01'}
            :domain.table==='office_requirements'?{numberOfUnits:1,pricePerUnit:100,physicalDeliveryDate:'2026-10-01',actualDate:'2026-10-01'}
            :{amount:100,physicalDeliveryDate:'2026-10-01',actualDate:'2026-10-01'};
        const record={uid:'SYNTHETIC-'+domain.table,operatingUnit:'NPMO',fundType:'Current',tier:'Tier 1',status:'Completed',fundSourceUid:'FS-000001',fundSource:'4K Fund',[['subprojects','activities'].includes(domain.table)?'fundingYear':'fundYear']:2026,...extra};
        await db.query(`insert into ${domain.table} select (jsonb_populate_record(null::${domain.table},$1::jsonb||jsonb_build_object('id',g,'uid',$2||g,'operatingUnit',($3::jsonb->>((g-1)%$4::int)),'history',$5::jsonb))).* from generate_series(1000,999+$6::int) g`,[JSON.stringify(record),record.uid,JSON.stringify(ous),ous.length,wide,count]);
    }
    await db.exec(`insert into ipos(id,name,"operatingUnit") select g,'Additional fixture IPO '||g,'NPMO' from generate_series(2,800) g;
      insert into financial_obligations(entity_type,parent_id,item_id,obligation_date,amount) select 'activity_expense',id,'10','2026-09-01',100 from activities where id%3=0;
      insert into financial_disbursements(entity_type,parent_id,item_id,disbursement_date,amount) select 'activity_expense',id,'10','2026-10-01',25 from activities where id%3=0;
      insert into financial_disbursements(entity_type,parent_id,item_id,disbursement_date,amount) select 'activity_expense',id,'10','2026-10-01',25 from activities where id%3=0;
      insert into budget_item_transfers(id,request_key,source_type,source_id,destination_id,selected_item_ids,selected_items_snapshot,source_snapshot,source_actual_remainder,destination_actuals,destination_metadata,reason,actor_id,actor_name,status,resolved_at)
      select gen_random_uuid(),gen_random_uuid(),'activity',g,g+1,array['10'],'[]','{}','{}','{}','{}','Fixture transfer',1,'Fixture','applied','2026-10-01' from generate_series(1000,1100,2) g;
      analyze;`);
    const normalized=await normalize(scope),beforeBusiness=await businessFingerprint();
    const original=(await db.query("select pg_get_functiondef('award_source_document(integer,jsonb)'::regprocedure) definition")).rows[0].definition;
    await db.exec(original.replace('public.award_source_document(', 'public.fixture_old_award_source_document('));
    const beforeSecurity=await securityFingerprint(db);
    const profiles={};
    async function profile(name){const result=(await db.query(`explain(analyze,buffers,format json) select jsonb_array_length(public.${name}(2026,$1)->'records')`,[JSON.stringify(normalized)])).rows[0]['QUERY PLAN'][0];return {milliseconds:result['Execution Time'],tempRead:result.Plan['Temp Read Blocks'],tempWritten:result.Plan['Temp Written Blocks']};}
    profiles.before=await profile('fixture_old_award_source_document');console.log('BEFORE '+JSON.stringify(profiles.before));
    const oldDocument=await sqlCall('fixture_old_award_source_document',{p_year:2026,p_scope:normalized});
    assert.equal(oldDocument.records.length,1962);assert.equal(oldDocument.transferLinks.length,51);
    await db.exec(await readFile('supabase/migrations/'+migration,'utf8'));
    await check('corrective installation preserves business data and existing function/table authorization',async()=>{
        assert.deepEqual(await businessFingerprint(),beforeBusiness);
        const after=await securityFingerprint(db);
        // Function proconfig timeout additions are the only security-adjacent change.
        const timed=['award_capture_sources','award_refresh_capture','award_commit_calculated'];
        const comparable={...after,functions:after.functions.map(f=>timed.includes(f.proname)?{...f,proconfig:f.proconfig.filter(value=>!value.startsWith('statement_timeout='))}:f)};
        assert.deepEqual(comparable,beforeSecurity);
        const functions=(await db.query("select proname,proconfig from pg_proc where pronamespace='public'::regnamespace and proname in ('award_capture_sources','award_refresh_capture','award_commit_calculated')")).rows;
        assert.equal(functions.length,3);for(const f of functions)assert(f.proconfig.includes('statement_timeout=30s'));
    });
    await check('national source values, order, references, duplicate actuals, transfer links and hash are identical',async()=>{
        const current=await document(normalized);assert.deepEqual(current,oldDocument);
        const hashes=(await db.query('select resource_digest($1::jsonb::text) a,resource_digest($2::jsonb::text) b',[JSON.stringify(current),JSON.stringify(oldDocument)])).rows[0];assert.equal(hashes.a,hashes.b);evidence.sourceHash=hashes.a;
    });
    await check('own/single/multiple funding selections preserve the complete old source contract',async()=>{
        for(const selected of [{...scope,ous:['RPMO 1']},{...scope,ous:['RPMO 1','RPMO 2'],fundSources:['FS-000001']},{...scope,sourceFundYears:['2025','2026'],tiers:null},{...scope,fundSources:['__unspecified_fund_source__']}]){
            const s=await normalize(selected);assert.deepEqual(await document(s),await sqlCall('fixture_old_award_source_document',{p_year:2026,p_scope:s}));
        }
    });
    profiles.after=await profile('award_source_document');evidence.profiles=profiles;console.log('AFTER '+JSON.stringify(profiles.after));
    checkHeadroom=()=>check('national source improves within the verified allowance without higher memory or limits',async()=>{
        assert(profiles.after.milliseconds<30000,JSON.stringify(profiles));assert(profiles.after.milliseconds<profiles.before.milliseconds,JSON.stringify(profiles));assert(profiles.after.tempRead<profiles.before.tempRead,JSON.stringify(profiles));
        evidence.headroom={targetMilliseconds:5000,achieved:profiles.after.milliseconds<5000,reviewDecision:'User approved preparation for review with measured timing disclosed on 2026-12-01; production deployment not authorized.'};
        if(!evidence.headroom.achieved)console.log('LIMITATION Five-second target unmet; measured timing explicitly accepted for review, not production deployment.');
        assert.equal((await db.query('show work_mem')).rows[0].work_mem,'4MB');
    });
    }else await db.exec(await readFile('supabase/migrations/'+migration,'utf8'));

    const clean=await insertParent(db,domains[0],{uid:'API-CLEAN',operatingUnit:'NPMO',fundingYear:2026,fundType:'Current',tier:'Tier 2',status:'Completed',estimatedCompletionDate:'2026-10-01',actualCompletionDate:'2026-10-01',details:[{id:10,amount:100,numberOfUnits:1,pricePerUnit:100}]});
    await db.query("insert into financial_obligations(entity_type,parent_id,item_id,obligation_date,amount) values('subproject_detail',$1,'10','2026-09-01',100)",[clean.id]);
    await db.query("insert into financial_disbursements(entity_type,parent_id,item_id,disbursement_date,amount) values('subproject_detail',$1,'10','2026-10-01',50)",[clean.id]);
    const token=(await sqlCall('resource_start_session',{p_identifier:'admin',p_password:'fixture-password'})).token,cleanScope={ous:['NPMO'],tiers:['Tier 2']};
    const controller=await sqlCall('award_read_controller',{p_session:token,p_year:2026,p_scope:cleanScope});
    await sqlCall('award_save_controller',{p_session:token,p_year:2026,p_scope:cleanScope,p_settings:controller.settings,p_manual:[],p_policy:{...defaultAnnualPolicy(2026),mode:'Cutoff',transitionApproved:true},p_expected_version:controller.controller_version,p_request_id:randomUUID(),p_reason:'Disposable API policy'});
    await db.exec(`create role fixture_authenticator login noinherit;grant service_role,anon to fixture_authenticator;alter role fixture_authenticator set statement_timeout='8s';
      create function public.fixture_slow_default() returns boolean language plpgsql as $$begin perform pg_sleep(8.2);return true;end $$;grant execute on function public.fixture_slow_default() to service_role;
      alter function public.award_source_document(integer,jsonb) rename to fixture_source_actual;
      create function public.award_source_document(p_year integer,p_scope jsonb) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$begin return fixture_source_actual(p_year,p_scope);end $$;
      revoke all on function public.award_source_document(integer,jsonb) from public,anon,authenticated;grant execute on function public.award_source_document(integer,jsonb) to service_role;`);
    const port=await freePort(),secret='disposable-postgrest-test-secret-at-least-32-characters';
    const jwtPart=value=>Buffer.from(JSON.stringify(value)).toString('base64url'),unsigned=jwtPart({alg:'HS256',typ:'JWT'})+'.'+jwtPart({role:'service_role',exp:Math.floor(Date.now()/1000)+600});
    const jwt=unsigned+'.'+createHmac('sha256',secret).update(unsigned).digest('base64url');
    const binary=process.env.POSTGREST_TEST_BINARY||path.join(tmpdir(),'4kis-postgrest-14.5-runtime','postgrest.exe');
    rest=spawn(binary,[],{windowsHide:true,env:{...process.env,PGRST_DB_URI:`postgres://fixture_authenticator@127.0.0.1:${native.server.port}/postgres`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:secret,PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(port),PGRST_DB_POOL:'3',PGRST_LOG_LEVEL:'error'},stdio:['ignore','pipe','pipe']});
    rest.stdout.on('data',data=>restOutput+=data);rest.stderr.on('data',data=>restOutput+=data);rest.on('error',error=>{restExit=error;});rest.on('exit',code=>{restExit=code;});
    const base='http://127.0.0.1:'+port;
    for(let i=0;i<100;i++){if(restExit!==undefined)throw Error('Local PostgREST failed: '+restExit+' '+restOutput);try{if((await fetch(base)).ok)break;}catch{}await delay(100);}
    const api=async(name,args={})=>{const start=performance.now(),response=await fetch(base+'/rpc/'+name,{method:'POST',headers:{Authorization:'Bearer '+jwt,'content-type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(35000)});return {status:response.status,body:await response.json(),milliseconds:performance.now()-start};};
    await check('actual PostgREST preserves the unrelated eight-second role timeout',async()=>{
        const response=await api('fixture_slow_default');assert.equal(response.body.code,'57014',JSON.stringify(response));assert(response.milliseconds>=7900&&response.milliseconds<12000);evidence.defaultTimeout={status:response.status,milliseconds:response.milliseconds,code:response.body.code};
    });
    if(!apiOnly)await check('actual PostgREST captures and refreshes the complete national fixture within thirty seconds',async()=>{
        const captured=await api('award_capture_sources',{p_session:token,p_year:2026,p_scope:scope});assert.equal(captured.status,200,JSON.stringify({status:captured.status,code:captured.body.code}));
        assert.equal(captured.body.inputs.records.length,1962);assert(captured.milliseconds<30000);
        const refreshed=await api('award_refresh_capture',{p_session:token,p_capture_id:captured.body.id});assert.equal(refreshed.status,200,JSON.stringify({status:refreshed.status,code:refreshed.body.code}));assert.equal(refreshed.body.matches,true);assert(refreshed.milliseconds<30000);
        evidence.nationalApi={records:1962,captureMilliseconds:captured.milliseconds,refreshMilliseconds:refreshed.milliseconds};
    });
    await db.exec(`create or replace function public.award_source_document(p_year integer,p_scope jsonb) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$begin perform pg_sleep(8.2);return fixture_source_actual(p_year,p_scope);end $$;`);
    let captured;
    await check('actual PostgREST capture and refresh can exceed eight seconds within the Awards-only bound',async()=>{
        let response=await api('award_capture_sources',{p_session:token,p_year:2026,p_scope:cleanScope});assert.equal(response.status,200,JSON.stringify(response));assert(response.milliseconds>8000);captured=response.body;
        response=await api('award_refresh_capture',{p_session:token,p_capture_id:captured.id});assert.equal(response.status,200,JSON.stringify(response));assert.equal(response.body.matches,true);assert(response.milliseconds>8000);evidence.awardsApiCaptureRefresh=true;
    });
    await check('actual PostgREST finalization revalidation uses the bound and immutable retry returns one result',async()=>{
        const bundled=await bundleAwardsCalculator(),{calculateCapturedAwards}=await import('data:text/javascript;base64,'+Buffer.from(bundled.code).toString('base64'));
        const snapshot=calculateCapturedAwards(captured);assert.equal(snapshot.canFinalize,true,JSON.stringify(snapshot.reconciliation.issues));
        const args={p_session:token,p_capture_id:captured.id,p_snapshot:snapshot,p_request_id:randomUUID(),p_reason:'Disposable API finalization'};
        const first=await api('award_commit_calculated',args);assert.equal(first.status,200,JSON.stringify(first));assert(first.milliseconds>8000);
        const retry=await api('award_commit_calculated',args);assert.equal(retry.status,200,JSON.stringify(retry));assert.deepEqual(retry.body,first.body);assert.equal((await db.query('select count(*)::int n from award_result_versions')).rows[0].n,1);evidence.awardsApiFinalize=true;
    });
    await check('actual PostgREST enforces the thirty-second Awards ceiling with no partial capture',async()=>{
        const count=async()=>(await db.query('select count(*)::int n from award_calculation_captures')).rows[0].n;
        const before=await count();
        await db.exec(`create or replace function public.award_source_document(p_year integer,p_scope jsonb) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$begin perform pg_sleep(30.5);return fixture_source_actual(p_year,p_scope);end $$;`);
        const response=await api('award_capture_sources',{p_session:token,p_year:2026,p_scope:cleanScope});
        assert.equal(response.body.code,'57014',JSON.stringify(response));assert(response.milliseconds>=29500&&response.milliseconds<34000,JSON.stringify(response));
        assert.equal(await count(),before);evidence.awardsTimeout={status:response.status,milliseconds:response.milliseconds,code:response.body.code};
    });
    await check('the migration runtime settings refresh a running PostgREST cache without a restart',async()=>{
        await db.exec(`create or replace function public.award_source_document(p_year integer,p_scope jsonb) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$begin perform pg_sleep(8.2);return fixture_source_actual(p_year,p_scope);end $$;
          alter function public.award_capture_sources(text,integer,jsonb) reset statement_timeout;
          alter function public.award_refresh_capture(text,uuid) reset statement_timeout;
          alter function public.award_commit_calculated(text,uuid,jsonb,uuid,text) reset statement_timeout;
          notify pgrst,'reload schema';`);
        await delay(1000);
        const before=await api('award_capture_sources',{p_session:token,p_year:2026,p_scope:cleanScope});assert.equal(before.body.code,'57014');
        const text=await readFile('supabase/migrations/'+migration,'utf8'),tail=text.slice(text.indexOf('alter function public.award_capture_sources'));
        assert(tail.includes("notify pgrst,'reload schema'"));await db.exec('begin;'+tail);await delay(1000);
        const after=await api('award_capture_sources',{p_session:token,p_year:2026,p_scope:cleanScope});assert.equal(after.status,200);assert(after.milliseconds>8000);
        evidence.hotReload={beforeCode:before.body.code,afterStatus:after.status,milliseconds:after.milliseconds};
    });
    await checkHeadroom();
    evidence.postgrest=restOutput;await writeFile(path.join(native.artifacts,'awards-performance.json'),JSON.stringify(evidence,null,2));
    console.log(`${results.length} native performance/API checks passed. Evidence: ${native.artifacts}`);
}catch(error){evidence.error={message:error.message,code:error.code,where:error.where};await writeFile(path.join(native.artifacts,'awards-performance.json'),JSON.stringify(evidence,null,2));console.error(error);console.error('Evidence: '+native.artifacts);process.exitCode=1;
}finally{if(rest&&restExit===undefined){rest.kill();await new Promise(resolve=>rest.once('exit',resolve));}await native.close();}

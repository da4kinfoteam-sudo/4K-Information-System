import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { createServer } from 'vite';

// Evaluate the original committed memo bodies as the independent parity oracle.
const baseline = '3a64bea45862bf0587896c053c03fc459dddcd14';
const original = file => execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' }).replace(/\r\n/g, '\n');
const between = (source, start, end) => {
    const a = source.indexOf(start), b = source.indexOf(end, a);
    assert(a >= 0 && b > a, `Missing baseline boundary: ${start}`);
    return source.slice(a, b);
};
const evaluate = (source, dependencies) => {
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    return new Function(...Object.keys(dependencies), js)(...Object.values(dependencies));
};
const artifacts = await mkdtemp(path.join(tmpdir(), '4kis-lod-gad-model-'));
const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: path.join(artifacts, '.vite'),
    server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [], entries: [] },
    plugins: [{ name: 'no-database', enforce: 'pre', resolveId(id) {
        if (id.replaceAll('\\', '/').endsWith('/supabaseClient')) return '\0no-database';
    }, load(id) { if (id === '\0no-database') return 'export const supabase = null;'; } }],
});
let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log('PASS ' + name); };
try {
    const lodModel = await vite.ssrLoadModule('/lib/lodDashboardModel.ts');
    const lodLoader = await vite.ssrLoadModule('/lib/lodDashboardLoader.ts');
    const gadModel = await vite.ssrLoadModule('/lib/gadDashboardModel.ts');
    const gadLoader = await vite.ssrLoadModule('/lib/gadDashboardLoader.ts');
    const lodScoring = await vite.ssrLoadModule('/lib/lodScoring.ts');
    const lodHelpers = await vite.ssrLoadModule('/lib/lodDashboard.ts');
    const location = await vite.ssrLoadModule('/components/LocationPicker.tsx');
    const gadScoring = await vite.ssrLoadModule('/lib/gadPimmeScoring.ts');
    const attribution = await vite.ssrLoadModule('/lib/gadAttribution.ts');
    const financial = await vite.ssrLoadModule('/lib/financialAggregation.ts');
    const completion = await vite.ssrLoadModule('/lib/subprojectCompletion.ts');
    const membership = await vite.ssrLoadModule('/lib/gadIpoMembership.ts');
    const { ouToRegionMap } = await vite.ssrLoadModule('/constants');
    const lodSource = original('components/dashboards/IPOLevelDashboard.tsx');
    const gadSource = original('components/dashboards/GADDashboard.tsx');
    const useMemo = fn => fn();
    const lodOriginal = evaluate(`
        ${between(lodSource, 'const LEVEL_COLORS', 'const LOD_DASHBOARD_PAGE_SIZE')}
        ${between(lodSource, 'const LEVEL_LABELS', 'const wrapLabel')}
        ${between(lodSource, 'const average =', 'const buildSparklinePoints')}
        return (data, yearFilter, filters) => {
            const {regionFilter='All', provinceFilter='All', statusFilter='All', levelFilter='All'} = filters;
            ${between(lodSource, '    const model = useMemo', '    const regionOptions')}
            ${between(lodSource, '    const filteredRows = useMemo', '    const searchedRows')}
            return {model, metrics: {filteredRows, assessedRows, forAssessmentRows, incompleteRows, droppedRows,
                metrics, levelDistribution, progressionByYear, summaryRegistry, componentAverages,
                componentGapAnalysis, detailedGapAnalysis, insights}};
        };`, { useMemo, ...lodScoring, ...lodHelpers, parseLocation: location.parseLocation });
    const gadOriginal = evaluate(`
        ${between(gadSource, 'const CLASSIFICATION_COLORS', 'const formatNumber')}
        ${between(gadSource, 'const percent =', 'const GADDashboardContent')}
        return ({data, assessments, year: selectedYear, visibleOus, classificationFilter='All', selectedTier, selectedFundType, selectedOu='All'}) => {
            const {subprojects, trainings, otherActivities, officeReqs, staffingReqs, otherProgramExpenses, ipos}=data;
            const year=Number(selectedYear);
            ${between(gadSource, '    const membership = useMemo', '    useEffect(() => {\n        let active')}
            ${between(gadSource, '    const assessmentByOuYear', '    const sortedRows')}
            return {year, assessmentYear:year, membership, assessmentByOuYear, allFinancialLines, baseRows, rows, rowOus,
                completedRows, completedDenominator, attributionTotals, totalAllocation, attributableAllocation,
                attributableObligation, averageScore, averageChange, classificationData, trendData, progression,
                quarterlyFinancial, scopedProgramData, physicalMetrics, detailedRows};
        };`, { useMemo, useEffect: () => {}, ...gadScoring, ...attribution, ...financial, ...completion, ...membership });

    const sections = weight => [{ id: 1, title: 'Configured component', weight, order: 1 }];
    const questions = [{ id: 1, section_id: 1, text: 'Question', order: 1 }];
    const choices = [{ id: 1, question_id: 1, points: 2 }, { id: 2, question_id: 1, points: 4 }];
    const config = weight => ({ sections: sections(weight), questions, choices, levels: [] });
    const assessment = (id, ipo_id, year, extra = {}) => ({ id, ipo_id, year, computed_level: null, manual_level: null,
        is_complete: false, answered_question_count: 0, questionnaire_version_id: year === 2025 ? 1 : 2, ...extra });
    const lodData = {
        ipos: Array.from({length: 8}, (_, i) => ({id:i+1, name:'IPO '+(i+1), region:ouToRegionMap[i===7?'RPMO 2':'RPMO 1'], location:i===6?'Legacy place':'Town, Province '+i%2})),
        assessments: [assessment(1,1,2026,{computed_level:5,is_complete:true}), assessment(2,1,2025,{computed_level:3,is_complete:true}),
            assessment(3,2,2026,{manual_level:5}), assessment(4,3,2026,{is_carried_over:true,carried_over_level:4}),
            assessment(5,4,2026,{is_dropped:true,computed_level:5,is_complete:true}), assessment(6,5,2026,{answered_question_count:1}),
            assessment(7,6,2024,{computed_level:2,is_complete:null}), assessment(8,8,2026,{manual_level:1}), assessment(9,1,2026,{computed_level:4,is_complete:true})],
        answers: [{id:1,assessment_id:9,question_id:1,choice_id:1}, {id:2,assessment_id:2,question_id:1,choice_id:2}],
        questions, choices, sections:sections(40), levelConfigs:[],
        versions:[{id:1,version_number:1,effective_year:2025,config:config(60)}, {id:2,version_number:2,effective_year:2026,config:config(40)}],
    };
    await check('LOD complete row/KPI/chart/gap/insight parity against original memos across years and filters', () => {
        const before = structuredClone(lodData);
        for (const year of ['2026','2025','2024','2023','All']) for (const filters of [{}, {regionFilter:ouToRegionMap['RPMO 1']},
            {provinceFilter:'Province 0'}, {statusFilter:'Incomplete'}, {statusFilter:'Declined'}, {levelFilter:'5'}]) {
            const expected = lodOriginal(lodData, year, filters);
            const actual = lodModel.buildLodDashboardModel(lodData, year);
            assert.deepEqual(actual, expected.model);
            assert.deepEqual(lodModel.buildLodDashboardMetrics(actual, filters), expected.metrics);
        }
        assert.deepEqual(lodData, before, 'Builders must not mutate input');
        const empty = lodModel.buildLodDashboardModel(structuredClone(lodModel.EMPTY_LOD_DASHBOARD_DATA), '2026');
        assert.equal(lodModel.buildLodDashboardMetrics(empty).metrics.assessedTotal, 0);
    });

    const parent = (id, extra={}) => ({id,operatingUnit:'RPMO 1',fundingYear:2026,tier:'Tier 1',fundType:'Current',status:'Completed',workflow_status:'APPROVED',...extra});
    const training = (id, extra={}) => parent(id,{type:'Training',participating_ipo_ids:[1,2,1],actualDate:'2026-05-01',
        participantsMale:20,participantsFemale:30,actualParticipantsMale:7,actualParticipantsFemale:11,
        expenses:[{id:id*10,totalBudget:1000,obligations:[{date:'2026-04-01',amount:500},{date:'2026-07-01',amount:-20}]}],...extra});
    const gadData = {ipos:[{id:1,name:'IPO 1',totalMembers:100,totalMaleMembers:40,totalFemaleMembers:60,isWomenLed:true},
            {id:2,name:'IPO 2',totalMembers:null,totalMaleMembers:0,totalFemaleMembers:null,isWomenLed:false}],
        subprojects:[parent(1,{ipo_id:1,actualMaleBeneficiaries:8,actualFemaleBeneficiaries:12,details:[{id:10,totalBudget:2000,isCompleted:true,actualDeliveryDate:'2026-06-01'}]}),
            parent(2,{ipo_id:1,isTransferTargetExcluded:true,details:[{id:20,totalBudget:300,isCompleted:true,actualDeliveryDate:'2025-06-01'}]}),
            parent(3,{ipo_id:2,workflow_status:'PENDING',details:[]})],
        trainings:[training(11),training(12,{actualDate:'2025-05-01'}),training(13,{isTransferTargetExcluded:true}),training(14,{status:'Cancelled'}),
            training(15,{operatingUnit:'RPMO 2',actualParticipantsFemale:null})],
        otherActivities:[training(20,{type:'Activity',actualParticipantsMale:900,actualParticipantsFemale:800})],
        officeReqs:[{id:21,operatingUnit:'RPMO 1',fundYear:2026,tier:'Tier 1',fundType:'Current',totalBudget:500,obligations:[{date:'2026-02-01',amount:50}]}],
        staffingReqs:[],otherProgramExpenses:[]};
    const gadAssessments = gadModel.normalizeAssessments([
        {operating_unit:'RPMO 1',year:2026,total_score:'15',answered_count:'22',status:'Completed'},
        {operating_unit:'RPMO 1',year:2025,total_score:8,answered_count:22,status:'Completed'},
        {operating_unit:'RPMO 2',year:2026,total_score:0,answered_count:22,status:'Completed'},
        {operating_unit:'RPMO 2',year:2025,total_score:10,answered_count:22,status:'Completed'},
        {operating_unit:'RPMO 3',year:2026,total_score:null,answered_count:4,status:'Incomplete'},
        {operating_unit:'RPMO 4',year:2025,total_score:17,answered_count:22,status:'Completed'},
    ]);
    const gadInput = {data:gadData,assessments:gadAssessments,year:'2026',visibleOus:['RPMO 1','RPMO 2','RPMO 3','RPMO 4','RPMO 5'],selectedTier:'All',selectedFundType:'All'};
    await check('GAD complete annual model parity including membership, classification, null/zero/prior scores and signed actuals', () => {
        const before = structuredClone(gadInput);
        for (const classificationFilter of ['All','Gender-Responsive','GAD-Invisible','Incomplete','For Assessment'])
            for (const year of ['2026','2025']) for (const selectedOu of ['All','RPMO 1']) {
                const input={...gadInput,classificationFilter,year,selectedOu};
                assert.deepEqual(gadModel.buildGadDashboardModel(input),gadOriginal(input));
            }
        assert.deepEqual(gadInput,before,'Builders must not mutate input');
        assert.equal(gadModel.getAssessmentState(), 'For Assessment');
        assert.equal(gadModel.getAssessmentState(gadAssessments[2]),'Completed');
        assert.throws(()=>gadModel.normalizeAssessments(null),/Invalid PIMME/);
    });
    await check('GAD optional assessment year changes assessment outputs but not funding/physical/membership cohorts', () => {
        const annual = gadModel.buildGadDashboardModel(gadInput);
        const separate = gadModel.buildGadDashboardModel({...gadInput,assessmentYear:2025});
        assert.equal(annual.rows[0].score,15);assert.equal(separate.rows[0].score,8);
        assert.equal(separate.trendData.at(-1).year,2025);
        assert.deepEqual(separate.membership,annual.membership);
        assert.deepEqual(separate.physicalMetrics,annual.physicalMetrics);
        assert.deepEqual(separate.allFinancialLines,annual.allFinancialLines);
        assert.deepEqual(gadModel.buildGadDashboardModel({...gadInput,assessmentYear:2026}),annual);
    });

    function database(tables, failure) {
        const requests=[];
        return {requests,from(table) {
            const request={table,filters:[],orders:[]};
            const query={select(fields){request.fields=fields;return query;},eq(key,value){request.filters.push([key,[value]]);return query;},
                in(key,values){request.filters.push([key,[...values]]);return query;},gte(key,value){request.min=[key,value];return query;},lte(key,value){request.max=[key,value];return query;},
                order(key,options){request.orders.push([key,options.ascending]);return query;},range(start,end){request.range=[start,end];return query;},
                then(resolve,reject){requests.push(structuredClone(request));if(failure)return Promise.resolve({data:null,error:failure}).then(resolve,reject);
                    let rows=(tables[table]||[]).filter(row=>request.filters.every(([key,values])=>values.includes(row[key])));
                    if(request.min)rows=rows.filter(row=>row[request.min[0]]>=request.min[1]);
                    if(request.max)rows=rows.filter(row=>row[request.max[0]]<=request.max[1]);
                    rows=[...rows].sort((a,b)=>{for(const[key,asc]of request.orders){const delta=Number(a[key])-Number(b[key]);if(delta)return asc?delta:-delta;}return 0;});
                    if(request.range)rows=rows.slice(request.range[0],request.range[1]+1);
                    return Promise.resolve({data:structuredClone(rows),error:null}).then(resolve,reject);}};
            return query;
        }};
    }
    const tables={ipos:Array.from({length:507},(_,i)=>({id:i+1,name:'IPO '+i,region:ouToRegionMap[i===506?'RPMO 2':'RPMO 1'],location:'Town, Province'})),
        lod_assessments:lodData.assessments,lod_answers:lodData.answers,lod_questions:questions,lod_choices:choices,lod_sections:sections(40),
        lod_level_configs:[],lod_questionnaire_versions:lodData.versions};
    await check('LOD loader retains bounded registry/ID paging, reference projections and current/prior answer selection',async()=>{
        const db=database(tables);
        const data=await lodLoader.loadLodDashboardData({yearFilter:'2026',visibilityScope:'All',ownRegion:''},db);
        assert.equal(data.ipos.length,507);
        assert.equal(db.requests.filter(r=>r.table==='ipos').length,2);
        assert(db.requests.every(r=>r.range&&r.range[1]-r.range[0]===499));
        assert(db.requests.filter(r=>r.table==='lod_assessments'||r.table==='lod_answers').every(r=>r.filters[0][1].length<=100));
        assert.deepEqual(new Set(data.answers.map(a=>a.assessment_id)),new Set([9,2]));
        assert.deepEqual(data.versions,[...lodData.versions].sort((a,b)=>b.version_number-a.version_number));
        assert(db.requests.find(r=>r.table==='ipos').fields==='id,name,location,region');
        const latest=lodLoader.selectLodDashboardAnswerAssessmentIds(lodData.assessments,'All');
        assert(latest.includes(7),'Latest includes IPOs assessed only in an earlier year');
        assert(!lodLoader.selectLodDashboardAnswerAssessmentIds(lodData.assessments,'2026').includes(7));
    });
    await check('LOD selected OU/region intersections restrict reads before fetching and fail closed',async()=>{
        const options={yearFilter:'2026',visibilityScope:'All',ownRegion:'',selectedOus:['RPMO 2']};
        const db=database(tables),data=await lodLoader.loadLodDashboardData(options,db);
        assert.equal(data.ipos.length,1);assert.equal(data.ipos[0].region,ouToRegionMap['RPMO 2']);
        assert.deepEqual(db.requests.find(r=>r.table==='ipos').filters,[['region',[ouToRegionMap['RPMO 2']]]]);
        const none=database(tables);
        assert.equal((await lodLoader.loadLodDashboardData({...options,visibilityScope:'Own OU',ownRegion:ouToRegionMap['RPMO 1']},none)).ipos.length,0);
        assert.equal(none.requests.length,0);
        assert.deepEqual(lodLoader.resolveLodDashboardRegions({...options,selectedOus:['RPMO 1','RPMO 2'],regions:[ouToRegionMap['RPMO 1']]}),[ouToRegionMap['RPMO 1']]);
        await assert.rejects(()=>lodLoader.loadLodDashboardData({...options,selectedOus:['UNMAPPED']},none),/not mapped/);
        await assert.rejects(()=>lodLoader.loadLodDashboardData({...options,visibilityScope:'Own OU'},none),/not mapped/);
        await lodLoader.loadLodDashboardData({...options,selectedOus:[]},none);assert.equal(none.requests.length,0);
    });
    await check('GAD loader retains OU projection/five-year window, independent year, normalization and failure behavior',async()=>{
        const db=database({gad_pimme_assessments:gadAssessments});
        const rows=await gadLoader.loadGadDashboardAssessments({year:2026,assessmentYear:2025,visibleOus:['RPMO 1']},db);
        assert.deepEqual(rows,[gadAssessments[1]]);
        assert.deepEqual(db.requests[0].min,['year',2021]);assert.deepEqual(db.requests[0].max,['year',2025]);
        assert.equal(db.requests[0].fields,'id,operating_unit,year,total_score,answered_count,status');
        const many=database({gad_pimme_assessments:Array.from({length:1001},(_,id)=>({...gadAssessments[0],id}))});
        assert.equal((await gadLoader.loadGadDashboardAssessments({year:2026,visibleOus:['RPMO 1']},many)).length,1001);
        assert.deepEqual(many.requests.map(r=>r.range),[[0,499],[500,999],[1000,1499]]);
        assert(many.requests.every(r=>r.orders.length===1&&r.orders[0][0]==='id'&&r.orders[0][1]===true));
        const empty=database({});assert.deepEqual(await gadLoader.loadGadDashboardAssessments({year:2026,visibleOus:[]},empty),[]);assert.equal(empty.requests.length,0);
        await assert.rejects(()=>gadLoader.loadGadDashboardAssessments({year:2026,visibleOus:['RPMO 1']},database({},new Error('offline'))),/offline/);
        await assert.rejects(()=>lodLoader.loadLodDashboardData({yearFilter:'2026',visibilityScope:'All',ownRegion:''},database({},new Error('offline'))),/offline/);
        const controller=new AbortController();controller.abort();const aborted=database({});
        await assert.rejects(()=>gadLoader.loadGadDashboardAssessments({year:2026,visibleOus:['RPMO 1'],signal:controller.signal},aborted),{name:'AbortError'});
        await assert.rejects(()=>lodLoader.loadLodDashboardData({yearFilter:'2026',visibilityScope:'All',ownRegion:'',signal:controller.signal},aborted),{name:'AbortError'});
        assert.equal(aborted.requests.length,0);
    });
    console.log(`${passed} focused extraction checks passed; no database access.`);
} finally {
    await vite.close();
}

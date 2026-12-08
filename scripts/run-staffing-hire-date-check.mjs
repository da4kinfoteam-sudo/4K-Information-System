import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { createDcfRevisionFixture, installDcfRevision, domains, insertParent, rpc, fingerprints, securityFingerprint } from './helpers/dcf-revision-fixture.mjs';

// Real client adapter and SQL; only browser hooks and network transport are replaced.
const bundle = await build({ entryPoints: ['lib/programManagementPersistence.ts'], bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{ name: 'offline-boundaries', setup(api) {
        api.onResolve({ filter: /^(react|\.\.\/supabaseClient|\.\/dcfMutation)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
        api.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'react'
            ? 'export const useEffect=()=>{},useRef=()=>{},useState=()=>{};'
            : args.path.includes('supabase') ? 'export const supabase={rpc:(...args)=>globalThis.staffingRpc(...args)};'
                : 'export class DcfMutationError extends Error{};export const deleteDcfRecord=()=>{throw Error("Unused fixture path")};' }));
    } }],
});
const pm = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const db = await createDcfRevisionFixture({ install: false });
const actor = { id: 1, password: 'fixture-password', role: 'Super Admin' };
const identity = (id = 1, user = actor, entityType = 'staffing_requirements') => ({ p_actor_id: user.id, p_actor_password: user.password, p_entity_type: entityType, p_parent_id: id });
const read = (id = 1, user = actor, entityType = 'staffing_requirements') => rpc(db, 'read_dcf_state', identity(id, user, entityType));
const save = (base, proposed, extra = {}) => pm.saveProgramManagementChange({ entityType: 'staffing_requirements', base,
    original: pm.hydrateProgramManagementState(base, 'staffing_requirements'), proposed, financial: true,
    currentUser: actor, source: 'program-management-detail', reason: 'Disposable hire-date verification', request: {}, ...extra });
const revisionCount = async id => Number((await db.query('select count(*) n from dcf_record_revisions where entity_type=$1 and parent_id=$2', ['staffing_requirements', id])).rows[0].n);
const tests = [];
const test = async (name, run) => { await run(); tests.push(name); console.log('PASS: ' + name); };
let lastPayload;
globalThis.staffingRpc = async (name, args) => {
    lastPayload = args;
    try { return { data: await rpc(db, name, args), error: null }; }
    catch (error) { return { data: null, error: { message: error.message, code: error.code } }; }
};

try {
    await db.exec('update staffing_requirements set "fundYear"=2026');
    await installDcfRevision(db, { mutations: true });
    const originalRows = await fingerprints(db);
    const security = await securityFingerprint(db);
    const functionDefinitions = async () => (await db.query(`select p.oid::text id,p.proname,pg_get_functiondef(p.oid) definition
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by p.oid`)).rows;
    const oldDefinitions = await functionDefinitions();
    const migration = await readFile('supabase/migrations/202612080010_staffing_hire_date_persistence.sql', 'utf8');

    await test('baseline SQL rejects the corrected Details hire-date payload without saving either status or date', async () => {
        const base = await read();
        await assert.rejects(() => save(base, { ...pm.hydrateProgramManagementState(base, 'staffing_requirements'), actualObligationDate: '2026-12-08', hiringStatus: 'Filled' }), /Financial actuals must use explicit entry operations/);
        assert.deepEqual(await fingerprints(db), originalRows);
    });
    await test('migration installation/reapplication preserves all rows, snapshots, security and function contracts', async () => {
        await db.exec(migration); await db.exec(migration);
        assert.deepEqual(await fingerprints(db), originalRows);
        assert.deepEqual(await securityFingerprint(db), security);
        const current = await functionDefinitions();
        assert.deepEqual(current.map(row => row.id), oldDefinitions.map(row => row.id));
        assert.deepEqual(current.filter((row, index) => row.definition !== oldDefinitions[index].definition).map(row => row.proname).sort(),
            ['dcf_apply_financial', 'dcf_check_field_change', 'dcf_check_retry_access']);
    });
    await test('Proposed to Filled saves hire date and status together, exactly once, and survives reload', async () => {
        const base = await read(), original = pm.hydrateProgramManagementState(base, 'staffing_requirements');
        const request = {}, before = await revisionCount(1);
        const proposed = { ...original, actualObligationDate: '2026-12-08', hiringStatus: 'Filled' };
        const result = await save(base, proposed, { request });
        assert.equal(lastPayload.p_changes.actualObligationDate, '2026-12-08');
        assert.equal(lastPayload.p_changes.hiringStatus, 'Filled');
        assert.deepEqual(lastPayload.p_financial, []);
        assert.equal(result.record.actualObligationDate, '2026-12-08'); assert.equal(result.record.hiringStatus, 'Filled');
        assert.deepEqual(result.financial, base.financial);
        assert.deepEqual(await save(base, proposed, { request }), result);
        // First tracked mutation also captures the untouched opening state.
        assert.equal(await revisionCount(1), before + (before === 0 ? 2 : 1));
        assert.equal(Number((await db.query('select count(*) n from dcf_mutation_requests where request_key=$1', [request.key])).rows[0].n), 1);
        const reloaded = await read();
        assert.equal(pm.hydrateProgramManagementState(reloaded, 'staffing_requirements').actualObligationDate, '2026-12-08');
        const snapshot = (await db.query('select snapshot from dcf_record_revisions where id=$1', [result.revisionId])).rows[0].snapshot;
        assert.equal(snapshot.record.actualObligationDate, '2026-12-08'); assert.equal(snapshot.record.hiringStatus, 'Filled');
    });
    await test('changing or explicitly clearing a hire date preserves financials and records matching status atomically', async () => {
        for (const date of ['2026-12-07', null, '2026-12-08']) {
            const base = await read(), proposed = { ...pm.hydrateProgramManagementState(base, 'staffing_requirements'), actualObligationDate: date, hiringStatus: date ? 'Filled' : 'Proposed' };
            const result = await save(base, proposed);
            assert.equal(result.record.actualObligationDate, date); assert.equal(result.record.hiringStatus, proposed.hiringStatus);
            assert.deepEqual(result.financial, base.financial);
        }
    });
    await test('combined explicit hire-date and financial correction changes only the intended ledger entry', async () => {
        const base = await read(), proposed = pm.hydrateProgramManagementState(base, 'staffing_requirements');
        proposed.actualObligationDate = '2026-12-06'; proposed.expenses[0].obligations[0].amount += 5;
        const result = await save(base, proposed);
        assert.equal(result.record.actualObligationDate, '2026-12-06');
        assert.deepEqual(result.financial.disbursements, base.financial.disbursements);
        assert.deepEqual(result.financial.obligations.slice(1), base.financial.obligations.slice(1));
        assert.equal(Number(result.financial.obligations[0].amount), Number(base.financial.obligations[0].amount) + 5);
        assert.equal(result.financial.obligations[0].id, base.financial.obligations[0].id);
        assert.equal(result.financial.obligations[0].obligation_date, base.financial.obligations[0].obligation_date);
    });
    await test('failed mixed saves roll back both hire date/status and every ledger/history change', async () => {
        const base = await read(), proposed = pm.hydrateProgramManagementState(base, 'staffing_requirements'), before = await fingerprints(db);
        proposed.actualObligationDate = '2026-12-05'; proposed.expenses[0].disbursements[0].amount = -1;
        await assert.rejects(() => save(base, proposed), /Disbursements cannot be negative/);
        assert.deepEqual(await fingerprints(db), before);
    });

    let legacyId;
    await test('legacy Staffing with no expense lines keeps its saved hire date with empty or populated financial stages', async () => {
        const row = await insertParent(db, domains[3], { expenses: [], annualSalary: 100, fundYear: 2026, actualObligationDate: '2026-11-03', hiringStatus: 'Filled' });
        legacyId = row.id;
        const empty = await read(legacyId);
        assert.equal(pm.hydrateProgramManagementState(empty, 'staffing_requirements').actualObligationDate, '2026-11-03');
        await db.query(`insert into financial_obligations(entity_type,parent_id,item_id,obligation_date,amount,remarks)
            values('staffing_expense',$1,null,'2026-10-02',25,'Existing financial entry')`, [legacyId]);
        const populated = await read(legacyId), hydrated = pm.hydrateProgramManagementState(populated, 'staffing_requirements');
        assert.equal(hydrated.actualObligationDate, '2026-11-03'); assert.equal(hydrated.obligations[0].date, '2026-10-02');
        const result = await save(populated, { ...hydrated, actualObligationDate: '2026-12-04' });
        assert.equal(result.record.actualObligationDate, '2026-12-04'); assert.deepEqual(result.financial, populated.financial);
    });
    await test('root-ledger financial-only edits never overwrite the legacy parent hire date', async () => {
        const base = await read(legacyId), proposed = pm.hydrateProgramManagementState(base, 'staffing_requirements');
        proposed.obligations[0].amount += 1;
        const result = await save(base, proposed, { source: 'financial-accomplishment', onlyStage: 'obligation' });
        assert.equal(result.record.actualObligationDate, '2026-12-04');
        assert.equal(pm.hydrateProgramManagementState(result, 'staffing_requirements').actualObligationDate, '2026-12-04');
        assert.deepEqual(result.financial.disbursements, base.financial.disbursements);
        assert.equal(result.financial.obligations[0].id, base.financial.obligations[0].id);
        assert.equal(result.financial.obligations[0].obligation_date, base.financial.obligations[0].obligation_date);
    });
    await test('Physical ACF explicit-date path still saves without changing financials', async () => {
        const base = await read(), result = await save(base, { ...base.record, actualObligationDate: '2026-12-03' },
            { financial: false, fields: ['actualObligationDate'], original: base.record, source: 'physical-accomplishment' });
        assert.equal(result.record.actualObligationDate, '2026-12-03'); assert.deepEqual(result.financial, base.financial);
    });
    await test('physical-only editor can save and retry a hire date without financial permission; revocation blocks retry', async () => {
        await db.exec(`update roles_config set can_edit=false where role='User' and module='Accomplishment - Financial';
            update dcf_policy_settings set settings=jsonb_set(settings,'{roleRules,User,staffing_requirements}',
                '{"Proposed":{"editPhysicalAccomplishment":true},"Filled":{"editPhysicalAccomplishment":true}}') where settings_key='dcf_editing_policy'`);
        const user = { id: 3, password: 'fixture-password' }, base = await read(1, user), proposed = { ...base.record, actualObligationDate: '2026-12-08' }, request = {};
        const options = { currentUser: user, financial: false, original: base.record, fields: ['actualObligationDate'], source: 'physical-accomplishment', request };
        const result = await save(base, proposed, options);
        assert.equal(result.record.actualObligationDate, '2026-12-08'); assert.deepEqual(result.financial, base.financial);
        assert.deepEqual(await save(base, proposed, options), result);
        await db.exec(`update roles_config set can_edit=false where role='User' and module='Accomplishment - Physical'`);
        const before = await fingerprints(db);
        await assert.rejects(() => save(base, proposed, options), /permission|access|edit/i);
        assert.deepEqual(await fingerprints(db), before);
    });
    await test('Guest and foreign-OU actors cannot save hire dates', async () => {
        for (const id of [4, 5]) {
            const base = await read(), before = await fingerprints(db);
            await assert.rejects(() => save(base, { ...base.record, actualObligationDate: '2026-12-02' },
                { currentUser: { id, password: 'fixture-password' }, financial: false, fields: ['actualObligationDate'] }), /permission|access|scope|Guest|OU/i);
            assert.deepEqual(await fingerprints(db), before);
        }
    });
    await test('Office and Other Expense financial-summary classification remains unchanged', async () => {
        for (const entityType of ['office_requirements', 'other_program_expenses']) {
            const base = await read(1, actor, entityType), before = pm.hydrateProgramManagementState(base, entityType);
            const edit = pm.buildProgramManagementChange({ entityType, base, original: before, proposed: { ...before, actualObligationDate: '2026-12-08' }, financial: true });
            assert(!Object.hasOwn(edit.changes, 'actualObligationDate'));
        }
    });
    console.log(JSON.stringify({ passed: tests.length, database: 'disposable modeled schema only', productionWrites: 0, uiChanges: 0 }));
} finally { delete globalThis.staffingRpc; await db.close(); }

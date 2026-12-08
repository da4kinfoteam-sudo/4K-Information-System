import assert from 'node:assert/strict';
import { appHarness, createHttpFixture, state, finish } from './helpers/dcf-revision-http-fixture.mjs';
import { fingerprints } from './helpers/dcf-revision-fixture.mjs';

const marker = "mode==='physical'?";
assert(appHarness.includes(marker));
const harness = "import StaffingDetail from './components/program_management/StaffingRequirementDetail';\n" + appHarness.replace(marker,
    `mode==='details'&&target?<StaffingDetail item={(records.staffing_requirements||[]).find(row=>row.id===target.id)}
        uacsCodes={{MOOE:{Travel:{'502':'Travel expenses'}}}} fundSources={[{uid:'FS-000001',label:'4K Fund',is_active:true}]}
        onUpdate={saved('staffing_requirements')}/>:${marker}`);
const f = await createHttpFixture({ harness, name: 'staffing-hire-date-ui', migrations: ['202612080010_staffing_hire_date_persistence.sql'] });
const { db, page, test } = f;
const open = async () => {
    const loaded = page.waitForResponse(response => response.url().endsWith('/rpc') && response.request().postDataJSON()?.name === 'read_dcf_state');
    await page.evaluate(() => window.openFixture('details', 'staffing_requirements', 1));
    await loaded; await page.waitForLoadState('networkidle');
};
const edit = async date => {
    await page.getByRole('button', { name: 'Edit Accomplishment', exact: true }).click();
    const input = page.getByLabel('Date Hired', { exact: true });
    await input.fill(date); await input.press('Tab');
    await page.waitForFunction(date => document.querySelector('[aria-label="Date Hired"]').dataset.committedDate === date, date);
};
const save = () => page.getByRole('button', { name: 'Save Accomplishment', exact: true }).click();

try {
    // Disposable fixture inputs only; no hosted record or application style changes.
    await db.exec(`update staffing_requirements set "actualObligationDate"=null,"hiringStatus"='Proposed',"uacsCode"='502',
        "obligationDate"='2026-10-01',"disbursementJan"=0 where id=1`);
    await test('unchanged real Details form saves Proposed hire date and Filled atomically with one callback/write', async () => {
        const base = await state(db, 'staffing_requirements', 1);
        await open(); await edit('2026-12-08');
        const count = await page.evaluate(() => window.fixture.confirmations.length);
        const writes = f.calls.filter(call => call.name === 'commit_dcf_change').length;
        await page.getByRole('button', { name: 'Save Accomplishment', exact: true }).evaluate(button => { button.form.requestSubmit(button); button.form.requestSubmit(button); });
        await page.waitForFunction(count => window.fixture.confirmations.length === count + 1, count);
        await page.getByRole('button', { name: 'Edit Accomplishment', exact: true }).waitFor();
        const result = await state(db, 'staffing_requirements', 1);
        assert.equal(result.record.actualObligationDate, '2026-12-08'); assert.equal(result.record.hiringStatus, 'Filled');
        assert.deepEqual(result.financial, base.financial);
        assert.equal(f.calls.filter(call => call.name === 'commit_dcf_change').length, writes + 1);
        const callback = await page.evaluate(() => window.fixture.confirmations.at(-1));
        assert.equal(callback.record.actualObligationDate, '2026-12-08'); assert.equal(callback.record.hiringStatus, 'Filled');
        assert.deepEqual(callback.financial, result.financial);
    });
    await test('reload/reopen retains hire date, cancellation does not write, and the original layout remains in use', async () => {
        await page.reload(); await page.waitForFunction(() => !!window.api); await open();
        await page.getByRole('button', { name: 'Edit Accomplishment', exact: true }).click();
        assert.equal(await page.getByLabel('Date Hired', { exact: true }).inputValue(), '2026-12-08');
        const before = await fingerprints(db);
        await page.getByLabel('Date Hired', { exact: true }).fill('2026-12-07');
        await page.getByRole('button', { name: 'Cancel Editing', exact: true }).click();
        assert.deepEqual(await fingerprints(db), before);
        await page.getByRole('button', { name: 'Edit Accomplishment', exact: true }).click();
        assert.equal(await page.getByLabel('Date Hired', { exact: true }).inputValue(), '2026-12-08');
        assert.equal(await page.locator('fieldset.form-fieldset legend').filter({ hasText: 'Physical Accomplishment' }).count(), 1);
        await page.screenshot({ path: f.artifacts + '/staffing-accomplishment-unchanged-layout.png', fullPage: true });
        await page.getByRole('button', { name: 'Cancel Editing', exact: true }).click();
    });
    await test('server failure leaves both stored date/status and financials intact and keeps the unsaved draft', async () => {
        await edit('2026-12-07');
        const before = await fingerprints(db), callbacks = await page.evaluate(() => window.fixture.confirmations.length);
        await db.exec(`create function fixture_hire_failure() returns trigger language plpgsql as $$ begin raise exception 'Synthetic hire-date save failure'; end $$;
            create trigger fixture_hire_failure before insert on dcf_mutation_requests for each row execute function fixture_hire_failure()`);
        const response = page.waitForResponse(response => response.url().endsWith('/rpc') && response.request().postDataJSON()?.name === 'commit_dcf_change');
        try {
            await save(); await response;
            await page.waitForFunction(() => !document.querySelector('[aria-label="Date Hired"]').readOnly);
            assert.equal(await page.getByLabel('Date Hired', { exact: true }).inputValue(), '2026-12-07');
            assert.equal(await page.evaluate(() => window.fixture.confirmations.length), callbacks);
            assert.deepEqual(await fingerprints(db), before);
        } finally { await db.exec('drop trigger fixture_hire_failure on dcf_mutation_requests; drop function fixture_hire_failure()'); }
    });
    await test('no browser runtime errors, production requests or database-writing setters', async () => {
        assert.deepEqual(f.errors, []); assert.deepEqual(f.external, []);
    });
} finally { await f.close(); }
finish(f);

import assert from 'node:assert/strict';
import { createHttpFixture, harnessImports, state, finish } from './helpers/dcf-revision-http-fixture.mjs';
import { fingerprints } from './helpers/dcf-revision-fixture.mjs';

const harness = `${harnessImports}
import {OfficeRequirementsTab} from './components/program_management/OfficeRequirementsTab';
import {StaffingRequirementsTab} from './components/program_management/StaffingRequirementsTab';
import {OtherExpensesTab} from './components/program_management/OtherExpensesTab';
import OfficeRequirementDetail from './components/program_management/OfficeRequirementDetail';
import StaffingRequirementDetail from './components/program_management/StaffingRequirementDetail';
import OtherExpenseDetail from './components/program_management/OtherExpenseDetail';
import * as uacs from './lib/programUacsSelection';
window.uacs=uacs;
const references={MOOE:{Travel:{'502':'Travel expenses','503':'Airline tickets'},Another:{'502':'Overlapping code'},Single:{'601':'Only eligible code'}},CO:{Equipment:{'701':'Equipment acquisition'}}};
function Harness(){const[records,setRecords]=useState({}),[target,setTarget]=useState(null),[epoch,setEpoch]=useState(0);
window.openUacs=async(type,mode='detail',id=1)=>{setRecords(await fetch('/records').then(r=>r.json()));setTarget({type,mode,id});setEpoch(n=>n+1)};
window.uacsRows=()=>records[target?.type]||[];
const saved=(record)=>{window.fixture.confirmations.push(record);setRecords(old=>({...old,[target.type]:(old[target.type]||[]).map(row=>row.id===record.id?record:row)}))};
const Components={office_requirements:[OfficeRequirementsTab,OfficeRequirementDetail],staffing_requirements:[StaffingRequirementsTab,StaffingRequirementDetail],other_program_expenses:[OtherExpensesTab,OtherExpenseDetail]};
const Component=target&&Components[target.type][target.mode==='create'?0:1];
return <main style={{padding:16,minWidth:0}} key={epoch}><style>{'*,*::before,*::after{box-sizing:border-box}'}</style>{Component&&<Component item={(records[target.type]||[]).find(row=>row.id===target.id)} items={records[target.type]||[]}
setItems={update=>{window.fixture.confirmations.push('created');setRecords(old=>({...old,[target.type]:typeof update==='function'?update(old[target.type]||[]):update}))}}
uacsCodes={references} fundSources={[{uid:'FS-000001',label:'4K Fund',is_active:true}]} onUpdate={saved} onSelect={()=>{}}/>}</main>}
createRoot(document.getElementById('root')).render(<Harness/>);`;

const f = await createHttpFixture({ name: 'pm-uacs-ui', harness }), { page, db, test } = f;
const types = ['office_requirements', 'staffing_requirements', 'other_program_expenses'];
const alerts = [];
page.removeAllListeners('dialog');
page.on('dialog', async dialog => { alerts.push(dialog.message()); await dialog.accept(); });
await page.route('**/records', async route => {
    const records = {};
    for (const type of types) records[type] = (await db.query(`select to_jsonb(t) value from ${type} t order by id`)).rows.map(row => row.value);
    await route.fulfill({ json: records });
});
const open = async (type, mode = 'detail', id = 1) => {
    await page.evaluate(async args => window.openUacs(...args), [type, mode, id]);
    await page.getByRole('button', { name: mode === 'create' ? 'Add New' : 'Edit Details', exact: true }).click();
    await page.getByLabel('UACS Code', { exact: true }).waitFor();
};
const combo = label => page.getByLabel(label, { exact: true });
const choose = async (label, value) => {
    await combo(label).click();
    await page.getByRole('option', { name: value, exact: true }).click();
};
const assertValue = async (label, value) => assert.equal(await combo(label).inputValue(), value);
const assertChoices = async count => assert.equal(await page.getByRole('listbox', { name: 'UACS Code choices', exact: true }).getByRole('option').count(), count);
const save = () => page.getByRole('button', { name: /^(Save|Save Changes|Save Details)$/, exact: true }).click();
const cancel = () => page.getByRole('button', { name: /^Cancel( Editing)?$/, exact: true }).last().click();
const pendingWrites = () => f.calls.filter(call => call.name === 'commit_dcf_change').length;
async function selectMonth(label) {
    const field = page.locator('div').filter({ has: page.locator(':scope > label', { hasText: label }) }).filter({ has: page.locator(':scope > button.month-year-picker-trigger') });
    await field.locator(':scope > button.month-year-picker-trigger').click();
    await page.locator('.month-picker__month[aria-label^="Jan "]').click();
}

try {
    // These are disposable fixture rows only, not hosted or production records.
    await db.exec(`update office_requirements set "uacsCode"='502',equipment='Fixture equipment',purpose='Fixture purpose',"numberOfUnits"=2,"pricePerUnit"=50,"physicalDeliveryDate"='2026-01-01',"obligationDate"='2026-01-01',"disbursementDate"='2026-01-01';
        update other_program_expenses set "uacsCode"='502',particulars='Fixture particulars',amount=100,"obligationDate"='2026-01-01';`);

    await test('reference validation distinguishes overlapping codes and preserves only unchanged legacy selections', async () => {
        const result = await page.evaluate(() => {
            const refs = { MOOE: { Travel: { '502': 'Travel' }, Another: { '502': 'Other' } } };
            const valid = { objectType: 'MOOE', expenseParticular: 'Travel', uacsCode: '502' };
            const old = { objectType: 'MOOE', expenseParticular: 'Missing', uacsCode: '009-OLD' };
            return [window.uacs.validateProgramUacsSelection(refs, valid),
                window.uacs.validateProgramUacsSelection(refs, old, old),
                window.uacs.validateProgramUacsSelection(refs, { ...old, expenseParticular: 'Travel' }, old),
                window.uacs.programUacsOptions(refs, { ...valid, expenseParticular: '' }).map(option => option.value)];
        });
        assert.equal(result[0], null); assert.equal(result[1], null); assert.ok(result[2]);
        assert.equal(new Set(result[3]).size, 2);
    });

    for (const type of types) for (const mode of ['create', 'detail']) {
        await test(`${type} ${mode}: blank defaults, all scoped choices, explicit search, keyboard, dependent resets and no persistence on cancel`, async () => {
            const before = await fingerprints(db);
            await open(type, mode);
            if (type !== 'staffing_requirements') await assertValue('UACS Code', mode === 'create' ? '' : '502 - Travel expenses');
            await choose('Particular', 'Travel');
            if (mode === 'create' || type === 'staffing_requirements') await assertValue('UACS Code', '');
            await combo('UACS Code').click(); await assertChoices(2);
            await combo('UACS Code').fill('AIRLINE'); await assertChoices(1);
            await page.keyboard.press('Enter'); await assertValue('UACS Code', '503 - Airline tickets');
            await page.getByRole('button', { name: 'Open UACS Code choices', exact: true }).click(); await assertChoices(2);
            await page.keyboard.press('Escape');
            await combo('UACS Code').fill('not a real reference');
            assert.equal(await combo('UACS Code').getAttribute('aria-invalid'), 'true');
            await choose('Particular', 'Single'); await assertValue('UACS Code', '');
            await combo('UACS Code').click(); await assertChoices(1);
            await page.keyboard.press('Escape');
            await combo('Object Type').selectOption('CO');
            await assertValue('Particular', ''); await assertValue('UACS Code', '');
            await combo('UACS Code').click(); await assertChoices(1);
            await page.getByRole('option', { name: '701 - Equipment acquisition', exact: true }).click();
            await assertValue('Particular', 'Equipment'); await assertValue('UACS Code', '701 - Equipment acquisition');
            await combo('Object Type').selectOption('CO'); await assertValue('UACS Code', '701 - Equipment acquisition');
            await choose('Particular', 'Equipment'); await assertValue('UACS Code', '701 - Equipment acquisition');
            await cancel();
            assert.deepEqual(await fingerprints(db), before);
        });
    }

    for (const type of types) await test(`${type}: confirmed create stores the raw selected code once`, async () => {
        await open(type, 'create');
        await choose('Particular', 'Travel'); await choose('UACS Code', '503 - Airline tickets');
        await page.locator('[name="operatingUnit"]').selectOption('NPMO');
        if (type === 'office_requirements') {
            await page.locator('[name="equipment"]').fill('Created fixture equipment');
            await page.locator('[name="purpose"]').fill('Fixture purpose');
            await page.locator('[name="numberOfUnits"]').fill('2'); await page.locator('[name="pricePerUnit"]').fill('50');
            for (const label of ['Physical Delivery Month', 'Target Obligation', 'Target Disbursement']) await selectMonth(label);
        } else if (type === 'staffing_requirements') {
            await page.locator('[name="personnelPosition"]').fill('Created fixture position');
            await page.locator('[name="amount"]').fill('100');
            await page.getByRole('button', { name: 'Add Item to List', exact: true }).click();
            await assertValue('Particular', ''); await assertValue('UACS Code', '');
        } else {
            await page.locator('[name="particulars"]').fill('Created fixture particulars'); await page.locator('[name="amount"]').fill('100');
        }
        const count = pendingWrites(), callbacks = await page.evaluate(() => window.fixture.confirmations.length);
        await save();
        await page.waitForFunction(n => window.fixture.confirmations.length === n + 1, callbacks);
        assert.equal(pendingWrites(), count + 1);
        const row = (await db.query(`select to_jsonb(t) value from ${type} t order by id desc limit 1`)).rows[0].value;
        assert.equal(row.uacsCode, '503');
        if (type === 'staffing_requirements') { assert.equal(row.expenses[0].uacsCode, '503'); assert.equal(row.expenses[0].expenseParticular, 'Travel'); }
        await open(type, 'detail', row.id);
        if (type !== 'staffing_requirements') await assertValue('UACS Code', '503 - Airline tickets');
    });

    for (const type of ['office_requirements', 'other_program_expenses']) await test(`${type}: failed save retains draft, retry/reload confirms code, legacy code survives unrelated edits`, async () => {
        await open(type); await choose('UACS Code', '503 - Airline tickets');
        const before = await state(db, type, 1);
        let reject = true;
        await page.route('**/rpc', async route => {
            if (reject && route.request().postDataJSON()?.name === 'commit_dcf_change') { reject = false; return route.fulfill({ json: { data: null, error: { message: 'Disposable rejected save' } } }); }
            return route.continue();
        });
        await Promise.all([page.waitForEvent('dialog'), save()]);
        await assertValue('UACS Code', '503 - Airline tickets'); assert.deepEqual(await state(db, type, 1), before);
        const count = pendingWrites(), callbacks = await page.evaluate(() => window.fixture.confirmations.length);
        await save(); await page.waitForFunction(n => window.fixture.confirmations.length === n + 1, callbacks);
        assert.equal(pendingWrites(), count + 1); await page.unroute('**/rpc');
        const confirmed = await state(db, type, 1);
        assert.equal(confirmed.record.uacsCode, '503'); assert.deepEqual(confirmed.financial, before.financial);
        await open(type); await assertValue('UACS Code', '503 - Airline tickets');
        await cancel();
        await db.query(`update ${type} set "uacsCode"='000-OLD' where id=1`);
        await open(type); await assertValue('UACS Code', '000-OLD');
        await page.locator(type === 'office_requirements' ? '[name="specs"]' : '[name="particulars"]').fill('Unrelated legacy edit');
        const old = await state(db, type, 1), c = await page.evaluate(() => window.fixture.confirmations.length);
        await save(); await page.waitForFunction(n => window.fixture.confirmations.length === n + 1, c);
        const saved = await state(db, type, 1); assert.equal(saved.record.uacsCode, '000-OLD'); assert.deepEqual(saved.financial, old.financial);
    });

    await test('Staffing nested edit retains draft on rejection, confirms once and preserves actuals and legacy references', async () => {
        const type = 'staffing_requirements';
        const base = await state(db, type, 1);
        const expenses = base.record.expenses.map(expense => ({ ...expense, objectType: 'MOOE', expenseParticular: 'Travel', uacsCode: '502', obligationDate: expense.obligationDate || '2026-01-01' }));
        await db.query('update staffing_requirements set expenses=$1::jsonb where id=1', [JSON.stringify(expenses)]);
        await open(type);
        await page.getByRole('button', { name: 'Edit financial item', exact: true }).first().click();
        await assertValue('Particular', 'Travel'); await assertValue('UACS Code', '502 - Travel expenses');
        await choose('UACS Code', '503 - Airline tickets');
        await page.getByRole('button', { name: 'Update Item', exact: true }).click();
        await assertValue('Particular', ''); await assertValue('UACS Code', '');
        const before = await state(db, type, 1);
        let reject = true;
        await page.route('**/rpc', async route => {
            if (reject && route.request().postDataJSON()?.name === 'commit_dcf_change') { reject = false; return route.fulfill({ json: { data: null, error: { message: 'Disposable rejected save' } } }); }
            return route.continue();
        });
        await Promise.all([page.waitForEvent('dialog'), save()]);
        assert.deepEqual(await state(db, type, 1), before);
        assert.match(await page.locator('.budget-item-card__meta').first().innerText(), /503/);
        const count = pendingWrites(), c = await page.evaluate(() => window.fixture.confirmations.length);
        await save(); await page.waitForFunction(n => window.fixture.confirmations.length === n + 1, c);
        assert.equal(pendingWrites(), count + 1); await page.unroute('**/rpc');
        const saved = await state(db, type, 1);
        assert.equal(saved.record.expenses[0].uacsCode, '503');
        assert.deepEqual(saved.financial, before.financial);
        assert.deepEqual(saved.record.expenses.map(expense => expense.id), before.record.expenses.map(expense => expense.id));
        await open(type);
        await page.getByRole('button', { name: 'Edit financial item', exact: true }).first().click();
        await assertValue('UACS Code', '503 - Airline tickets');
        await page.locator('.staffing-expense-editor__actions').getByRole('button', { name: 'Cancel', exact: true }).click();
        await cancel();
        const legacy = saved.record.expenses.map(expense => ({ ...expense, expenseParticular: '', uacsCode: '000-OLD' }));
        await db.query('update staffing_requirements set expenses=$1::jsonb where id=1', [JSON.stringify(legacy)]);
        await open(type); await page.getByRole('button', { name: 'Edit financial item', exact: true }).first().click();
        await assertValue('UACS Code', '000-OLD');
        await page.getByRole('button', { name: 'Update Item', exact: true }).click();
        await page.locator('[name="personnelPosition"]').fill('Unrelated legacy position edit');
        const previous = await state(db, type, 1), callbacks = await page.evaluate(() => window.fixture.confirmations.length);
        await save(); await page.waitForFunction(n => window.fixture.confirmations.length === n + 1, callbacks);
        const confirmed = await state(db, type, 1);
        assert.deepEqual(confirmed.financial, previous.financial);
        assert.equal(confirmed.record.expenses[0].uacsCode, '000-OLD');
    });

    await test('desktop and mobile popovers remain within the viewport', async () => {
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 900 }); await open('other_program_expenses', 'create');
            await choose('Particular', 'Travel'); await combo('UACS Code').click();
            const box = await page.locator('.reference-combobox__popover').boundingBox();
            assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            await page.screenshot({ path: `${f.artifacts}/uacs-${width}.png`, fullPage: true });
        }
    });
} finally { await f.close(); }
finish(f);

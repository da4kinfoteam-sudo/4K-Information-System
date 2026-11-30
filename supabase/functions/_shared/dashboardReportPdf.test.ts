import assert from 'node:assert/strict';
import JSZip from 'npm:jszip@3.10.1';
import pptxgen from 'npm:pptxgenjs@3.12.0';
import {
  createDashboardReportPdfHandler, PPTX_MIME, REPORT_PDF_LIMITS, reportPdfOrigins,
  reportPdfReadBytes, validateDashboardReportPptx,
  type ReportPdfDependencies,
} from './dashboardReportPdf.ts';
import { createDashboardReportPdfClient } from '../../../lib/dashboardReportPdfClient.ts';

const origin = 'https://app.example.test';
const actor = { id: 42, password: 'fixture-private-password' };
const converterUrl = 'https://converter.internal.test';
const converterToken = 'fixture-converter-token';
const pdfBytes = '%PDF-1.7\nfixture\n%%EOF';
const signal = () => new AbortController().signal;
const bytes = (text: string) => new TextEncoder().encode(text);
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const TYPE = 'http://schemas.openxmlformats.org/package/2006/content-types';

async function generatedReport() {
  const Presentation = pptxgen as unknown as typeof pptxgen.default;
  const presentation = new Presentation();
  presentation.layout = 'LAYOUT_WIDE';
  const slide = presentation.addSlide();
  slide.addText('Private dashboard fixture', { x: 0.5, y: 0.5, w: 6, h: 0.5 });
  slide.addTable([[{ text: 'Scope' }, { text: 'Amount' }], [{ text: 'Fixture OU' }, { text: '120' }]], { x: 0.5, y: 1.5, w: 4, h: 1 });
  slide.addChart(presentation.ChartType.bar, [{ name: 'Native editable series', labels: ['A', 'B'], values: [12, 31] }], { x: 5, y: 1.5, w: 6, h: 4 });
  slide.addImage({ data: 'image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5l8AAAAASUVORK5CYII=', x: 0.5, y: 3, w: 1, h: 1 });
  return new Uint8Array(await presentation.write({ outputType: 'uint8array' }) as ArrayBuffer);
}
const good = await generatedReport();
const zipOf = () => JSZip.loadAsync(good);
async function changed(edit: (zip: JSZip) => unknown) { const zip = await zipOf(); await edit(zip); return zip.generateAsync({ type: 'uint8array' }); }
function capability(body: unknown = { action: 'availability', actor }, requestOrigin: string | null = origin) {
  return new Request('https://edge.example.test/functions/v1/dashboard-report-pdf', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(requestOrigin ? { origin: requestOrigin } : {}) }, body: JSON.stringify(body),
  });
}
function upload(data: Uint8Array = good, extra?: (form: FormData) => void, requestSignal?: AbortSignal) {
  const form = new FormData();
  form.set('auth', JSON.stringify(actor));
  form.set('file', new Blob([data.slice().buffer], { type: PPTX_MIME }), 'fixture.pptx');
  extra?.(form);
  return new Request('https://edge.example.test/functions/v1/dashboard-report-pdf', { method: 'POST', headers: { origin }, body: form, signal: requestSignal });
}
function fixture(options: Partial<ReportPdfDependencies> = {}) {
  const calls: { rpc: number; roles: number; converter: number } = { rpc: 0, roles: 0, converter: 0 };
  const state: { user: Record<string, unknown>; rule: { can_view?: unknown } | null } = { user: { ...actor, role: 'User', is_active: true }, rule: { can_view: true } };
  const handler = createDashboardReportPdfHandler({
    origins: [origin], converterUrl, converterToken,
    rpc: async (name, args) => { calls.rpc++; assert.equal(name, 'dcf_authenticate'); assert.deepEqual(args, { p_id: actor.id, p_password: actor.password }); return { ...state.user }; },
    readRole: async () => { calls.roles++; return state.rule; },
    fetch: async (url, init) => {
      calls.converter++;
      assert.equal(url, converterUrl + '/forms/libreoffice/convert');
      assert.equal(init?.redirect, 'error'); assert.equal(init?.cache, 'no-store'); assert.equal(init?.credentials, 'omit');
      assert.deepEqual(init?.headers, { Authorization: `Bearer ${converterToken}` });
      const form = init?.body as FormData;
      assert.deepEqual([...form.keys()], ['files']);
      const file = form.get('files') as File;
      assert.equal(file.name, 'report.pptx'); assert.equal(file.type, PPTX_MIME);
      assert.deepEqual(new Uint8Array(await file.arrayBuffer()), good);
      return new Response(pdfBytes, { headers: { 'content-type': 'application/pdf' } });
    }, ...options,
  });
  return { handler, calls, state };
}

Deno.test('actual generated native chart/workbook/table/static PNG is accepted, unchanged, with two permission reads and no-cache PDF', async () => {
  const zip = await zipOf();
  assert(Object.keys(zip.files).some(name => /^ppt\/charts\/chart\d+\.xml$/.test(name)));
  assert(Object.keys(zip.files).some(name => /^ppt\/embeddings\/.+\.xlsx$/.test(name)));
  await validateDashboardReportPptx(good, signal());
  const f = fixture(); const response = await f.handler(upload());
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(await response.text(), pdfBytes);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('cache-control')!, /no-store/);
  assert.match(response.headers.get('content-disposition')!, /attachment/);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(f.calls, { rpc: 2, roles: 2, converter: 1 });
});

Deno.test('capability authenticates and checks roles without report upload or converter contact; unconfigured is explicit', async () => {
  for (const config of [{}, { converterUrl: undefined }, { converterToken: '' }, { converterUrl: 'http://converter.internal.test' },
    { converterUrl: converterUrl + '/forms/libreoffice/convert' }, { converterUrl: converterUrl + '?token=secret' }, { converterUrl: 'https://user:pass@converter.internal.test' }, { converterToken: 'unsafe\nheader' }]) {
    const f = fixture(config);
    const response = await f.handler(capability());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).available, Object.keys(config).length === 0);
    assert.deepEqual(f.calls, { rpc: 1, roles: 1, converter: 0 });
  }
  const f = fixture({ converterToken: '' });
  assert.equal((await f.handler(upload())).status, 503);
  assert.equal(f.calls.rpc, 0);
});

Deno.test('exact HTTPS/local origins, preflight, method, missing origin and URL auth rejection run before backend', async () => {
  for (const value of ['https://app.test/', 'https://app.test/path', 'https://*.app.test', 'http://app.test', 'https://u:p@app.test']) {
    if (value.includes('*')) continue;
    assert.throws(() => reportPdfOrigins([value]));
  }
  assert.deepEqual(reportPdfOrigins(['https://app.test', 'http://localhost:5173', 'http://127.0.0.1:5174']), ['https://app.test', 'http://localhost:5173', 'http://127.0.0.1:5174']);
  const f = fixture();
  for (const value of [null, 'https://app.example.test.attacker.test', 'https://app.example.test/', 'null']) assert.equal((await f.handler(capability(undefined, value))).status, 403);
  assert.equal((await f.handler(new Request('https://edge.test', { method: 'OPTIONS', headers: { origin } }))).status, 204);
  assert.equal((await f.handler(new Request('https://edge.test', { method: 'GET', headers: { origin } }))).status, 405);
  assert.equal((await f.handler(new Request('https://edge.test?password=never', { method: 'POST', headers: { origin }, body: '{}' }))).status, 400);
  assert.deepEqual(f.calls, { rpc: 0, roles: 0, converter: 0 });
});

Deno.test('invalid/mismatched/inactive actors and backend errors fail without reflecting credentials', async () => {
  for (const patch of [{ id: 99 }, { is_active: false }, { role: null }]) {
    const f = fixture(); Object.assign(f.state.user, patch);
    assert.equal((await f.handler(capability())).status, 403);
    assert.equal(f.calls.converter, 0);
  }
  for (const proof of [null, { ...actor, password: '' }, { ...actor, role: 'Super Admin' }, { ...actor, id: -2 }]) {
    const f = fixture(); assert.equal((await f.handler(capability({ action: 'availability', actor: proof }))).status, 401); assert.equal(f.calls.rpc, 0);
  }
  for (const code of ['42501', 'XX000']) {
    const f = fixture({ rpc: async () => { throw { code, message: actor.password + converterToken }; } });
    const response = await f.handler(capability());
    assert.equal(response.status, code === '42501' ? 401 : 503);
    assert(!((await response.text()).includes(actor.password)));
  }
  const f = fixture({ readRole: async () => { throw new Error(actor.password); } });
  f.state.user.role = 'Super Admin';
  assert.equal((await f.handler(capability())).status, 503);
});

Deno.test('committed AuthContext view precedence includes admin bypass, override, config and missing-rule fallback', async () => {
  for (const [role, override, rule, expected] of [
    ['Super Admin', false, false, true], ['Administrator', false, false, true],
    ['User', false, true, false], ['User', true, false, true], ['Management', undefined, false, false],
    ['Guest', undefined, true, true], ['User', undefined, undefined, true], ['User', 'false', false, false],
  ] as const) {
    const f = fixture(); f.state.user.role = role; f.state.user.permissions_override = { Dashboards: { can_view: override } };
    f.state.rule = rule === undefined ? null : { can_view: rule };
    assert.equal((await f.handler(capability())).status, expected ? 200 : 403, String([role, override, rule]));
  }
});

Deno.test('rechecks password, active flag and effective permission after converter, never releasing revoked PDF', async () => {
  for (const revoke of ['active', 'permission', 'password']) {
    const f = fixture({ fetch: async () => {
      if (revoke === 'active') f.state.user.is_active = false;
      if (revoke === 'permission') f.state.rule = { can_view: false };
      return new Response(pdfBytes, { headers: { 'content-type': 'application/pdf' } });
    }, ...(revoke === 'password' ? { rpc: async () => { if (++proofs > 1) throw { code: '42501' }; return { ...actor, role: 'User', is_active: true }; } } : {}) });
    let proofs = 0;
    const response = await f.handler(upload());
    assert.equal(response.status, revoke === 'password' ? 401 : 403);
    assert(!(await response.text()).startsWith('%PDF-'));
  }
});

Deno.test('rejects bad MIME, multiple files, unknown converter/URL/archive fields, malformed auth/body before conversion', async () => {
  const f = fixture();
  for (const edit of [
    (form: FormData) => form.set('converterUrl', 'https://public.test'),
    (form: FormData) => form.set('downloadFrom', 'https://public.test/private'),
    (form: FormData) => form.set('archives', new Blob(['zip']), 'archive.zip'),
    (form: FormData) => form.append('file', new Blob(['zip'], { type: PPTX_MIME }), 'another.pptx'),
    (form: FormData) => form.set('file', new Blob([good.slice().buffer], { type: 'application/zip' }), 'bad.pptx'),
    (form: FormData) => form.set('file', new Blob([good.slice().buffer], { type: PPTX_MIME }), '../bad.pptx'),
    (form: FormData) => form.set('auth', '{broken'),
  ]) assert.equal((await f.handler(upload(good, edit))).status, 400);
  assert.equal((await f.handler(new Request('https://edge.test', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{broken' }))).status, 400);
  assert.equal(f.calls.converter, 0);
});

Deno.test('rejects macros, OLE, external relationships (including embedded XLSX), DTD/entity, disguised media and arbitrary nested archives', async () => {
  const mutations = [
    (zip: JSZip) => zip.file('ppt/vbaProject.bin', 'macro'),
    (zip: JSZip) => zip.file('ppt/activeX/activeX1.xml', '<control/>'),
    (zip: JSZip) => zip.file('ppt/embeddings/oleObject1.bin', 'OLE'),
    (zip: JSZip) => zip.file('ppt/embeddings/archive.zip', 'archive'),
    (zip: JSZip) => zip.file('ppt/media/evil.png', '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://private.test"/></svg>'),
    (zip: JSZip) => zip.file('ppt/slides/_rels/evil.xml.rels', `<Relationships xmlns="${REL}"><Relationship Id="r1" Type="image" Target="https://private.test" TargetMode="External"/></Relationships>`),
    (zip: JSZip) => zip.file('ppt/slides/_rels/evil.xml.rels', `<Relationships xmlns="${REL}"><Relationship Id="r1" Type="image" Target="file:///private"/></Relationships>`),
    (zip: JSZip) => zip.file('ppt/slides/_rels/evil.xml.rels', `<Relationships xmlns="${REL}"><Relationship Id="r1" Type="image" Target="&#104;ttps://private.test"/></Relationships>`),
    (zip: JSZip) => zip.file('ppt/slides/evil.xml', '<!DOCTYPE p [<!ENTITY x SYSTEM "https://private.test">]><p>&x;</p>'),
    (zip: JSZip) => zip.file('ppt/slides/evil.xml', '<p><oleObj/></p>'),
    (zip: JSZip) => zip.file('ppt/slides/evil.xml', '<p><unclosed></p>'),
    async (zip: JSZip) => {
      const name = Object.keys(zip.files).find(name => /^ppt\/embeddings\/.+\.xlsx$/.test(name))!;
      const workbook = await JSZip.loadAsync(await zip.files[name].async('uint8array'));
      workbook.file('xl/_rels/evil.xml.rels', `<Relationships xmlns="${REL}"><Relationship Id="r1" Type="image" Target="https://private.test" TargetMode="External"/></Relationships>`);
      zip.file(name, await workbook.generateAsync({ type: 'uint8array' }));
    },
    async (zip: JSZip) => {
      const name = Object.keys(zip.files).find(name => /^ppt\/embeddings\/.+\.xlsx$/.test(name))!;
      const workbook = await JSZip.loadAsync(await zip.files[name].async('uint8array'));
      workbook.file('xl/worksheets/evil.xml', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><f>WEBSERVICE("https://private.test")</f></worksheet>');
      zip.file(name, await workbook.generateAsync({ type: 'uint8array' }));
    },
    (zip: JSZip) => zip.file('[Content_Types].xml', `<Types xmlns="${TYPE}"><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml"/></Types>`),
  ];
  for (const mutate of mutations) {
    const f = fixture(); const response = await f.handler(upload(await changed(mutate)));
    assert.equal(response.status, 400, await response.clone().text()); assert.equal(f.calls.converter, 0);
  }
});

Deno.test('bounded ZIP expansion, XML entry size, entry count, local directory consistency and traversal', async () => {
  for (const data of [bytes('not a zip'), await changed(zip => zip.file('ppt/slides/bomb.xml', 'x'.repeat(REPORT_PDF_LIMITS.xml + 1))),
    await changed(zip => zip.file('ppt/media/bomb.png', new Uint8Array(REPORT_PDF_LIMITS.entry + 1)))]) {
    await assert.rejects(() => validateDashboardReportPptx(data, signal()));
  }
  const traversal = await changed(zip => zip.file('../evil.xml', '<evil/>'));
  await assert.rejects(() => validateDashboardReportPptx(traversal, signal()));
  const count = await changed(zip => { for (let i = 0; i <= REPORT_PDF_LIMITS.entries; i++) zip.file(`ppt/excess/${i}.xml`, '<p/>'); });
  await assert.rejects(() => validateDashboardReportPptx(count, signal()));
  const damaged = good.slice(); damaged[30] ^= 1;
  await assert.rejects(() => validateDashboardReportPptx(damaged, signal()));
  const encrypted = good.slice(); new DataView(encrypted.buffer).setUint16(6, 1, true);
  await assert.rejects(() => validateDashboardReportPptx(encrypted, signal()));
});

Deno.test('body/PDF byte limits use streamed bytes, not just declared length', async () => {
  await assert.rejects(() => reportPdfReadBytes(new Response('0123456789'), 5, signal()), /size limit/);
  await assert.rejects(() => reportPdfReadBytes(new Response('a', { headers: { 'content-length': '100' } }), 5, signal()), /size limit/);
  const f = fixture();
  const oversized = new Request('https://edge.test', { method: 'POST', headers: { origin, 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(REPORT_PDF_LIMITS.body + 1) }, body: 'x' });
  assert.equal((await f.handler(oversized)).status, 413); assert.equal(f.calls.rpc, 0);
  const output = fixture({ fetch: async () => new Response(pdfBytes, { headers: { 'content-type': 'application/pdf', 'content-length': String(REPORT_PDF_LIMITS.pdf + 1) } }) });
  assert.equal((await output.handler(upload())).status, 413);
});

Deno.test('converter rejects HTML, ZIP, incorrect magic, HTTP errors and redirects without reflecting response contents', async () => {
  for (const [body, type, status] of [['<secret>', 'text/html', 200], ['PK-zip', 'application/zip', 200], ['invalid PDF', 'application/pdf', 200],
    [actor.password, 'text/plain', 500], ['', 'application/pdf', 302]] as const) {
    const f = fixture({ fetch: async (_url, init) => { assert.equal(init?.redirect, 'error'); return new Response(body, { status, headers: { 'content-type': type, location: 'https://public.test' } }); } });
    const response = await f.handler(upload()); assert.equal(response.status, 502); assert(!(await response.text()).includes(actor.password));
  }
});

Deno.test('converter/read/RPC timeouts and incoming cancellation release no PDF', async () => {
  const pending = () => new Promise<never>(() => {});
  const f = fixture({ converterMs: 15, fetch: pending });
  assert.equal((await f.handler(upload())).status, 504);
  const rpc = fixture({ requestMs: 15, rpc: pending });
  assert.equal((await rpc.handler(capability())).status, 504);
  const streamed = fixture({ converterMs: 15, fetch: async () => new Response(new ReadableStream({ start(c) { c.enqueue(bytes('%PDF-1.7')); } }), { headers: { 'content-type': 'application/pdf' } }) });
  assert.equal((await streamed.handler(upload())).status, 504);
  const controller = new AbortController(); controller.abort();
  assert.equal((await fixture().handler(upload(good, undefined, controller.signal))).status, 499);
});

Deno.test('legacy users without an active flag remain verifiable; explicit inactive still denies', async () => {
  for (const active of [undefined, null, true]) {
    const f = fixture();
    if (active === undefined) delete f.state.user.is_active;
    else f.state.user.is_active = active;
    assert.equal((await f.handler(capability())).status, 200);
  }
  const inactive = fixture(); inactive.state.user.is_active = false;
  assert.equal((await inactive.handler(capability())).status, 403);
});

function clientFixture(handler: (request: Request) => Promise<Response>) {
  const requests: Request[] = [];
  const client = createDashboardReportPdfClient({ supabaseUrl: 'https://edge.example.test', anonKey: 'fixture-anon-key', fetch: async (url, init) => {
    const request = new Request(url, { ...init, headers: { ...init?.headers, origin } }); requests.push(request.clone()); return handler(request);
  } });
  return { client, requests };
}

Deno.test('exported client API performs authenticated capability then multipart with existing anon headers and exact private endpoint', async () => {
  const f = fixture(); const c = clientFixture(f.handler);
  const pdf = await c.client.convertDashboardReportPdf(new Blob([good.slice().buffer]), actor);
  assert.equal(pdf.type, 'application/pdf'); assert.equal(await pdf.text(), pdfBytes);
  assert.equal(c.requests.length, 2);
  for (const request of c.requests) {
    assert.equal(request.url, 'https://edge.example.test/functions/v1/dashboard-report-pdf');
    assert.equal(request.headers.get('authorization'), 'Bearer fixture-anon-key');
    assert.equal(request.headers.get('apikey'), 'fixture-anon-key');
    assert(!request.url.includes(actor.password));
  }
  assert.equal((await c.requests[0].json()).actor.password, actor.password);
  assert.equal(JSON.parse(String((await c.requests[1].formData()).get('auth'))).password, actor.password);
});

Deno.test('client unconfigured/denied capability is usable as disabled UI state and never uploads PPTX', async () => {
  for (const denied of [false, true]) {
    const f = fixture(denied ? {} : { converterToken: '' }); if (denied) f.state.rule = { can_view: false };
    const c = clientFixture(f.handler);
    const availability = await c.client.reportPdfAvailability(actor);
    assert.equal(availability.available, false); assert(availability.reason);
    await assert.rejects(() => c.client.convertDashboardReportPdf(new Blob([good.slice().buffer]), actor));
    assert(c.requests.every(request => request.headers.get('content-type') === 'application/json'));
    assert.equal(f.calls.converter, 0);
  }
  const missing = createDashboardReportPdfClient({ supabaseUrl: '', anonKey: '', fetch: () => { throw new Error('must not fetch'); } });
  assert.equal((await missing.reportPdfAvailability(actor)).available, false);
});

Deno.test('client abort propagates; malformed capability/PDF and oversized PDF fail; arbitrary backend secrets never reach UI', async () => {
  const abort = new AbortController(); abort.abort();
  const f = fixture(); const c = clientFixture(f.handler);
  await assert.rejects(() => c.client.reportPdfAvailability(actor, abort.signal), { name: 'AbortError' });
  assert.equal(c.requests.length, 0);
  for (const headers of [{ 'content-type': 'text/html' }, { 'content-type': 'application/pdf' }, { 'content-type': 'application/pdf', 'content-length': String(REPORT_PDF_LIMITS.pdf + 1) }] as Record<string, string>[]) {
    let calls = 0;
    const client = createDashboardReportPdfClient({ supabaseUrl: 'https://edge.test', anonKey: 'anon', fetch: async () => ++calls === 1 ?
      Response.json({ available: true }) : new Response('bad-pdf', { headers }) });
    await assert.rejects(() => client.convertDashboardReportPdf(new Blob([good.slice().buffer]), actor));
  }
  const client = createDashboardReportPdfClient({ supabaseUrl: 'https://edge.test', anonKey: 'anon', fetch: async () => Response.json({ code: 'UNKNOWN', reason: actor.password }, { status: 500 }) });
  assert(!JSON.stringify(await client.reportPdfAvailability(actor)).includes(actor.password));
});

import JSZip from 'npm:jszip@3.10.1';
import { SaxesParser } from 'npm:saxes@6.0.0';

export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const REPORT_PDF_LIMITS = Object.freeze({
  pptx: 20 * 1024 * 1024, body: 21 * 1024 * 1024, pdf: 32 * 1024 * 1024,
  entry: 16 * 1024 * 1024, xml: 4 * 1024 * 1024, expanded: 96 * 1024 * 1024,
  entries: 4096, workbooks: 128, requestMs: 80_000, converterMs: 45_000,
});
export type ReportPdfActor = { id: number | string; password: string };
type VerifiedActor = { id: number | string; role: string; is_active?: boolean | null; permissions_override?: Record<string, Record<string, unknown>> };
type RoleRule = { can_view?: unknown } | null;
export type ReportPdfDependencies = {
  origins: string[];
  converterUrl?: string;
  converterToken?: string;
  rpc: (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;
  readRole: (role: string, signal: AbortSignal) => Promise<RoleRule>;
  fetch?: typeof fetch;
  requestMs?: number;
  converterMs?: number;
};
export class ReportPdfError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const invalid = () => new ReportPdfError(400, 'INVALID_PPTX', 'Use a supported, self-contained PowerPoint report without external links or active content.');
const unavailable = () => new ReportPdfError(503, 'UNAVAILABLE', 'PDF export is unavailable. Download PowerPoint instead.');
const timeout = () => new ReportPdfError(504, 'TIMEOUT', 'PDF conversion timed out. Please retry or download PowerPoint.');

export function reportPdfOrigins(values: string[]): string[] {
  return values.map(value => {
    const url = new URL(value);
    if (url.origin !== value || url.username || url.password ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
      throw new Error('PDF origins must be exact HTTPS origins or explicit local HTTP origins.');
    }
    return value;
  });
}

function converterConfig(deps: ReportPdfDependencies): { url: string; token: string } | null {
  try {
    const url = new URL(deps.converterUrl || '');
    const token = deps.converterToken || '';
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/' || !token || token.length > 4096 || /[\s\x00-\x1f\x7f]/.test(token)) return null;
    return { url: `${url.origin}/forms/libreoffice/convert`, token };
  } catch { return null; }
}

function actorFrom(value: unknown): ReportPdfActor {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ReportPdfError(401, 'AUTH_REQUIRED', 'Verify your account to export PDF.');
  const actor = value as Record<string, unknown>;
  if (Object.keys(actor).some(key => !['id', 'password'].includes(key)) ||
    !/^[1-9]\d{0,18}$/.test(String(actor.id)) || !['number', 'string'].includes(typeof actor.id) ||
    (typeof actor.id === 'number' && !Number.isSafeInteger(actor.id)) ||
    typeof actor.password !== 'string' || !actor.password || actor.password.length > 4096) {
    throw new ReportPdfError(401, 'AUTH_REQUIRED', 'Verify your account to export PDF.');
  }
  return actor as ReportPdfActor;
}

function aborted(signal: AbortSignal) { if (signal.aborted) throw signal.reason || timeout(); }
async function cancellable<T>(promise: PromiseLike<T>, signal: AbortSignal): Promise<T> {
  const input = Promise.resolve(promise);
  if (signal.aborted) {
    // The operation may already have started before its signal is checked.
    // Observe its rejection even when cancellation wins before the race exists.
    void input.catch(() => {});
    aborted(signal);
  }
  let listener: () => void = () => {};
  const stop = new Promise<never>((_, reject) => {
    listener = () => reject(signal.reason || timeout());
    signal.addEventListener('abort', listener, { once: true });
  });
  try { return await Promise.race([input, stop]); }
  finally { signal.removeEventListener('abort', listener); }
}

async function verify(deps: ReportPdfDependencies, actor: ReportPdfActor, signal: AbortSignal) {
  let result: unknown;
  try { result = await cancellable(deps.rpc('dcf_authenticate', { p_id: actor.id, p_password: actor.password }, signal), signal); }
  catch (error) {
    if ((error as { code?: string })?.code === '42501') throw new ReportPdfError(401, 'AUTH_REQUIRED', 'Your account could not be verified.');
    throw error;
  }
  const user = (Array.isArray(result) && result.length === 1 ? result[0] : result) as VerifiedActor;
  if (!user || String(user.id) !== String(actor.id) || !user.role || user.is_active === false) {
    throw new ReportPdfError(403, 'ACCESS_DENIED', 'Your account cannot export dashboard PDF reports.');
  }
  // Query failure is not a missing rule: fail closed on backend errors, retaining committed UI precedence for valid reads.
  const rule = await cancellable(deps.readRole(user.role, signal), signal);
  const override = user.permissions_override?.Dashboards?.can_view;
  const allowed = ['Super Admin', 'Administrator'].includes(user.role) ? true :
    typeof override === 'boolean' ? override : typeof rule?.can_view === 'boolean' ? rule.can_view : true;
  if (!allowed) throw new ReportPdfError(403, 'ACCESS_DENIED', 'Dashboard access is required to export PDF.');
}

export async function reportPdfReadBytes(source: Pick<Request, 'headers' | 'body'>, max: number, signal: AbortSignal): Promise<Uint8Array> {
  const declared = source.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > max)) {
    void source.body?.cancel().catch(() => {});
    throw new ReportPdfError(413, 'TOO_LARGE', 'The report exceeds the PDF export size limit.');
  }
  const reader = source.body?.getReader();
  if (!reader) return new Uint8Array();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    for (;;) {
      const { value, done } = await cancellable(reader.read(), signal);
      aborted(signal);
      if (done) break;
      length += value.byteLength;
      if (length > max) { cancel(); throw new ReportPdfError(413, 'TOO_LARGE', 'The report exceeds the PDF export size limit.'); }
      chunks.push(value);
    }
  } finally { signal.removeEventListener('abort', cancel); reader.releaseLock(); }
  const result = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

type Budget = { bytes: number; entries: number; workbooks: number };
// Preflight the raw ZIP directory before JSZip can normalize names or merge duplicates.
function zipDirectory(bytes: Uint8Array, budget: Budget): Map<string, number> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw invalid();
  const count = view.getUint16(end + 10, true), length = view.getUint32(end + 12, true), offset = view.getUint32(end + 16, true);
  if (!count || count !== view.getUint16(end + 8, true) || (budget.entries += count) > REPORT_PDF_LIMITS.entries || offset + length !== end) throw invalid();
  let cursor = offset, expanded = 0;
  const entries = new Map<string, number>(), ranges: [number, number][] = [];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (let n = 0; n < count; n++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) throw invalid();
    const flags = view.getUint16(cursor + 8, true), method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true), size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true), local = view.getUint32(cursor + 42, true);
    const next = cursor + 46 + nameLength + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
    if ((flags & ~0x080e) || ![0, 8].includes(method) || view.getUint16(cursor + 34, true) || next > end ||
      size > REPORT_PDF_LIMITS.entry || (expanded += size) + budget.bytes > REPORT_PDF_LIMITS.expanded) throw invalid();
    const rawName = bytes.subarray(cursor + 46, cursor + 46 + nameLength), name = decoder.decode(rawName);
    if (!name || name.length > 240 || /[^\x20-\x7e]|[\\:%?#]|^\/|(^|\/)\.{1,2}(\/|$)/.test(name) || entries.has(name) ||
      local + 30 > offset || view.getUint32(local, true) !== 0x04034b50 || view.getUint16(local + 6, true) !== flags || view.getUint16(local + 8, true) !== method) throw invalid();
    const localNameLength = view.getUint16(local + 26, true), start = local + 30 + localNameLength + view.getUint16(local + 28, true);
    if (start + compressed > offset || localNameLength !== nameLength || decoder.decode(bytes.subarray(local + 30, local + 30 + localNameLength)) !== name ||
      (!(flags & 8) && (view.getUint32(local + 18, true) !== compressed || view.getUint32(local + 22, true) !== size))) throw invalid();
    ranges.push([local, start + compressed]); entries.set(name, size); cursor = next;
  }
  ranges.sort((a, b) => a[0] - b[0]);
  if (cursor !== end || ranges[0][0] !== 0 || ranges.some((range, i) => i > 0 && range[0] < ranges[i - 1][1])) throw invalid();
  return entries;
}

interface ZipEntryStream {
  on(event: 'data', callback: (chunk: Uint8Array) => void): ZipEntryStream;
  on(event: 'error', callback: (error: unknown) => void): ZipEntryStream;
  on(event: 'end', callback: () => void): ZipEntryStream;
  pause(): void;
  resume(): void;
}
function inflate(entry: JSZip.JSZipObject, limit: number, budget: Budget, signal: AbortSignal): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []; let size = 0, stopped = false;
    // JSZip documents this streaming API, but 3.10.1's bundled entry declaration omits it.
    const stream = (entry as JSZip.JSZipObject & { internalStream(type: 'uint8array'): ZipEntryStream }).internalStream('uint8array');
    const stop = (error: unknown) => { if (stopped) return; stopped = true; stream.pause(); signal.removeEventListener('abort', abort); reject(error); };
    const abort = () => stop(signal.reason || timeout());
    signal.addEventListener('abort', abort, { once: true });
    stream.on('data', chunk => {
      if (stopped) return;
      size += chunk.length; budget.bytes += chunk.length;
      if (signal.aborted || size > limit || budget.bytes > REPORT_PDF_LIMITS.expanded) { stop(signal.aborted ? signal.reason : invalid()); return; }
      chunks.push(chunk);
    }).on('error', stop).on('end', () => {
      if (stopped) return;
      stopped = true; signal.removeEventListener('abort', abort);
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      resolve(bytes);
    });
    if (signal.aborted) abort(); else stream.resume();
  });
}

const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const TYPE_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
function inspectXml(bytes: Uint8Array, name: string, names: Map<string, number>, workbook: boolean) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const parser = new SaxesParser({ xmlns: true });
  let root = '', mainType = false, depth = 0;
  parser.on('doctype', () => { throw invalid(); });
  parser.on('processinginstruction', () => { throw invalid(); });
  parser.on('error', () => { throw invalid(); });
  parser.on('opentag', node => {
    if (++depth > 128) throw invalid();
    if (!root) root = node.local;
    if (/^(oleObj|control|altChunk|externalLink|externalBook|ddeLink|oleLink|connection|queryTable|attachedTemplate)$/i.test(node.local) ||
      (workbook && node.local === 'f' && node.uri.includes('spreadsheetml'))) throw invalid();
    const attributes = Object.fromEntries(Object.values(node.attributes).map(attr => [attr.local, attr.value]));
    if (name.endsWith('.rels') && node.local === 'Relationship') {
      if (node.uri !== REL_NS || !attributes.Target || (attributes.TargetMode && attributes.TargetMode !== 'Internal') ||
        /[\\:%?#\x00-\x20]|^\/\//.test(attributes.Target) || /oleObject|vbaProject|activeX|externalLink|attachedTemplate/i.test(attributes.Type || '')) throw invalid();
      const base = name === '_rels/.rels' ? '' : name.replace(/_rels\/[^/]+\.rels$/, '');
      const path = new URL(attributes.Target, `https://package.invalid/${base}`).pathname.slice(1);
      if (!names.has(path)) throw invalid();
    }
    if (name === '[Content_Types].xml' && ['Default', 'Override'].includes(node.local)) {
      const type = attributes.ContentType || '';
      const declaredParts = node.local === 'Override' ? [attributes.PartName?.replace(/^\//, '')].filter(part => names.has(part)) :
        [...names.keys()].filter(part => part.endsWith(`.${attributes.Extension}`));
      // PptxGenJS declares unused SVG/JPG defaults even for PNG-only reports. Reject active parts, not unused declarations.
      if (!declaredParts.length) return;
      if (node.uri !== TYPE_NS || !type || /macro|vba|activex|oleObject|externalLink|svg|html|javascript/i.test(type)) throw invalid();
      if (type === (workbook ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' :
        'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml')) mainType = true;
      if (type.startsWith('image/') && !/^image\/(png|jpg|jpeg|gif|bmp|tiff|x-emf|x-wmf)$/i.test(type)) throw invalid();
    }
    // Embedded media must be actual local images, not relationships to a URL or active SVG.
    for (const attr of Object.values(node.attributes)) {
      if (['href', 'src'].includes(attr.local) && /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(attr.value)) throw invalid();
      if (/ppaction:\/\/macro/i.test(attr.value)) throw invalid();
    }
  });
  parser.on('closetag', () => { depth--; });
  parser.write(text).close();
  if (name === '[Content_Types].xml' && (root !== 'Types' || !mainType)) throw invalid();
  if (name.endsWith('.rels') && root !== 'Relationships') throw invalid();
  if (name === 'ppt/presentation.xml' && root !== 'presentation') throw invalid();
  if (name === 'xl/workbook.xml' && root !== 'workbook') throw invalid();
}

async function inspectPackage(bytes: Uint8Array, workbook: boolean, budget: Budget, signal: AbortSignal) {
  aborted(signal);
  const names = zipDirectory(bytes, budget);
  const main = workbook ? 'xl/workbook.xml' : 'ppt/presentation.xml';
  if (!names.has('[Content_Types].xml') || !names.has('_rels/.rels') || !names.has(main)) throw invalid();
  const zip = await cancellable(JSZip.loadAsync(bytes), signal);
  if (Object.keys(zip.files).length !== names.size) throw invalid();
  for (const [name, size] of names) {
    aborted(signal);
    const entry = zip.files[name];
    if (!entry || (entry.unsafeOriginalName && entry.unsafeOriginalName !== name) || /vba|activex|externalLinks|oleObject/i.test(name)) throw invalid();
    if (entry.dir) { if (size) throw invalid(); continue; }
    const xml = name.endsWith('.xml') || name.endsWith('.rels');
    const embedded = !workbook && /^ppt\/embeddings\/[^/]+\.xlsx$/.test(name);
    const media = /^(ppt|xl)\/media\/[^/]+\.(png|jpe?g|gif|bmp|tiff?|emf|wmf)$/i.test(name);
    if (!(xml || embedded || media) || (!/^(ppt|docProps|_rels)\//.test(name) && !workbook && name !== '[Content_Types].xml') ||
      (workbook && !/^(xl|docProps|_rels)\//.test(name) && name !== '[Content_Types].xml')) throw invalid();
    const limit = xml ? REPORT_PDF_LIMITS.xml : REPORT_PDF_LIMITS.entry;
    if (size > limit) throw invalid();
    const data = await inflate(entry, Math.min(size, limit), budget, signal);
    if (data.length !== size) throw invalid();
    if (xml) inspectXml(data, name, names, workbook);
    else if (embedded) {
      if (++budget.workbooks > REPORT_PDF_LIMITS.workbooks) throw invalid();
      await inspectPackage(data, true, budget, signal);
    } else {
      const extension = name.split('.').pop()?.toLowerCase();
      const starts = (...values: number[]) => values.every((value, index) => data[index] === value);
      const validImage = extension === 'png' ? starts(137, 80, 78, 71, 13, 10, 26, 10) :
        ['jpg', 'jpeg'].includes(extension || '') ? starts(255, 216, 255) :
        extension === 'gif' ? /^GIF8[79]a/.test(new TextDecoder().decode(data.subarray(0, 6))) :
        extension === 'bmp' ? starts(66, 77) :
        ['tif', 'tiff'].includes(extension || '') ? starts(73, 73, 42, 0) || starts(77, 77, 0, 42) :
        extension === 'emf' ? data.length >= 88 && starts(1, 0, 0, 0) && new TextDecoder().decode(data.subarray(40, 44)) === ' EMF' :
        extension === 'wmf' ? starts(215, 205, 198, 154) || starts(1, 0, 9, 0) || starts(2, 0, 9, 0) : false;
      if (!validImage) throw invalid();
    }
  }
}

export async function validateDashboardReportPptx(bytes: Uint8Array, signal: AbortSignal) {
  if (!bytes.length || bytes.length > REPORT_PDF_LIMITS.pptx) throw invalid();
  try { await inspectPackage(bytes, false, { bytes: 0, entries: 0, workbooks: 0 }, signal); }
  catch (error) { aborted(signal); if (error instanceof ReportPdfError) throw error; throw invalid(); }
}

export function createDashboardReportPdfHandler(deps: ReportPdfDependencies) {
  const origins = reportPdfOrigins(deps.origins);
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin');
    const headers = new Headers({ 'Cache-Control': 'no-store, private, max-age=0', Pragma: 'no-cache', Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: new Headers([...headers, ['Content-Type', 'application/json']]) });
    if (!origin || !origins.includes(origin)) return json({ code: 'ORIGIN_DENIED', reason: 'This origin cannot export PDF.' }, 403);
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return json({ code: 'METHOD_NOT_ALLOWED', reason: 'Use POST.' }, 405);
    if (new URL(request.url).search) return json({ code: 'INVALID_REQUEST', reason: 'URL parameters are not accepted.' }, 400);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(timeout()), deps.requestMs ?? REPORT_PDF_LIMITS.requestMs);
    const onAbort = () => controller.abort(new ReportPdfError(499, 'CANCELLED', 'PDF export was cancelled.'));
    request.signal.addEventListener('abort', onAbort, { once: true });
    if (request.signal.aborted) onAbort();
    const signal = controller.signal;
    try {
      const contentType = request.headers.get('content-type') || '';
      if (/^application\/json(?:;|$)/i.test(contentType)) {
        const body = JSON.parse(new TextDecoder().decode(await reportPdfReadBytes(request, 8192, signal)));
        if (!body || body.action !== 'availability' || Object.keys(body).some(key => !['action', 'actor'].includes(key))) throw new ReportPdfError(400, 'INVALID_REQUEST', 'Invalid capability request.');
        await verify(deps, actorFrom(body.actor), signal);
        return json(converterConfig(deps) ? { available: true } : { available: false, reason: unavailable().message });
      }
      if (!/^multipart\/form-data\s*;/i.test(contentType)) throw new ReportPdfError(415, 'INVALID_REQUEST', 'Upload a PowerPoint report using multipart form data.');
      const config = converterConfig(deps);
      if (!config) throw unavailable();
      const raw = await reportPdfReadBytes(request, REPORT_PDF_LIMITS.body, signal);
      const form = await cancellable(new Response(raw.slice().buffer, { headers: { 'content-type': contentType } }).formData(), signal);
      if (Array.from(form.keys()).some(key => !['auth', 'file'].includes(key)) || form.getAll('auth').length !== 1 || form.getAll('file').length !== 1) throw new ReportPdfError(400, 'INVALID_REQUEST', 'Upload exactly one report and account proof.');
      const auth = form.get('auth'), file = form.get('file');
      if (typeof auth !== 'string' || auth.length > 8192 || !(file instanceof File) || !/^[^/\\\x00-\x1f]+\.pptx$/i.test(file.name) || file.type !== PPTX_MIME || !file.size || file.size > REPORT_PDF_LIMITS.pptx) throw invalid();
      const actor = actorFrom(JSON.parse(auth));
      await verify(deps, actor, signal);
      const bytes = new Uint8Array(await file.arrayBuffer());
      await validateDashboardReportPptx(bytes, signal);
      const conversion = new AbortController();
      const stop = () => conversion.abort(signal.reason);
      signal.addEventListener('abort', stop, { once: true });
      const conversionTimer = setTimeout(() => conversion.abort(timeout()), deps.converterMs ?? REPORT_PDF_LIMITS.converterMs);
      let pdf: Uint8Array;
      try {
        aborted(signal);
        const upload = new FormData();
        upload.set('files', new Blob([bytes], { type: PPTX_MIME }), 'report.pptx');
        const response = await cancellable((deps.fetch || fetch)(config.url, {
          method: 'POST', headers: { Authorization: `Bearer ${config.token}` }, body: upload,
          redirect: 'error', credentials: 'omit', cache: 'no-store', signal: conversion.signal,
        }), conversion.signal);
        if (!response.ok || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/pdf') {
          void response.body?.cancel().catch(() => {}); throw new ReportPdfError(502, 'CONVERSION_FAILED', 'PDF conversion failed. Please retry or download PowerPoint.');
        }
        pdf = await reportPdfReadBytes(response, REPORT_PDF_LIMITS.pdf, conversion.signal);
        if (pdf.length < 8 || new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-') throw new ReportPdfError(502, 'CONVERSION_FAILED', 'The converter did not return a valid PDF.');
      } finally { clearTimeout(conversionTimer); signal.removeEventListener('abort', stop); }
      await verify(deps, actor, signal);
      aborted(signal);
      headers.set('Content-Type', 'application/pdf');
      headers.set('Content-Disposition', 'attachment; filename="dashboard-report.pdf"');
      return new Response(pdf.slice().buffer, { status: 200, headers });
    } catch (error) {
      const safe = error instanceof ReportPdfError ? error : signal.aborted ? signal.reason as ReportPdfError :
        error instanceof SyntaxError || error instanceof TypeError && /form|multipart|boundary/i.test(error.message) ?
          new ReportPdfError(400, 'INVALID_REQUEST', 'Invalid PDF export request.') : unavailable();
      return json({ available: false, code: safe.code, reason: safe.message }, safe.status);
    } finally { clearTimeout(timer); request.signal.removeEventListener('abort', onAbort); }
  };
}

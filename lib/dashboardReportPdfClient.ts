export type DashboardReportPdfActor = { id: number | string; password: string };
export type DashboardReportPdfAvailability = { available: boolean; reason?: string };
export class DashboardReportPdfError extends Error {
  constructor(public code: string, message: string, public status = 0) { super(message); this.name = 'DashboardReportPdfError'; }
}
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const UNAVAILABLE = 'PDF export is unavailable. Download PowerPoint instead.';
const MAX_PPTX = 20 * 1024 * 1024, MAX_PDF = 32 * 1024 * 1024;
const messages: Record<string, string> = {
  UNAVAILABLE, AUTH_REQUIRED: 'Verify your account to export PDF.', ACCESS_DENIED: 'Your account cannot export dashboard PDF reports.',
  TIMEOUT: 'PDF conversion timed out. Please retry or download PowerPoint.', TOO_LARGE: 'The report exceeds the PDF export size limit.',
  INVALID_PPTX: 'Use a supported, self-contained PowerPoint report without external links or active content.',
  INVALID_REQUEST: 'The PDF export request was rejected.', ORIGIN_DENIED: 'PDF export is not enabled for this application address.',
  CONVERSION_FAILED: 'PDF conversion failed. Please retry or download PowerPoint.',
};

export function createDashboardReportPdfClient(config: { supabaseUrl: string; anonKey: string; fetch?: typeof fetch }) {
  let endpoint = '';
  try {
    const url = new URL(config.supabaseUrl);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error();
    if (config.anonKey) endpoint = `${url.origin}/functions/v1/dashboard-report-pdf`;
  } catch { /* A missing build environment is an unavailable format, not a public fallback. */ }

  function validActor(actor: DashboardReportPdfActor) {
    if (!actor || !['number', 'string'].includes(typeof actor.id) || !/^[1-9]\d{0,18}$/.test(String(actor.id)) ||
      (typeof actor.id === 'number' && !Number.isSafeInteger(actor.id)) || typeof actor.password !== 'string' || !actor.password || actor.password.length > 4096) {
      throw new DashboardReportPdfError('AUTH_REQUIRED', messages.AUTH_REQUIRED, 401);
    }
  }

  async function request<T>(body: BodyInit, json: boolean, signal: AbortSignal | undefined, consume: (response: Response, signal: AbortSignal) => Promise<T>): Promise<T> {
    signal?.throwIfAborted();
    if (!endpoint) throw new DashboardReportPdfError('UNAVAILABLE', UNAVAILABLE, 503);
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(new DashboardReportPdfError('TIMEOUT', messages.TIMEOUT, 504)), json ? 12_000 : 90_000);
    try {
      const response = await (config.fetch || fetch)(endpoint, {
        method: 'POST', body, headers: {
          apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}`,
          ...(json ? { 'Content-Type': 'application/json' } : {}),
        }, redirect: 'error', cache: 'no-store', credentials: 'omit', signal: controller.signal,
      });
      if (!response.ok) {
        let code = 'UNAVAILABLE';
        try { const value = JSON.parse(new TextDecoder().decode(await read(response, 8192, controller.signal))); if (messages[value.code]) code = value.code; } catch { /* Never reflect arbitrary backend responses or credentials. */ }
        throw new DashboardReportPdfError(code, messages[code], response.status);
      }
      return await consume(response, controller.signal);
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
      if (controller.signal.aborted) throw controller.signal.reason;
      if (error instanceof DashboardReportPdfError) throw error;
      throw new DashboardReportPdfError('UNAVAILABLE', UNAVAILABLE, 503);
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }

  async function reportPdfAvailability(actor: DashboardReportPdfActor, signal?: AbortSignal): Promise<DashboardReportPdfAvailability> {
    try {
      validActor(actor);
      return await request(JSON.stringify({ action: 'availability', actor: { id: actor.id, password: actor.password } }), true, signal, async (response, requestSignal) => {
        if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Error();
        const value = JSON.parse(new TextDecoder().decode(await read(response, 8192, requestSignal)));
        if (typeof value.available !== 'boolean') throw new Error();
        return value.available ? { available: true } : { available: false, reason: UNAVAILABLE };
      });
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
      return { available: false, reason: error instanceof DashboardReportPdfError ? error.message : UNAVAILABLE };
    }
  }

  async function convertDashboardReportPdf(pptx: Blob, actor: DashboardReportPdfActor, signal?: AbortSignal): Promise<Blob> {
    signal?.throwIfAborted();
    validActor(actor);
    if (!(pptx instanceof Blob) || !pptx.size || pptx.size > MAX_PPTX) throw new DashboardReportPdfError('TOO_LARGE', messages.TOO_LARGE, 413);
    if (pptx.type && pptx.type !== PPTX_MIME) throw new DashboardReportPdfError('INVALID_PPTX', messages.INVALID_PPTX, 400);
    // Do not upload report bytes when the server has no configured private converter.
    const availability = await reportPdfAvailability(actor, signal);
    if (!availability.available) throw new DashboardReportPdfError('UNAVAILABLE', availability.reason || UNAVAILABLE, 503);
    signal?.throwIfAborted();
    const body = new FormData();
    body.set('auth', JSON.stringify({ id: actor.id, password: actor.password }));
    body.set('file', new Blob([pptx], { type: PPTX_MIME }), 'dashboard-report.pptx');
    return request(body, false, signal, async (response, requestSignal) => {
      if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/pdf') throw new DashboardReportPdfError('CONVERSION_FAILED', messages.CONVERSION_FAILED, 502);
      const bytes = await read(response, MAX_PDF, requestSignal);
      if (bytes.length < 8 || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new DashboardReportPdfError('CONVERSION_FAILED', messages.CONVERSION_FAILED, 502);
      return new Blob([bytes.slice().buffer], { type: 'application/pdf' });
    });
  }
  return { reportPdfAvailability, convertDashboardReportPdf };
}

async function read(response: Response, max: number, signal: AbortSignal): Promise<Uint8Array> {
  const declared = response.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > max)) {
    void response.body?.cancel().catch(() => {});
    throw new DashboardReportPdfError('TOO_LARGE', messages.TOO_LARGE, 413);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new DashboardReportPdfError('CONVERSION_FAILED', messages.CONVERSION_FAILED, 502);
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let size = 0; const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if ((size += value.byteLength) > max) { cancel(); throw new DashboardReportPdfError('TOO_LARGE', messages.TOO_LARGE, 413); }
      chunks.push(value);
    }
  } finally { signal.removeEventListener('abort', cancel); reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

const env: Record<string, string | undefined> = (import.meta as ImportMeta & { env?: Record<string, string> }).env || {};
const defaultClient = createDashboardReportPdfClient({
  supabaseUrl: env.VITE_SUPABASE_URL || '',
  anonKey: env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_KEY || '',
});
export const reportPdfAvailability = defaultClient.reportPdfAvailability;
export const convertDashboardReportPdf = defaultClient.convertDashboardReportPdf;

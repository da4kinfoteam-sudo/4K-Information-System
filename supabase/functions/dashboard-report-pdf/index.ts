import { createClient } from 'npm:@supabase/supabase-js@2.39.0';
import { createDashboardReportPdfHandler } from '../_shared/dashboardReportPdf.ts';

// Only this service client calls the existing service-only credential verifier. Never use caller headers here.
const client = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

Deno.serve(createDashboardReportPdfHandler({
  origins: (Deno.env.get('REPORT_PDF_ALLOWED_ORIGINS') || '').split(',').map(value => value.trim()).filter(Boolean),
  converterUrl: Deno.env.get('REPORT_PDF_CONVERTER_URL'),
  converterToken: Deno.env.get('REPORT_PDF_CONVERTER_TOKEN'),
  rpc: async (name, args, signal) => {
    const { data, error } = await client.rpc(name, args).abortSignal(signal);
    if (error) throw error;
    return data;
  },
  readRole: async (role, signal) => {
    const { data, error } = await client.from('roles_config').select('can_view').eq('role', role).eq('module', 'Dashboards').abortSignal(signal).maybeSingle();
    if (error) throw error;
    return data;
  },
}));

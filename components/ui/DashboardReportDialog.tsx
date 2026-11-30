import React, { useEffect, useId, useRef, useState } from 'react';
import { Download, FileText, Presentation, X } from 'lucide-react';
import { filterYears, fundTypes, operatingUnits, tiers, type RefFundSource } from '../../constants';
import { isValidDashboardScope, type DashboardScope, type DashboardScopeField } from '../../lib/dashboardScope';
import { captureDashboardReportContext, reportDefaultFundingScope } from '../../lib/dashboardReportContext';
import { ScopeMultiSelect } from './DashboardScopeFilters';
import { FundYearField } from './FundYearField';
import type { DashboardReportFormat, DashboardReportSettings, DashboardReportSource, ReportAccess } from '../../lib/consolidatedReportTypes';
import { reportPdfAvailability, convertDashboardReportPdf, type DashboardReportPdfActor } from '../../lib/dashboardReportPdfClient';
import { UNSPECIFIED_FUND_SOURCE_FILTER } from '../../lib/fundSources';
import { loadedBuild } from '../../lib/buildInformation';

interface Props {
    source: DashboardReportSource;
    scope: DashboardScope;
    settings?: DashboardReportSettings;
    references: RefFundSource[];
    access: ReportAccess;
    actor: DashboardReportPdfActor;
    liveKey: string;
    onClose: () => void;
}

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function DashboardReportDialog({ source, scope, settings = {}, references, access, actor, liveKey, onClose }: Props) {
    const titleId = useId(), dialog = useRef<HTMLElement>(null), closeButton = useRef<HTMLButtonElement>(null);
    const initialKey = useRef(liveKey), latestKey = useRef(liveKey), request = useRef<AbortController | null>(null), pending = useRef(false);
    latestKey.current = liveKey;
    const [format, setFormat] = useState<DashboardReportFormat>('pptx');
    const [fundingScope, setFundingScope] = useState<DashboardScope>(() => structuredClone(source === 'IPO Level of Development' ? reportDefaultFundingScope(access, new Date().getFullYear()) : scope));
    const [lodYear, setLodYear] = useState(settings.lod?.year ?? String(new Date().getFullYear()));
    const [gadYear, setGadYear] = useState(settings.gad?.year ?? new Date().getFullYear());
    const [asOfMonth, setAsOfMonth] = useState(settings.physical?.asOfMonth ?? new Date().getMonth());
    const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
    const [pdf, setPdf] = useState<{ loading: boolean; available: boolean; reason?: string }>({ loading: false, available: false });
    const stale = initialKey.current !== liveKey;
    const needsFunding = source === 'IPO Level of Development';

    useEffect(() => {
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const frame = requestAnimationFrame(() => closeButton.current?.focus());
        const priorOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { cancelAnimationFrame(frame); request.current?.abort(); document.body.style.overflow = priorOverflow; previous?.focus(); };
    }, []);

    useEffect(() => { if (stale) request.current?.abort(); }, [stale]);
    useEffect(() => {
        if (format !== 'pdf' || stale) return;
        const controller = new AbortController();
        setPdf({ loading: true, available: false });
        void reportPdfAvailability(actor, controller.signal).then(result => {
            if (!controller.signal.aborted) setPdf({ loading: false, ...result });
        }).catch(() => { if (!controller.signal.aborted) setPdf({ loading: false, available: false, reason: 'PDF export could not be checked. Try again or download PowerPoint.' }); });
        return () => controller.abort();
    }, [format, stale, String(actor.id)]);

    const close = () => { request.current?.abort(); onClose(); };
    const updateScope = (field: DashboardScopeField, selection: DashboardScope[DashboardScopeField]) => {
        setFundingScope(previous => ({ ...previous, [field]: selection })); setError(''); setMessage('');
    };
    const submit = async () => {
        if (pending.current || stale || !isValidDashboardScope(fundingScope) || format === 'pdf' && !pdf.available) return;
        pending.current = true;
        const controller = new AbortController(); request.current = controller;
        setBusy(true); setError(''); setMessage('Preparing report data...');
        try {
            const reportReferences = structuredClone(references);
            const ensureCurrent = () => {
                controller.signal.throwIfAborted();
                if (initialKey.current !== latestKey.current) throw new Error('Your filters or access changed. Close and reopen Download Report.');
            };
            const context = captureDashboardReportContext({
                source, scope: fundingScope, references: reportReferences, access, buildVersion: loadedBuild.version,
                physical: { ...settings.physical, asOfMonth }, lod: { ...settings.lod, year: lodYear }, gad: { ...settings.gad, year: gadYear },
            });
            const { loadConsolidatedDashboardReport } = await import('../../lib/consolidatedReportLoader');
            const report = await loadConsolidatedDashboardReport(context, reportReferences, controller.signal);
            ensureCurrent();
            setMessage('Building presentation...');
            const { buildConsolidatedReportPowerPoint } = await import('../../lib/consolidatedReportPowerPoint');
            const pptx = await buildConsolidatedReportPowerPoint(report);
            ensureCurrent();
            if (format === 'pdf') setMessage('Converting report to PDF...');
            const artifact = format === 'pdf' ? await convertDashboardReportPdf(pptx, actor, controller.signal) : pptx;
            ensureCurrent();
            const url = URL.createObjectURL(artifact);
            const anchor = document.createElement('a');
            anchor.href = url; anchor.download = `${report.fileName}.${format}`; document.body.appendChild(anchor);
            anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000);
            setMessage('Your report is ready.');
        } catch (failure) {
            if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : 'The report could not be generated. Please retry.'); setMessage(''); }
        } finally {
            pending.current = false;
            if (!controller.signal.aborted) setBusy(false);
        }
    };

    const sourceOptions = [
        ...references.map(row => ({ value: row.uid, label: row.is_active ? row.label : `${row.label} (inactive)` })),
        { value: UNSPECIFIED_FUND_SOURCE_FILTER, label: 'Not Specified' },
    ];
    const fields = [
        { field: 'operatingUnits' as const, label: 'Operating Unit', all: 'All Operating Units', choices: access.dashboard.allOus ? operatingUnits : operatingUnits.filter(ou => ou === access.operatingUnit), disabled: !access.dashboard.allOus },
        { field: 'fundTypes' as const, label: 'Fund Type', all: 'All Fund Types', choices: fundTypes },
        { field: 'tiers' as const, label: 'Tier', all: 'All Tiers', choices: tiers },
        { field: 'years' as const, label: 'Fund Year', all: 'All Fund Years', choices: [...new Set([...filterYears, String(new Date().getFullYear())])].sort().reverse() },
    ];
    return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
        <section ref={dialog} className="modal-card dashboard-report-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={busy} tabIndex={-1} onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); close(); }
            if (event.key !== 'Tab') return;
            const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]') ?? [])].filter(node => node.offsetParent !== null);
            if (!controls.length) { event.preventDefault(); dialog.current?.focus(); return; }
            if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
            else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
        }}>
            <header className="modal-card__header"><h3 id={titleId}>Download Report</h3><button ref={closeButton} type="button" className="modal-card__close" onClick={close} aria-label="Close report download"><X size={18} /></button></header>
            <form onSubmit={event => { event.preventDefault(); void submit(); }} className="dashboard-report-dialog__form">
                <div className="modal-card__body custom-scrollbar">
                    <fieldset className="dashboard-report-dialog__formats" disabled={busy || stale}><legend className="form-label">Format</legend>
                        <label><input type="radio" name={`${titleId}-format`} value="pptx" checked={format === 'pptx'} onChange={() => { setFormat('pptx'); setError(''); }} /><Presentation size={18} aria-hidden="true" /><span>Editable PowerPoint (.pptx)</span></label>
                        <label><input type="radio" name={`${titleId}-format`} value="pdf" checked={format === 'pdf'} onChange={() => { setFormat('pdf'); setError(''); }} /><FileText size={18} aria-hidden="true" /><span>PDF (.pdf)</span></label>
                    </fieldset>
                    {format === 'pdf' && (pdf.loading ? <p role="status">Checking PDF availability...</p> : !pdf.available && <p role="alert" className="form-error">{pdf.reason}</p>)}
                    <fieldset className="dashboard-report-dialog__fields" disabled={busy || stale}>
                        {needsFunding && <div className="dashboard-report-dialog__funding">{fields.map(field => <ScopeMultiSelect key={field.field} label={field.label} allLabel={field.all} value={fundingScope[field.field]} options={field.choices.map(choice => ({ value: choice, label: choice }))} disabled={field.disabled} onChange={selection => updateScope(field.field, selection)} />)}
                            <ScopeMultiSelect label="Fund Source" allLabel="All Fund Sources" value={fundingScope.fundSources} options={sourceOptions} onChange={selection => updateScope('fundSources', selection)} />
                        </div>}
                        <div className="dashboard-report-dialog__periods">
                            <label className="major-filter-field"><span className="form-label">Physical Reporting Month</span><select className="form-control" value={asOfMonth} onChange={event => setAsOfMonth(Number(event.target.value))}>{months.map((month, i) => <option key={month} value={i}>{month}</option>)}</select></label>
                            {access.gad.view && <FundYearField label="PIMME Assessment Year" value={gadYear} onChange={year => setGadYear(year)} trackFormDraft={false} disabled={busy || stale} />}
                            {access.lod.view && <div className="major-filter-field"><label className="dashboard-report-dialog__latest"><input type="checkbox" checked={lodYear === 'All'} onChange={event => setLodYear(event.target.checked ? 'All' : settings.lod?.year !== 'All' && settings.lod?.year || String(new Date().getFullYear()))} />Latest Assessment Per IPO</label>
                                {lodYear !== 'All' && <FundYearField label="LOD Assessment Year" value={lodYear} onChange={year => setLodYear(String(year))} trackFormDraft={false} disabled={busy || stale} />}
                            </div>}
                        </div>
                    </fieldset>
                    {stale && <p className="form-error" role="alert">Your filters or access changed. Close and reopen Download Report.</p>}
                    {error && <p className="form-error" role="alert">{error}</p>}
                    {message && !stale && <p className="dashboard-report-dialog__status" role="status">{message}</p>}
                </div>
                <footer className="modal-card__footer"><button type="button" className="btn btn-secondary" onClick={close}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy || stale || !isValidDashboardScope(fundingScope) || format === 'pdf' && !pdf.available}><Download size={18} aria-hidden="true" /><span>{busy ? 'Generating...' : 'Download'}</span></button></footer>
            </form>
        </section>
    </div>;
}

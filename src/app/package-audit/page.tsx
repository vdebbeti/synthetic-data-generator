'use client';

import { useEffect, useState } from 'react';
import { Download, CheckCircle2, AlertTriangle, ShieldCheck, FileJson, Copy, Check } from 'lucide-react';
import { loadSynthDraft, updateSynthDraft, type SynthDraft } from '@/lib/syntheticData/draft';
import { RULES } from '@/lib/syntheticData/goldenRules';

function JsonPanel({ title, value, filename }: { title: string; value: unknown; filename: string }) {
  const [copied, setCopied] = useState(false);
  const text = JSON.stringify(value, null, 2);
  const empty = value == null;
  return (
    <section className="rounded-lg p-5 space-y-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2"><FileJson size={15} style={{ color: 'var(--accent-text)' }} /><h2 className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>{title}</h2></div>
        {!empty && (
          <div className="flex gap-2">
            <button onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>{copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}</button>
            <button onClick={() => { const u = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const a = document.createElement('a'); a.href = u; a.download = filename; a.click(); URL.revokeObjectURL(u); }} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><Download size={12} /> JSON</button>
          </div>
        )}
      </div>
      {empty ? (
        <div className="rounded-lg p-4 text-center text-xs" style={{ background: 'var(--surface-3)', border: '1px dashed var(--inner-border)', color: 'var(--text-faint)' }}>Not produced yet in this run.</div>
      ) : (
        <pre className="max-h-72 overflow-auto rounded-lg p-3 text-xs leading-relaxed" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>{text}</pre>
      )}
    </section>
  );
}

export default function PackageAuditPage() {
  const [draft, setDraft] = useState<SynthDraft | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notes, setNotes] = useState('');

  useEffect(() => { loadSynthDraft().then(d => { setDraft(d); setNotes(d?.audit?.notes || ''); setLoaded(true); }); }, []);

  const report = draft?.rawGenerated?.report;
  const rawSummary = draft?.rawGenerated ? {
    engine: draft.rawGenerated.engine,
    domainCount: draft.rawGenerated.domainCount,
    recordCount: draft.rawGenerated.recordCount,
    generatedAt: draft.rawGenerated.generatedAt,
    compilerRequest: draft.rawGenerated.compilerRequest,
    generatedCode: draft.rawGenerated.generatedCode,
    hasSas: !!draft.rawGenerated.sas,
  } : null;

  function buildPackage() {
    return {
      package: 'synthetic-data-audit-package',
      version: 1,
      generatedAt: new Date().toISOString(),
      study: draft?.studyName || draft?.spec?.studyName || 'unknown',
      provenance: {
        tool: 'Synthetic Data Generator',
        useCase: 'Synthetic clinical data generation for automation testing',
        engine: draft?.rawGenerated?.engine || null,
        subjectModel: '5 fixed subjects, one per disposition status',
      },
      goldenRules: { total: RULES.length, ids: RULES.map(r => r.id) },
      spec: draft?.spec || null,
      rawGeneration: draft?.rawGenerated ? {
        engine: draft.rawGenerated.engine,
        domainCount: draft.rawGenerated.domainCount,
        recordCount: draft.rawGenerated.recordCount,
        generatedAt: draft.rawGenerated.generatedAt,
        goldenRuleReport: draft.rawGenerated.report,
        sas: draft.rawGenerated.sas,
      } : null,
      sdtmMapping: draft?.sdtm || null,
      reviewNotes: notes,
    };
  }

  function downloadPackage() {
    const text = JSON.stringify(buildPackage(), null, 2);
    const u = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = u; a.download = `${draft?.studyName || 'study'}_synthetic_audit_package.json`; a.click(); URL.revokeObjectURL(u);
  }

  async function saveNotes() { await updateSynthDraft({ audit: { notes } }); }

  if (!loaded) return <div className="max-w-4xl mx-auto py-16 text-center text-sm px-4" style={{ color: 'var(--text-muted)' }}>Loading…</div>;

  const checks = [
    { label: 'eCRF spec imported', ok: !!draft?.spec },
    { label: 'Raw datasets generated', ok: !!draft?.rawGenerated?.sas },
    { label: 'Golden-rule gate passed', ok: !!report?.passed },
    { label: 'SDTM mapping produced', ok: !!draft?.sdtm?.code },
  ];

  return (
    <div className="max-w-6xl mx-auto py-6 md:py-10 space-y-5 px-4">
      <div>
        <h1 className="text-3xl md:text-4xl font-black" style={{ color: 'var(--text-primary)' }}>Review Package + Audit Trail</h1>
        <p className="mt-1 text-sm md:text-base max-w-3xl leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          One downloadable package: the eCRF spec, the generation request and output, the golden-rule findings, the SDTM
          mapping, and provenance — everything a reviewer needs to trust the synthetic data.
        </p>
      </div>

      <section className="rounded-lg p-5 space-y-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <h2 className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>Run completeness</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {checks.map(c => (
            <div key={c.label} className="flex items-center gap-2 rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
              {c.ok ? <CheckCircle2 size={16} style={{ color: '#059669' }} /> : <AlertTriangle size={16} style={{ color: 'var(--warning-text)' }} />}
              <span className="text-sm font-bold" style={{ color: c.ok ? 'var(--text-primary)' : 'var(--text-muted)' }}>{c.label}</span>
            </div>
          ))}
        </div>
      </section>

      {report && (
        <section className="rounded-lg p-4 flex items-center gap-2" style={{ background: report.passed ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)', border: `1px solid ${report.passed ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}` }}>
          <ShieldCheck size={16} style={{ color: report.passed ? '#059669' : '#dc2626' }} />
          <span className="text-sm font-bold" style={{ color: report.passed ? '#059669' : '#dc2626' }}>{report.summary}</span>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>Handoff JSON</h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            Transparent JSON for every handoff in this run. These panels replace the old standalone Handoff JSON page.
          </p>
        </div>
        <JsonPanel title="eCRF Spec" value={draft?.spec ?? null} filename="ecrf-spec.json" />
        <JsonPanel title="Raw generation handoff" value={rawSummary} filename="raw-generation-handoff.json" />
        <JsonPanel title="Golden-rule report" value={draft?.rawGenerated?.report ?? null} filename="golden-rule-report.json" />
        <JsonPanel title="SDTM designer and compiler handoff" value={draft?.sdtm ? {
          targetDomains: draft.sdtm.targetDomains,
          designerState: draft.sdtm.designerState,
          compilerRequest: draft.sdtm.compilerRequest,
          generatedCode: draft.sdtm.generatedCode,
          generatedAt: draft.sdtm.generatedAt,
        } : null} filename="sdtm-designer-handoff.json" />
      </section>

      <section className="rounded-lg p-5 space-y-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <h2 className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>Reviewer notes</h2>
        <textarea value={notes} onChange={e => setNotes(e.target.value)} onBlur={saveNotes} rows={4}
          placeholder="Add any review context, deviations, or sign-off notes — included in the audit package."
          className="w-full rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} />
      </section>

      <button onClick={downloadPackage} className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-black" style={{ background: '#7c3aed', color: '#fff' }}>
        <Download size={16} /> Download audit package (JSON)
      </button>
    </div>
  );
}

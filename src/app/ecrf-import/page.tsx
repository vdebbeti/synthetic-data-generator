'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Upload, Loader2, AlertCircle, CheckCircle2, FileJson, SlidersHorizontal, Database,
  Download, BookOpen,
} from 'lucide-react';
import { importEcrfWorkbook, type RawSheet } from '@/lib/syntheticData/ecrfImport';
import type { EcrfImportResult, ImportMessage } from '@/lib/syntheticData/types';
import { updateSynthDraft } from '@/lib/syntheticData/draft';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

function msgStyle(sev: ImportMessage['severity']) {
  if (sev === 'error') return { background: 'rgba(239,68,68,0.10)', border: 'rgba(239,68,68,0.30)', color: '#dc2626' };
  if (sev === 'warning') return { background: 'var(--warning-bg)', border: 'var(--warning-border)', color: 'var(--warning-text)' };
  return { background: 'rgba(37,99,235,0.08)', border: 'rgba(37,99,235,0.25)', color: '#1d4ed8' };
}

export default function EcrfImportPage() {
  const router = useRouter();
  const [studyName, setStudyName] = useState('STUDY01');
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<EcrfImportResult | null>(null);
  const [saving, setSaving] = useState(false);

  const errorMessages = result?.messages.filter(m => m.severity === 'error') || [];
  const canProceed = !!result && errorMessages.length === 0;
  const jsonPreview = result ? JSON.stringify(result.spec, null, 2) : '';

  async function processFile(file: File | undefined) {
    if (!file) return;
    if (!file.name.match(/\.(xlsx|xls)$/i)) { setError('Upload a .xlsx or .xls workbook.'); return; }
    if (file.size > MAX_FILE_SIZE) { setError('File too large (max 5 MB).'); return; }
    setParsing(true); setError(''); setResult(null); setFileName(file.name);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheets: RawSheet[] = wb.SheetNames.map(name => ({
        name,
        rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '', blankrows: false }),
      }));
      setResult(importEcrfWorkbook(sheets, file.name, studyName.trim() || 'STUDY01'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to parse this workbook.');
    } finally {
      setParsing(false);
    }
  }

  async function saveAndGo(dest: 'designer' | 'generate') {
    if (!result) return;
    setSaving(true);
    await updateSynthDraft({ studyName: result.spec.studyName, spec: result.spec });
    router.push(dest === 'designer' ? '/designer' : '/generate');
  }

  return (
    <div className="max-w-7xl mx-auto py-6 md:py-10 space-y-6 px-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
        <h1 className="text-3xl md:text-4xl font-black" style={{ color: 'var(--text-primary)' }}>Import eCRF Specification</h1>
        <p className="mt-2 max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          One sheet per CRF page. A deterministic reader finds the header row, maps your columns, and classifies each
          page&apos;s domain kind — exactly like the ARS-CORE ADaM importer. No AI interprets your spec, so the same
          workbook always produces the same JSON.
        </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/instructions#ecrf-import" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
            <BookOpen size={15} /> Instructions
          </Link>
          <a href="/documents/ecrf_spec_example.xlsx" download className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: '#7c3aed', color: '#fff' }}>
            <Download size={15} /> Download sample eCRF spec
          </a>
        </div>
      </div>

      <section className="rounded-lg p-4 flex items-start gap-3" style={{ background: '#f5f3ff', border: '1px solid #c4b5fd', color: '#5b21b6' }}>
        <AlertCircle size={19} className="mt-0.5 shrink-0" />
        <div>
          <h2 className="text-sm font-black">Deterministic by design</h2>
          <p className="mt-1 text-sm leading-relaxed">Accepts standard eCRF metadata sheets with a variable-name column plus optional Label, Type, Length, Codelist, Required, and Notes columns.</p>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[0.78fr_1.22fr] gap-5 items-start">
        <section className="rounded-lg p-5 space-y-5" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
          <div>
            <label className="text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Study name</label>
            <input value={studyName} onChange={e => setStudyName(e.target.value)}
              className="mt-1 w-full rounded-lg px-3 py-2 text-sm font-bold"
              style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} />
          </div>
          <label className="flex min-h-[160px] cursor-pointer flex-col items-center justify-center gap-3 rounded-lg p-5 text-center"
            style={{ background: 'var(--surface-3)', border: '2px dashed var(--inner-border)' }}>
            {parsing ? <Loader2 className="animate-spin" size={28} style={{ color: 'var(--accent-text)' }} /> : <Upload size={28} style={{ color: 'var(--accent-text)' }} />}
            <div>
              <div className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>{parsing ? 'Parsing workbook…' : fileName || 'Choose eCRF specification workbook'}</div>
              <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>.xlsx or .xls, up to 5 MB</div>
            </div>
            <input type="file" accept=".xlsx,.xls" className="hidden" onChange={e => processFile(e.target.files?.[0])} />
          </label>
          <a href="/documents/ecrf_spec_example.xlsx" download className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
            <Download size={15} /> Download example workbook for testing
          </a>
          {error && <div className="rounded-lg p-3 text-sm font-bold" style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.30)', color: '#dc2626' }}>{error}</div>}
          {result && (
            <div className="grid grid-cols-2 gap-2">
              {[['CRF pages', String(result.domains.length)], ['Variables', String(result.domains.reduce((a, d) => a + d.variables.length, 0))], ['Domain kinds', String(new Set(result.domains.map(d => d.kind)).size)], ['Status', errorMessages.length ? 'Blocked' : 'Ready']].map(([l, v]) => (
                <div key={l} className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
                  <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{l}</div>
                  <div className="mt-1 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{v}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>Parsed Spec (JSON)</h2>
            {result && (
              <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold"
                style={errorMessages.length ? { background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', color: 'var(--warning-text)' } : { background: 'rgba(16,185,129,0.13)', border: '1px solid rgba(16,185,129,0.35)', color: '#059669' }}>
                {errorMessages.length ? <AlertCircle size={12} /> : <CheckCircle2 size={12} />} {errorMessages.length ? `${errorMessages.length} blocking` : 'Ready'}
              </span>
            )}
          </div>

          {!result ? (
            <div className="rounded-lg p-10 text-center text-sm" style={{ background: 'var(--surface-3)', border: '1px dashed var(--inner-border)', color: 'var(--text-muted)' }}>
              Upload a workbook to see parsed CRF pages, the domain-kind classification, and the normalized eCRF JSON.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {result.domains.map(d => (
                  <span key={d.name} className="rounded-full px-3 py-1 text-xs font-bold" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
                    {d.name} · {d.kind} · {d.variables.length} vars
                  </span>
                ))}
              </div>
              <div className="grid gap-2">
                {result.messages.map((m, i) => {
                  const s = msgStyle(m.severity);
                  return <div key={i} className="rounded-lg p-3 text-xs font-bold" style={{ background: s.background, border: `1px solid ${s.border}`, color: s.color }}>{m.message}</div>;
                })}
              </div>
              <pre className="max-h-[380px] overflow-auto rounded-lg p-4 text-xs leading-relaxed" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>{jsonPreview}</pre>
              <div className="flex flex-wrap justify-end gap-2">
                <button onClick={() => saveAndGo('designer')} disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-60"
                  style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <SlidersHorizontal size={15} />} Review in Raw Designer
                </button>
                <button onClick={() => saveAndGo('generate')} disabled={!canProceed || saving}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ background: '#7c3aed', color: '#fff' }}>
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <Database size={15} />} Continue to Generate
                </button>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-faint)' }}><FileJson size={12} /> Spec saved locally to this run when you continue.</div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

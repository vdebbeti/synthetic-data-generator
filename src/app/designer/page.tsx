'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { SlidersHorizontal, Save, Database, Plus, Trash2, FileSpreadsheet, Loader2 } from 'lucide-react';
import { loadSynthDraft, updateSynthDraft } from '@/lib/syntheticData/draft';
import type { EcrfSpec, EcrfVariable, DomainKind } from '@/lib/syntheticData/types';

const KINDS: { value: DomainKind; label: string }[] = [
  { value: 'demographics', label: 'Demographics' },
  { value: 'eligibility', label: 'Eligibility' },
  { value: 'disposition', label: 'Disposition' },
  { value: 'exposure', label: 'Exposure' },
  { value: 'visit', label: 'Visit / Assessment' },
  { value: 'other', label: 'Other' },
];

const KIND_NOTE: Record<DomainKind, string> = {
  demographics: 'All 5 subjects, one record each.',
  eligibility: 'All 5 subjects; screen failure answers "N" to the eligibility question.',
  disposition: 'All 5 subjects; DSDECOD set per status.',
  exposure: 'Treated subjects only — screen failure excluded.',
  visit: 'Treated subjects only; one record per reached visit.',
  other: 'Treated subjects only (visit-like behavior).',
};

export default function DesignerPage() {
  const [spec, setSpec] = useState<EcrfSpec | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    loadSynthDraft().then(d => { setSpec(d?.spec || null); setLoaded(true); });
  }, []);

  const active = spec?.domains[activeIdx];
  const totalVars = useMemo(() => spec?.domains.reduce((a, d) => a + d.variables.length, 0) || 0, [spec]);

  function mutate(fn: (s: EcrfSpec) => EcrfSpec) {
    setSpec(prev => (prev ? fn(structuredClone(prev)) : prev));
    setSavedMsg('');
  }
  function setDomainKind(idx: number, kind: DomainKind) { mutate(s => { s.domains[idx].kind = kind; return s; }); }
  function setVar(di: number, vi: number, key: keyof EcrfVariable, value: string) { mutate(s => { s.domains[di].variables[vi] = { ...s.domains[di].variables[vi], [key]: value }; return s; }); }
  function addVar(di: number) { mutate(s => { s.domains[di].variables.push({ name: `NEWVAR${s.domains[di].variables.length + 1}` }); return s; }); }
  function removeVar(di: number, vi: number) { mutate(s => { s.domains[di].variables.splice(vi, 1); return s; }); }

  async function save() {
    if (!spec) return;
    setSaving(true);
    await updateSynthDraft({ spec, studyName: spec.studyName });
    setSaving(false);
    setSavedMsg('Saved to this run.');
  }

  if (!loaded) return <div className="max-w-7xl mx-auto py-16 text-center text-sm px-4" style={{ color: 'var(--text-muted)' }}>Loading…</div>;

  if (!spec) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center space-y-4 px-4">
        <SlidersHorizontal size={32} className="mx-auto" style={{ color: 'var(--text-faint)' }} />
        <h1 className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>No spec imported yet</h1>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Import an eCRF specification workbook first, then review it here.</p>
        <Link href="/ecrf-import" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: '#7c3aed', color: '#fff' }}>
          <FileSpreadsheet size={15} /> Go to eCRF Import
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-6 md:py-10 space-y-5 px-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-3xl md:text-4xl font-black" style={{ color: 'var(--text-primary)' }}>Raw Designer</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>{spec.studyName} · {spec.domains.length} CRF pages · {totalVars} variables. Confirm each page&apos;s kind — it governs which subjects and dates appear.</p>
        </div>
        <div className="flex items-center gap-2">
          {savedMsg && <span className="text-xs font-bold" style={{ color: '#059669' }}>{savedMsg}</span>}
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-60" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save
          </button>
          <Link href="/generate" onClick={() => save()} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: '#7c3aed', color: '#fff' }}>
            <Database size={15} /> Generate
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4 items-start">
        {/* Domain list */}
        <div className="rounded-lg p-2 space-y-1" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
          {spec.domains.map((d, i) => (
            <button key={i} onClick={() => setActiveIdx(i)} className="w-full text-left rounded-md px-3 py-2 transition"
              style={i === activeIdx ? { background: 'var(--accent-muted)', border: '1px solid var(--accent-border)' } : { background: 'transparent', border: '1px solid transparent' }}>
              <div className="text-sm font-black truncate" style={{ color: 'var(--text-primary)' }}>{d.name}</div>
              <div className="text-[11px] truncate" style={{ color: 'var(--text-faint)' }}>{d.kind} · {d.variables.length} vars</div>
            </button>
          ))}
        </div>

        {/* Active domain editor */}
        {active && (
          <div className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{active.name}</div>
                <h2 className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>{active.crfPage}</h2>
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider block mb-1" style={{ color: 'var(--text-faint)' }}>Domain kind</label>
                <select value={active.kind} onChange={e => setDomainKind(activeIdx, e.target.value as DomainKind)}
                  className="rounded-lg px-3 py-1.5 text-sm font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
                  {KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
              </div>
            </div>
            <div className="rounded-lg p-3 text-xs" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>
              <strong style={{ color: 'var(--accent-text)' }}>Generation behavior:</strong> {KIND_NOTE[active.kind]}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm" style={{ color: 'var(--text-primary)' }}>
                <thead>
                  <tr style={{ color: 'var(--text-faint)' }}>
                    {['Variable', 'Label', 'Type', 'Codelist / values', ''].map(h => <th key={h} className="text-left text-[10px] font-black uppercase tracking-wider pb-2 pr-2">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {active.variables.map((v, vi) => (
                    <tr key={vi} style={{ borderTop: '1px solid var(--divider)' }}>
                      <td className="py-1.5 pr-2"><input value={v.name} onChange={e => setVar(activeIdx, vi, 'name', e.target.value)} className="w-full rounded px-2 py-1 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></td>
                      <td className="py-1.5 pr-2"><input value={v.label || ''} onChange={e => setVar(activeIdx, vi, 'label', e.target.value)} className="w-full rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></td>
                      <td className="py-1.5 pr-2"><input value={v.type || ''} onChange={e => setVar(activeIdx, vi, 'type', e.target.value)} className="w-20 rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></td>
                      <td className="py-1.5 pr-2"><input value={v.codelist || ''} onChange={e => setVar(activeIdx, vi, 'codelist', e.target.value)} className="w-full rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></td>
                      <td className="py-1.5"><button onClick={() => removeVar(activeIdx, vi)} className="rounded p-1" style={{ color: '#dc2626' }}><Trash2 size={14} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button onClick={() => addVar(activeIdx)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>
              <Plus size={13} /> Add variable
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

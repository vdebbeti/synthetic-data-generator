'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, Sparkles, FileSpreadsheet, SlidersHorizontal, ShieldCheck,
  Database, ArrowRightLeft, FileArchive, CheckCircle, Trash2, MonitorCheck,
  BookOpen, Download, CirclePlay,
} from 'lucide-react';
import { loadSynthDraft, clearSynthDraft, type SynthDraft } from '@/lib/syntheticData/draft';
import { SUBJECTS } from '@/lib/syntheticData/subjectScenarios';

const stages = [
  { step: '01 Import', title: 'eCRF Spec Import', description: 'Upload an eCRF specification workbook. A deterministic reader parses every CRF page into structured JSON — no AI guessing about your columns.', href: '/ecrf-import', instructionHref: '/instructions#ecrf-import', icon: FileSpreadsheet },
  { step: '02 Raw Design', title: 'Raw Designer', description: 'Review the parsed pages, confirm each raw domain kind, and edit variables before generation.', href: '/designer', instructionHref: '/instructions#designer', icon: SlidersHorizontal },
  { step: '03 Generate', title: 'eCRF to Raw Datasets', description: 'Build 5 subjects, hand the compiler request to AI when needed, and gate the result through the golden rules.', href: '/generate', instructionHref: '/instructions#generate-raw', icon: Database },
  { step: '04 SDTM', title: 'SDTM Designer', description: 'Select SDTM IG templates, import SDTM Excel specs, and edit variables, SUPP-- metadata, VLM, and codelists.', href: '/sdtm-mapping', instructionHref: '/instructions#raw-to-sdtm', icon: ArrowRightLeft },
  { step: '05 Generate', title: 'Generate SDTM', description: 'Generate Raw-to-SDTM mapping code from saved SDTM metadata in SAS, R, or R+SAS.', href: '/generate-sdtm', instructionHref: '/instructions#raw-to-sdtm', icon: Database },
  { step: '06 Validate', title: 'CORE Validation', description: 'Run a browser preflight or localhost CDISC CORE validation against generated SDTM package files before audit packaging.', href: '/core-validation', instructionHref: '/instructions#core-validation', icon: MonitorCheck },
  { step: '07 Package', title: 'Review Package + Audit Trail', description: 'Review handoff JSON panels and bundle the spec, rule findings, compiler requests, generated code, and provenance.', href: '/package-audit', instructionHref: '/instructions#package-audit', icon: FileArchive },
];

export default function SyntheticDataLanding() {
  const [draft, setDraft] = useState<SynthDraft | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    loadSynthDraft().then(d => { if (active) { setDraft(d); setChecked(true); } });
    const onSaved = () => loadSynthDraft().then(d => active && setDraft(d));
    window.addEventListener('synthetic-data-draft-saved', onSaved);
    return () => { active = false; window.removeEventListener('synthetic-data-draft-saved', onSaved); };
  }, []);

  async function handleClear() {
    if (!window.confirm('Clear the current run — imported spec, generated datasets, golden-rule report, and SDTM mapping?')) return;
    await clearSynthDraft();
    setDraft(null);
  }

  const savedAt = draft?.updatedAt
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(draft.updatedAt))
    : '';

  return (
    <div className="max-w-7xl mx-auto py-6 md:py-10 space-y-8 px-4">
      <section className="rounded-lg overflow-hidden" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)', borderLeft: '3px solid #7c3aed' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="p-6 md:p-8 space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider"
              style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
              <Sparkles size={13} /> Guided synthetic-data workbench
            </div>
            <div>
              <h1 className="text-3xl md:text-5xl font-black" style={{ color: 'var(--text-primary)' }}>Synthetic Data Generator</h1>
              <p className="mt-3 max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                AI-enabled synthetic clinical data for automation testing. Import an eCRF spec, generate five
                subjects — one for every disposition status — as raw datasets, then map raw to SDTM. Every pass is
                checked against a written rule book of clinical-trial golden rules, so the output is correct by construction,
                not by luck.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/ecrf-import" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: '#7c3aed', color: '#fff' }}>
                Start: import eCRF spec <ArrowRight size={15} />
              </Link>
              <Link href="/golden-rules" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
                View golden rules <ShieldCheck size={15} />
              </Link>
              <Link href="/instructions" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
                Instructions <BookOpen size={15} />
              </Link>
              <a href="/documents/ecrf_spec_example.xlsx" download className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
                Download sample eCRF spec <Download size={15} />
              </a>
            </div>
          </div>
          <div className="p-6 md:p-8 flex flex-col gap-3" style={{ background: 'var(--surface-1)', borderLeft: '1px solid var(--card-border)' }}>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Run Status</div>
            <div className="rounded-lg p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)' }}>
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Imported spec</div>
              <div className="mt-1 text-sm font-bold truncate" style={{ color: draft?.spec ? 'var(--text-primary)' : 'var(--text-faint)' }}>
                {!checked ? '—' : draft?.spec ? `${draft.spec.domains.length} CRF pages · ${draft.spec.studyName}` : 'None imported'}
              </div>
            </div>
            <div className="rounded-lg p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)' }}>
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Raw generation</div>
              <div className="mt-1 text-sm font-bold" style={{ color: draft?.rawGenerated?.sas ? 'var(--text-primary)' : 'var(--text-faint)' }}>
                {!checked ? '—' : draft?.rawGenerated?.report
                  ? (draft.rawGenerated.report.passed ? `Passed · ${draft.rawGenerated.recordCount ?? 0} records` : `${draft.rawGenerated.report.errors} blocking issues`)
                  : 'Not generated'}
              </div>
            </div>
            <div className="rounded-lg p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)' }}>
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Last saved</div>
              <div className="mt-1 text-sm font-bold" style={{ color: savedAt ? 'var(--text-primary)' : 'var(--text-faint)' }}>{!checked ? '—' : savedAt || 'No active run'}</div>
            </div>
            {checked && draft && (
              <button type="button" onClick={handleClear}
                className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition"
                style={{ background: 'rgba(220,38,38,0.08)', color: '#dc2626', border: '1px solid rgba(220,38,38,0.2)' }}>
                <Trash2 size={14} /> Clear Run
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-lg overflow-hidden" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[0.85fr_1.15fr] gap-0">
          <div className="p-5 md:p-6 space-y-3" style={{ borderRight: '1px solid var(--card-border)' }}>
            <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider"
              style={{ background: 'rgba(124,58,237,0.12)', color: '#7c3aed', border: '1px solid rgba(124,58,237,0.28)' }}>
              <CirclePlay size={13} /> Tool demo
            </div>
            <div>
              <h2 className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>Watch the full workflow</h2>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                A quick walkthrough of how the Synthetic Data Generator moves from eCRF import through raw data,
                SDTM mapping, validation, and audit-ready packaging.
              </p>
            </div>
          </div>
          <div className="p-3 md:p-4">
            <div className="relative aspect-video w-full overflow-hidden rounded-lg" style={{ background: '#0f172a', border: '1px solid var(--inner-border)' }}>
              <iframe
                className="absolute inset-0 h-full w-full"
                src="https://www.youtube.com/embed/TiEDbDKs9QQ?rel=0"
                title="Synthetic Data Generator demo"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      </section>

      {/* Subject scenarios — the core logic */}
      <section className="rounded-lg p-5 space-y-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex items-center gap-2">
          <CheckCircle size={16} style={{ color: '#059669' }} />
          <h2 className="text-base font-black" style={{ color: 'var(--text-primary)' }}>The five fixed subjects — one per disposition status</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {SUBJECTS.map(s => (
            <div key={s.subjectId} className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
              <div className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>{s.subjectId}</div>
              <div className="text-[11px] font-bold uppercase tracking-wide mt-0.5" style={{ color: 'var(--accent-text)' }}>{s.disposition}</div>
              <div className="text-xs mt-1 leading-snug" style={{ color: 'var(--text-muted)' }}>{s.label}</div>
            </div>
          ))}
        </div>
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-faint)' }}>
          Disposition drives everything: the screen failure gets no exposure or post-screening records; the discontinued
          subject gets nothing after its termination date; the completed subject gets the full visit schedule. These laws are
          enforced deterministically, then re-verified by the golden-rule checker.
        </p>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>Pipeline</h2>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Each stage has a defined job while staying part of one traceable, auditable run.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {stages.map(stage => {
            const Icon = stage.icon;
            return (
              <div key={stage.title}
                className="group relative h-full rounded-lg p-5 transition hover:-translate-y-1"
                style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)', borderLeft: '3px solid #7c3aed', boxShadow: '0 2px 10px rgba(15,23,42,0.07)' }}>
                <Link href={stage.href} aria-label={`Open ${stage.title}`} className="absolute inset-0 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500/35" />
                <div className="flex items-start justify-between gap-3">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)' }}>
                    <Icon size={19} style={{ color: 'var(--accent-text)' }} />
                  </div>
                  <span className="rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider" style={{ background: 'rgba(124,58,237,0.12)', color: '#7c3aed', border: '1px solid rgba(124,58,237,0.28)' }}>Active</span>
                </div>
                <div className="mt-4 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--accent-text)' }}>{stage.step}</div>
                <h3 className="mt-1 text-lg font-black" style={{ color: 'var(--text-primary)' }}>{stage.title}</h3>
                <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>{stage.description}</p>
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <Link href={stage.href} className="relative z-10 inline-flex items-center gap-2 text-sm font-bold group-hover:gap-3 transition-all" style={{ color: 'var(--accent-text)' }}>
                    Open workspace <ArrowRight size={15} />
                  </Link>
                  <Link href={stage.instructionHref} className="relative z-10 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
                    Instructions <BookOpen size={13} />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

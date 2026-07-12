'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import {
  AlertTriangle, ArrowRightLeft, BookOpen, Database,
  FileSpreadsheet, Plus, Trash2, Upload,
} from 'lucide-react';
import { loadSynthDraft, updateSynthDraft } from '@/lib/syntheticData/draft';
import type { EcrfSpec } from '@/lib/syntheticData/types';
import {
  IG_VERSIONS,
  addSupplementalQualifier,
  designFromSpec,
  getTemplatesForIg,
  hydrateDomain,
  instantiateTemplate,
  instantiateVariable,
  isSuppDomain,
  permissibleVariablesForDomain,
  suppDomainName,
  type CodelistTerm,
  type DomainTemplate,
  type SdtmDesignerState,
  type SdtmDomainDesign,
  type SdtmVariable,
  type SupplementalQualifier,
  type ValueLevelMetadata,
} from '@/lib/syntheticData/sdtmReference';

type EditorTab = 'variables' | 'suppqual' | 'vlm' | 'codelists';

function uid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function reconcileDomainForIg(domain: SdtmDomainDesign, igVersion: string): SdtmDomainDesign {
  const template = getTemplatesForIg(igVersion).find(item => item.domain === domain.domain);
  if (!template) return hydrateDomain({ ...domain, igVersion }, igVersion);
  const existing = new Map(domain.variables.map(variable => [variable.name.toUpperCase(), variable]));
  const referenceReqExp = template.variables
    .filter(variable => variable.core !== 'Perm')
    .map(variable => existing.get(variable.name.toUpperCase()) || instantiateVariable(template.domain, variable, domain.sourceDomains[0] || ''));
  const referenceNames = new Set(template.variables.filter(variable => variable.core !== 'Perm').map(variable => variable.name.toUpperCase()));
  const selectedOptionalAndCustom = domain.variables.filter(variable => !referenceNames.has(variable.name.toUpperCase()));
  return hydrateDomain({
    ...domain,
    igVersion,
    name: template.name,
    class: template.class,
    structure: template.structure,
    purpose: template.purpose,
    keys: template.keys,
    variables: [...referenceReqExp, ...selectedOptionalAndCustom],
  }, igVersion);
}

function normalizeDesigner(value: unknown, spec: EcrfSpec | null): SdtmDesignerState | null {
  const record = value && typeof value === 'object' ? value as Partial<SdtmDesignerState> : null;
  if (record?.schema === 'SyntheticSDTMDesigner.v0.2' && Array.isArray(record.domains)) {
    const igVersion = record.igVersion || 'SDTMIG 3.4';
    return {
      schema: 'SyntheticSDTMDesigner.v0.2',
      studyName: record.studyName || spec?.studyName || 'Imported Study',
      igVersion,
      domains: record.domains
        .filter(domain => !isSuppDomain(domain.domain))
        .map(domain => reconcileDomainForIg(hydrateDomain(domain, domain.igVersion || igVersion), domain.igVersion || igVersion)),
    };
  }
  return spec
    ? designFromSpec(spec)
    : { schema: 'SyntheticSDTMDesigner.v0.2', studyName: 'Imported Study', igVersion: 'SDTMIG 3.4', domains: [] };
}

function readCell(row: Record<string, unknown>, names: string[]) {
  const entry = Object.entries(row).find(([key]) => names.some(name => key.toLowerCase().replace(/\s+/g, '') === name.toLowerCase().replace(/\s+/g, '')));
  return entry ? String(entry[1] ?? '').trim() : '';
}

function customDomain(domain: string, igVersion: string): SdtmDomainDesign {
  const code = domain.toUpperCase().replace(/^SDTM\./, '').slice(0, 8);
  return {
    id: uid('sdtmdom'),
    domain: code,
    name: `${code} Domain`,
    igVersion,
    class: 'Custom',
    structure: 'One record per subject per topic observation',
    purpose: `Generate ${code} from selected raw source domains.`,
    keys: ['STUDYID', 'USUBJID', `${code}SEQ`],
    sourceDomains: [],
    variables: [],
    supplementalQualifiers: [],
    valueLevelMetadata: [],
    codelists: [],
  };
}

function parseSdtmWorkbook(workbook: XLSX.WorkBook, igVersion: string): SdtmDomainDesign[] {
  const rows = workbook.SheetNames.flatMap(sheetName => {
    const sheet = workbook.Sheets[sheetName];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }).map(row => ({ sheetName, row }));
  });
  const groups = new Map<string, Array<{ sheetName: string; row: Record<string, unknown> }>>();
  for (const item of rows) {
    const domain = readCell(item.row, ['Domain', 'Dataset', 'Dataset Name', 'Target', 'Target Dataset']) || item.sheetName;
    if (!domain) continue;
    const code = domain.toUpperCase().replace(/^SDTM\./, '').slice(0, 8);
    groups.set(code, [...(groups.get(code) || []), item]);
  }
  return [...groups.entries()].map(([domain, items]) => {
    const template = getTemplatesForIg(igVersion).find(item => item.domain === domain);
    const base = template ? instantiateTemplate(template, igVersion) : customDomain(domain, igVersion);
    const imported = items
      .map(({ row }) => {
        const name = readCell(row, ['Variable', 'Variable Name', 'Name', 'Target Variable']);
        if (!name) return null;
        return {
          id: uid('sdtmvar'),
          name: name.toUpperCase(),
          label: readCell(row, ['Label', 'Variable Label']) || name,
          type: (readCell(row, ['Type', 'Data Type']) || 'Char') as SdtmVariable['type'],
          length: readCell(row, ['Length', 'Len']) || '40',
          role: readCell(row, ['Role']) || 'Qualifier',
          core: (readCell(row, ['Core', 'Required']) || 'Perm') as SdtmVariable['core'],
          origin: (readCell(row, ['Origin']) || 'Derived') as SdtmVariable['origin'],
          sourceDomain: readCell(row, ['Source Domain', 'Source Dataset', 'Source']),
          sourceVariable: readCell(row, ['Source Variable', 'Source Var']),
          derivation: readCell(row, ['Derivation', 'Logic', 'Mapping Logic', 'Comment']),
          codelist: readCell(row, ['Codelist', 'Controlled Terminology', 'CT']),
        } satisfies SdtmVariable;
      })
      .filter((item): item is SdtmVariable => !!item);
    return {
      ...base,
      variables: imported.length ? imported : base.variables,
      sourceDomains: [...new Set(imported.map(item => item.sourceDomain).filter(Boolean))],
      supplementalQualifiers: base.supplementalQualifiers || [],
    };
  });
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: ok ? 'rgba(16,185,129,0.13)' : 'var(--warning-bg)', color: ok ? '#059669' : 'var(--warning-text)', border: `1px solid ${ok ? 'rgba(16,185,129,0.35)' : 'var(--warning-border)'}` }}>
      {label}
    </span>
  );
}

export default function SdtmMappingPage() {
  const [spec, setSpec] = useState<EcrfSpec | null>(null);
  const [hasRaw, setHasRaw] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [designer, setDesigner] = useState<SdtmDesignerState | null>(null);
  const [activeId, setActiveId] = useState('');
  const [tab, setTab] = useState<EditorTab>('variables');
  const [importMessage, setImportMessage] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    loadSynthDraft().then(d => {
      const loadedSpec = d?.spec || null;
      const loadedDesigner = normalizeDesigner(d?.sdtm?.designerState, loadedSpec);
      setSpec(loadedSpec);
      setHasRaw(!!d?.rawGenerated?.sas);
      setDesigner(loadedDesigner);
      setActiveId(loadedDesigner?.domains[0]?.id || '');
      setLoaded(true);
    });
  }, []);

  const templates = designer ? getTemplatesForIg(designer.igVersion) : getTemplatesForIg(IG_VERSIONS[0]);
  const activeDomain = designer?.domains.find(domain => domain.id === activeId) || designer?.domains[0] || null;
  const permissibleVariables = activeDomain ? permissibleVariablesForDomain(activeDomain) : [];
  const rawDomains = spec?.domains.map(domain => domain.name) || [];
  const designerText = designer ? JSON.stringify(designer, null, 2) : '';

  function mutateDesigner(fn: (state: SdtmDesignerState) => SdtmDesignerState) {
    setDesigner(prev => prev ? fn(structuredClone(prev)) : prev);
  }

  function addTemplate(template: DomainTemplate) {
    mutateDesigner(state => {
      if (state.domains.some(domain => domain.domain === template.domain)) return state;
      const next = instantiateTemplate(template, state.igVersion, rawDomains.filter(raw => raw.toUpperCase().includes(template.domain)));
      state.domains.push(next);
      setActiveId(next.id);
      setSavedMsg('');
      return state;
    });
  }

  function removeDomain(id: string) {
    mutateDesigner(state => {
      state.domains = state.domains.filter(domain => domain.id !== id);
      setActiveId(state.domains[0]?.id || '');
      setSavedMsg('');
      return state;
    });
  }

  function updateIgVersion(igVersion: string) {
    mutateDesigner(state => ({
      ...state,
      igVersion,
      domains: state.domains.map(domain => reconcileDomainForIg(domain, igVersion)),
    }));
  }

  function updateDomain<K extends keyof SdtmDomainDesign>(key: K, value: SdtmDomainDesign[K]) {
    if (!activeDomain) return;
    mutateDesigner(state => {
      state.domains = state.domains.map(domain => domain.id === activeDomain.id ? { ...domain, [key]: value } : domain);
      return state;
    });
  }

  function updateVariable(id: string, key: keyof SdtmVariable, value: string) {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      if (domain) domain.variables = domain.variables.map(variable => variable.id === id ? { ...variable, [key]: value } : variable);
      return state;
    });
  }

  function updateVlm(id: string, key: keyof ValueLevelMetadata, value: string) {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      if (domain) domain.valueLevelMetadata = domain.valueLevelMetadata.map(item => item.id === id ? { ...item, [key]: value } : item);
      return state;
    });
  }

  function updateCodelist(id: string, key: keyof CodelistTerm, value: string) {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      if (domain) domain.codelists = domain.codelists.map(item => item.id === id ? { ...item, [key]: value } : item);
      return state;
    });
  }

  function updateSuppQual(id: string, key: keyof SupplementalQualifier, value: string) {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      if (domain) domain.supplementalQualifiers = domain.supplementalQualifiers.map(item => item.id === id ? { ...item, [key]: value } : item);
      return state;
    });
  }

  function addVariable() {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      domain?.variables.push({ id: uid('sdtmvar'), name: 'NEWVAR', label: 'New variable', type: 'Char', length: '40', role: 'Qualifier', core: 'Perm', origin: 'Derived', sourceDomain: '', sourceVariable: '', derivation: 'Describe derivation logic.', codelist: '' });
      return state;
    });
  }

  function addPermissibleVariable(variable: Omit<SdtmVariable, 'id' | 'sourceDomain' | 'sourceVariable' | 'derivation'>) {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      if (!domain || domain.variables.some(item => item.name === variable.name)) return state;
      domain.variables.push(instantiateVariable(domain.domain, variable, domain.sourceDomains[0] || ''));
      return state;
    });
  }

  function addSuppQual() {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      if (domain) domain.supplementalQualifiers.push(addSupplementalQualifier(domain));
      return state;
    });
  }

  function addVlm() {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      domain?.valueLevelMetadata.push({ id: uid('vlm'), targetVariable: domain.variables[0]?.name || 'NEWVAR', whereVariable: 'TESTCD', comparator: 'EQ', whereValue: 'VALUE', label: 'Value-level metadata row', type: 'Char', length: '40', origin: 'Derived', source: '', derivation: 'Describe value-level derivation.' });
      return state;
    });
  }

  function addCodelist() {
    if (!activeDomain) return;
    mutateDesigner(state => {
      const domain = state.domains.find(item => item.id === activeDomain.id);
      domain?.codelists.push({ id: uid('ct'), codelist: 'SPONSOR', code: 'NEW', decode: 'New term', submissionValue: 'NEW', source: 'Sponsor' });
      return state;
    });
  }

  async function handleImport(file: File | null) {
    if (!file || !designer) return;
    setImportMessage('');
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const imported = parseSdtmWorkbook(workbook, designer.igVersion);
    if (!imported.length) {
      setImportMessage('No SDTM domains were found in the workbook.');
      return;
    }
    mutateDesigner(state => ({ ...state, domains: imported }));
    setActiveId(imported[0]?.id || '');
    setImportMessage(`Imported ${imported.length} SDTM domain${imported.length === 1 ? '' : 's'} from Excel.`);
  }

  async function saveDesigner() {
    if (!designer) return;
    const mapping = Object.fromEntries(designer.domains.map(domain => [domain.domain, domain.sourceDomains]));
    await updateSynthDraft({
      sdtm: {
        mappingText: JSON.stringify(mapping, null, 2),
        designerState: designer,
        targetDomains: designer.domains.map(domain => domain.domain),
      },
    });
    setSavedMsg('Saved metadata.');
  }

  if (!loaded) return <div className="max-w-7xl mx-auto py-16 text-center text-sm px-4" style={{ color: 'var(--text-muted)' }}>Loading...</div>;
  if (!designer) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center space-y-4 px-4">
        <ArrowRightLeft size={32} className="mx-auto" style={{ color: 'var(--text-faint)' }} />
        <h1 className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>Start with raw metadata or import SDTM spec</h1>
        <Link href="/ecrf-import" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: 'var(--accent)', color: '#fff' }}>
          <FileSpreadsheet size={15} /> Import an eCRF spec
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] py-6 md:py-10 space-y-6 px-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl md:text-4xl font-black" style={{ color: 'var(--text-primary)' }}>SDTM Designer</h1>
            <Link href="/instructions#raw-to-sdtm" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', color: 'var(--accent-text)', border: '1px solid var(--inner-border)' }}>
              <BookOpen size={15} /> Instructions
            </Link>
          </div>
          <p className="mt-2 max-w-4xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Select SDTM domains from the chosen IG, edit variable metadata, SUPP-- metadata, VLM, and codelists, or import an SDTM Excel spec. Code generation lives in Generate SDTM.
          </p>
        </div>
        <div className="rounded-lg px-3 py-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
          <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Work status</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusPill ok={hasRaw} label={hasRaw ? 'Raw generated' : 'Raw not generated'} />
            <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>{designer.domains.length} selected SDTM</span>
            {savedMsg && <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: 'rgba(16,185,129,0.13)', color: '#059669', border: '1px solid rgba(16,185,129,0.35)' }}>{savedMsg}</span>}
          </div>
        </div>
      </div>

      {!hasRaw && (
        <div className="rounded-lg p-3 flex items-center gap-2 text-sm font-bold" style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', color: 'var(--warning-text)' }}>
          <AlertTriangle size={15} /> Raw generation is recommended first, but SDTM metadata can be designed or imported now.
        </div>
      )}

      <section className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Database size={18} style={{ color: 'var(--accent-text)' }} /><h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>SDTM Designer</h2></div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={designer.igVersion} onChange={event => updateIgVersion(event.target.value)} className="rounded-lg px-3 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
              {IG_VERSIONS.map(version => <option key={version}>{version}</option>)}
            </select>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
              <Upload size={15} /> Import SDTM Excel
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={event => handleImport(event.target.files?.[0] || null)} />
            </label>
            <button onClick={saveDesigner} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
              Save Metadata
            </button>
            <Link href="/generate-sdtm" onClick={() => saveDesigner()} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-black" style={{ background: 'var(--accent)', color: '#fff' }}>
              Generate SDTM
            </Link>
          </div>
        </div>
        {importMessage && <div className="rounded-lg p-3 text-xs font-bold" style={{ background: 'var(--accent-muted)', border: '1px solid var(--accent-border)', color: 'var(--accent-text)' }}>{importMessage}</div>}

        <div className="grid grid-cols-1 xl:grid-cols-[320px_minmax(0,1fr)] gap-5">
          <aside className="rounded-lg p-3 space-y-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <div>
              <div className="text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Selected SDTM domains</div>
              <div className="mt-2 space-y-1">
                {designer.domains.map(domain => (
                  <button key={domain.id} onClick={() => setActiveId(domain.id)} className="w-full rounded-lg p-3 text-left" style={{ background: activeDomain?.id === domain.id ? 'var(--accent-muted)' : 'transparent', border: `1px solid ${activeDomain?.id === domain.id ? 'var(--accent-border)' : 'transparent'}` }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black truncate" style={{ color: 'var(--text-primary)' }}>{domain.domain} - {domain.name}</span>
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-black" style={{ background: 'var(--surface-4)', color: 'var(--accent-text)' }}>{domain.variables.length}</span>
                    </div>
                    <div className="mt-1 text-[11px] truncate" style={{ color: 'var(--text-faint)' }}>{domain.class}</div>
                  </button>
                ))}
                {!designer.domains.length && <div className="rounded-lg p-3 text-xs" style={{ background: 'var(--surface-4)', color: 'var(--text-faint)', border: '1px dashed var(--inner-border)' }}>Select templates below or import an SDTM spec.</div>}
              </div>
            </div>

            <div className="pt-3" style={{ borderTop: '1px solid var(--inner-border)' }}>
              <div className="text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>IG templates</div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {templates.map(template => {
                  const selected = designer.domains.some(domain => domain.domain === template.domain);
                  return (
                    <button key={template.domain} disabled={selected} onClick={() => addTemplate(template)} className="rounded-lg px-2 py-2 text-left text-xs font-bold disabled:opacity-45" style={{ background: selected ? 'var(--accent-muted)' : 'var(--surface-4)', color: selected ? 'var(--accent-text)' : 'var(--text-primary)', border: `1px solid ${selected ? 'var(--accent-border)' : 'var(--inner-border)'}` }}>
                      <span className="block font-black">{template.domain}</span>
                      <span className="block truncate text-[10px]" style={{ color: 'var(--text-faint)' }}>{template.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {activeDomain ? (
            <div className="rounded-lg p-4 space-y-4 min-w-0" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{activeDomain.igVersion}</div>
                  <h3 className="text-xl font-black" style={{ color: 'var(--text-primary)' }}>{activeDomain.domain} - {activeDomain.name}</h3>
                </div>
                <button onClick={() => removeDomain(activeDomain.id)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: '#dc2626' }}><Trash2 size={13} /> Remove SDTM</button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <label className="space-y-1"><span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Domain</span><input value={activeDomain.domain} onChange={event => updateDomain('domain', event.target.value.toUpperCase())} className="w-full rounded-lg px-3 py-2 text-sm font-black" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--accent-text)' }} /></label>
                <label className="space-y-1"><span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Name</span><input value={activeDomain.name} onChange={event => updateDomain('name', event.target.value)} className="w-full rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></label>
                <label className="space-y-1"><span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Class</span><input value={activeDomain.class} onChange={event => updateDomain('class', event.target.value)} className="w-full rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></label>
                <label className="space-y-1"><span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Source domains</span><input value={activeDomain.sourceDomains.join('|')} onChange={event => updateDomain('sourceDomains', event.target.value.split('|').map(value => value.trim()).filter(Boolean))} placeholder={rawDomains.join('|') || 'RAWDM|RAWAE'} className="w-full rounded-lg px-3 py-2 text-sm font-mono" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></label>
              </div>
              <label className="space-y-1 block"><span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Purpose</span><input value={activeDomain.purpose} onChange={event => updateDomain('purpose', event.target.value)} className="w-full rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} /></label>

              <div className="flex flex-wrap gap-2">
                {(['variables', 'suppqual', 'vlm', 'codelists'] as EditorTab[]).map(item => (
                  <button key={item} onClick={() => setTab(item)} className="rounded-lg px-3 py-2 text-xs font-black uppercase" style={tab === item ? { background: 'var(--accent)', color: '#fff' } : { background: 'var(--surface-4)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>{item === 'vlm' ? 'VLM' : item}</button>
                ))}
              </div>

              {tab === 'variables' && (
                <div className="space-y-3">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm" style={{ color: 'var(--text-primary)' }}>
                      <thead><tr style={{ color: 'var(--text-faint)' }}>{['Variable', 'Label', 'Type', 'Core', 'Origin', 'Source', 'Derivation', 'CT', ''].map(header => <th key={header} className="text-left text-[10px] font-black uppercase tracking-wider pb-2 pr-2">{header}</th>)}</tr></thead>
                      <tbody>{activeDomain.variables.map(variable => (
                        <tr key={variable.id} style={{ borderTop: '1px solid var(--divider)' }}>
                          <td className="py-1.5 pr-2"><input value={variable.name} onChange={event => updateVariable(variable.id, 'name', event.target.value.toUpperCase())} className="w-28 rounded px-2 py-1 text-xs font-bold" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }} /></td>
                          <td className="py-1.5 pr-2"><input value={variable.label} onChange={event => updateVariable(variable.id, 'label', event.target.value)} className="min-w-[180px] rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }} /></td>
                          <td className="py-1.5 pr-2"><select value={variable.type} onChange={event => updateVariable(variable.id, 'type', event.target.value)} className="w-24 rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }}>{['Char', 'Num', 'Date', 'Datetime'].map(value => <option key={value}>{value}</option>)}</select></td>
                          <td className="py-1.5 pr-2"><select value={variable.core} onChange={event => updateVariable(variable.id, 'core', event.target.value)} className="w-20 rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }}>{['Req', 'Exp', 'Perm'].map(value => <option key={value}>{value}</option>)}</select></td>
                          <td className="py-1.5 pr-2"><select value={variable.origin} onChange={event => updateVariable(variable.id, 'origin', event.target.value)} className="w-28 rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }}>{['CRF', 'Derived', 'Assigned', 'Protocol'].map(value => <option key={value}>{value}</option>)}</select></td>
                          <td className="py-1.5 pr-2"><input value={`${variable.sourceDomain}.${variable.sourceVariable}`.replace(/^\./, '').replace(/\.$/, '')} onChange={event => { const [sourceDomain = '', sourceVariable = ''] = event.target.value.split('.'); updateVariable(variable.id, 'sourceDomain', sourceDomain); updateVariable(variable.id, 'sourceVariable', sourceVariable); }} className="w-36 rounded px-2 py-1 text-xs font-mono" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }} /></td>
                          <td className="py-1.5 pr-2"><input value={variable.derivation} onChange={event => updateVariable(variable.id, 'derivation', event.target.value)} className="min-w-[280px] rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }} /></td>
                          <td className="py-1.5 pr-2"><input value={variable.codelist} onChange={event => updateVariable(variable.id, 'codelist', event.target.value)} className="w-24 rounded px-2 py-1 text-xs" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }} /></td>
                          <td className="py-1.5"><button onClick={() => mutateDesigner(state => { const domain = state.domains.find(item => item.id === activeDomain.id); if (domain) domain.variables = domain.variables.filter(item => item.id !== variable.id); return state; })} className="rounded p-1" style={{ color: '#dc2626' }}><Trash2 size={14} /></button></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <button onClick={addVariable} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}><Plus size={13} /> Add variable</button>
                  {!!permissibleVariables.length && (
                    <div className="rounded-lg p-3" style={{ background: 'var(--surface-4)', border: '1px dashed var(--inner-border)' }}>
                      <div className="text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Permissible variables available in {activeDomain.igVersion}</div>
                      <div className="mt-2 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                        {permissibleVariables.map(variable => (
                          <button key={variable.name} onClick={() => addPermissibleVariable(variable)} className="flex items-start gap-2 rounded-lg p-2 text-left" style={{ background: 'rgba(148,163,184,0.10)', border: '1px solid rgba(148,163,184,0.35)', color: 'var(--text-muted)' }}>
                            <Plus size={14} className="mt-0.5 shrink-0" />
                            <span className="min-w-0">
                              <span className="block text-xs font-black" style={{ color: 'var(--text-primary)' }}>{variable.name}</span>
                              <span className="block truncate text-[11px]">{variable.label}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'suppqual' && (
                <div className="space-y-3">
                  <div className="rounded-lg p-3 text-xs leading-relaxed" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>
                    Supplemental qualifiers for {activeDomain.domain} generate as <strong style={{ color: 'var(--accent-text)' }}>{suppDomainName(activeDomain.domain)}</strong>. They stay attached to this parent domain and are not selected as a separate SDTM domain.
                  </div>
                  <div className="grid gap-2">
                    {activeDomain.supplementalQualifiers.map(item => (
                      <div key={item.id} className="grid grid-cols-1 md:grid-cols-[110px_1fr_120px_120px_1fr_36px] gap-2 rounded-lg p-3" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }}>
                        <input value={item.qnam} onChange={event => updateSuppQual(item.id, 'qnam', event.target.value.toUpperCase().slice(0, 8))} placeholder="QNAM" className="rounded px-2 py-2 text-xs font-mono" />
                        <input value={item.qlabel} onChange={event => updateSuppQual(item.id, 'qlabel', event.target.value)} placeholder="QLABEL" className="rounded px-2 py-2 text-xs" />
                        <input value={item.idvar} onChange={event => updateSuppQual(item.id, 'idvar', event.target.value.toUpperCase())} placeholder="IDVAR" className="rounded px-2 py-2 text-xs font-mono" />
                        <input value={`${item.sourceDomain}.${item.sourceVariable}`.replace(/^\./, '').replace(/\.$/, '')} onChange={event => { const [sourceDomain = '', sourceVariable = ''] = event.target.value.split('.'); updateSuppQual(item.id, 'sourceDomain', sourceDomain); updateSuppQual(item.id, 'sourceVariable', sourceVariable); }} placeholder="RAW.VAR" className="rounded px-2 py-2 text-xs font-mono" />
                        <input value={item.derivation} onChange={event => updateSuppQual(item.id, 'derivation', event.target.value)} placeholder="Derivation" className="rounded px-2 py-2 text-xs" />
                        <button onClick={() => mutateDesigner(state => { const domain = state.domains.find(d => d.id === activeDomain.id); if (domain) domain.supplementalQualifiers = domain.supplementalQualifiers.filter(term => term.id !== item.id); return state; })} className="rounded p-1" style={{ color: '#dc2626' }}><Trash2 size={14} /></button>
                      </div>
                    ))}
                    {!activeDomain.supplementalQualifiers.length && (
                      <div className="rounded-lg p-3 text-xs" style={{ background: 'var(--surface-4)', border: '1px dashed var(--inner-border)', color: 'var(--text-faint)' }}>No supplemental qualifiers selected for {activeDomain.domain}.</div>
                    )}
                  </div>
                  <button onClick={addSuppQual} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}><Plus size={13} /> Add {suppDomainName(activeDomain.domain)} row</button>
                </div>
              )}

              {tab === 'vlm' && (
                <div className="space-y-3">
                  <div className="grid gap-2">
                    {activeDomain.valueLevelMetadata.map(item => (
                      <div key={item.id} className="grid grid-cols-1 md:grid-cols-6 gap-2 rounded-lg p-3" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }}>
                        <input value={item.targetVariable} onChange={event => updateVlm(item.id, 'targetVariable', event.target.value.toUpperCase())} placeholder="Target variable" className="rounded px-2 py-2 text-xs" />
                        <input value={item.whereVariable} onChange={event => updateVlm(item.id, 'whereVariable', event.target.value.toUpperCase())} placeholder="Where variable" className="rounded px-2 py-2 text-xs" />
                        <input value={item.whereValue} onChange={event => updateVlm(item.id, 'whereValue', event.target.value)} placeholder="Where value" className="rounded px-2 py-2 text-xs" />
                        <input value={item.label} onChange={event => updateVlm(item.id, 'label', event.target.value)} placeholder="Label" className="rounded px-2 py-2 text-xs" />
                        <input value={item.derivation} onChange={event => updateVlm(item.id, 'derivation', event.target.value)} placeholder="Derivation" className="rounded px-2 py-2 text-xs md:col-span-2" />
                      </div>
                    ))}
                  </div>
                  <button onClick={addVlm} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}><Plus size={13} /> Add VLM row</button>
                </div>
              )}

              {tab === 'codelists' && (
                <div className="space-y-3">
                  <div className="grid gap-2">
                    {activeDomain.codelists.map(item => (
                      <div key={item.id} className="grid grid-cols-1 md:grid-cols-[120px_120px_1fr_140px_120px_36px] gap-2 rounded-lg p-3" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)' }}>
                        <input value={item.codelist} onChange={event => updateCodelist(item.id, 'codelist', event.target.value.toUpperCase())} className="rounded px-2 py-2 text-xs" />
                        <input value={item.code} onChange={event => updateCodelist(item.id, 'code', event.target.value)} className="rounded px-2 py-2 text-xs" />
                        <input value={item.decode} onChange={event => updateCodelist(item.id, 'decode', event.target.value)} className="rounded px-2 py-2 text-xs" />
                        <input value={item.submissionValue} onChange={event => updateCodelist(item.id, 'submissionValue', event.target.value)} className="rounded px-2 py-2 text-xs" />
                        <select value={item.source} onChange={event => updateCodelist(item.id, 'source', event.target.value)} className="rounded px-2 py-2 text-xs"><option>CDISC CT</option><option>Sponsor</option></select>
                        <button onClick={() => mutateDesigner(state => { const domain = state.domains.find(d => d.id === activeDomain.id); if (domain) domain.codelists = domain.codelists.filter(term => term.id !== item.id); return state; })} className="rounded p-1" style={{ color: '#dc2626' }}><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                  <button onClick={addCodelist} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}><Plus size={13} /> Add codelist term</button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg p-8 text-center text-sm" style={{ background: 'var(--surface-3)', border: '1px dashed var(--inner-border)', color: 'var(--text-faint)' }}>Choose an SDTM template to start.</div>
          )}
        </div>
      </section>

      <section className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)', boxShadow: 'inset 4px 0 0 0 var(--accent)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>SDTM Metadata JSON</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>This is the metadata handoff used by Generate SDTM.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={saveDesigner} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>Save metadata</button>
            <Link href="/generate-sdtm" onClick={() => saveDesigner()} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-black" style={{ background: 'var(--accent)', color: '#fff' }}>Generate SDTM</Link>
          </div>
        </div>
        <pre className="max-h-[420px] overflow-auto rounded-lg p-3 text-xs" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>{designerText}</pre>
      </section>
    </div>
  );
}

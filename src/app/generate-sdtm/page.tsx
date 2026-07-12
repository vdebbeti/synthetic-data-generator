'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle, AlertTriangle, Check, CheckCircle2, Clipboard, Copy, Database, Download, FileSpreadsheet,
  KeyRound, ListChecks, Loader2, MonitorCheck, Route, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, XCircle,
} from 'lucide-react';
import CodeHighlighter from '@/components/CodeHighlighter';
import defaultModelConfig from '@/config/spec-to-code-models.json';
import { loadSynthDraft, updateSynthDraft } from '@/lib/syntheticData/draft';
import type { EcrfSpec } from '@/lib/syntheticData/types';
import { designFromSpec, type SdtmDesignerState } from '@/lib/syntheticData/sdtmReference';
import {
  confidenceColor,
  reviewSyntheticSdtmGeneratedCode,
  type SyntheticGeneratedCodeReview,
} from '@/lib/syntheticData/sdtmCodeReview';

type AiProvider = 'OpenAI' | 'Claude' | 'Gemini';
type KeyMode = 'platform' | 'user';
type Language = 'sas' | 'r' | 'r+sas';

interface ModelOption { id: string; label?: string }
interface RoutingSettings { keyMode: KeyMode; provider: AiProvider; model: string }
interface CompilerControls { recipeTemperature: number; maxOutputTokens: number }
interface GeneratedArtifact {
  id: string;
  label: string;
  language: string;
  fileName: string;
  purpose: string;
  code: string;
  reviewNotes: string[];
  warnings: string[];
  dependencies: string[];
}
interface GeneratedCodeBundle {
  schema: 'SyntheticGeneratedCodeBundle.v0.1';
  summary: string;
  artifacts: GeneratedArtifact[];
  validationChecklist: string[];
  warnings: string[];
  clinicalReview?: SyntheticGeneratedCodeReview;
  meta?: {
    provider?: string;
    model?: string;
    keyMode?: string;
    generatedAt?: string;
    usage?: { inputTokens: number; outputTokens: number; totalTokens: number; estimatedCostUsd?: number | null };
  };
}

const MODEL_OPTIONS = defaultModelConfig as Record<AiProvider, ModelOption[]>;
const PLATFORM_OPENAI_MODELS = ['gpt-4o-mini', 'gpt-4.1-mini'];
const DEFAULT_ROUTING_SETTINGS: RoutingSettings = { keyMode: 'user', provider: 'OpenAI', model: 'gpt-4o-mini' };
const DEFAULT_COMPILER_CONTROLS: CompilerControls = { recipeTemperature: 0.15, maxOutputTokens: 18000 };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asGeneratedBundle(value: unknown): GeneratedCodeBundle | null {
  const record = value && typeof value === 'object' ? value as Partial<GeneratedCodeBundle> : null;
  return record?.schema === 'SyntheticGeneratedCodeBundle.v0.1' && Array.isArray(record.artifacts) ? record as GeneratedCodeBundle : null;
}

function safeParse(text: string): { value: unknown | null; error: string } {
  if (!text.trim()) return { value: null, error: 'Compiler request JSON is empty.' };
  try {
    return { value: JSON.parse(text), error: '' };
  } catch (error) {
    return { value: null, error: error instanceof Error ? error.message : 'Invalid JSON.' };
  }
}

function download(name: string, text: string, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadJson(name: string, value: unknown) {
  download(name, JSON.stringify(value, null, 2), 'application/json');
}

function formatTimestamp(value?: string) {
  if (!value) return 'Not generated';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

function formatCost(value?: number | null) {
  if (typeof value !== 'number') return 'Not reported';
  return `$${value.toFixed(value < 0.01 ? 4 : 2)}`;
}

function buildCompilerRequest(
  spec: EcrfSpec | null,
  designer: SdtmDesignerState,
  language: Language,
  routingSettings: RoutingSettings,
  compilerControls: CompilerControls,
  customInstructions: string,
) {
  const backends = language === 'r+sas' ? ['R', 'SAS'] : [language.toUpperCase()];
  return {
    schema: 'SyntheticRawToSdtmGenerationRequest.v0.2',
    schemaPurpose: 'AI compiler request for production-like SDTM mapping code from raw datasets, SDTM metadata, SUPP-- metadata, VLM, codelists, and source mappings.',
    language,
    sourceSpec: spec,
    sdtmDesigner: designer,
    generationScope: {
      igVersion: designer.igVersion,
      outputs: designer.domains.map(domain => domain.domain),
      sourceDomains: [...new Set(designer.domains.flatMap(domain => domain.sourceDomains))],
      backends,
      preserveGoldenRules: true,
      supplementalQualifierHandling: 'SUPP-- datasets are generated as per-parent-domain outputs when supplementalQualifiers are present, e.g. DM -> SUPPDM and AE -> SUPPAE.',
    },
    requestedArtifacts: backends.map(backend => ({
      id: `raw-to-sdtm-${backend.toLowerCase()}`,
      label: `Raw to SDTM ${backend} program`,
      language: backend,
      purpose: 'Create selected SDTM domains from synthetic RAW datasets using SDTM Designer metadata.',
      inputs: ['SyntheticSDTMDesigner.v0.2', 'variable metadata', 'supplemental qualifier metadata', 'value-level metadata', 'codelists', 'source mappings', 'golden rules'],
    })),
    modelRouting: {
      keyMode: routingSettings.keyMode,
      provider: routingSettings.provider,
      model: routingSettings.model,
      credentialHandling: 'Use a user-supplied provider credential only for this generation request.',
    },
    compilerControls: {
      ...compilerControls,
      executionMode: 'Send the saved SDTM Designer JSON directly to the selected AI model.',
      repairPolicy: 'Generated output must be reviewed against SDTM IG, source metadata, SUPP-- rows, VLM, and codelists.',
    },
    aiInstructions: {
      boundary: 'Use selected SDTM domains, variables, SUPP-- supplemental qualifier rows, VLM, codelists, keys, source domains, source variables, and derivation text as source of truth.',
      doNotGenerate: ['ADaM datasets', 'TLF shells', 'fake raw source variables not present in source mapping unless parameterized'],
      sasProgrammingStyle: 'For SAS outputs, prefer Base SAS DATA steps, PROC SQL, PROC SORT, PROC TRANSPOSE, PROC FORMAT, and straightforward ODS/export statements. Avoid hash objects, DS2, PROC FCMP, complex return-code-driven macro control, and other advanced patterns unless the user explicitly asks for them.',
      reviewGate: 'Generated SDTM code is proposed code for human review and independent QC.',
      customInstructions: customInstructions.trim() || undefined,
    },
  };
}

function bundleFromArtifacts(params: { artifacts: GeneratedArtifact[]; studyName: string; language: Language; meta?: GeneratedCodeBundle['meta']; clinicalReview?: SyntheticGeneratedCodeReview }): GeneratedCodeBundle {
  const languageLabel = params.language === 'r+sas' ? 'R + SAS' : params.language.toUpperCase();
  return {
    schema: 'SyntheticGeneratedCodeBundle.v0.1',
    summary: `Generated Raw to SDTM ${languageLabel} program${params.artifacts.length === 1 ? '' : 's'} for ${params.studyName}.`,
    artifacts: params.artifacts,
    validationChecklist: [
      'Confirm all selected domains follow the chosen SDTMIG version.',
      'Confirm required variables, keys, SUPP-- rows, VLM, and codelists trace to source metadata.',
      'Verify screen failure and treatment timing rules are preserved.',
      'Run syntax checks and independent SDTM QC.',
    ],
    warnings: [],
    clinicalReview: params.clinicalReview,
    meta: params.meta || { generatedAt: new Date().toISOString() },
  };
}

function fallbackBundle(code: string, studyName: string, language: Language, meta?: GeneratedCodeBundle['meta']): GeneratedCodeBundle {
  const languageLabel = language === 'r+sas' ? 'R + SAS' : language.toUpperCase();
  return bundleFromArtifacts({
    studyName,
    language,
    meta,
    artifacts: [{
      id: `raw-to-sdtm-${language}`,
      label: `Raw to SDTM ${languageLabel} program`,
      language: languageLabel,
      fileName: `${studyName}_raw_to_sdtm.${language === 'r' ? 'R' : language === 'r+sas' ? 'txt' : 'sas'}`,
      purpose: 'Create SDTM domains from raw datasets using SDTM Designer metadata.',
      code,
      reviewNotes: ['Review every SDTM variable, SUPP-- row, VLM row, and codelist term against the selected IG before regulated use.'],
      warnings: [],
      dependencies: language === 'r' ? ['tidyverse'] : language === 'r+sas' ? ['tidyverse', 'SAS Base'] : ['SAS Base'],
    }],
  });
}

function reviewedBundle(bundle: GeneratedCodeBundle, designer: SdtmDesignerState): GeneratedCodeBundle {
  return {
    ...bundle,
    clinicalReview: reviewSyntheticSdtmGeneratedCode({
      artifacts: bundle.artifacts,
      designer,
    }),
  };
}

export default function GenerateSdtmPage() {
  const [spec, setSpec] = useState<EcrfSpec | null>(null);
  const [designer, setDesigner] = useState<SdtmDesignerState | null>(null);
  const [selectedDomains, setSelectedDomains] = useState<string[]>([]);
  const [hasRaw, setHasRaw] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [lang, setLang] = useState<Language>('sas');
  const [routingSettings, setRoutingSettings] = useState<RoutingSettings>(DEFAULT_ROUTING_SETTINGS);
  const [compilerControls, setCompilerControls] = useState<CompilerControls>(DEFAULT_COMPILER_CONTROLS);
  const [apiKey, setApiKey] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [generationResult, setGenerationResult] = useState<GeneratedCodeBundle | null>(null);
  const [selectedArtifactId, setSelectedArtifactId] = useState('');
  const [requestCopied, setRequestCopied] = useState(false);
  const [requestText, setRequestText] = useState('');
  const [requestDirty, setRequestDirty] = useState(false);
  const [artifactCopiedId, setArtifactCopiedId] = useState('');
  const [customInstructionDraft, setCustomInstructionDraft] = useState('');
  const [customInstructionItems, setCustomInstructionItems] = useState<string[]>([]);
  const [confidenceDetailsOpen, setConfidenceDetailsOpen] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadSynthDraft().then(d => {
      const loadedSpec = d?.spec || null;
      const loadedDesigner = (d?.sdtm?.designerState as SdtmDesignerState | undefined) || (loadedSpec ? designFromSpec(loadedSpec) : null);
      setSpec(loadedSpec);
      setDesigner(loadedDesigner);
      setSelectedDomains((Array.isArray(d?.sdtm?.targetDomains) && d.sdtm.targetDomains.length ? d.sdtm.targetDomains : loadedDesigner?.domains.map(domain => domain.domain)) || []);
      setHasRaw(!!d?.rawGenerated?.sas);
      const savedAiInstructions = asRecord(asRecord(d?.sdtm?.compilerRequest).aiInstructions);
      if (typeof savedAiInstructions.customInstructions === 'string') {
        setCustomInstructionItems([savedAiInstructions.customInstructions]);
      }
      const savedBundle = asGeneratedBundle(d?.sdtm?.generatedCode);
      if (savedBundle) {
        const savedDomains = new Set((Array.isArray(d?.sdtm?.targetDomains) && d.sdtm.targetDomains.length ? d.sdtm.targetDomains : loadedDesigner?.domains.map(domain => domain.domain)) || []);
        const reviewDesigner = loadedDesigner ? { ...loadedDesigner, domains: loadedDesigner.domains.filter(domain => savedDomains.has(domain.domain)) } : loadedDesigner;
        setGenerationResult(savedBundle.clinicalReview || !reviewDesigner ? savedBundle : reviewedBundle(savedBundle, reviewDesigner));
        setSelectedArtifactId(savedBundle.artifacts[0]?.id || '');
      }
      setLoaded(true);
    });
  }, []);

  const availableModels = useMemo(() => {
    if (routingSettings.keyMode === 'platform') return MODEL_OPTIONS.OpenAI.filter(option => PLATFORM_OPENAI_MODELS.includes(option.id));
    return MODEL_OPTIONS[routingSettings.provider] || MODEL_OPTIONS.OpenAI;
  }, [routingSettings.keyMode, routingSettings.provider]);
  const scopedDesigner = useMemo(() => {
    if (!designer) return null;
    const selected = new Set(selectedDomains);
    return {
      ...designer,
      domains: designer.domains.filter(domain => selected.has(domain.domain)),
    };
  }, [designer, selectedDomains]);
  const customInstructions = useMemo(() => customInstructionItems.join('\n\n'), [customInstructionItems]);
  const generatedCompilerRequest = useMemo(
    () => scopedDesigner ? buildCompilerRequest(spec, scopedDesigner, lang, routingSettings, compilerControls, customInstructions) : null,
    [compilerControls, customInstructions, lang, routingSettings, scopedDesigner, spec],
  );
  const generatedRequestText = generatedCompilerRequest ? JSON.stringify(generatedCompilerRequest, null, 2) : '';
  const parsedRequest = useMemo(() => safeParse(requestText), [requestText]);
  const compilerRequest = useMemo(() => {
    if (parsedRequest.error) return null;
    const record = asRecord(parsedRequest.value);
    return Object.keys(record).length ? record : null;
  }, [parsedRequest.error, parsedRequest.value]);
  const requestError = parsedRequest.error || (!compilerRequest && requestText.trim() ? 'Compiler request must be a JSON object.' : '');
  const selectedArtifact = generationResult?.artifacts.find(artifact => artifact.id === selectedArtifactId) || generationResult?.artifacts[0] || null;
  const canGenerate = !!scopedDesigner?.domains.length && !!compilerRequest && !requestError && !running && apiKey.trim().length > 0;

  useEffect(() => {
    if (!requestDirty) setRequestText(generatedRequestText);
  }, [generatedRequestText, requestDirty]);

  function updateKeyMode(keyMode: KeyMode) {
    const models = keyMode === 'platform'
      ? MODEL_OPTIONS.OpenAI.filter(option => PLATFORM_OPENAI_MODELS.includes(option.id))
      : MODEL_OPTIONS[routingSettings.provider] || MODEL_OPTIONS.OpenAI;
    setRoutingSettings(prev => ({ keyMode, provider: keyMode === 'platform' ? 'OpenAI' : prev.provider, model: models[0]?.id || prev.model }));
  }

  function updateProvider(provider: AiProvider) {
    const models = MODEL_OPTIONS[provider] || MODEL_OPTIONS.OpenAI;
    setRoutingSettings(prev => ({ ...prev, provider, model: models[0]?.id || prev.model }));
  }

  function toggleDomain(domain: string) {
    setSelectedDomains(prev => {
      if (prev.includes(domain)) return prev.filter(item => item !== domain);
      return [...prev, domain];
    });
  }

  function selectAllDomains() {
    if (!designer) return;
    setSelectedDomains(designer.domains.map(domain => domain.domain));
  }

  async function copyRequest() {
    if (!requestText) return;
    await navigator.clipboard.writeText(requestText);
    setRequestCopied(true);
    window.setTimeout(() => setRequestCopied(false), 1200);
  }

  async function copyArtifactCode() {
    if (!selectedArtifact?.code) return;
    await navigator.clipboard.writeText(selectedArtifact.code);
    setArtifactCopiedId(selectedArtifact.id);
    window.setTimeout(() => setArtifactCopiedId(''), 1200);
  }

  function resetCompilerRequest() {
    setRequestText(generatedRequestText);
    setRequestDirty(false);
  }

  function formatCompilerRequest() {
    if (!compilerRequest) return;
    setRequestText(JSON.stringify(compilerRequest, null, 2));
    setRequestDirty(true);
  }

  function addCustomInstructionToJson() {
    const instruction = customInstructionDraft.trim();
    if (!instruction || !compilerRequest) return;

    setCustomInstructionItems(prev => [...prev, instruction]);
    setCustomInstructionDraft('');

    if (requestDirty) {
      const nextRequest = {
        ...compilerRequest,
        aiInstructions: {
          ...asRecord(compilerRequest.aiInstructions),
          customInstructions: [
            String(asRecord(compilerRequest.aiInstructions).customInstructions || '').trim(),
            instruction,
          ].filter(Boolean).join('\n\n'),
        },
      };
      setRequestText(JSON.stringify(nextRequest, null, 2));
    }
  }

  function removeCustomInstruction(indexToRemove: number) {
    const nextItems = customInstructionItems.filter((_, index) => index !== indexToRemove);
    setCustomInstructionItems(nextItems);

    if (requestDirty && compilerRequest) {
      const nextRequest = {
        ...compilerRequest,
        aiInstructions: {
          ...asRecord(compilerRequest.aiInstructions),
          customInstructions: nextItems.join('\n\n') || undefined,
        },
      };
      setRequestText(JSON.stringify(nextRequest, null, 2));
    }
  }

  async function run() {
    if (!designer || !scopedDesigner || !compilerRequest) return;
    setRunning(true);
    setError('');
    setGenerationResult(null);
    setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    try {
      const mapping = Object.fromEntries(scopedDesigner.domains.map(domain => [domain.domain, domain.sourceDomains]));
      const res = await fetch('/api/raw-to-sdtm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec,
          mapping,
          language: lang,
          compilerRequest,
          customInstructions: customInstructions.trim() || undefined,
          routing: { ...routingSettings, keyMode: 'user', apiKey },
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Mapping generation failed.');
      const bundle = Array.isArray(body.artifacts)
        ? bundleFromArtifacts({ artifacts: body.artifacts, studyName: designer.studyName, language: lang, meta: body.meta })
        : fallbackBundle(body.code || '', designer.studyName, lang, body.meta);
      const nextBundle = reviewedBundle(bundle, scopedDesigner);
      setGenerationResult(nextBundle);
      setSelectedArtifactId(nextBundle.artifacts[0]?.id || '');
      setConfidenceDetailsOpen(false);
      await updateSynthDraft({
        sdtm: {
          mappingText: JSON.stringify(mapping, null, 2),
          designerState: designer,
          compilerRequest,
          generatedCode: nextBundle,
          code: body.code || nextBundle.artifacts[0]?.code,
          targetDomains: scopedDesigner.domains.map(domain => domain.domain),
          generatedAt: body.meta?.generatedAt || new Date().toISOString(),
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Mapping generation failed.');
    } finally {
      setRunning(false);
    }
  }

  if (!loaded) return <div className="max-w-7xl mx-auto py-16 text-center text-sm px-4" style={{ color: 'var(--text-muted)' }}>Loading...</div>;
  if (!designer) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center space-y-4 px-4">
        <Database size={32} className="mx-auto" style={{ color: 'var(--text-faint)' }} />
        <h1 className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>No SDTM metadata yet</h1>
        <Link href="/sdtm-mapping" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: 'var(--accent)', color: '#fff' }}>
          <FileSpreadsheet size={15} /> Open SDTM Designer
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-6 md:py-10 space-y-6 px-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl md:text-4xl font-black" style={{ color: 'var(--text-primary)' }}>Generate SDTM</h1>
          <p className="mt-2 max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Generate raw-to-SDTM mapping programs from saved SDTM metadata for <strong>{designer.studyName}</strong>.
          </p>
        </div>
        <div className="rounded-lg px-3 py-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
          <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Work status</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: hasRaw ? 'rgba(16,185,129,0.13)' : 'var(--warning-bg)', color: hasRaw ? '#059669' : 'var(--warning-text)', border: '1px solid var(--inner-border)' }}>{hasRaw ? 'Raw generated' : 'Raw not generated'}</span>
            <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>{designer.domains.length} SDTM domains</span>
            <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>{scopedDesigner?.domains.length || 0} selected</span>
          </div>
        </div>
      </div>

      {!hasRaw && (
        <div className="rounded-lg p-3 flex items-center gap-2 text-sm font-bold" style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', color: 'var(--warning-text)' }}>
          <AlertTriangle size={15} /> Raw generation is recommended before SDTM code generation.
        </div>
      )}

      <section className="rounded-lg p-5 space-y-5" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex items-center gap-2"><SlidersHorizontal size={18} style={{ color: 'var(--accent-text)' }} /><h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>Configure</h2></div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-lg p-4 space-y-4" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <div className="flex items-center gap-2"><Database size={18} style={{ color: 'var(--accent-text)' }} /><h3 className="font-black" style={{ color: 'var(--text-primary)' }}>Backend</h3></div>
            <div className="grid grid-cols-3 gap-2">{(['sas', 'r', 'r+sas'] as Language[]).map(option => <button key={option} onClick={() => setLang(option)} className="rounded-lg px-3 py-2.5 text-sm font-black uppercase" style={lang === option ? { background: 'var(--accent)', border: '2px solid var(--accent)', color: '#fff' } : { background: 'var(--surface-4)', border: '2px solid var(--inner-border)', color: 'var(--text-faint)' }}>{option}</button>)}</div>
          </div>
          <div className="rounded-lg p-4 space-y-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <div className="flex items-center gap-2"><KeyRound size={18} style={{ color: 'var(--accent-text)' }} /><h3 className="font-black" style={{ color: 'var(--text-primary)' }}>Model Routing</h3></div>
            <select value={routingSettings.keyMode} onChange={event => updateKeyMode(event.target.value as KeyMode)} className="w-full rounded-lg px-3 py-2" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><option value="user">Use my key</option></select>
            <select disabled={false} value={routingSettings.provider} onChange={event => updateProvider(event.target.value as AiProvider)} className="w-full rounded-lg px-3 py-2 disabled:opacity-60" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><option>OpenAI</option><option>Claude</option><option>Gemini</option></select>
            <select value={routingSettings.model} onChange={event => setRoutingSettings(prev => ({ ...prev, model: event.target.value }))} className="w-full rounded-lg px-3 py-2" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>{availableModels.map(option => <option key={option.id} value={option.id}>{option.label || option.id}</option>)}</select>
            {true && <input type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="API key" className="w-full rounded-lg px-3 py-2" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} />}
          </div>
          <div className="rounded-lg p-4 space-y-4" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <div className="flex items-center gap-2"><Route size={18} style={{ color: 'var(--accent-text)' }} /><h3 className="font-black" style={{ color: 'var(--text-primary)' }}>Generation</h3></div>
            {[
              ['Generation Temperature', 'recipeTemperature', compilerControls.recipeTemperature, 0, 1, 0.05],
              ['Max Output Tokens', 'maxOutputTokens', compilerControls.maxOutputTokens, 1000, 32000, 500],
            ].map(([label, key, value, min, max, step]) => (
              <label key={String(key)} className="space-y-1 block"><span className="flex justify-between text-xs font-bold" style={{ color: 'var(--text-muted)' }}><span>{String(label)}</span><span>{String(value)}</span></span><input type="range" min={Number(min)} max={Number(max)} step={Number(step)} value={Number(value)} onChange={event => setCompilerControls(prev => ({ ...prev, [String(key)]: Number(event.target.value) }))} className="w-full" /></label>
            ))}
          </div>
        </div>
        <div className="rounded-lg p-4 space-y-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2"><ListChecks size={18} style={{ color: 'var(--accent-text)' }} /><div><h3 className="font-black" style={{ color: 'var(--text-primary)' }}>SDTM Domains</h3><p className="text-xs" style={{ color: 'var(--text-muted)' }}>Only checked domains are sent to AI generation.</p></div></div>
            <div className="flex gap-2">
              <button onClick={selectAllDomains} className="rounded-lg px-3 py-2 text-xs font-black" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>Select all</button>
              <button onClick={() => setSelectedDomains([])} className="rounded-lg px-3 py-2 text-xs font-black" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>Clear</button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {designer.domains.map(domain => {
              const checked = selectedDomains.includes(domain.domain);
              return (
                <label key={domain.id || domain.domain} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold" style={{ background: checked ? 'var(--accent-muted)' : 'var(--surface-4)', border: `1px solid ${checked ? 'var(--accent-border)' : 'var(--inner-border)'}`, color: checked ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                  <input type="checkbox" checked={checked} onChange={() => toggleDomain(domain.domain)} className="h-4 w-4" />
                  <span>{domain.domain}</span>
                </label>
              );
            })}
          </div>
          {!scopedDesigner?.domains.length && <div className="rounded-lg p-3 text-xs font-bold" style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', color: 'var(--warning-text)' }}>Select at least one SDTM domain before generating.</div>}
        </div>
        <div className="rounded-lg p-4 space-y-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--accent-border)', boxShadow: 'inset 4px 0 0 0 var(--accent)' }}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-2">
              <SlidersHorizontal size={18} className="mt-0.5" style={{ color: 'var(--accent-text)' }} />
              <div>
                <div className="mb-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider" style={{ background: 'var(--accent)', color: '#fff' }}>Action</div>
                <h3 className="font-black" style={{ color: 'var(--text-primary)' }}>Custom AI Instructions</h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Optional directions are sent with the compiler request.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={addCustomInstructionToJson}
              disabled={!customInstructionDraft.trim() || !compilerRequest}
              className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-black disabled:opacity-50"
              style={{ background: 'var(--accent)', color: '#fff' }}
            >
              Add to JSON
            </button>
          </div>
          <textarea
            value={customInstructionDraft}
            onChange={event => setCustomInstructionDraft(event.target.value)}
            rows={4}
            placeholder="Example: Add code at the end of the SAS program to create XPT files for each generated SDTM domain."
            className="w-full rounded-lg p-3 text-sm resize-y"
            style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)', outline: 'none', minHeight: '104px' }}
          />
          {customInstructionItems.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black" style={{ color: '#059669' }}>Added to JSON</div>
              <div className="grid gap-2">
                {customInstructionItems.map((instruction, index) => (
                  <div key={`${instruction}-${index}`} className="rounded-lg p-3 text-xs leading-relaxed" style={{ background: 'rgba(16,185,129,0.09)', border: '1px solid rgba(16,185,129,0.28)', color: 'var(--text-primary)' }}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="font-black" style={{ color: '#047857' }}>Instruction {index + 1}</div>
                      <button
                        type="button"
                        onClick={() => removeCustomInstruction(index)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                        style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.25)', color: '#dc2626' }}
                        aria-label={`Remove instruction ${index + 1}`}
                        title="Remove instruction"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div className="mt-1 whitespace-pre-wrap" style={{ color: 'var(--text-muted)' }}>{instruction}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)', boxShadow: 'inset 4px 0 0 0 var(--accent)' }}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>Compiler Request JSON</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Edit this JSON before generation if the AI needs a more specific handoff.</p>
            <div className="mt-1 text-xs" style={{ color: requestDirty ? 'var(--accent-text)' : 'var(--text-faint)' }}>
              {requestDirty ? 'Manual edits active' : 'Synced from configure controls'} · {requestText ? `${requestText.length.toLocaleString()} chars` : 'No request'}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={formatCompilerRequest} disabled={!compilerRequest} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-40" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>Format</button>
            <button onClick={resetCompilerRequest} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>Reset</button>
            <button onClick={copyRequest} disabled={!requestText} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-40" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>{requestCopied ? <Check size={14} /> : <Clipboard size={14} />} {requestCopied ? 'Copied' : 'Copy'}</button>
          </div>
        </div>
        <textarea
          value={requestText}
          onChange={event => {
            setRequestText(event.target.value);
            setRequestDirty(true);
          }}
          spellCheck={false}
          className="h-[280px] w-full rounded-lg p-3 font-mono text-xs leading-relaxed resize-y"
          style={{ background: 'var(--surface-4)', border: `1px solid ${requestError ? 'rgba(239,68,68,0.45)' : 'var(--inner-border)'}`, color: 'var(--text-muted)', outline: 'none' }}
        />
        {requestError && <div className="rounded-lg p-3 text-xs font-bold" style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.30)', color: '#dc2626' }}>Fix compiler request JSON before generating: {requestError}</div>}
      </section>

      <section ref={resultsRef} className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>Run Generator</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Generate code from the compiler request JSON above.</p>
          </div>
          <button onClick={run} disabled={!canGenerate} className="inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-black disabled:opacity-60" style={{ background: 'var(--accent)', color: '#fff' }}>
            {running ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} {running ? 'Generating...' : 'Generate Code'}
          </button>
        </div>
        {routingSettings.keyMode === 'user' && !apiKey.trim() && <div className="rounded-lg p-3 text-xs font-bold" style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', color: 'var(--warning-text)' }}>Enter your API key before generating.</div>}
        {error && <div className="rounded-lg p-3 text-sm font-bold" style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.30)', color: '#dc2626' }}>{error}</div>}
      </section>

      <section className="rounded-lg overflow-hidden" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between" style={{ borderBottom: '1px solid var(--inner-border)' }}>
          <div><div className="flex items-center gap-2 font-black text-sm" style={{ color: 'var(--text-primary)' }}><Sparkles size={16} /> Generated Code</div><p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{running ? 'Generating new code. Results will appear here when complete.' : generationResult ? generationResult.summary : 'Your code will appear here once you click Generate SDTM code.'}</p></div>
          <div className="flex flex-wrap gap-2">
            {generationResult && <><Link href="/core-validation" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-black" style={{ background: 'var(--accent)', color: '#fff' }}><MonitorCheck size={14} /> Validate with CORE</Link><button onClick={() => downloadJson('synthetic-sdtm-generated-code-bundle.json', generationResult)} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><Download size={14} /> Bundle</button><button onClick={() => selectedArtifact && download(selectedArtifact.fileName, selectedArtifact.code)} disabled={!selectedArtifact} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><Download size={14} /> File</button><button onClick={copyArtifactCode} disabled={!selectedArtifact} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><Copy size={14} /> {selectedArtifact && artifactCopiedId === selectedArtifact.id ? 'Copied' : 'Copy'}</button></>}
            <button onClick={() => { setGenerationResult(null); setSelectedArtifactId(''); }} disabled={!generationResult} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-30" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: '#dc2626' }}><Trash2 size={14} /> Clear session</button>
          </div>
        </div>
        {generationResult && selectedArtifact ? (
          <>
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5" style={{ borderBottom: '1px solid var(--inner-border)' }}>
              <button
                type="button"
                onClick={() => setConfidenceDetailsOpen(open => !open)}
                className="rounded-lg p-3 text-left transition hover:opacity-90"
                style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}
                aria-expanded={confidenceDetailsOpen}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>AI confidence</div>
                    <div className="mt-1 text-xl font-black" style={{ color: generationResult.clinicalReview ? confidenceColor(generationResult.clinicalReview.confidenceScore) : 'var(--text-primary)' }}>
                      {generationResult.clinicalReview
                        ? `${generationResult.clinicalReview.confidenceScore}% ${generationResult.clinicalReview.confidenceLabel}`
                        : 'Not reported'}
                    </div>
                  </div>
                  <span className="text-xs font-black" style={{ color: 'var(--text-faint)' }}>{confidenceDetailsOpen ? 'Hide' : 'How?'}</span>
                </div>
                <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Deterministic code review, not model self-rating.
                </div>
              </button>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>AI model</div><div className="mt-1 text-sm font-black" style={{ color: 'var(--text-primary)' }}>{generationResult.meta?.model || 'Not reported'}</div><div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{generationResult.meta?.provider || 'Provider not reported'}</div></div>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Generated</div><div className="mt-1 text-sm font-black" style={{ color: 'var(--text-primary)' }}>{formatTimestamp(generationResult.meta?.generatedAt)}</div></div>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Total tokens</div><div className="mt-1 text-xl font-black" style={{ color: 'var(--text-primary)' }}>{generationResult.meta?.usage ? generationResult.meta.usage.totalTokens.toLocaleString() : 'Not reported'}</div></div>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Estimated cost</div><div className="mt-1 text-xl font-black" style={{ color: 'var(--text-primary)' }}>{formatCost(generationResult.meta?.usage?.estimatedCostUsd)}</div></div>
            </div>
            {confidenceDetailsOpen && generationResult.clinicalReview && (
              <div className="mx-4 mb-4 rounded-lg p-4 text-xs leading-relaxed" style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af' }}>
                <div className="font-black text-sm" style={{ color: '#1d4ed8' }}>How this score is calculated</div>
                <p className="mt-2">
                  This is not an LLM self-rated confidence. It is a deterministic code review score that starts at 100 and subtracts points for failed checks.
                </p>
                <div className="mt-3 grid gap-2 md:grid-cols-3">
                  <div className="rounded-md p-2" style={{ background: 'rgba(255,255,255,0.55)', border: '1px solid #bfdbfe' }}>
                    <div className="font-black">Handoff checks</div>
                    <div>All scoped SDTM variables, required variables, domains, labels, SUPP-- metadata, VLM, codelists, and source domains are checked against the code.</div>
                  </div>
                  <div className="rounded-md p-2" style={{ background: 'rgba(255,255,255,0.55)', border: '1px solid #bfdbfe' }}>
                    <div className="font-black">Code sanity</div>
                    <div>Markdown fences, placeholders, missing SAS/R structure, output handling, and other-language syntax bleed lower the score.</div>
                  </div>
                  <div className="rounded-md p-2" style={{ background: 'rgba(255,255,255,0.55)', border: '1px solid #bfdbfe' }}>
                    <div className="font-black">Golden cases</div>
                    <div>Synthetic clinical rules check screen failure handling, discontinuation cutoffs, traceability, chronology, CT, and exposure enrollment intent.</div>
                  </div>
                </div>
                <p className="mt-3">
                  Failed error checks subtract 14 points, warnings subtract 7, info findings subtract 3, failed applicable golden cases subtract 8, and artifact warnings subtract up to 9 points per artifact. Labels are High for 85+, Medium for 65-84, and Low below 65.
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr]">
              <aside className="p-4 space-y-3 xl:h-[720px] xl:overflow-y-auto" style={{ borderRight: '1px solid var(--inner-border)' }}>
                {generationResult.artifacts.map(artifact => <button key={artifact.id} onClick={() => setSelectedArtifactId(artifact.id)} className="w-full rounded-lg p-3 text-left" style={{ background: selectedArtifact.id === artifact.id ? 'var(--accent-muted)' : 'var(--surface-3)', border: `1px solid ${selectedArtifact.id === artifact.id ? 'var(--accent-border)' : 'var(--inner-border)'}` }}><div className="flex items-center justify-between gap-2"><span className="font-black text-sm" style={{ color: 'var(--text-primary)' }}>{artifact.label}</span><span className="rounded-full px-2 py-0.5 text-[10px] font-black" style={{ background: 'var(--surface-4)', color: 'var(--accent-text)' }}>{artifact.language}</span></div><div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{artifact.fileName}</div></button>)}
                <div className="rounded-lg p-3 text-xs leading-relaxed" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="flex items-start gap-2"><ShieldCheck size={16} style={{ color: '#059669' }} /><div><div className="font-black" style={{ color: 'var(--text-primary)' }}>Review gate</div><p className="mt-1" style={{ color: 'var(--text-muted)' }}>{generationResult.validationChecklist.join(' ')}</p></div></div></div>
                {generationResult.clinicalReview && (
                  <div className="rounded-lg p-3 text-xs leading-relaxed space-y-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
                    <div className="flex items-start gap-2">
                      <ShieldCheck size={16} className="mt-0.5 shrink-0" style={{ color: confidenceColor(generationResult.clinicalReview.confidenceScore) }} />
                      <div>
                        <div className="font-black" style={{ color: 'var(--text-primary)' }}>Generated-code review</div>
                        <p className="mt-1" style={{ color: 'var(--text-muted)' }}>{generationResult.clinicalReview.summary}</p>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Sanity checks</div>
                      {generationResult.clinicalReview.checks.slice(0, 10).map(check => (
                        <div key={check.id} className="flex gap-2">
                          {check.passed ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" style={{ color: '#059669' }} /> : <AlertCircle size={14} className="mt-0.5 shrink-0" style={{ color: check.severity === 'error' ? '#dc2626' : 'var(--warning-text)' }} />}
                          <div>
                            <div className="font-bold" style={{ color: check.passed ? '#047857' : 'var(--text-primary)' }}>{check.label}</div>
                            <div style={{ color: 'var(--text-muted)' }}>{check.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    {generationResult.clinicalReview.goldenCases.some(test => test.applied) && (
                      <div className="space-y-2">
                        <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Synthetic golden cases</div>
                        {generationResult.clinicalReview.goldenCases.filter(test => test.applied).map(test => (
                          <div key={test.id} className="flex gap-2">
                            {test.passed ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" style={{ color: '#059669' }} /> : <XCircle size={14} className="mt-0.5 shrink-0" style={{ color: '#dc2626' }} />}
                            <div>
                              <div className="font-bold" style={{ color: test.passed ? '#047857' : 'var(--text-primary)' }}>{test.label}</div>
                              <div style={{ color: 'var(--text-muted)' }}>{test.detail}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </aside>
              <div className="min-w-0"><div className="px-4 py-3" style={{ borderBottom: '1px solid var(--inner-border)' }}><div className="font-black text-sm" style={{ color: 'var(--text-primary)' }}>{selectedArtifact.purpose}</div></div><div className="rounded-none overflow-hidden"><CodeHighlighter code={selectedArtifact.code} language={selectedArtifact.language.toLowerCase() === 'r' ? 'r' : 'sas'} /></div></div>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 py-16" style={{ color: 'var(--text-faint)' }}><Sparkles size={28} /><p className="text-sm">Configure generation above, then click <span className="font-bold" style={{ color: 'var(--text-muted)' }}>Generate SDTM code</span>.</p></div>
        )}
      </section>
    </div>
  );
}

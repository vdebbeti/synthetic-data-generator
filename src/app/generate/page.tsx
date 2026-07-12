'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, Check, CheckCircle2, Clipboard, Copy, Cpu, Database, Download,
  FileSpreadsheet, KeyRound, Loader2, Route, ShieldCheck, SlidersHorizontal,
  Sparkles, Trash2,
} from 'lucide-react';
import CodeHighlighter from '@/components/CodeHighlighter';
import defaultModelConfig from '@/config/spec-to-code-models.json';
import { loadSynthDraft, updateSynthDraft } from '@/lib/syntheticData/draft';
import type { EcrfSpec } from '@/lib/syntheticData/types';
import { generateRawDatasets, buildCheckStudy, emitRProgram, emitSasProgram, type GeneratedStudy } from '@/lib/syntheticData/subjectScenarios';
import { checkGoldenRules, RULES, type GoldenRuleReport } from '@/lib/syntheticData/goldenRules';

type Engine = 'ai-assisted' | 'deterministic';
type Backend = 'sas' | 'r' | 'r+sas';
type AiProvider = 'OpenAI' | 'Claude' | 'Gemini';
type KeyMode = 'platform' | 'user';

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
const DEFAULT_COMPILER_CONTROLS: CompilerControls = { recipeTemperature: 0.1, maxOutputTokens: 16000 };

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
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(value));
}

function formatCost(value?: number | null) {
  if (typeof value !== 'number') return 'Not reported';
  return `$${value.toFixed(value < 0.01 ? 4 : 2)}`;
}

function asGeneratedBundle(value: unknown): GeneratedCodeBundle | null {
  const record = value && typeof value === 'object' ? value as Partial<GeneratedCodeBundle> : null;
  return record?.schema === 'SyntheticGeneratedCodeBundle.v0.1' && Array.isArray(record.artifacts) ? record as GeneratedCodeBundle : null;
}

function buildCompilerRequest(
  spec: EcrfSpec,
  engine: Engine,
  backend: Backend,
  routingSettings: RoutingSettings,
  compilerControls: CompilerControls,
) {
  const backends = backend === 'r+sas' ? ['R', 'SAS'] : [backend.toUpperCase()];
  return {
    schema: 'SyntheticRawGenerationRequest.v0.1',
    schemaPurpose: 'AI compiler request for synthetic raw clinical-trial dataset code from an eCRF spec.',
    sourceSpec: spec,
    generationScope: {
      output: `RAW synthetic ${backends.join(' + ')} program${backends.length === 1 ? '' : 's'}`,
      engine,
      subjectModel: 'Five fixed synthetic subjects, one per disposition status.',
      backends,
      domains: spec.domains.map(domain => ({
        name: domain.name,
        crfPage: domain.crfPage,
        kind: domain.kind,
        variables: domain.variables.map(variable => variable.name),
      })),
    },
    requestedArtifacts: backends.map(language => ({
      id: `raw-synthetic-${language.toLowerCase()}`,
      label: `Raw synthetic ${language} program`,
      language,
      purpose: 'Create auditable raw synthetic clinical-trial datasets that satisfy the golden-rule gate.',
      inputs: ['eCRF spec', 'golden rules', 'deterministic subject model'],
    })),
    modelRouting: {
      keyMode: routingSettings.keyMode,
      provider: routingSettings.provider,
      model: routingSettings.model,
      credentialHandling: 'Use a user-supplied provider credential only for this generation request.',
    },
    compilerControls: {
      ...compilerControls,
      executionMode: engine === 'ai-assisted'
        ? 'Generate validated deterministic records first, then ask the selected AI model to render/polish SAS without changing data values.'
        : 'Use deterministic generator only; no model call.',
      repairPolicy: 'Golden-rule gate blocks release when source data violates required scenarios.',
    },
    aiInstructions: {
      boundary: 'Do not change subject counts, disposition status, included domains, or any generated data values after the golden-rule gate passes.',
      reviewGate: 'Human programming review and independent QC are required before regulated use.',
    },
  };
}

function bundleFromArtifacts(params: {
  artifacts: GeneratedArtifact[];
  spec: EcrfSpec;
  engine: Engine;
  report?: GoldenRuleReport | null;
  meta?: GeneratedCodeBundle['meta'];
}): GeneratedCodeBundle {
  return {
    schema: 'SyntheticGeneratedCodeBundle.v0.1',
    summary: `${params.engine === 'ai-assisted' ? 'AI-assisted' : 'Deterministic'} raw program${params.artifacts.length === 1 ? '' : 's'} for ${params.spec.studyName}.`,
    artifacts: params.artifacts.map(artifact => ({
      ...artifact,
      reviewNotes: artifact.reviewNotes.length ? artifact.reviewNotes : params.report ? [params.report.summary] : [],
      warnings: artifact.warnings.length ? artifact.warnings : params.report?.passed === false ? ['Golden-rule gate did not pass.'] : [],
    })),
    validationChecklist: [
      'Review generated records against the five disposition statuses.',
      'Confirm screen failures have no treatment or post-screening visit data.',
      'Run independent programming QC before regulated use.',
    ],
    warnings: params.report?.passed === false ? ['Golden-rule gate did not pass.'] : [],
    meta: params.meta || { generatedAt: new Date().toISOString(), provider: params.engine === 'deterministic' ? 'Deterministic' : undefined },
  };
}

function rawArtifacts(params: { backend: Backend; spec: EcrfSpec; sas?: string; r?: string; report?: GoldenRuleReport | null }): GeneratedArtifact[] {
  const artifacts: GeneratedArtifact[] = [];
  if ((params.backend === 'sas' || params.backend === 'r+sas') && params.sas) {
    artifacts.push({
      id: 'raw-synthetic-sas',
      label: 'Raw synthetic SAS program',
      language: 'SAS',
      fileName: `${params.spec.studyName}_raw_synthetic.sas`,
      purpose: 'Create synthetic raw domains for golden-rule UAT scenarios.',
      code: params.sas,
      reviewNotes: params.report ? [params.report.summary] : [],
      warnings: [],
      dependencies: ['SAS Base'],
    });
  }
  if ((params.backend === 'r' || params.backend === 'r+sas') && params.r) {
    artifacts.push({
      id: 'raw-synthetic-r',
      label: 'Raw synthetic R program',
      language: 'R',
      fileName: `${params.spec.studyName}_raw_synthetic.R`,
      purpose: 'Create synthetic raw domains for golden-rule UAT scenarios.',
      code: params.r,
      reviewNotes: params.report ? [params.report.summary] : [],
      warnings: [],
      dependencies: ['tibble', 'readr', 'purrr'],
    });
  }
  return artifacts;
}

function ReportCard({ report }: { report: GoldenRuleReport }) {
  return (
    <div className="rounded-lg p-4" style={{ background: report.passed ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)', border: `1px solid ${report.passed ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}` }}>
      <div className="flex items-center gap-2">
        {report.passed ? <CheckCircle2 size={18} style={{ color: '#059669' }} /> : <AlertTriangle size={18} style={{ color: '#dc2626' }} />}
        <span className="font-black text-sm" style={{ color: report.passed ? '#059669' : '#dc2626' }}>Golden-rule gate: {report.passed ? 'PASSED' : 'BLOCKED'}</span>
        <span className="ml-auto text-xs font-bold" style={{ color: 'var(--text-muted)' }}>{report.checkedRules} rules / {report.errors} errors / {report.warnings} warnings</span>
      </div>
      <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{report.summary}</p>
    </div>
  );
}

export default function GeneratePage() {
  const [spec, setSpec] = useState<EcrfSpec | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [engine, setEngine] = useState<Engine>('ai-assisted');
  const [backend, setBackend] = useState<Backend>('sas');
  const [routingSettings, setRoutingSettings] = useState<RoutingSettings>(DEFAULT_ROUTING_SETTINGS);
  const [compilerControls, setCompilerControls] = useState<CompilerControls>(DEFAULT_COMPILER_CONTROLS);
  const [apiKey, setApiKey] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [study, setStudy] = useState<GeneratedStudy | null>(null);
  const [report, setReport] = useState<GoldenRuleReport | null>(null);
  const [generationResult, setGenerationResult] = useState<GeneratedCodeBundle | null>(null);
  const [selectedArtifactId, setSelectedArtifactId] = useState('');
  const [requestCopied, setRequestCopied] = useState(false);
  const [artifactCopiedId, setArtifactCopiedId] = useState('');
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadSynthDraft().then(d => {
      setSpec(d?.spec || null);
      if (d?.rawGenerated?.report) setReport(d.rawGenerated.report);
      const savedBundle = asGeneratedBundle(d?.rawGenerated?.generatedCode);
      if (savedBundle) {
        setGenerationResult(savedBundle);
        setSelectedArtifactId(savedBundle.artifacts[0]?.id || '');
      } else if (d?.rawGenerated?.sas && d?.spec) {
        const bundle = bundleFromArtifacts({
          artifacts: rawArtifacts({ backend: 'sas', spec: d.spec, sas: d.rawGenerated.sas, report: d.rawGenerated.report }),
          spec: d.spec,
          engine: d.rawGenerated.engine || 'deterministic',
          report: d.rawGenerated.report,
        });
        setGenerationResult(bundle);
        setSelectedArtifactId(bundle.artifacts[0]?.id || '');
      }
      setLoaded(true);
    });
  }, []);

  const availableModels = useMemo(() => {
    if (routingSettings.keyMode === 'platform') return MODEL_OPTIONS.OpenAI.filter(option => PLATFORM_OPENAI_MODELS.includes(option.id));
    return MODEL_OPTIONS[routingSettings.provider] || MODEL_OPTIONS.OpenAI;
  }, [routingSettings.keyMode, routingSettings.provider]);

  const compilerRequest = useMemo(
    () => spec ? buildCompilerRequest(spec, engine, backend, routingSettings, compilerControls) : null,
    [backend, compilerControls, engine, routingSettings, spec],
  );
  const requestText = compilerRequest ? JSON.stringify(compilerRequest, null, 2) : '';
  const selectedArtifact = generationResult?.artifacts.find(artifact => artifact.id === selectedArtifactId) || generationResult?.artifacts[0] || null;
  const canGenerate = !!spec && !running && (engine === 'deterministic' || apiKey.trim().length > 0);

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

  async function run() {
    if (!spec || !compilerRequest) return;
    setRunning(true);
    setError('');
    setStudy(null);
    setReport(null);
    setGenerationResult(null);
    setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);

    try {
      if (engine === 'deterministic') {
        const gen = generateRawDatasets(spec);
        const rep = checkGoldenRules(buildCheckStudy(gen));
        const sas = backend === 'sas' || backend === 'r+sas' ? emitSasProgram(gen) : undefined;
        const r = backend === 'r' || backend === 'r+sas' ? emitRProgram(gen) : undefined;
        const artifacts = rawArtifacts({ backend, spec, sas, r, report: rep });
        const bundle = bundleFromArtifacts({ artifacts, spec, engine, report: rep, meta: { provider: 'Deterministic', model: 'Rules engine', keyMode: 'none', generatedAt: new Date().toISOString() } });
        setStudy(gen);
        setReport(rep);
        setGenerationResult(bundle);
        setSelectedArtifactId(bundle.artifacts[0]?.id || '');
        await updateSynthDraft({
          rawGenerated: {
            sas: sas || r || '',
            engine,
            report: rep,
            compilerRequest,
            generatedCode: bundle,
            domainCount: gen.domains.length,
            recordCount: gen.domains.reduce((a, d) => a + d.records.length, 0),
            generatedAt: bundle.meta?.generatedAt,
          },
        });
        return;
      }

      const res = await fetch('/api/generate-raw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec,
          compilerRequest,
          backend,
          routing: { ...routingSettings, keyMode: 'user', apiKey },
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Generation failed.');
      const artifacts = Array.isArray(body.artifacts)
        ? body.artifacts
        : rawArtifacts({ backend, spec, sas: body.sas, r: body.r, report: body.report });
      const bundle = bundleFromArtifacts({ artifacts, spec, engine, report: body.report, meta: body.meta });
      setReport(body.report || null);
      setGenerationResult(bundle);
      setSelectedArtifactId(bundle.artifacts[0]?.id || '');
      await updateSynthDraft({
        rawGenerated: {
          sas: body.sas,
          engine,
          report: body.report,
          compilerRequest,
          generatedCode: bundle,
          generatedAt: body.meta?.generatedAt || new Date().toISOString(),
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Generation failed.');
    } finally {
      setRunning(false);
    }
  }

  if (!loaded) return <div className="max-w-7xl mx-auto py-16 text-center text-sm px-4" style={{ color: 'var(--text-muted)' }}>Loading...</div>;
  if (!spec) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center space-y-4 px-4">
        <Database size={32} className="mx-auto" style={{ color: 'var(--text-faint)' }} />
        <h1 className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>No spec to generate from</h1>
        <Link href="/ecrf-import" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: 'var(--accent)', color: '#fff' }}>
          <FileSpreadsheet size={15} /> Import an eCRF spec
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-6 md:py-10 space-y-6 px-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl md:text-4xl font-black" style={{ color: 'var(--text-primary)' }}>AI Raw Dataset Generator</h1>
          <p className="mt-2 max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Build five subject scenarios from <strong>{spec.studyName}</strong>, hand the compiler JSON to AI, and keep the golden-rule gate in front of every release.
          </p>
        </div>
        <div className="rounded-lg px-3 py-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
          <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Work status</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>{spec.domains.length} domains</span>
            <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: report?.passed ? 'rgba(16,185,129,0.13)' : 'var(--surface-3)', color: report?.passed ? '#059669' : 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>{report?.passed ? 'Gate passed' : 'Awaiting gate'}</span>
          </div>
        </div>
      </div>

      <section className="rounded-lg p-5 space-y-5" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={18} style={{ color: 'var(--accent-text)' }} />
          <h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>Configure</h2>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-lg p-4 space-y-4" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <div className="flex items-center gap-2"><Cpu size={18} style={{ color: 'var(--accent-text)' }} /><h3 className="font-black" style={{ color: 'var(--text-primary)' }}>Mode</h3></div>
            {(['ai-assisted', 'deterministic'] as Engine[]).map(option => (
              <button key={option} onClick={() => setEngine(option)} className="w-full rounded-lg p-3 text-left" style={{ background: engine === option ? 'var(--accent-muted)' : 'var(--surface-4)', border: `1px solid ${engine === option ? 'var(--accent-border)' : 'var(--inner-border)'}` }}>
                <div className="flex items-center gap-2 text-sm font-black" style={{ color: 'var(--text-primary)' }}>
                  {option === 'ai-assisted' ? <Sparkles size={15} /> : <Cpu size={15} />}
                  {option === 'ai-assisted' ? 'AI compiler' : 'Deterministic'}
                  {option === 'ai-assisted' && <span className="ml-auto rounded-full px-2 py-0.5 text-[10px]" style={{ background: 'var(--accent)', color: '#fff' }}>Main</span>}
                </div>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {option === 'ai-assisted' ? 'AI renders the validated backend program while preserving gated data values.' : 'Rules engine only; useful for fixed UAT baselines.'}
                </p>
              </button>
            ))}
          </div>

          <div className="rounded-lg p-4 space-y-4" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <div className="flex items-center gap-2"><KeyRound size={18} style={{ color: 'var(--accent-text)' }} /><h3 className="font-black" style={{ color: 'var(--text-primary)' }}>Model Routing</h3></div>
            <div className="grid gap-3">
              <label className="space-y-1">
                <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Key Mode</span>
                <select value={routingSettings.keyMode} onChange={event => updateKeyMode(event.target.value as KeyMode)} className="w-full rounded-lg px-3 py-2" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
                  
                  <option value="user">Use my key</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Provider</span>
                <select disabled={false} value={routingSettings.provider} onChange={event => updateProvider(event.target.value as AiProvider)} className="w-full rounded-lg px-3 py-2 disabled:opacity-60" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
                  <option>OpenAI</option><option>Claude</option><option>Gemini</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Model</span>
                <select value={routingSettings.model} onChange={event => setRoutingSettings(prev => ({ ...prev, model: event.target.value }))} className="w-full rounded-lg px-3 py-2" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
                  {availableModels.map(option => <option key={option.id} value={option.id}>{option.label || option.id}</option>)}
                </select>
              </label>
              {true && (
                <input type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="API key" className="w-full rounded-lg px-3 py-2" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} />
              )}
            </div>
          </div>

          <div className="rounded-lg p-4 space-y-4" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <div className="flex items-center gap-2"><Route size={18} style={{ color: 'var(--accent-text)' }} /><h3 className="font-black" style={{ color: 'var(--text-primary)' }}>Compiler Controls</h3></div>
            <div>
              <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Backend</span>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {(['sas', 'r', 'r+sas'] as Backend[]).map(option => (
                  <button key={option} onClick={() => setBackend(option)} className="rounded-lg px-3 py-2 text-sm font-black uppercase" style={backend === option ? { background: 'var(--accent)', border: '2px solid var(--accent)', color: '#fff' } : { background: 'var(--surface-4)', border: '2px solid var(--inner-border)', color: 'var(--text-faint)' }}>{option}</button>
                ))}
              </div>
            </div>
            {[
              ['Generation Temperature', 'recipeTemperature', compilerControls.recipeTemperature, 0, 1, 0.05],
              ['Max Output Tokens', 'maxOutputTokens', compilerControls.maxOutputTokens, 1000, 32000, 500],
            ].map(([label, key, value, min, max, step]) => (
              <label key={String(key)} className="space-y-1 block">
                <span className="flex justify-between text-xs font-bold" style={{ color: 'var(--text-muted)' }}><span>{String(label)}</span><span>{String(value)}</span></span>
                <input type="range" min={Number(min)} max={Number(max)} step={Number(step)} value={Number(value)} onChange={event => setCompilerControls(prev => ({ ...prev, [String(key)]: Number(event.target.value) }))} className="w-full" />
              </label>
            ))}
            <div className="rounded-lg p-3 text-xs leading-relaxed" style={{ background: '#eff6ff', color: '#1e40af', border: '1px solid #bfdbfe' }}>
              AI mode sends the selected model the compiler request and an already validated backend baseline. The gate blocks invalid data before output is saved.
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)', boxShadow: 'inset 4px 0 0 0 var(--accent)' }}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-black text-xl" style={{ color: 'var(--text-primary)' }}>Compiler Request JSON</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>This JSON is handed to the AI compiler.</p>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-faint)' }}>
              {requestText ? `${requestText.length.toLocaleString()} chars` : 'No request'}
            </div>
          </div>
          <button onClick={copyRequest} disabled={!requestText} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-40" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
            {requestCopied ? <Check size={14} /> : <Clipboard size={14} />} {requestCopied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="h-[280px] overflow-auto rounded-lg p-3 text-xs leading-relaxed" style={{ background: 'var(--surface-4)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>{requestText}</pre>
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
        {routingSettings.keyMode === 'user' && !apiKey.trim() && engine === 'ai-assisted' && (
          <div className="rounded-lg p-3 text-xs font-bold" style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', color: 'var(--warning-text)' }}>Enter your API key before generating.</div>
        )}
        {error && <div className="rounded-lg p-3 text-sm font-bold" style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.30)', color: '#dc2626' }}>{error}</div>}
        {report && <ReportCard report={report} />}
        {study && (
          <div className="rounded-lg p-3 text-xs" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-muted)' }}>
            Deterministic preview: {study.domains.length} domains / {study.domains.reduce((sum, domain) => sum + domain.records.length, 0)} records.
          </div>
        )}
      </section>

      <section className="rounded-lg overflow-hidden" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between" style={{ borderBottom: '1px solid var(--inner-border)' }}>
          <div>
            <div className="flex items-center gap-2 font-black text-sm" style={{ color: 'var(--text-primary)' }}><Sparkles size={16} /> Generated Code</div>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{running ? 'Generating new code. Results will appear here when complete.' : generationResult ? generationResult.summary : 'Your code will appear here once you click Generate code.'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {generationResult && (
              <>
                <button onClick={() => downloadJson('synthetic-raw-generated-code-bundle.json', generationResult)} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><Download size={14} /> Bundle</button>
                <button onClick={() => selectedArtifact && download(selectedArtifact.fileName, selectedArtifact.code)} disabled={!selectedArtifact} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><Download size={14} /> File</button>
                <button onClick={copyArtifactCode} disabled={!selectedArtifact} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}><Copy size={14} /> {selectedArtifact && artifactCopiedId === selectedArtifact.id ? 'Copied' : 'Copy'}</button>
              </>
            )}
            <button onClick={() => { setGenerationResult(null); setSelectedArtifactId(''); }} disabled={!generationResult} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-30" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: '#dc2626' }}><Trash2 size={14} /> Clear session</button>
          </div>
        </div>

        {generationResult && selectedArtifact ? (
          <>
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4" style={{ borderBottom: '1px solid var(--inner-border)' }}>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>AI model</div><div className="mt-1 text-sm font-black" style={{ color: 'var(--text-primary)' }}>{generationResult.meta?.model || 'Not reported'}</div><div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{generationResult.meta?.provider || 'Provider not reported'}</div></div>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Generated</div><div className="mt-1 text-sm font-black" style={{ color: 'var(--text-primary)' }}>{formatTimestamp(generationResult.meta?.generatedAt)}</div></div>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Total tokens</div><div className="mt-1 text-xl font-black" style={{ color: 'var(--text-primary)' }}>{generationResult.meta?.usage ? generationResult.meta.usage.totalTokens.toLocaleString() : 'Not reported'}</div></div>
              <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}><div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Estimated cost</div><div className="mt-1 text-xl font-black" style={{ color: 'var(--text-primary)' }}>{formatCost(generationResult.meta?.usage?.estimatedCostUsd)}</div></div>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr]">
              <aside className="p-4 space-y-3 xl:h-[720px] xl:overflow-y-auto" style={{ borderRight: '1px solid var(--inner-border)' }}>
                {generationResult.artifacts.map(artifact => (
                  <button key={artifact.id} onClick={() => setSelectedArtifactId(artifact.id)} className="w-full rounded-lg p-3 text-left" style={{ background: selectedArtifact.id === artifact.id ? 'var(--accent-muted)' : 'var(--surface-3)', border: `1px solid ${selectedArtifact.id === artifact.id ? 'var(--accent-border)' : 'var(--inner-border)'}` }}>
                    <div className="flex items-center justify-between gap-2"><span className="font-black text-sm" style={{ color: 'var(--text-primary)' }}>{artifact.label}</span><span className="rounded-full px-2 py-0.5 text-[10px] font-black" style={{ background: 'var(--surface-4)', color: 'var(--accent-text)' }}>{artifact.language}</span></div>
                    <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{artifact.fileName}</div>
                  </button>
                ))}
                <div className="rounded-lg p-3 text-xs leading-relaxed" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
                  <div className="flex items-start gap-2"><ShieldCheck size={16} style={{ color: '#059669' }} /><div><div className="font-black" style={{ color: 'var(--text-primary)' }}>Review gate</div><p className="mt-1" style={{ color: 'var(--text-muted)' }}>{generationResult.validationChecklist.join(' ')}</p></div></div>
                </div>
              </aside>
              <div className="min-w-0">
                <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--inner-border)' }}>
                  <div className="font-black text-sm" style={{ color: 'var(--text-primary)' }}>{selectedArtifact.purpose}</div>
                </div>
                <div className="rounded-none overflow-hidden"><CodeHighlighter code={selectedArtifact.code} language={selectedArtifact.language.toLowerCase() === 'r' ? 'r' : 'sas'} /></div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 py-16" style={{ color: 'var(--text-faint)' }}>
            <Sparkles size={28} />
            <p className="text-sm">Configure the compiler above, then click <span className="font-bold" style={{ color: 'var(--text-muted)' }}>Generate code</span>.</p>
          </div>
        )}
      </section>

      {generationResult && (
        <div className="flex flex-wrap gap-2">
          <Link href="/sdtm-mapping" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}>
            Continue to SDTM Designer
          </Link>
          <Link href="/instructions#generate-raw" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--accent-text)' }}>
            Review instructions
          </Link>
        </div>
      )}

      <section className="rounded-lg p-5 space-y-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>Golden Rules Applied to Raw Generation</h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>The raw generator checks these rules before code is saved into the run.</p>
          </div>
          <Link href="/golden-rules" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--accent-text)' }}>
            Full rule book
          </Link>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          {RULES.filter(rule => rule.severity === 'error').slice(0, 8).map(rule => (
            <div key={rule.id} className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
              <div className="font-mono text-[11px] font-black" style={{ color: 'var(--accent-text)' }}>{rule.id}</div>
              <div className="mt-1 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{rule.title}</div>
              <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>{rule.statement}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

import { NextResponse } from 'next/server';
import type { EcrfSpec } from '@/lib/syntheticData/types';
import { generateRawDatasets, buildCheckStudy, emitRProgram, emitSasProgram } from '@/lib/syntheticData/subjectScenarios';
import { checkGoldenRules, RULES } from '@/lib/syntheticData/goldenRules';
import { callOpenAI, normalizeModel, normalizeProvider, resolveApiKey } from '@/lib/spec-to-code/providers';
import type { RoutingConfig } from '@/lib/spec-to-code/types';

const PLATFORM_OPENAI_MODELS = ['gpt-4o-mini', 'gpt-4.1-mini'];
type Backend = 'sas' | 'r' | 'r+sas';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function clampNumber(value: unknown, fallback: number, min: number, max: number) {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function normalizeRouting(value: unknown): RoutingConfig {
  const routing = asRecord(value);
  const provider = normalizeProvider(typeof routing.provider === 'string' ? routing.provider : undefined);
  return {
    provider,
    model: normalizeModel(provider, typeof routing.model === 'string' ? routing.model : undefined),
    apiKey: typeof routing.apiKey === 'string' ? routing.apiKey : undefined,
    keyMode: 'user',
  };
}

function normalizeBackend(value: unknown): Backend {
  return value === 'r' || value === 'r+sas' ? value : 'sas';
}

function stripFence(text: string) {
  return text.trim().replace(/^```[a-z]*\n?/i, '').replace(/```$/i, '').trim();
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const spec = body.spec as EcrfSpec | undefined;
    const backend = normalizeBackend(body.backend || asRecord(body.compilerRequest).language);
    const compilerRequest = asRecord(body.compilerRequest);
    const compilerControls = asRecord(compilerRequest.compilerControls);
    const routing = normalizeRouting(body.routing || compilerRequest.modelRouting);
    const { keyMode } = resolveApiKey(routing);
    const temperature = clampNumber(compilerControls.recipeTemperature, 0.1, 0, 1);
    const maxOutputTokens = Math.round(clampNumber(compilerControls.maxOutputTokens, 16000, 1000, 32000));

    if (!spec || !Array.isArray(spec.domains) || spec.domains.length === 0) {
      return NextResponse.json({ error: 'No eCRF spec provided.' }, { status: 400 });
    }

    const study = generateRawDatasets(spec);
    const report = checkGoldenRules(buildCheckStudy(study));

    if (!report.passed) {
      return NextResponse.json({ error: 'Golden-rule gate blocked this generation.', report }, { status: 422 });
    }

    const baseSas = backend === 'sas' || backend === 'r+sas' ? emitSasProgram(study) : undefined;
    const baseR = backend === 'r' || backend === 'r+sas' ? emitRProgram(study) : undefined;
    const artifacts = [];
    let modelUsage;

    async function polish(language: 'SAS' | 'R', baseCode: string) {
      const result = await callOpenAI({
        routing,
        maxTokens: maxOutputTokens,
        temperature,
        systemPrompt: `You are a senior clinical data programmer. You are given a complete, already-validated ${language} program that creates synthetic raw clinical-trial datasets for 5 subjects, one per disposition status. The data has already passed a golden-rule check, so you must not change any values, add or remove subjects, or alter which datasets contain which subjects. Only improve comments, spacing, and headers for readability. Return only ${language} code, no markdown fences. These golden rules were enforced: ${RULES.map(r => r.id).join(', ')}.`,
        userPrompt: [
          compilerRequest.schema ? `Compiler request JSON:\n${JSON.stringify(compilerRequest, null, 2)}` : '',
          `Validated base ${language} program:\n${baseCode}`,
        ].filter(Boolean).join('\n\n'),
      });
      modelUsage = result.usage;
      const out = stripFence(result.text);
      return out && out.length > 100 ? out : baseCode;
    }

    if (baseSas) {
      let code = baseSas;
      try { code = await polish('SAS', baseSas); } catch { code = baseSas; }
      artifacts.push({
        id: 'raw-synthetic-sas',
        label: 'Raw synthetic SAS program',
        language: 'SAS',
        fileName: `${spec.studyName}_raw_synthetic.sas`,
        purpose: 'Create synthetic raw domains for golden-rule UAT scenarios.',
        code,
        reviewNotes: [report.summary],
        warnings: [],
        dependencies: ['SAS Base'],
      });
    }
    if (baseR) {
      let code = baseR;
      try { code = await polish('R', baseR); } catch { code = baseR; }
      artifacts.push({
        id: 'raw-synthetic-r',
        label: 'Raw synthetic R program',
        language: 'R',
        fileName: `${spec.studyName}_raw_synthetic.R`,
        purpose: 'Create synthetic raw domains for golden-rule UAT scenarios.',
        code,
        reviewNotes: [report.summary],
        warnings: [],
        dependencies: ['tibble', 'readr', 'purrr'],
      });
    }

    return NextResponse.json({
      sas: artifacts.find(artifact => artifact.language === 'SAS')?.code || '',
      r: artifacts.find(artifact => artifact.language === 'R')?.code || '',
      artifacts,
      report,
      engine: 'ai-assisted',
      meta: {
        provider: routing.provider,
        model: routing.model,
        keyMode,
        usage: modelUsage,
        generatedAt: new Date().toISOString(),
        controls: { temperature, maxOutputTokens },
        pipelineVersion: 'synthetic-raw-generator-v0.2',
      },
    });
  } catch (error) {
    console.error('Synthetic raw generation error:', error);
    return NextResponse.json({ error: 'An error occurred. Please try again.' }, { status: 500 });
  }
}

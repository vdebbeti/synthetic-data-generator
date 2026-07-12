import { NextResponse } from 'next/server';
import type { EcrfSpec } from '@/lib/syntheticData/types';
import { RULES } from '@/lib/syntheticData/goldenRules';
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
    const compilerRequest = asRecord(body.compilerRequest);
    const sourceSpec = asRecord(compilerRequest.sourceSpec);
    const spec = (body.spec || sourceSpec) as EcrfSpec | undefined;
    const sdtmDesigner = asRecord(compilerRequest.sdtmDesigner);
    const mapping = (body.mapping || Object.fromEntries((Array.isArray(sdtmDesigner.domains) ? sdtmDesigner.domains : [])
      .map(domain => {
        const d = asRecord(domain);
        return [String(d.rawDomain || ''), String(d.targetDomain || '')];
      })
      .filter(([raw]) => raw))) as Record<string, string>;
    const backend = normalizeBackend(body.language || compilerRequest.language || 'sas');
    const languages = backend === 'r+sas' ? ['R', 'SAS'] : [backend.toUpperCase()];
    const compilerControls = asRecord(compilerRequest.compilerControls);
    const routing = normalizeRouting(body.routing || compilerRequest.modelRouting);
    const { keyMode } = resolveApiKey(routing);
    const temperature = clampNumber(compilerControls.recipeTemperature, 0.15, 0, 1);
    const maxOutputTokens = Math.round(clampNumber(compilerControls.maxOutputTokens, 14000, 1000, 32000));
    const requestAiInstructions = asRecord(compilerRequest.aiInstructions);
    const requestCustomInstructions = typeof requestAiInstructions.customInstructions === 'string'
      ? requestAiInstructions.customInstructions.trim()
      : '';
    const bodyCustomInstructions = typeof body.customInstructions === 'string'
      ? body.customInstructions.trim()
      : '';
    const customInstructions = [...new Set([requestCustomInstructions, bodyCustomInstructions].filter(Boolean))].join('\n\n');

    if ((!spec || !Array.isArray(spec.domains)) && !Array.isArray(sdtmDesigner.domains)) {
      return NextResponse.json({ error: 'No eCRF spec or SDTM designer JSON provided.' }, { status: 400 });
    }

    const rawDomains = Array.isArray(spec?.domains) ? spec.domains : [];
    const mappingLines = rawDomains
      .map(d => `RAW ${d.name} (${d.kind}) -> SDTM ${mapping[d.name] || '??'}  [vars: ${d.variables.map(v => v.name).join(', ')}]`)
      .join('\n');

    const rulesText = RULES
      .filter(r => ['disposition', 'temporal', 'treatment'].includes(r.category))
      .map(r => `- ${r.id}: ${r.statement}`)
      .join('\n');

    const artifacts = [];
    let modelUsage;

    for (const language of languages) {
      const result = await callOpenAI({
        routing,
        maxTokens: maxOutputTokens,
        temperature,
        systemPrompt: `You are a senior CDISC SDTM programmer. Generate a single, complete ${language} program that reads synthetic RAW datasets and produces the SDTM domains described by the SyntheticSDTMDesigner JSON. Implement standard SDTM variables such as STUDYID, DOMAIN, USUBJID, --SEQ, --DTC, VISIT, and VISITNUM where relevant. Use the designer JSON as the source of truth for target domains, target variables, source variables, derivations, labels, codelists, and supplementalQualifiers. Supplemental qualifiers must be generated as SUPP-- datasets tied to each parent domain when supplementalQualifiers are present; for example DM supplemental rows go to SUPPDM, AE rows go to SUPPAE, RDOMAIN is the parent domain, and IDVAR/IDVARVAL link back to the parent record. Do not create a standalone SUPPQUAL domain unless the designer explicitly contains a parent-agnostic imported legacy domain. Return only ${language} code with no markdown fences.

When generating SAS, prefer Base SAS DATA steps, PROC SQL, PROC SORT, PROC TRANSPOSE, PROC FORMAT, and straightforward ODS or PROC COPY/PROC CPORT/export statements where appropriate. Keep the code approachable for general SAS programmers. Avoid hash objects, DS2, PROC FCMP, complex return-code-driven macro control, heavy SYSRC/SYSERR orchestration, and other advanced patterns unless the user explicitly requests them.

These clinical-trial golden rules must be preserved by your derivations:
${rulesText}`,
        userPrompt: [
          `Study: ${spec?.studyName || String(sdtmDesigner.studyName || 'Imported Study')}`,
          mappingLines ? `Legacy RAW -> SDTM summary:\n${mappingLines}` : 'No eCRF raw-domain summary was provided; use the SDTM Designer source mappings and parameterize unknown raw inputs.',
          compilerRequest.schema
            ? `Compiler request JSON handed off by the SDTM Designer:\n${JSON.stringify(compilerRequest, null, 2)}`
            : `eCRF spec JSON:\n${JSON.stringify(spec, null, 2)}`,
          customInstructions ? `Custom user instructions:\n${customInstructions}` : '',
          `Generate the ${language} mapping program.`,
        ].filter(Boolean).join('\n\n'),
      });
      modelUsage = result.usage;
      const code = stripFence(result.text);
      if (!code) return NextResponse.json({ error: 'No code was generated. Try again.' }, { status: 502 });
      artifacts.push({
        id: `raw-to-sdtm-${language.toLowerCase()}`,
        label: `Raw to SDTM ${language} program`,
        language,
        fileName: `${spec?.studyName || String(sdtmDesigner.studyName || 'study')}_raw_to_sdtm.${language === 'R' ? 'R' : 'sas'}`,
        purpose: 'Create SDTM domains from raw datasets using SDTM Designer metadata.',
        code,
        reviewNotes: ['Review every SDTM variable, SUPP-- row, VLM row, and codelist term against the selected IG before regulated use.'],
        warnings: [],
        dependencies: language === 'R' ? ['tidyverse'] : ['SAS Base'],
      });
    }

    return NextResponse.json({
      code: artifacts[0]?.code || '',
      artifacts,
      language: backend,
      meta: {
        provider: routing.provider,
        model: routing.model,
        keyMode,
        usage: modelUsage,
        generatedAt: new Date().toISOString(),
        controls: { temperature, maxOutputTokens },
        pipelineVersion: 'synthetic-raw-to-sdtm-generator-v0.2',
      },
    });
  } catch (error) {
    console.error('Raw-to-SDTM generation error:', error);
    return NextResponse.json({ error: 'An error occurred. Please try again.' }, { status: 500 });
  }
}

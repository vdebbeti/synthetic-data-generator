import defaultModelConfig from '@/config/spec-to-code-models.json';
import type { SpecProvider } from './types';

export interface ModelOption {
  id: string;
  label?: string;
  inputCostPerMillion?: number;
  outputCostPerMillion?: number;
}

export type ModelConfig = Record<SpecProvider, ModelOption[]>;

const PROVIDERS: SpecProvider[] = ['OpenAI', 'Claude', 'Gemini'];

function isModelOption(value: unknown): value is ModelOption {
  if (!value || typeof value !== 'object') return false;
  const option = value as Partial<ModelOption>;
  return typeof option.id === 'string' && option.id.trim().length > 0;
}

function normalizeConfig(value: unknown): ModelConfig | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<Record<SpecProvider, unknown>>;
  const normalized = {} as ModelConfig;

  for (const provider of PROVIDERS) {
    const models = raw[provider];
    if (!Array.isArray(models)) return null;
    normalized[provider] = models.filter(isModelOption);
    if (normalized[provider].length === 0) return null;
  }

  return normalized;
}

export function getModelConfig(): ModelConfig {
  const envConfig = process.env.SPEC_TO_CODE_MODELS_JSON;

  if (envConfig) {
    try {
      const parsed = normalizeConfig(JSON.parse(envConfig));
      if (parsed) return parsed;
      console.warn('SPEC_TO_CODE_MODELS_JSON was ignored because it did not match the expected model config shape.');
    } catch (error) {
      console.warn('SPEC_TO_CODE_MODELS_JSON was ignored because it could not be parsed.', error);
    }
  }

  return defaultModelConfig as ModelConfig;
}

export function getProviderOptions(): SpecProvider[] {
  return PROVIDERS;
}

export function getModelOptions(provider: SpecProvider): ModelOption[] {
  return getModelConfig()[provider];
}

export function getDefaultModel(provider: SpecProvider): string {
  return getModelOptions(provider)[0]?.id || 'gpt-4o-mini';
}

export function getModelIds(provider: SpecProvider): string[] {
  return getModelOptions(provider).map(model => model.id);
}

export function estimateCost(params: {
  provider: SpecProvider;
  model: string;
  inputTokens: number;
  outputTokens: number;
}): number | null {
  const option = getModelOptions(params.provider).find(model => model.id === params.model);
  if (!option?.inputCostPerMillion && !option?.outputCostPerMillion) return null;

  const inputCost = (params.inputTokens / 1_000_000) * (option.inputCostPerMillion || 0);
  const outputCost = (params.outputTokens / 1_000_000) * (option.outputCostPerMillion || 0);
  return inputCost + outputCost;
}

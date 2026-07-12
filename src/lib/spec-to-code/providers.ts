import OpenAI from 'openai';
import { estimateCost, getDefaultModel, getModelIds, getProviderOptions } from './modelConfig';
import type { RoutingConfig, SpecProvider, TokenUsage } from './types';

export interface LlmCallResult {
  text: string;
  usage?: TokenUsage;
}

export function normalizeProvider(provider: string | undefined): SpecProvider {
  if (provider && getProviderOptions().includes(provider as SpecProvider)) {
    return provider as SpecProvider;
  }

  return 'OpenAI';
}

export function normalizeModel(provider: SpecProvider, model: string | undefined): string {
  if (model && getModelIds(provider).includes(model)) {
    return model;
  }

  return getDefaultModel(provider);
}

export function resolveApiKey(routing: RoutingConfig): { apiKey: string | undefined; keyMode: 'user' } {
  return { apiKey: routing.apiKey?.trim() || undefined, keyMode: 'user' };
}

export async function callOpenAI(params: {
  routing: RoutingConfig;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  responseFormat?: 'json_object';
}): Promise<LlmCallResult> {
  if (params.routing.provider === 'Claude') {
    return callClaude(params);
  }

  if (params.routing.provider === 'Gemini') {
    return callGemini(params);
  }

  const { apiKey } = resolveApiKey(params.routing);

  if (!apiKey) {
    throw new Error('Missing OpenAI API key.');
  }

  const client = new OpenAI({ apiKey });
  const completion = await client.chat.completions.create({
    model: params.routing.model,
    max_tokens: params.maxTokens,
    response_format: params.responseFormat ? { type: params.responseFormat } : undefined,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ],
    temperature: params.temperature,
  });

  return {
    text: completion.choices[0]?.message?.content || '',
    usage: buildUsage({
      provider: params.routing.provider,
      model: params.routing.model,
      inputTokens: completion.usage?.prompt_tokens,
      outputTokens: completion.usage?.completion_tokens,
      totalTokens: completion.usage?.total_tokens,
    }),
  };
}

function buildUsage(params: {
  provider: SpecProvider;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}): TokenUsage | undefined {
  const inputTokens = Math.max(0, Math.round(params.inputTokens || 0));
  const outputTokens = Math.max(0, Math.round(params.outputTokens || 0));
  const totalTokens = Math.max(0, Math.round(params.totalTokens || inputTokens + outputTokens));

  if (!inputTokens && !outputTokens && !totalTokens) return undefined;

  return {
    inputTokens,
    outputTokens,
    totalTokens,
    estimatedCostUsd: estimateCost({
      provider: params.provider,
      model: params.model,
      inputTokens,
      outputTokens,
    }),
  };
}

async function callClaude(params: {
  routing: RoutingConfig;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
}): Promise<LlmCallResult> {
  const { apiKey } = resolveApiKey(params.routing);

  if (!apiKey) {
    throw new Error('Missing Anthropic API key.');
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({
      model: params.routing.model,
      max_tokens: params.maxTokens,
      temperature: params.temperature,
      system: params.systemPrompt,
      messages: [
        { role: 'user', content: params.userPrompt },
      ],
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    const message = typeof data?.error?.message === 'string' ? data.error.message : response.statusText;
    throw new Error(`Claude API error: ${response.status} - ${message}`);
  }

  if (!Array.isArray(data?.content)) {
    return { text: '' };
  }

  return {
    text: data.content
    .filter((part: { type?: string; text?: string }) => part.type === 'text' && typeof part.text === 'string')
    .map((part: { text: string }) => part.text)
      .join(''),
    usage: buildUsage({
      provider: params.routing.provider,
      model: params.routing.model,
      inputTokens: data?.usage?.input_tokens,
      outputTokens: data?.usage?.output_tokens,
    }),
  };
}

async function callGemini(params: {
  routing: RoutingConfig;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
}): Promise<LlmCallResult> {
  const { apiKey } = resolveApiKey(params.routing);

  if (!apiKey) {
    throw new Error('Missing Gemini API key.');
  }

  const model = encodeURIComponent(params.routing.model);
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: params.systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: params.userPrompt }],
        },
      ],
      generationConfig: {
        maxOutputTokens: params.maxTokens,
        temperature: params.temperature,
      },
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    const message = typeof data?.error?.message === 'string' ? data.error.message : response.statusText;
    throw new Error(`Gemini API error: ${response.status} - ${message}`);
  }

  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return { text: '' };

  return {
    text: parts
      .filter((part: { text?: string }) => typeof part.text === 'string')
      .map((part: { text: string }) => part.text)
      .join(''),
    usage: buildUsage({
      provider: params.routing.provider,
      model: params.routing.model,
      inputTokens: data?.usageMetadata?.promptTokenCount,
      outputTokens: data?.usageMetadata?.candidatesTokenCount,
      totalTokens: data?.usageMetadata?.totalTokenCount,
    }),
  };
}

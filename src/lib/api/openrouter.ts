import type { ProviderRoutingConfig, ModelPreset } from '../../types/openrouter';
import { BUILTIN_PRESETS } from '../../types/openrouter';
import type { TokenUsage } from '../../types/story';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OpenRouterRequestOptions {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature: number;
  maxTokens: number;
  provider?: ProviderRoutingConfig;
  jsonMode?: boolean;
  stream?: boolean;
  onToken?: (chunk: string, accumulated: string) => void;
  signal?: AbortSignal;
  customPresets?: ModelPreset[];
}

export interface OpenRouterResponse {
  content: string;
  model: string;
  provider?: string;
  finishReason?: string;
  usage: TokenUsage;
}

export class RefusalError extends Error {
  public readonly rawContent: string;
  constructor(message: string, rawContent: string) {
    super(message);
    this.name = 'RefusalError';
    this.rawContent = rawContent;
  }
}

const REFUSAL_PATTERNS = [
  /^\s*(I'm sorry|I cannot|I can't|As an AI|I apologize, but I cannot)/i,
  /^\s*(申し訳ありませんが|恐れ入りますが|AIとして|そのような内容は生成できません|不適切なコンテンツ)/,
  /violates? (our|my|the) (content|safety|usage) polic/i,
  /性的な描写や暴力的な描写は(お断り|生成できません)/,
];

export function detectRefusal(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (trimmed.length > 350) return false; // Real refusals are typically short
  return REFUSAL_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function estimateCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number,
  customPresets: ModelPreset[] = []
): number {
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  const matched = allPresets.find((p) => p.model === model);
  if (matched) {
    return (
      (promptTokens / 1_000_000) * matched.promptPricePerMillion +
      (completionTokens / 1_000_000) * matched.completionPricePerMillion
    );
  }
  if (model.endsWith(':free')) return 0;
  // Conservative fallback estimate ($0.20 / 1M prompt, $0.60 / 1M completion)
  return (promptTokens / 1_000_000) * 0.2 + (completionTokens / 1_000_000) * 0.6;
}

function buildProviderPayload(provider?: ProviderRoutingConfig) {
  if (!provider) return undefined;
  const payload: Record<string, unknown> = {
    allow_fallbacks: provider.allow_fallbacks,
  };
  if (provider.order.length > 0) payload.order = provider.order;
  if (provider.ignore.length > 0) payload.ignore = provider.ignore;
  return payload;
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

export async function callOpenRouter(
  options: OpenRouterRequestOptions
): Promise<OpenRouterResponse> {
  if (!options.apiKey.trim()) {
    throw new Error('OpenRouter APIキーが設定されていません。設定画面から入力してください。');
  }

  const body: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
    temperature: options.temperature,
    max_tokens: options.maxTokens,
    stream: Boolean(options.stream),
  };

  const providerPayload = buildProviderPayload(options.provider);
  if (providerPayload) {
    body.provider = providerPayload;
  }

  if (options.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey.trim()}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : 'https://worldweave-novel.app',
    'X-Title': 'WorldWeave Novel',
  };

  const res = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let errMsg = `OpenRouter APIエラー (HTTP ${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error?.message) {
        errMsg = `${errMsg}: ${parsed.error.message}`;
      }
    } catch {
      if (errText) errMsg = `${errMsg}: ${errText.slice(0, 200)}`;
    }
    throw new Error(errMsg);
  }

  if (options.stream && res.body) {
    return readStreamResponse(res, options);
  }

  const data = await res.json();
  const choice = data?.choices?.[0];
  const msgObj = choice?.message;
  const content: string = typeof msgObj?.content === 'string' ? msgObj.content : '';
  const reasoningText: string =
    typeof msgObj?.reasoning === 'string'
      ? msgObj.reasoning
      : typeof msgObj?.reasoning_content === 'string'
        ? msgObj.reasoning_content
        : '';
  const finishReason: string = choice?.finish_reason ?? '';

  if (!content.trim()) {
    if (finishReason === 'length') {
      throw new Error(
        '応答が最大トークン数（Max Tokens）に達し本文が空になりました（思考トークン消費超過の可能性があります）。'
      );
    }
    throw new RefusalError(
      reasoningText
        ? 'モデルの思考出力のみで最終JSONが空になりました。再試行またはMax Tokens引き上げを行ってください。'
        : 'プロバイダーまたはモデルにより応答が空・または拒否されました。プロバイダーや予備モデルを切り替えてリロールできます。',
      content
    );
  }

  if (finishReason === 'content_filter' || detectRefusal(content)) {
    throw new RefusalError(
      'プロバイダーまたはモデルにより応答が空・または拒否されました。プロバイダーや予備モデルを切り替えてリロールできます。',
      content
    );
  }

  const promptTokens = Number(data?.usage?.prompt_tokens ?? 0);
  const completionTokens = Number(data?.usage?.completion_tokens ?? 0);
  const totalTokens = Number(data?.usage?.total_tokens ?? promptTokens + completionTokens);
  const usedModel = String(data?.model ?? options.model);

  return {
    content,
    model: usedModel,
    provider: data?.provider ? String(data.provider) : undefined,
    finishReason: finishReason || undefined,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd: estimateCostUsd(
        usedModel,
        promptTokens,
        completionTokens,
        options.customPresets
      ),
    },
  };
}

async function readStreamResponse(
  res: Response,
  options: OpenRouterRequestOptions
): Promise<OpenRouterResponse> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';
  let usedModel = options.model;
  let usedProvider: string | undefined;
  let promptTokens = 0;
  let completionTokens = 0;
  let finishReason = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') continue;

        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.model) usedModel = String(parsed.model);
          if (parsed.provider) usedProvider = String(parsed.provider);
          if (parsed.usage) {
            promptTokens = Number(parsed.usage.prompt_tokens ?? promptTokens);
            completionTokens = Number(parsed.usage.completion_tokens ?? completionTokens);
          }
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            accumulated += delta;
            options.onToken?.(delta, accumulated);
          }
          if (parsed?.choices?.[0]?.finish_reason) {
            finishReason = String(parsed.choices[0].finish_reason);
          }
        } catch {
          // Ignore malformed SSE keepalive frames
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (!accumulated.trim() || finishReason === 'content_filter' || detectRefusal(accumulated)) {
    throw new RefusalError(
      'プロバイダーまたはモデルにより描写が拒否・中断されました。別プロバイダーや予備モデルへ切り替えてリロールしてください。',
      accumulated
    );
  }

  // Fallback rough token count if streaming provider omitted usage
  if (promptTokens === 0 && completionTokens === 0) {
    const promptChars = options.messages.reduce((sum, m) => sum + m.content.length, 0);
    promptTokens = Math.ceil(promptChars * 0.75);
    completionTokens = Math.ceil(accumulated.length * 0.75);
  }

  const totalTokens = promptTokens + completionTokens;
  return {
    content: accumulated,
    model: usedModel,
    provider: usedProvider,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd: estimateCostUsd(
        usedModel,
        promptTokens,
        completionTokens,
        options.customPresets
      ),
    },
  };
}

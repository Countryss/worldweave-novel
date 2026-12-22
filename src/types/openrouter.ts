import type { Gender, GenreKey } from './story';

export interface WorldTemplate {
  id: string;
  name: string;
  genre: GenreKey;
  synopsis: string;
  worldTime: string;
  location: string;
  openingSummary: string;
  loreLines: string[];
  updatedAt: number;
}

export interface UserTemplate {
  id: string;
  name: string;
  protagonistName: string;
  gender: Gender;
  description: string;
  skillsText: string;
  notes: string;
  updatedAt: number;
}

export interface ProviderRoutingConfig {
  order: string[];
  ignore: string[];
  allow_fallbacks: boolean;
}

export interface ModelPreset {
  id: string;
  name: string;
  description: string;
  model: string;
  provider: ProviderRoutingConfig;
  temperature: number;
  maxTokens: number;
  /** Estimated USD per 1M prompt/completion tokens for cost display */
  promptPricePerMillion: number;
  completionPricePerMillion: number;
  isFreeTier?: boolean;
}

export interface StepConfig {
  presetId: string;
  model: string;
  provider: ProviderRoutingConfig;
  temperature: number;
  maxTokens: number;
}

export interface BillingGuardSettings {
  /** Stop chat right before entering paid usage (auto-reactivates at UTC 00:00 / JST 09:00 reset) */
  stopBeforePaidEnabled: boolean;
  /** UTC date key (YYYY-MM-DD) when user temporarily unlocked paid usage; expires automatically next UTC day */
  paidOverrideUtcDate: string | null;
  /** Local fallback counter for free-tier requests on the current UTC date */
  localFreeCountUtcDate: string;
  localFreeCountUsed: number;
  /** Fallback daily limit when API does not report free_model_daily_requests (50 or 1000) */
  manualFreeDailyLimit: number;
}

export interface AppSettings {
  openRouterApiKey: string;
  /** Separate config for Step 1 (Logic GM) and Step 2 (Novel Writer) */
  step1: StepConfig;
  step2: StepConfig;
  /** Fallback model/provider used for one-tap switch on refusal or error */
  fallbackPresetId: string;
  /** Optional lightweight LLM retriever mode (false = fast zero-cost local scoring) */
  useLlmRetriever: boolean;
  /** Enable assistant prefill to improve NSFW compliance on supported providers */
  enableAssistantPrefill: boolean;
  assistantPrefillText: string;
  /** Default interpretation for unmarked plain user text */
  defaultPlainTextType: 'action' | 'dialogue';
  /** Custom system prompt overrides (empty = use built-in defaults) */
  customStep1Prompt: string;
  customStep2Prompt: string;
  /** Global story defaults applied to all stories unless overridden by story-specific settings */
  globalStoryNotes: string;
  globalNotesUpdatedAt: number;
  /** Reusable world & protagonist templates */
  worldTemplates: WorldTemplate[];
  userTemplates: UserTemplate[];
  /** Tombstones for deleted templates so deletions sync cleanly across PC & mobile */
  deletedTemplateIds: string[];
  /** God Mode (Debug): reveals true_event_log, causality_ledger, hidden character states, thinking_summary */
  godMode: boolean;
  /** Typography preferences for novel stream */
  fontFamily: 'serif' | 'sans';
  fontSize: 'sm' | 'base' | 'lg';
  /** GitHub Gist sync configuration (PAT stays strictly local) */
  gistToken: string;
  gistId: string;
  autoSyncGist: boolean;
  /** Monthly budget alert target in JPY */
  monthlyBudgetJpy: number;
  /** Free-tier quota guard & paid usage monitor settings */
  billingGuard: BillingGuardSettings;
  /** Custom presets added by user */
  customPresets: ModelPreset[];
}

export const BUILTIN_PRESETS: ModelPreset[] = [
  {
    id: 'gemma4-31b-deepinfra',
    name: 'Gemma 4 31B (DeepInfra優先・NSFW推奨)',
    description: 'DeepInfra等の寛容プロバイダーを優先し、フィルタ厳しいエンドポイントを除外します。',
    model: 'google/gemma-4-31b-it',
    provider: {
      order: ['DeepInfra', 'Novita', 'Featherless'],
      ignore: ['Google AI Studio', 'Google Vertex'],
      allow_fallbacks: false,
    },
    temperature: 0.85,
    maxTokens: 2800,
    promptPricePerMillion: 0.14,
    completionPricePerMillion: 0.40,
  },
  {
    id: 'gemma4-31b-standard',
    name: 'Gemma 4 31B (標準ルーティング)',
    description: 'OpenRouter標準ルーティングでバランス良く実行します。',
    model: 'google/gemma-4-31b-it',
    provider: {
      order: [],
      ignore: [],
      allow_fallbacks: false,
    },
    temperature: 0.8,
    maxTokens: 2800,
    promptPricePerMillion: 0.14,
    completionPricePerMillion: 0.40,
  },
  {
    id: 'gemma4-31b-free',
    name: 'Gemma 4 31B (:free 無料枠)',
    description: '無料枠エンドポイント。お試し向け（プロンプト学習ポリシーに注意）。',
    model: 'google/gemma-4-31b-it:free',
    provider: {
      order: [],
      ignore: [],
      allow_fallbacks: false,
    },
    temperature: 0.8,
    maxTokens: 2400,
    promptPricePerMillion: 0,
    completionPricePerMillion: 0,
    isFreeTier: true,
  },
  {
    id: 'gemma4-26b-a4b',
    name: 'Gemma 4 26B A4B (高速・低コスト MoE)',
    description: 'Step 1（論理シミュレーション）や軽量運用に最適なMoEモデル。',
    model: 'google/gemma-4-26b-a4b-it',
    provider: {
      order: ['DeepInfra', 'Novita'],
      ignore: ['Google AI Studio', 'Google Vertex'],
      allow_fallbacks: false,
    },
    temperature: 0.5,
    maxTokens: 2400,
    promptPricePerMillion: 0.08,
    completionPricePerMillion: 0.24,
  },
  {
    id: 'mistral-small-fallback',
    name: 'Mistral Small 3.1 24B (NSFW予備モデル)',
    description: 'Gemma側で拒否応答が出た際のワンタップ切替用予備モデル。',
    model: 'mistralai/mistral-small-3.1-24b-instruct',
    provider: {
      order: ['DeepInfra', 'Mistral'],
      ignore: [],
      allow_fallbacks: false,
    },
    temperature: 0.85,
    maxTokens: 2800,
    promptPricePerMillion: 0.10,
    completionPricePerMillion: 0.30,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  openRouterApiKey: '',
  step1: {
    presetId: 'gemma4-26b-a4b',
    model: 'google/gemma-4-26b-a4b-it',
    provider: {
      order: ['DeepInfra', 'Novita'],
      ignore: ['Google AI Studio', 'Google Vertex'],
      allow_fallbacks: false,
    },
    temperature: 0.45,
    maxTokens: 2400,
  },
  step2: {
    presetId: 'gemma4-31b-deepinfra',
    model: 'google/gemma-4-31b-it',
    provider: {
      order: ['DeepInfra', 'Novita', 'Featherless'],
      ignore: ['Google AI Studio', 'Google Vertex'],
      allow_fallbacks: false,
    },
    temperature: 0.85,
    maxTokens: 2800,
  },
  fallbackPresetId: 'mistral-small-fallback',
  useLlmRetriever: false,
  enableAssistantPrefill: false,
  assistantPrefillText: '',
  defaultPlainTextType: 'action',
  customStep1Prompt: '',
  customStep2Prompt: '',
  globalStoryNotes: '',
  globalNotesUpdatedAt: 0,
  worldTemplates: [],
  userTemplates: [],
  deletedTemplateIds: [],
  godMode: false,
  fontFamily: 'serif',
  fontSize: 'base',
  gistToken: '',
  gistId: '',
  autoSyncGist: true,
  monthlyBudgetJpy: 1000,
  billingGuard: {
    stopBeforePaidEnabled: false,
    paidOverrideUtcDate: null,
    localFreeCountUtcDate: '',
    localFreeCountUsed: 0,
    manualFreeDailyLimit: 50,
  },
  customPresets: [],
};

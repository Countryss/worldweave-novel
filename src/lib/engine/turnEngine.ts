import { callOpenRouter, type ChatMessage } from '../api/openrouter';
import { parseAndValidateJson } from '../api/jsonRepair';
import { retrieveRelevantContext } from './contextRetriever';
import { applyStep1Update, CHECKPOINT_INTERVAL, cloneWorldState } from './ledgerMerger';
import {
  buildMetaCorrectionMessages,
  buildStatusResyncMessages,
  buildStep1Messages,
  buildStep2Messages,
} from './prompts';
import { parseUserInput, type ParsedUserInput } from '../parser/inputParser';
import {
  metaCorrectionOutputSchema,
  step1OutputSchema,
  type MetaCorrectionOutput,
  type Step1Output,
} from '../../types/step1Schema';
import type { ZodType, ZodTypeDef } from 'zod';
import type { AppSettings, StepConfig } from '../../types/openrouter';
import type { Story, TokenUsage, TurnMessage, WorldState, WriterBrief } from '../../types/story';

export type TurnPhase = 'retrieving' | 'simulating' | 'writing' | 'meta' | 'idle';

export interface TurnExecutionCallbacks {
  onPhaseChange?: (phase: TurnPhase, detail?: string) => void;
  onStreamToken?: (chunk: string, accumulated: string) => void;
  signal?: AbortSignal;
}

export interface TurnExecutionResult {
  userMessage?: TurnMessage;
  assistantMessage: TurnMessage;
  nextState: WorldState;
  totalTurnUsage: TokenUsage;
  repairedJson: boolean;
}

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    estimatedCostUsd: a.estimatedCostUsd + b.estimatedCostUsd,
  };
}

function zeroUsage(): TokenUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 };
}

function genMsgId(): string {
  return `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function appendCorrectionToMessages(
  messages: ChatMessage[],
  correctionNote: string
): ChatMessage[] {
  // Never append a second consecutive "user" message — Gemma chat templates reject [system, user, user].
  const cloned = messages.map((m) => ({ ...m }));
  for (let i = cloned.length - 1; i >= 0; i--) {
    if (cloned[i].role === 'user') {
      cloned[i].content = `${cloned[i].content}\n\n【再試行時の重要指示】\n${correctionNote}`;
      return cloned;
    }
  }
  return [...cloned, { role: 'user', content: correctionNote }];
}

function isNonRetryableApiError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const msg = err instanceof Error ? err.message : String(err);
  if (/AbortError|aborted/i.test(msg)) return true;
  if (/HTTP (401|402|403|429)\b/.test(msg)) return true;
  if (/APIキーが設定されていません/.test(msg)) return true;
  return false;
}

async function callStep1WithRetry<T>(
  messages: ChatMessage[],
  config: StepConfig,
  settings: AppSettings,
  schema: ZodType<T, ZodTypeDef, unknown>,
  signal?: AbortSignal
): Promise<{
  data: T;
  thought: string;
  repaired: boolean;
  usage: TokenUsage;
  model: string;
  provider?: string;
}> {
  let totalUsage = zeroUsage();
  let lastError: unknown;
  // Gemma 4 on vLLM/xgrammar endpoints has known runaway-whitespace / empty-output bugs with json_object.
  const isGemma4 = /gemma-4/i.test(config.model);

  for (let attempt = 0; attempt < 2; attempt++) {
    const attemptMessages: ChatMessage[] =
      attempt === 0
        ? messages
        : appendCorrectionToMessages(
            messages,
            `前回の出力は解析に失敗しました（原因: ${
              lastError instanceof Error ? lastError.message : String(lastError)
            }）。思考を簡潔にし、解説やコードフェンスを省いて、有効なJSONオブジェクト1つだけを最後まで出力してください。`
          );

    let res;
    try {
      res = await callOpenRouter({
        apiKey: settings.openRouterApiKey,
        model: config.model,
        messages: attemptMessages,
        temperature: attempt === 0 ? config.temperature : Math.min(0.25, config.temperature),
        maxTokens: attempt === 0 ? config.maxTokens : Math.max(config.maxTokens, 3200),
        provider: config.provider,
        jsonMode: attempt === 0 && !isGemma4,
        stream: false,
        signal,
        customPresets: settings.customPresets,
      });
    } catch (err) {
      if (attempt === 0 && !isNonRetryableApiError(err)) {
        lastError = err;
        continue;
      }
      throw err;
    }

    totalUsage = addUsage(totalUsage, res.usage);

    if (res.finishReason === 'length' && attempt === 0) {
      lastError = new Error(
        '出力が最大トークン数（Max Tokens）で途中切断されました。各項目を簡潔にし、最後まで有効なJSONを閉じて出力してください。'
      );
      continue;
    }

    try {
      const parsed = parseAndValidateJson(res.content, schema);
      return {
        data: parsed.data as T,
        thought: parsed.extractedThought,
        repaired: parsed.repaired,
        usage: totalUsage,
        model: res.model,
        provider: res.provider,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Step 1 のJSON解析に2回連続で失敗しました。');
}

/**
 * Full 3-layer turn pipeline:
 * Layer 0 (Context Retriever) -> Step 1 (World Simulator GM) -> Step 2 (Novel Writer Stream)
 * Or Meta-only correction mode when user input contains only #...#.
 */
export async function executeTurn(
  story: Story,
  rawInput: string,
  settings: AppSettings,
  callbacks?: TurnExecutionCallbacks,
  overrideStep2Config?: StepConfig
): Promise<TurnExecutionResult> {
  const parsedInput = parseUserInput(rawInput, settings.defaultPlainTextType);
  const nextTurnNumber =
    story.messages.length > 0 ? story.messages[story.messages.length - 1].turnNumber + 1 : 1;

  // Layer 0: Retrieve only relevant context
  callbacks?.onPhaseChange?.('retrieving', '必要な台帳・キャラクター情報を抽出中...');
  const context = retrieveRelevantContext(story, rawInput);

  // Branch A: Meta-only correction mode (no time advance, no Step 2)
  if (parsedInput.isMetaOnly) {
    callbacks?.onPhaseChange?.('meta', 'GMが設定・台帳の修正を処理中...');
    const metaMsgs = buildMetaCorrectionMessages(
      story,
      context,
      parsedInput.metaDirectives,
      settings.customStep1Prompt
    );
    const metaRes = await callStep1WithRetry<MetaCorrectionOutput>(
      metaMsgs,
      settings.step1,
      settings,
      metaCorrectionOutputSchema,
      callbacks?.signal
    );

    const { nextState, delta } = applyStep1Update(
      story.currentState,
      metaRes.data,
      story.protagonist.gender,
      nextTurnNumber
    );

    const shouldCheckpoint = nextTurnNumber % CHECKPOINT_INTERVAL === 0;
    const systemMsg: TurnMessage = {
      id: genMsgId(),
      turnNumber: nextTurnNumber,
      role: 'system',
      content: `【GM修正】${metaRes.data.system_reply}`,
      thinkingSummary: [metaRes.thought, metaRes.data.thinking_summary].filter(Boolean).join('\n'),
      modelUsed: metaRes.model,
      providerUsed: metaRes.provider,
      usage: metaRes.usage,
      createdAt: Date.now(),
      stateDelta: delta,
      checkpoint: shouldCheckpoint ? cloneWorldState(nextState) : undefined,
    };

    callbacks?.onPhaseChange?.('idle');
    return {
      assistantMessage: systemMsg,
      nextState,
      totalTurnUsage: metaRes.usage,
      repairedJson: metaRes.repaired,
    };
  }

  // Branch B: Normal story turn (Step 1 -> Step 2)
  const userMessage: TurnMessage | undefined = parsedInput.isContinue
    ? undefined
    : {
        id: genMsgId(),
        turnNumber: nextTurnNumber,
        role: 'user',
        content: parsedInput.raw,
        parsedSegments: parsedInput.segments,
        createdAt: Date.now(),
      };

  // Step 1: World Simulator (GM)
  callbacks?.onPhaseChange?.(
    'simulating',
    `世界シミュレーター計算中（参照: 世界観${context.stats.selectedLore}件 / キャラ${context.stats.selectedChars}名）...`
  );
  const step1Msgs = buildStep1Messages(
    story,
    context,
    parsedInput,
    settings.customStep1Prompt,
    settings.globalStoryNotes
  );
  const step1Res = await callStep1WithRetry<Step1Output>(
    step1Msgs,
    settings.step1,
    settings,
    step1OutputSchema,
    callbacks?.signal
  );

  const { nextState, delta } = applyStep1Update(
    story.currentState,
    step1Res.data,
    story.protagonist.gender,
    nextTurnNumber,
    { protagonistName: story.protagonist.name }
  );

  // Build temporary story view with updated state (and user message) for Step 2
  const updatedStoryForStep2: Story = {
    ...story,
    currentState: nextState,
    messages: userMessage ? [...story.messages, userMessage] : story.messages,
  };

  // Step 2: Novel Writer (streaming)
  callbacks?.onPhaseChange?.('writing', '小説本文を執筆中...');
  const brief: WriterBrief = {
    scene_goal: step1Res.data.writer_brief.scene_goal,
    allowed_facts: step1Res.data.writer_brief.allowed_facts,
    forbidden_leaks: step1Res.data.writer_brief.forbidden_leaks,
    tone_and_pacing: step1Res.data.writer_brief.tone_and_pacing,
    active_characters: step1Res.data.writer_brief.active_characters,
    npc_initiatives: step1Res.data.writer_brief.npc_initiatives,
  };

  const step2Config = overrideStep2Config ?? settings.step2;
  const prefill = settings.enableAssistantPrefill ? settings.assistantPrefillText : undefined;
  const step2Msgs = buildStep2Messages(
    updatedStoryForStep2,
    brief,
    parsedInput,
    context.relevantLore.slice(0, 6).map((l) => l.content),
    settings.customStep2Prompt,
    prefill,
    settings.globalStoryNotes
  );

  const step2Res = await callOpenRouter({
    apiKey: settings.openRouterApiKey,
    model: step2Config.model,
    messages: step2Msgs,
    temperature: step2Config.temperature,
    maxTokens: step2Config.maxTokens,
    provider: step2Config.provider,
    stream: true,
    onToken: (chunk, acc) => {
      const full = prefill ? `${prefill}${acc}` : acc;
      callbacks?.onStreamToken?.(chunk, full);
    },
    signal: callbacks?.signal,
    customPresets: settings.customPresets,
  });

  const finalNovelText = prefill ? `${prefill}${step2Res.content}` : step2Res.content;
  const totalTurnUsage = addUsage(step1Res.usage, step2Res.usage);
  const shouldCheckpoint = nextTurnNumber % CHECKPOINT_INTERVAL === 0;

  const assistantMessage: TurnMessage = {
    id: genMsgId(),
    turnNumber: nextTurnNumber,
    role: 'assistant',
    content: finalNovelText.trim(),
    thinkingSummary: [step1Res.thought, step1Res.data.thinking_summary].filter(Boolean).join('\n'),
    elapsedReason: step1Res.data.time_advance.elapsed_reason || undefined,
    writerBrief: brief,
    modelUsed: step2Res.model,
    providerUsed: step2Res.provider,
    usage: totalTurnUsage,
    createdAt: Date.now(),
    stateDelta: delta,
    checkpoint: shouldCheckpoint ? cloneWorldState(nextState) : undefined,
  };

  callbacks?.onPhaseChange?.('idle');

  return {
    userMessage,
    assistantMessage,
    nextState,
    totalTurnUsage,
    repairedJson: step1Res.repaired,
  };
}

/**
 * Fast Step 2-only reroll using the already-computed WriterBrief (preserves world state & costs much less).
 */
export async function rerollStep2Only(
  storyBeforeAssistant: Story,
  targetAssistantMessage: TurnMessage,
  rawUserInput: string,
  settings: AppSettings,
  callbacks?: TurnExecutionCallbacks,
  overrideStep2Config?: StepConfig
): Promise<{ content: string; usage: TokenUsage; model: string; provider?: string }> {
  const brief: WriterBrief = targetAssistantMessage.writerBrief ?? {
    scene_goal: '直前の流れを引き継ぎ、自然に場面を描写する',
    allowed_facts: [storyBeforeAssistant.currentState.observedStatus.summary],
    forbidden_leaks: [],
    tone_and_pacing: '現実的で没入感のある小説描写',
  };

  const parsedInput: ParsedUserInput = parseUserInput(rawUserInput, settings.defaultPlainTextType);
  const context = retrieveRelevantContext(storyBeforeAssistant, rawUserInput, { maxLore: 6 });

  callbacks?.onPhaseChange?.('writing', '描写のみを再生成中...');
  const step2Config = overrideStep2Config ?? settings.step2;
  const prefill = settings.enableAssistantPrefill ? settings.assistantPrefillText : undefined;

  const step2Msgs = buildStep2Messages(
    storyBeforeAssistant,
    brief,
    parsedInput,
    context.relevantLore.map((l) => l.content),
    settings.customStep2Prompt,
    prefill,
    settings.globalStoryNotes
  );

  const step2Res = await callOpenRouter({
    apiKey: settings.openRouterApiKey,
    model: step2Config.model,
    messages: step2Msgs,
    temperature: step2Config.temperature,
    maxTokens: step2Config.maxTokens,
    provider: step2Config.provider,
    stream: true,
    onToken: (chunk, acc) => {
      const full = prefill ? `${prefill}${acc}` : acc;
      callbacks?.onStreamToken?.(chunk, full);
    },
    signal: callbacks?.signal,
    customPresets: settings.customPresets,
  });

  callbacks?.onPhaseChange?.('idle');

  return {
    content: (prefill ? `${prefill}${step2Res.content}` : step2Res.content).trim(),
    usage: step2Res.usage,
    model: step2Res.model,
    provider: step2Res.provider,
  };
}

function summarizeWorldStateChanges(prev: WorldState, next: WorldState): string[] {
  const changes: string[] = [];
  if (prev.worldTime.trim() !== next.worldTime.trim()) {
    changes.push('時刻');
  }
  if (prev.observedStatus.currentLocation.trim() !== next.observedStatus.currentLocation.trim()) {
    changes.push('現在地');
  }
  if (prev.observedStatus.summary.trim() !== next.observedStatus.summary.trim()) {
    changes.push('状況要約');
  }
  const prevNpcs = prev.observedStatus.activeNpcs.join('|');
  const nextNpcs = next.observedStatus.activeNpcs.join('|');
  if (prevNpcs !== nextNpcs) {
    changes.push('同席NPC');
  }

  const nextIdSet = new Set(next.characters.map((c) => c.id));
  const removedCount = prev.characters.filter((c) => !nextIdSet.has(c.id)).length;
  if (removedCount > 0) {
    changes.push(`人物統合/削除${removedCount}件`);
  }

  let updatedCharCount = 0;
  for (const ch of next.characters) {
    const old = prev.characters.find((p) => p.id === ch.id);
    if (
      !old ||
      old.name !== ch.name ||
      (old.status ?? 'active') !== (ch.status ?? 'active') ||
      (old.statusNote ?? '') !== (ch.statusNote ?? '') ||
      (old.physicalTraits ?? []).join('|') !== (ch.physicalTraits ?? []).join('|') ||
      old.affinity !== ch.affinity ||
      old.affinityLabel !== ch.affinityLabel ||
      old.observedLocation !== ch.observedLocation ||
      old.observedState !== ch.observedState ||
      old.met !== ch.met
    ) {
      updatedCharCount++;
    }
  }
  if (updatedCharCount > 0) {
    changes.push(`人物${updatedCharCount}名`);
  }
  if (next.worldLore.length > prev.worldLore.length) {
    changes.push(`世界観+${next.worldLore.length - prev.worldLore.length}`);
  }
  return changes;
}

/**
 * Resynchronizes WorldState (worldTime, observedStatus, characters) from recent novel prose
 * using Step 1 AI, without advancing the story or adding a new message.
 */
export async function syncStatusFromRecentProse(
  story: Story,
  settings: AppSettings,
  signal?: AbortSignal
): Promise<{ nextState: WorldState; usage: TokenUsage; changedFields: string[] }> {
  const nonSystemMessages = story.messages.filter((m) => m.role !== 'system');
  if (nonSystemMessages.length === 0) {
    throw new Error('同期元の小説本文がまだありません。');
  }

  const latestTurnNumber = story.messages[story.messages.length - 1].turnNumber;
  const baseMsgs = buildStatusResyncMessages(story);
  let totalUsage = zeroUsage();

  const resyncConfig: StepConfig = {
    ...settings.step1,
    temperature: Math.min(0.35, settings.step1.temperature),
    maxTokens: Math.max(settings.step1.maxTokens, 2400),
  };

  let bestState = story.currentState;
  let bestChanges: string[] = [];

  for (let pass = 0; pass < 2; pass++) {
    const msgs =
      pass === 0
        ? baseMsgs
        : appendCorrectionToMessages(
            baseMsgs,
            '前回の出力では古い状況ウィンドウから変化がありませんでした。必ず【小説本文】の末尾の展開を読み取り、observed_status_update.summary を現在の最新状況へ新しく書き直し、登場キャラの observed_state や現在地・時刻を更新してください。'
          );

    const res = await callStep1WithRetry<Step1Output>(
      msgs,
      resyncConfig,
      settings,
      step1OutputSchema,
      signal
    );
    totalUsage = addUsage(totalUsage, res.usage);

    const { nextState } = applyStep1Update(
      story.currentState,
      res.data,
      story.protagonist.gender,
      latestTurnNumber,
      {
        protagonistName: story.protagonist.name,
        markUpdatedCharsMet: true,
      }
    );

    const changes = summarizeWorldStateChanges(story.currentState, nextState);
    bestState = nextState;
    bestChanges = changes;
    if (changes.length > 0) {
      break;
    }
  }

  return {
    nextState: bestState,
    usage: totalUsage,
    changedFields: bestChanges,
  };
}


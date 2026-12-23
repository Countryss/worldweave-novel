import { create } from 'zustand';
import {
  deleteStoryById,
  getAllStories,
  getStoryById,
  listStorySummaries,
  saveStory,
} from '../lib/storage/db';
import {
  deleteStoryFromGist,
  syncStoriesWithGist,
  type GistConflictInfo,
} from '../lib/storage/gistSync';
import {
  cloneWorldState,
  reconstructStateAtMessageIndex,
} from '../lib/engine/ledgerMerger';
import {
  executeTurn,
  rerollStep2Only,
  syncStatusFromRecentProse,
  type TurnPhase,
} from '../lib/engine/turnEngine';
import { RefusalError } from '../lib/api/openrouter';
import { evaluateBillingGuard, isFreeModelId } from '../lib/api/openrouterQuota';
import {
  registerTemplatesChangeListener,
  useSettingsStore,
} from './useSettingsStore';
import type { StepConfig } from '../types/openrouter';
import type { Story, StorySummary, WorldState } from '../types/story';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

interface StoryStoreState {
  summaries: StorySummary[];
  activeStory: Story | null;
  loading: boolean;
  phase: TurnPhase;
  phaseDetail: string;
  resyncingStatus: boolean;
  streamingText: string;
  lastError: string | null;
  refusalDetected: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: number | null;
  pendingConflicts: GistConflictInfo[];
  abortController: AbortController | null;

  initialize: () => Promise<void>;
  selectStory: (id: string) => Promise<void>;
  createStory: (story: Story) => Promise<void>;
  deleteStory: (id: string) => Promise<void>;
  sendInput: (rawInput: string, overrideStep2?: StepConfig) => Promise<void>;
  rerollLastTurn: (mode: 'step2' | 'full', overrideStep2?: StepConfig) => Promise<void>;
  editMessageContent: (messageId: string, newContent: string) => Promise<void>;
  rewindToMessage: (messageId: string) => Promise<void>;
  branchFromMessage: (messageId: string, newTitle?: string) => Promise<void>;
  updateCurrentWorldState: (updater: (state: WorldState) => WorldState) => Promise<void>;
  resyncStatusFromProse: () => Promise<{ changedFields: string[] }>;
  stopGeneration: () => void;
  clearError: () => void;
  triggerGistSync: (forcePushIds?: Set<string>) => Promise<void>;
  resolveConflict: (storyId: string, choice: 'remote' | 'local' | 'duplicate') => Promise<void>;
}

let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleAutoSync(triggerFn: () => Promise<void>) {
  const { settings } = useSettingsStore.getState();
  if (!settings.autoSyncGist || !settings.gistToken.trim()) return;
  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    void triggerFn();
  }, 2500);
}

export const useStoryStore = create<StoryStoreState>((set, get) => ({
  summaries: [],
  activeStory: null,
  loading: true,
  phase: 'idle',
  phaseDetail: '',
  resyncingStatus: false,
  streamingText: '',
  lastError: null,
  refusalDetected: false,
  syncStatus: 'idle',
  syncError: null,
  lastSyncedAt: null,
  pendingConflicts: [],
  abortController: null,

  initialize: async () => {
    set({ loading: true });
    try {
      const summaries = await listStorySummaries();
      let activeStory: Story | null = null;
      if (summaries.length > 0) {
        activeStory = (await getStoryById(summaries[0].id)) ?? null;
      }
      set({ summaries, activeStory, loading: false });

      // Trigger background Gist sync if configured
      const { settings } = useSettingsStore.getState();
      if (settings.autoSyncGist && settings.gistToken.trim()) {
        void get().triggerGistSync();
      }
    } catch (err) {
      set({
        loading: false,
        lastError: err instanceof Error ? err.message : 'ローカルDBの読み込みに失敗しました',
      });
    }
  },

  selectStory: async (id) => {
    const story = await getStoryById(id);
    if (story) {
      set({ activeStory: story, lastError: null, refusalDetected: false });
    }
  },

  createStory: async (story) => {
    await saveStory(story);
    const summaries = await listStorySummaries();
    set({ activeStory: story, summaries, lastError: null, refusalDetected: false });
    scheduleAutoSync(() => get().triggerGistSync());
  },

  deleteStory: async (id) => {
    await deleteStoryById(id);
    const { settings } = useSettingsStore.getState();
    if (settings.gistToken.trim() && settings.gistId.trim()) {
      void deleteStoryFromGist(settings.gistToken, settings.gistId, id).catch(() => {});
    }
    const summaries = await listStorySummaries();
    const current = get().activeStory;
    let nextActive = current;
    if (current?.id === id) {
      nextActive = summaries.length > 0 ? ((await getStoryById(summaries[0].id)) ?? null) : null;
    }
    set({ summaries, activeStory: nextActive });
  },

  sendInput: async (rawInput, overrideStep2) => {
    const story = get().activeStory;
    if (!story) return;

    const settingsStore = useSettingsStore.getState();
    const { settings, quotaInfo } = settingsStore;
    const guardEval = evaluateBillingGuard(settings, quotaInfo);
    if (guardEval.isChatBlocked) {
      set({
        lastError: guardEval.blockReason ?? '有料枠突入防止ガードによりチャットが一時停止されています。',
        refusalDetected: false,
      });
      return;
    }

    const controller = new AbortController();
    set({
      phase: 'retrieving',
      phaseDetail: '準備中...',
      streamingText: '',
      lastError: null,
      refusalDetected: false,
      abortController: controller,
    });

    try {
      const result = await executeTurn(
        story,
        rawInput,
        settings,
        {
          onPhaseChange: (phase, detail) => set({ phase, phaseDetail: detail ?? '' }),
          onStreamToken: (_chunk, accumulated) => set({ streamingText: accumulated }),
          signal: controller.signal,
        },
        overrideStep2
      );

      // Record local free-tier request count and refresh live OpenRouter quota
      let freeUsedThisTurn = 0;
      if (isFreeModelId(settings.step1.model)) freeUsedThisTurn += 1;
      const step2Model = overrideStep2?.model ?? settings.step2.model;
      if (result.assistantMessage.role === 'assistant' && isFreeModelId(step2Model)) {
        freeUsedThisTurn += 1;
      }
      if (freeUsedThisTurn > 0) {
        settingsStore.recordFreeRequestsUsed(freeUsedThisTurn);
      }
      void settingsStore.refreshQuota();

      const nextMessages = [...story.messages];
      if (result.userMessage) nextMessages.push(result.userMessage);
      nextMessages.push(result.assistantMessage);

      const updatedStory: Story = {
        ...story,
        currentState: result.nextState,
        messages: nextMessages,
        totalUsage: {
          promptTokens: story.totalUsage.promptTokens + result.totalTurnUsage.promptTokens,
          completionTokens: story.totalUsage.completionTokens + result.totalTurnUsage.completionTokens,
          totalTokens: story.totalUsage.totalTokens + result.totalTurnUsage.totalTokens,
          estimatedCostUsd:
            story.totalUsage.estimatedCostUsd + result.totalTurnUsage.estimatedCostUsd,
        },
        updatedAt: Date.now(),
        revision: story.revision + 1,
      };

      await saveStory(updatedStory);
      const summaries = await listStorySummaries();
      set({
        activeStory: updatedStory,
        summaries,
        phase: 'idle',
        phaseDetail: '',
        streamingText: '',
        abortController: null,
      });
      scheduleAutoSync(() => get().triggerGistSync());
    } catch (err) {
      if (controller.signal.aborted) {
        set({ phase: 'idle', phaseDetail: '', streamingText: '', abortController: null });
        return;
      }
      const isRefusal = err instanceof RefusalError;
      set({
        phase: 'idle',
        phaseDetail: '',
        streamingText: '',
        abortController: null,
        refusalDetected: isRefusal,
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  rerollLastTurn: async (mode, overrideStep2) => {
    const story = get().activeStory;
    if (!story || story.messages.length === 0) return;

    const lastIdx = story.messages.length - 1;
    const lastMsg = story.messages[lastIdx];
    if (lastMsg.role !== 'assistant') return;

    // Find corresponding user input immediately before assistant message (if any)
    const prevMsg = lastIdx > 0 ? story.messages[lastIdx - 1] : undefined;
    const hasPairedUser = prevMsg?.role === 'user';
    const rawUserInput = hasPairedUser ? prevMsg.content : '';

    if (mode === 'full') {
      // Rewind to before the paired user message (or before assistant message if continue)
      const cutIndex = hasPairedUser ? lastIdx - 2 : lastIdx - 1;
      const restoredState = reconstructStateAtMessageIndex(story, cutIndex);
      const trimmedStory: Story = {
        ...story,
        messages: cutIndex >= 0 ? story.messages.slice(0, cutIndex + 1) : [],
        currentState: restoredState,
      };
      set({ activeStory: trimmedStory });
      await get().sendInput(rawUserInput, overrideStep2);
      return;
    }

    // Fast Step 2-only reroll (keeps Step 1 state & WriterBrief)
    const settingsStore = useSettingsStore.getState();
    const { settings, quotaInfo } = settingsStore;
    const guardEval = evaluateBillingGuard(settings, quotaInfo);
    if (guardEval.isChatBlocked) {
      set({
        lastError: guardEval.blockReason ?? '有料枠突入防止ガードにより再生成が一時停止されています。',
        refusalDetected: false,
      });
      return;
    }

    const controller = new AbortController();
    set({
      phase: 'writing',
      phaseDetail: '描写のみを再生成中...',
      streamingText: '',
      lastError: null,
      refusalDetected: false,
      abortController: controller,
    });

    try {
      const storyBeforeAssistant: Story = {
        ...story,
        messages: story.messages.slice(0, lastIdx),
      };

      const res = await rerollStep2Only(
        storyBeforeAssistant,
        lastMsg,
        rawUserInput,
        settings,
        {
          onPhaseChange: (phase, detail) => set({ phase, phaseDetail: detail ?? '' }),
          onStreamToken: (_chunk, acc) => set({ streamingText: acc }),
          signal: controller.signal,
        },
        overrideStep2
      );

      const step2Model = overrideStep2?.model ?? settings.step2.model;
      if (isFreeModelId(step2Model)) {
        settingsStore.recordFreeRequestsUsed(1);
      }
      void settingsStore.refreshQuota();

      const nextMessages = [...story.messages];
      nextMessages[lastIdx] = {
        ...lastMsg,
        content: res.content,
        modelUsed: res.model,
        providerUsed: res.provider,
        createdAt: Date.now(),
      };

      const updatedStory: Story = {
        ...story,
        messages: nextMessages,
        totalUsage: {
          promptTokens: story.totalUsage.promptTokens + res.usage.promptTokens,
          completionTokens: story.totalUsage.completionTokens + res.usage.completionTokens,
          totalTokens: story.totalUsage.totalTokens + res.usage.totalTokens,
          estimatedCostUsd: story.totalUsage.estimatedCostUsd + res.usage.estimatedCostUsd,
        },
        updatedAt: Date.now(),
        revision: story.revision + 1,
      };

      await saveStory(updatedStory);
      const summaries = await listStorySummaries();
      set({
        activeStory: updatedStory,
        summaries,
        phase: 'idle',
        phaseDetail: '',
        streamingText: '',
        abortController: null,
      });
      scheduleAutoSync(() => get().triggerGistSync());
    } catch (err) {
      if (controller.signal.aborted) {
        set({ phase: 'idle', phaseDetail: '', streamingText: '', abortController: null });
        return;
      }
      set({
        phase: 'idle',
        phaseDetail: '',
        streamingText: '',
        abortController: null,
        refusalDetected: err instanceof RefusalError,
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  editMessageContent: async (messageId, newContent) => {
    const story = get().activeStory;
    if (!story) return;
    const nextMessages = story.messages.map((m) =>
      m.id === messageId ? { ...m, content: newContent } : m
    );
    const updatedStory: Story = {
      ...story,
      messages: nextMessages,
      updatedAt: Date.now(),
      revision: story.revision + 1,
    };
    await saveStory(updatedStory);
    const summaries = await listStorySummaries();
    set({ activeStory: updatedStory, summaries });
    scheduleAutoSync(() => get().triggerGistSync());
  },

  rewindToMessage: async (messageId) => {
    const story = get().activeStory;
    if (!story) return;
    const idx = story.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    const restoredState = reconstructStateAtMessageIndex(story, idx);
    const updatedStory: Story = {
      ...story,
      messages: story.messages.slice(0, idx + 1),
      currentState: restoredState,
      updatedAt: Date.now(),
      revision: story.revision + 1,
    };
    await saveStory(updatedStory);
    const summaries = await listStorySummaries();
    set({ activeStory: updatedStory, summaries, lastError: null, refusalDetected: false });
    scheduleAutoSync(() => get().triggerGistSync());
  },

  branchFromMessage: async (messageId, newTitle) => {
    const story = get().activeStory;
    if (!story) return;
    const idx = story.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    const restoredState = reconstructStateAtMessageIndex(story, idx);
    const slicedMessages = structuredClone(story.messages.slice(0, idx + 1));
    // Ensure the branch tip has a clean checkpoint so future operations stay fast
    if (slicedMessages.length > 0) {
      slicedMessages[slicedMessages.length - 1].checkpoint = cloneWorldState(restoredState);
    }

    const turnNumber = story.messages[idx].turnNumber;
    const branchedStory: Story = {
      ...structuredClone(story),
      id: `story_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: newTitle?.trim() || `${story.title}（分岐 T${turnNumber}）`,
      messages: slicedMessages,
      currentState: restoredState,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      revision: 1,
      branchedFrom: {
        storyId: story.id,
        turnNumber,
      },
    };

    await saveStory(branchedStory);
    const summaries = await listStorySummaries();
    set({ activeStory: branchedStory, summaries });
    scheduleAutoSync(() => get().triggerGistSync());
  },

  updateCurrentWorldState: async (updater) => {
    const story = get().activeStory;
    if (!story) return;
    const nextState = updater(cloneWorldState(story.currentState));
    const nextMessages = [...story.messages];
    if (nextMessages.length > 0) {
      nextMessages[nextMessages.length - 1] = {
        ...nextMessages[nextMessages.length - 1],
        checkpoint: cloneWorldState(nextState),
      };
    }
    const updatedStory: Story = {
      ...story,
      currentState: nextState,
      messages: nextMessages,
      updatedAt: Date.now(),
      revision: story.revision + 1,
    };
    await saveStory(updatedStory);
    const summaries = await listStorySummaries();
    set({ activeStory: updatedStory, summaries });
    scheduleAutoSync(() => get().triggerGistSync());
  },

  resyncStatusFromProse: async () => {
    const story = get().activeStory;
    if (!story) {
      throw new Error('対象の物語が選択されていません。');
    }
    if (get().resyncingStatus || get().phase !== 'idle') {
      throw new Error('別の処理が実行中です。完了してから再度お試しください。');
    }

    const settingsStore = useSettingsStore.getState();
    const { settings, quotaInfo } = settingsStore;
    const guardEval = evaluateBillingGuard(settings, quotaInfo);
    if (guardEval.isChatBlocked) {
      throw new Error(
        guardEval.blockReason ?? '有料枠突入防止ガードが有効なため状況再同期を実行できません。'
      );
    }

    set({ resyncingStatus: true });
    try {
      const res = await syncStatusFromRecentProse(story, settings);
      if (isFreeModelId(settings.step1.model)) {
        settingsStore.recordFreeRequestsUsed(1);
      }
      void settingsStore.refreshQuota();

      const latestStory = get().activeStory?.id === story.id ? get().activeStory! : story;
      const nextMessages = [...latestStory.messages];
      if (nextMessages.length > 0) {
        const lastIdx = nextMessages.length - 1;
        nextMessages[lastIdx] = {
          ...nextMessages[lastIdx],
          checkpoint: cloneWorldState(res.nextState),
          stateDelta: {
            ...(nextMessages[lastIdx].stateDelta ?? {}),
            observedStatus: structuredClone(res.nextState.observedStatus),
          },
        };
      }

      const updatedStory: Story = {
        ...latestStory,
        currentState: res.nextState,
        messages: nextMessages,
        totalUsage: {
          promptTokens: latestStory.totalUsage.promptTokens + res.usage.promptTokens,
          completionTokens: latestStory.totalUsage.completionTokens + res.usage.completionTokens,
          totalTokens: latestStory.totalUsage.totalTokens + res.usage.totalTokens,
          estimatedCostUsd: latestStory.totalUsage.estimatedCostUsd + res.usage.estimatedCostUsd,
        },
        updatedAt: Date.now(),
        revision: latestStory.revision + 1,
      };

      await saveStory(updatedStory);
      const summaries = await listStorySummaries();
      if (get().activeStory?.id === updatedStory.id) {
        set({ activeStory: updatedStory, summaries });
      } else {
        set({ summaries });
      }
      scheduleAutoSync(() => get().triggerGistSync());
      return { changedFields: res.changedFields };
    } finally {
      set({ resyncingStatus: false });
    }
  },

  stopGeneration: () => {
    const ctrl = get().abortController;
    if (ctrl) ctrl.abort();
    set({ phase: 'idle', phaseDetail: '', streamingText: '', abortController: null });
  },

  clearError: () => set({ lastError: null, refusalDetected: false }),

  triggerGistSync: async (forcePushIds) => {
    const { settings, updateSettings, applySyncedTemplates } = useSettingsStore.getState();
    if (!settings.gistToken.trim()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      set({ syncStatus: 'offline', syncError: 'オフラインのためローカル保存のみ実行しました' });
      return;
    }

    set({ syncStatus: 'syncing', syncError: null });
    try {
      const allLocal = await getAllStories();
      const result = await syncStoriesWithGist(
        settings.gistToken,
        settings.gistId || undefined,
        allLocal,
        async (remoteStory) => {
          await saveStory(remoteStory);
        },
        forcePushIds,
        {
          globalStoryNotes: settings.globalStoryNotes,
          globalNotesUpdatedAt: settings.globalNotesUpdatedAt,
          worldTemplates: settings.worldTemplates,
          userTemplates: settings.userTemplates,
          deletedTemplateIds: settings.deletedTemplateIds,
        }
      );

      if (result.gistId && result.gistId !== settings.gistId) {
        updateSettings({ gistId: result.gistId });
      }

      if (result.syncedTemplates) {
        applySyncedTemplates({
          globalStoryNotes: result.syncedTemplates.globalStoryNotes,
          globalNotesUpdatedAt: result.syncedTemplates.globalNotesUpdatedAt,
          worldTemplates: result.syncedTemplates.worldTemplates,
          userTemplates: result.syncedTemplates.userTemplates,
          deletedTemplateIds: result.syncedTemplates.deletedTemplateIds,
        });
      }

      const summaries = await listStorySummaries();
      const currentId = get().activeStory?.id;
      const refreshedActive = currentId ? ((await getStoryById(currentId)) ?? null) : null;

      set({
        summaries,
        activeStory: refreshedActive ?? (summaries.length > 0 ? ((await getStoryById(summaries[0].id)) ?? null) : null),
        syncStatus: 'synced',
        lastSyncedAt: result.syncedAt,
        pendingConflicts: result.conflicts,
      });
    } catch (err) {
      set({
        syncStatus: 'error',
        syncError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  resolveConflict: async (storyId, choice) => {
    const conflict = get().pendingConflicts.find((c) => c.storyId === storyId);
    if (!conflict) return;

    if (choice === 'remote') {
      await saveStory(conflict.remoteStory);
      const summaries = await listStorySummaries();
      const active = get().activeStory?.id === storyId ? conflict.remoteStory : get().activeStory;
      set((s) => ({
        summaries,
        activeStory: active,
        pendingConflicts: s.pendingConflicts.filter((c) => c.storyId !== storyId),
      }));
    } else if (choice === 'local') {
      set((s) => ({
        pendingConflicts: s.pendingConflicts.filter((c) => c.storyId !== storyId),
      }));
      await get().triggerGistSync(new Set([storyId]));
    } else if (choice === 'duplicate') {
      const copy: Story = {
        ...structuredClone(conflict.remoteStory),
        id: `story_${Date.now().toString(36)}_copy`,
        title: `${conflict.remoteStory.title}（リモート版）`,
        updatedAt: Date.now(),
        revision: 1,
      };
      await saveStory(copy);
      set((s) => ({
        pendingConflicts: s.pendingConflicts.filter((c) => c.storyId !== storyId),
      }));
      await get().triggerGistSync(new Set([storyId, copy.id]));
    }
  },
}));

// Automatically sync to private Gist when global settings or world/user templates change
registerTemplatesChangeListener(() => {
  scheduleAutoSync(() => useStoryStore.getState().triggerGistSync());
});

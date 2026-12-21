import { create } from 'zustand';
import {
  BUILTIN_PRESETS,
  DEFAULT_SETTINGS,
  type AppSettings,
  type BillingGuardSettings,
  type ModelPreset,
  type StepConfig,
  type UserTemplate,
  type WorldTemplate,
} from '../types/openrouter';
import {
  fetchOpenRouterKeyQuota,
  getUtcDateKey,
  type OpenRouterKeyQuota,
} from '../lib/api/openrouterQuota';

// IMPORTANT: Never rename this key — preserves all existing user API keys & settings across updates.
const STORAGE_KEY = 'worldweave_settings_v1';

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const mergedBillingGuard: BillingGuardSettings = {
      ...DEFAULT_SETTINGS.billingGuard,
      ...(parsed.billingGuard ?? {}),
    };
    // Auto-clear expired temporary override when UTC day (09:00 JST reset) has rolled over
    const todayUtc = getUtcDateKey();
    if (
      mergedBillingGuard.paidOverrideUtcDate &&
      mergedBillingGuard.paidOverrideUtcDate !== todayUtc
    ) {
      mergedBillingGuard.paidOverrideUtcDate = null;
    }
    if (mergedBillingGuard.localFreeCountUtcDate !== todayUtc) {
      mergedBillingGuard.localFreeCountUtcDate = todayUtc;
      mergedBillingGuard.localFreeCountUsed = 0;
    }

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      step1: {
        ...DEFAULT_SETTINGS.step1,
        ...(parsed.step1 ?? {}),
        provider: {
          ...DEFAULT_SETTINGS.step1.provider,
          ...(parsed.step1?.provider ?? {}),
        },
      },
      step2: {
        ...DEFAULT_SETTINGS.step2,
        ...(parsed.step2 ?? {}),
        provider: {
          ...DEFAULT_SETTINGS.step2.provider,
          ...(parsed.step2?.provider ?? {}),
        },
      },
      billingGuard: mergedBillingGuard,
      globalStoryNotes:
        typeof parsed.globalStoryNotes === 'string' ? parsed.globalStoryNotes : '',
      globalNotesUpdatedAt:
        typeof parsed.globalNotesUpdatedAt === 'number' ? parsed.globalNotesUpdatedAt : 0,
      worldTemplates: Array.isArray(parsed.worldTemplates) ? parsed.worldTemplates : [],
      userTemplates: Array.isArray(parsed.userTemplates) ? parsed.userTemplates : [],
      deletedTemplateIds: Array.isArray(parsed.deletedTemplateIds)
        ? parsed.deletedTemplateIds
        : [],
      customPresets: Array.isArray(parsed.customPresets) ? parsed.customPresets : [],
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function persistSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

type TemplatesChangedListener = () => void;
let templatesChangedListener: TemplatesChangedListener | null = null;

export function registerTemplatesChangeListener(fn: TemplatesChangedListener | null): void {
  templatesChangedListener = fn;
}

function notifyTemplatesChanged(): void {
  templatesChangedListener?.();
}

export interface SyncedTemplatesPayload {
  globalStoryNotes: string;
  globalNotesUpdatedAt: number;
  worldTemplates: WorldTemplate[];
  userTemplates: UserTemplate[];
  deletedTemplateIds: string[];
}

interface SettingsState {
  settings: AppSettings;
  quotaInfo: OpenRouterKeyQuota | null;
  quotaLoading: boolean;
  quotaError: string | null;

  updateSettings: (patch: Partial<AppSettings>) => void;
  updateStepConfig: (step: 'step1' | 'step2', patch: Partial<StepConfig>) => void;
  updateBillingGuard: (patch: Partial<BillingGuardSettings>) => void;
  applyPresetToStep: (step: 'step1' | 'step2', presetId: string) => void;
  switchBothStepsToFree: () => void;
  toggleGodMode: () => void;
  addCustomPreset: (preset: ModelPreset) => void;
  removeCustomPreset: (presetId: string) => void;
  saveWorldTemplate: (tpl: WorldTemplate) => void;
  deleteWorldTemplate: (id: string) => void;
  saveUserTemplate: (tpl: UserTemplate) => void;
  deleteUserTemplate: (id: string) => void;
  applySyncedTemplates: (payload: SyncedTemplatesPayload) => void;
  getAllPresets: () => ModelPreset[];
  importSettings: (patch: Partial<AppSettings>) => void;

  refreshQuota: () => Promise<void>;
  unlockPaidUntilReset: () => void;
  relockPaidGuard: () => void;
  recordFreeRequestsUsed: (count: number) => void;
}

function sanitizeSecretKey(raw: string): string {
  return raw
    .replace(/^Bearer\s+/i, '')
    .replace(/[\r\n\t\u200B-\u200D\uFEFF\s]+/g, '')
    .trim();
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: loadInitialSettings(),
  quotaInfo: null,
  quotaLoading: false,
  quotaError: null,

  updateSettings: (patch) => {
    const sanitizedPatch: Partial<AppSettings> = { ...patch };
    if (sanitizedPatch.openRouterApiKey !== undefined) {
      sanitizedPatch.openRouterApiKey = sanitizeSecretKey(sanitizedPatch.openRouterApiKey);
    }
    if (sanitizedPatch.gistToken !== undefined) {
      sanitizedPatch.gistToken = sanitizeSecretKey(sanitizedPatch.gistToken);
    }
    const globalNotesChanged =
      sanitizedPatch.globalStoryNotes !== undefined &&
      sanitizedPatch.globalStoryNotes !== get().settings.globalStoryNotes;
    set((state) => {
      const next: AppSettings = {
        ...state.settings,
        ...sanitizedPatch,
        ...(globalNotesChanged ? { globalNotesUpdatedAt: Date.now() } : {}),
      };
      persistSettings(next);
      return { settings: next };
    });
    if (globalNotesChanged) {
      notifyTemplatesChanged();
    }
  },

  updateStepConfig: (step, patch) =>
    set((state) => {
      const next: AppSettings = {
        ...state.settings,
        [step]: {
          ...state.settings[step],
          ...patch,
          provider: patch.provider
            ? { ...state.settings[step].provider, ...patch.provider }
            : state.settings[step].provider,
        },
      };
      persistSettings(next);
      return { settings: next };
    }),

  updateBillingGuard: (patch) =>
    set((state) => {
      const next: AppSettings = {
        ...state.settings,
        billingGuard: {
          ...state.settings.billingGuard,
          ...patch,
        },
      };
      persistSettings(next);
      return { settings: next };
    }),

  applyPresetToStep: (step, presetId) => {
    const preset = get()
      .getAllPresets()
      .find((p) => p.id === presetId);
    if (!preset) return;
    get().updateStepConfig(step, {
      presetId: preset.id,
      model: preset.model,
      provider: { ...preset.provider },
      temperature: step === 'step1' ? Math.min(preset.temperature, 0.55) : preset.temperature,
      maxTokens: preset.maxTokens,
    });
  },

  switchBothStepsToFree: () => {
    get().applyPresetToStep('step1', 'gemma4-31b-free');
    get().applyPresetToStep('step2', 'gemma4-31b-free');
  },

  toggleGodMode: () =>
    set((state) => {
      const next = { ...state.settings, godMode: !state.settings.godMode };
      persistSettings(next);
      return { settings: next };
    }),

  addCustomPreset: (preset) =>
    set((state) => {
      const next = {
        ...state.settings,
        customPresets: [
          ...state.settings.customPresets.filter((p) => p.id !== preset.id),
          preset,
        ],
      };
      persistSettings(next);
      return { settings: next };
    }),

  removeCustomPreset: (presetId) =>
    set((state) => {
      const next = {
        ...state.settings,
        customPresets: state.settings.customPresets.filter((p) => p.id !== presetId),
      };
      persistSettings(next);
      return { settings: next };
    }),

  saveWorldTemplate: (tpl) => {
    set((state) => {
      const existing = state.settings.worldTemplates.filter((t) => t.id !== tpl.id);
      const next = {
        ...state.settings,
        worldTemplates: [tpl, ...existing],
        deletedTemplateIds: state.settings.deletedTemplateIds.filter((id) => id !== tpl.id),
      };
      persistSettings(next);
      return { settings: next };
    });
    notifyTemplatesChanged();
  },

  deleteWorldTemplate: (id) => {
    set((state) => {
      const nextDeleted = Array.from(new Set([...state.settings.deletedTemplateIds, id])).slice(
        -200
      );
      const next = {
        ...state.settings,
        worldTemplates: state.settings.worldTemplates.filter((t) => t.id !== id),
        deletedTemplateIds: nextDeleted,
      };
      persistSettings(next);
      return { settings: next };
    });
    notifyTemplatesChanged();
  },

  saveUserTemplate: (tpl) => {
    set((state) => {
      const existing = state.settings.userTemplates.filter((t) => t.id !== tpl.id);
      const next = {
        ...state.settings,
        userTemplates: [tpl, ...existing],
        deletedTemplateIds: state.settings.deletedTemplateIds.filter((id) => id !== tpl.id),
      };
      persistSettings(next);
      return { settings: next };
    });
    notifyTemplatesChanged();
  },

  deleteUserTemplate: (id) => {
    set((state) => {
      const nextDeleted = Array.from(new Set([...state.settings.deletedTemplateIds, id])).slice(
        -200
      );
      const next = {
        ...state.settings,
        userTemplates: state.settings.userTemplates.filter((t) => t.id !== id),
        deletedTemplateIds: nextDeleted,
      };
      persistSettings(next);
      return { settings: next };
    });
    notifyTemplatesChanged();
  },

  applySyncedTemplates: (payload) =>
    set((state) => {
      const next: AppSettings = {
        ...state.settings,
        globalStoryNotes: payload.globalStoryNotes,
        globalNotesUpdatedAt: payload.globalNotesUpdatedAt,
        worldTemplates: payload.worldTemplates,
        userTemplates: payload.userTemplates,
        deletedTemplateIds: payload.deletedTemplateIds,
      };
      persistSettings(next);
      return { settings: next };
    }),

  getAllPresets: () => [...BUILTIN_PRESETS, ...get().settings.customPresets],

  importSettings: (patch) =>
    set((state) => {
      const next: AppSettings = {
        ...state.settings,
        ...patch,
        step1: { ...state.settings.step1, ...(patch.step1 ?? {}) },
        step2: { ...state.settings.step2, ...(patch.step2 ?? {}) },
        billingGuard: {
          ...state.settings.billingGuard,
          ...(patch.billingGuard ?? {}),
        },
      };
      persistSettings(next);
      return { settings: next };
    }),

  refreshQuota: async () => {
    const { settings } = get();
    const todayUtc = getUtcDateKey();

    // Auto-reactivate guard if UTC day has rolled over since temporary unlock
    if (
      settings.billingGuard.paidOverrideUtcDate &&
      settings.billingGuard.paidOverrideUtcDate !== todayUtc
    ) {
      get().updateBillingGuard({ paidOverrideUtcDate: null });
    }
    if (settings.billingGuard.localFreeCountUtcDate !== todayUtc) {
      get().updateBillingGuard({ localFreeCountUtcDate: todayUtc, localFreeCountUsed: 0 });
    }

    if (!settings.openRouterApiKey.trim()) {
      set({ quotaInfo: null, quotaError: null, quotaLoading: false });
      return;
    }

    set({ quotaLoading: true, quotaError: null });
    try {
      const info = await fetchOpenRouterKeyQuota(settings.openRouterApiKey);
      set({ quotaInfo: info, quotaLoading: false, quotaError: null });
    } catch (err) {
      set({
        quotaLoading: false,
        quotaError: err instanceof Error ? err.message : '残高情報の取得に失敗しました',
      });
    }
  },

  unlockPaidUntilReset: () => {
    const todayUtc = getUtcDateKey();
    get().updateBillingGuard({ paidOverrideUtcDate: todayUtc });
  },

  relockPaidGuard: () => {
    get().updateBillingGuard({ paidOverrideUtcDate: null, stopBeforePaidEnabled: true });
  },

  recordFreeRequestsUsed: (count) => {
    if (count <= 0) return;
    const todayUtc = getUtcDateKey();
    const current = get().settings.billingGuard;
    const base = current.localFreeCountUtcDate === todayUtc ? current.localFreeCountUsed : 0;
    get().updateBillingGuard({
      localFreeCountUtcDate: todayUtc,
      localFreeCountUsed: base + count,
    });
  },
}));

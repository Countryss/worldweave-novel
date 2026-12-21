import { create } from 'zustand';
import {
  BUILTIN_PRESETS,
  DEFAULT_SETTINGS,
  type AppSettings,
  type ModelPreset,
  type StepConfig,
} from '../types/openrouter';

const STORAGE_KEY = 'worldweave_settings_v1';

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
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

interface SettingsState {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  updateStepConfig: (step: 'step1' | 'step2', patch: Partial<StepConfig>) => void;
  applyPresetToStep: (step: 'step1' | 'step2', presetId: string) => void;
  toggleGodMode: () => void;
  addCustomPreset: (preset: ModelPreset) => void;
  removeCustomPreset: (presetId: string) => void;
  getAllPresets: () => ModelPreset[];
  importSettings: (patch: Partial<AppSettings>) => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: loadInitialSettings(),

  updateSettings: (patch) =>
    set((state) => {
      const next = { ...state.settings, ...patch };
      persistSettings(next);
      return { settings: next };
    }),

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

  getAllPresets: () => [...BUILTIN_PRESETS, ...get().settings.customPresets],

  importSettings: (patch) =>
    set((state) => {
      const next: AppSettings = {
        ...state.settings,
        ...patch,
        step1: { ...state.settings.step1, ...(patch.step1 ?? {}) },
        step2: { ...state.settings.step2, ...(patch.step2 ?? {}) },
      };
      persistSettings(next);
      return { settings: next };
    }),
}));

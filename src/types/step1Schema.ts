import { z } from 'zod';

function normalizeGender(val: unknown): 'male' | 'female' | 'other' | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (val === 'male' || val === 'female' || val === 'other') return val;
  const s = String(val).trim().toLowerCase();
  if (s === '男' || s === '男性' || s === 'man' || s === 'm') return 'male';
  if (s === '女' || s === '女性' || s === 'woman' || s === 'f') return 'female';
  return 'other';
}

function nullToUndefined<T>(val: T | null | undefined): T | undefined {
  return val === null ? undefined : val;
}

function toStringArray(val: unknown): string[] | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed ? [trimmed] : [];
  }
  if (!Array.isArray(val)) return undefined;
  return val
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object' && 'name' in item) {
        return String((item as Record<string, unknown>).name ?? '').trim();
      }
      return String(item ?? '').trim();
    })
    .filter(Boolean);
}

const skillSchema = z.preprocess(
  (val) => {
    if (typeof val === 'string') {
      const [name, lv] = val.split(/[:：]/);
      return { name: (name ?? '').trim(), level: Number(lv) || 50 };
    }
    return val;
  },
  z.object({
    name: z.string().min(1),
    level: z.coerce.number().min(1).max(100).catch(50),
  })
);

const causalityUpdateSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
    const obj = val as Record<string, unknown>;
    return {
      id: obj.id ?? `c_${Date.now().toString(36)}`,
      action: obj.action ?? 'upsert',
      cause: nullToUndefined(obj.cause) ?? '',
      current_state: nullToUndefined(obj.current_state ?? obj.currentState) ?? '',
      potential_outcome: nullToUndefined(obj.potential_outcome ?? obj.potentialOutcome) ?? '',
      trigger_condition: nullToUndefined(obj.trigger_condition ?? obj.triggerCondition) ?? '',
      status: nullToUndefined(obj.status),
    };
  },
  z.object({
    id: z.string().min(1),
    action: z.enum(['upsert', 'resolve', 'expire', 'delete']).catch('upsert'),
    cause: z.string().optional().default(''),
    current_state: z.string().optional().default(''),
    potential_outcome: z.string().optional().default(''),
    trigger_condition: z.string().optional().default(''),
    status: z.enum(['active', 'triggered', 'resolved', 'expired']).optional(),
  })
);

const characterUpdateSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
    const obj = val as Record<string, unknown>;
    const rawAffinity = obj.affinity;
    const affinity =
      rawAffinity === null || rawAffinity === undefined || rawAffinity === ''
        ? undefined
        : rawAffinity;
    return {
      name: String(obj.name ?? '').trim(),
      gender: normalizeGender(obj.gender),
      skills: Array.isArray(obj.skills) ? obj.skills : undefined,
      affinity,
      affinity_label: nullToUndefined(obj.affinity_label ?? obj.affinityLabel),
      location: nullToUndefined(obj.location),
      observed_location: nullToUndefined(obj.observed_location ?? obj.observedLocation),
      values: nullToUndefined(obj.values),
      goals: nullToUndefined(obj.goals),
      speech_style: nullToUndefined(obj.speech_style ?? obj.speechStyle),
      observed_state: nullToUndefined(obj.observed_state ?? obj.observedState ?? obj.state),
      hidden_state: nullToUndefined(obj.hidden_state ?? obj.hiddenState),
      met: typeof obj.met === 'boolean' ? obj.met : undefined,
    };
  },
  z.object({
    name: z.string().min(1),
    gender: z.enum(['male', 'female', 'other']).optional(),
    skills: z.array(skillSchema).optional(),
    affinity: z.coerce.number().min(-100).max(100).optional(),
    affinity_label: z.string().optional(),
    location: z.string().optional(),
    observed_location: z.string().optional(),
    values: z.string().optional(),
    goals: z.string().optional(),
    speech_style: z.string().optional(),
    observed_state: z.string().optional(),
    hidden_state: z.string().optional(),
    met: z.boolean().optional(),
  })
);

const loreAdditionSchema = z.union([
  z.string().min(1),
  z.object({
    category: z.string().optional().default('一般'),
    content: z.string().min(1),
    keywords: z.array(z.string()).optional().default([]),
  }),
]);

const observedStatusUpdateSchema = z.preprocess(
  (val) => {
    if (val === null || val === undefined) return {};
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed ? { summary: trimmed } : {};
    }
    if (typeof val !== 'object' || Array.isArray(val)) return {};
    const obj = val as Record<string, unknown>;
    return {
      current_location: nullToUndefined(
        obj.current_location ?? obj.currentLocation ?? obj.location
      ),
      summary: nullToUndefined(
        obj.summary ?? obj.status_summary ?? obj.statusSummary ?? obj.description ?? obj.situation
      ),
      active_npcs: toStringArray(obj.active_npcs ?? obj.activeNpcs ?? obj.npcs),
    };
  },
  z.object({
    current_location: z.string().optional(),
    summary: z.string().optional(),
    active_npcs: z.array(z.string()).optional(),
  })
);

function unwrapPossibleContainer(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  const obj = val as Record<string, unknown>;
  const knownKeys = [
    'observed_status_update',
    'observedStatusUpdate',
    'observed_status',
    'writer_brief',
    'writerBrief',
    'time_advance',
    'character_updates',
  ];
  if (knownKeys.some((k) => k in obj)) return obj;

  for (const wrapperKey of ['result', 'data', 'response', 'output', 'gm_output']) {
    const inner = obj[wrapperKey];
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      return inner as Record<string, unknown>;
    }
  }
  return obj;
}

function normalizeStep1Root(val: unknown): unknown {
  const obj = unwrapPossibleContainer(val);
  if (!obj) return val;

  const rawTime = obj.time_advance ?? obj.timeAdvance;
  const timeAdvance =
    typeof rawTime === 'string'
      ? { new_world_time: rawTime, elapsed_reason: '' }
      : rawTime && typeof rawTime === 'object' && !Array.isArray(rawTime)
        ? {
            new_world_time:
              nullToUndefined(
                (rawTime as Record<string, unknown>).new_world_time ??
                  (rawTime as Record<string, unknown>).newWorldTime ??
                  (rawTime as Record<string, unknown>).world_time
              ) ?? '',
            elapsed_reason:
              nullToUndefined(
                (rawTime as Record<string, unknown>).elapsed_reason ??
                  (rawTime as Record<string, unknown>).elapsedReason
              ) ?? '',
          }
        : typeof obj.new_world_time === 'string' || typeof obj.world_time === 'string'
          ? {
              new_world_time: (obj.new_world_time ?? obj.world_time) as string,
              elapsed_reason: '',
            }
          : undefined;

  const rawCharUpdates = obj.character_updates ?? obj.characterUpdates ?? obj.characters;
  const filteredCharUpdates = Array.isArray(rawCharUpdates)
    ? rawCharUpdates.filter(
        (c) => c && typeof c === 'object' && String((c as Record<string, unknown>).name ?? '').trim().length > 0
      )
    : undefined;

  const rawEvents = obj.true_event_log_additions ?? obj.trueEventLogAdditions ?? obj.events;
  const normalizedEvents = Array.isArray(rawEvents)
    ? rawEvents.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).filter(Boolean)
    : undefined;

  const rawBrief = obj.writer_brief ?? obj.writerBrief;
  const normalizedBrief =
    rawBrief && typeof rawBrief === 'object' && !Array.isArray(rawBrief)
      ? {
          scene_goal:
            nullToUndefined(
              (rawBrief as Record<string, unknown>).scene_goal ??
                (rawBrief as Record<string, unknown>).sceneGoal
            ) ?? '現在の状況に沿って自然に物語を進める',
          allowed_facts:
            toStringArray(
              (rawBrief as Record<string, unknown>).allowed_facts ??
                (rawBrief as Record<string, unknown>).allowedFacts
            ) ?? [],
          forbidden_leaks:
            toStringArray(
              (rawBrief as Record<string, unknown>).forbidden_leaks ??
                (rawBrief as Record<string, unknown>).forbiddenLeaks
            ) ?? [],
          tone_and_pacing:
            nullToUndefined(
              (rawBrief as Record<string, unknown>).tone_and_pacing ??
                (rawBrief as Record<string, unknown>).toneAndPacing
            ) ?? '現実的で没入感のある描写',
          active_characters:
            toStringArray(
              (rawBrief as Record<string, unknown>).active_characters ??
                (rawBrief as Record<string, unknown>).activeCharacters
            ) ?? [],
          npc_initiatives:
            toStringArray(
              (rawBrief as Record<string, unknown>).npc_initiatives ??
                (rawBrief as Record<string, unknown>).npcInitiatives
            ) ?? [],
        }
      : undefined;

  return {
    ...obj,
    thinking_summary: nullToUndefined(obj.thinking_summary ?? obj.thinkingSummary) ?? '',
    ...(timeAdvance !== undefined ? { time_advance: timeAdvance } : {}),
    observed_status_update:
      obj.observed_status_update ??
      obj.observedStatusUpdate ??
      obj.observed_status ??
      obj.observedStatus ??
      obj.status_update ??
      obj.statusUpdate,
    ...(filteredCharUpdates !== undefined ? { character_updates: filteredCharUpdates } : {}),
    ...(normalizedEvents !== undefined ? { true_event_log_additions: normalizedEvents } : {}),
    ...(Array.isArray(obj.world_lore_additions)
      ? { world_lore_additions: obj.world_lore_additions }
      : {}),
    ...(Array.isArray(obj.causality_updates)
      ? { causality_updates: obj.causality_updates }
      : {}),
    ...(normalizedBrief !== undefined ? { writer_brief: normalizedBrief } : {}),
  };
}

export const step1OutputSchema = z.preprocess(
  normalizeStep1Root,
  z.object({
    thinking_summary: z.string().optional().default(''),
    time_advance: z
      .object({
        new_world_time: z.string().optional().default(''),
        elapsed_reason: z.string().optional().default(''),
      })
      .optional()
      .default({ new_world_time: '', elapsed_reason: '' }),
    world_lore_additions: z.array(loreAdditionSchema).optional().default([]),
    true_event_log_additions: z.array(z.string()).optional().default([]),
    causality_updates: z.array(causalityUpdateSchema).optional().default([]),
    character_updates: z.array(characterUpdateSchema).optional().default([]),
    observed_status_update: observedStatusUpdateSchema.optional().default({}),
    writer_brief: z
      .object({
        scene_goal: z.string().optional().default('現在の状況に沿って自然に物語を進める'),
        allowed_facts: z.array(z.string()).optional().default([]),
        forbidden_leaks: z.array(z.string()).optional().default([]),
        tone_and_pacing: z.string().optional().default('現実的で没入感のある描写'),
        active_characters: z.array(z.string()).optional().default([]),
        npc_initiatives: z.array(z.string()).optional().default([]),
      })
      .optional()
      .default({
        scene_goal: '現在の状況に沿って自然に物語を進める',
        allowed_facts: [],
        forbidden_leaks: [],
        tone_and_pacing: '現実的で没入感のある描写',
        active_characters: [],
        npc_initiatives: [],
      }),
  })
);

export type Step1Output = z.infer<typeof step1OutputSchema>;

export const metaCorrectionOutputSchema = z.preprocess(
  normalizeStep1Root,
  z.object({
    system_reply: z.string().min(1).catch('ご指示に基づき設定・台帳を確認し更新しました。'),
    thinking_summary: z.string().optional().default(''),
    world_lore_additions: z.array(loreAdditionSchema).optional().default([]),
    true_event_log_additions: z.array(z.string()).optional().default([]),
    causality_updates: z.array(causalityUpdateSchema).optional().default([]),
    character_updates: z.array(characterUpdateSchema).optional().default([]),
    observed_status_update: observedStatusUpdateSchema.optional(),
  })
);

export type MetaCorrectionOutput = z.infer<typeof metaCorrectionOutputSchema>;

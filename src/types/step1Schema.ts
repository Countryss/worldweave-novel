import { z } from 'zod';

const skillSchema = z.object({
  name: z.string().min(1),
  level: z.coerce.number().min(1).max(100).catch(50),
});

const causalityUpdateSchema = z.object({
  id: z.string().min(1),
  action: z.enum(['upsert', 'resolve', 'expire', 'delete']).catch('upsert'),
  cause: z.string().optional().default(''),
  current_state: z.string().optional().default(''),
  potential_outcome: z.string().optional().default(''),
  trigger_condition: z.string().optional().default(''),
  status: z.enum(['active', 'triggered', 'resolved', 'expired']).optional(),
});

const characterUpdateSchema = z.object({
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
});

const loreAdditionSchema = z.union([
  z.string().min(1),
  z.object({
    category: z.string().optional().default('一般'),
    content: z.string().min(1),
    keywords: z.array(z.string()).optional().default([]),
  }),
]);

const observedStatusUpdateSchema = z
  .preprocess((val) => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
    const obj = val as Record<string, unknown>;
    return {
      current_location: obj.current_location ?? obj.currentLocation ?? obj.location,
      summary: obj.summary ?? obj.status_summary ?? obj.description,
      active_npcs: obj.active_npcs ?? obj.activeNpcs ?? obj.npcs,
    };
  },
  z.object({
    current_location: z.string().optional(),
    summary: z.string().optional(),
    active_npcs: z.array(z.string()).optional(),
  }));

function normalizeStep1Root(val: unknown): unknown {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
  const obj = val as Record<string, unknown>;
  const rawTime = obj.time_advance ?? obj.timeAdvance;
  const timeAdvance =
    typeof rawTime === 'string'
      ? { new_world_time: rawTime, elapsed_reason: '' }
      : rawTime ??
        (typeof obj.new_world_time === 'string' || typeof obj.world_time === 'string'
          ? {
              new_world_time: (obj.new_world_time ?? obj.world_time) as string,
              elapsed_reason: '',
            }
          : undefined);

  return {
    ...obj,
    ...(timeAdvance !== undefined ? { time_advance: timeAdvance } : {}),
    observed_status_update:
      obj.observed_status_update ??
      obj.observedStatusUpdate ??
      obj.observed_status ??
      obj.observedStatus ??
      obj.status_update,
    character_updates:
      obj.character_updates ?? obj.characterUpdates ?? obj.characters,
    writer_brief: obj.writer_brief ?? obj.writerBrief,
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

export const metaCorrectionOutputSchema = z.object({
  system_reply: z.string().min(1).catch('ご指示に基づき設定・台帳を確認し更新しました。'),
  thinking_summary: z.string().optional().default(''),
  world_lore_additions: z.array(loreAdditionSchema).optional().default([]),
  true_event_log_additions: z.array(z.string()).optional().default([]),
  causality_updates: z.array(causalityUpdateSchema).optional().default([]),
  character_updates: z.array(characterUpdateSchema).optional().default([]),
  observed_status_update: observedStatusUpdateSchema.optional(),
});

export type MetaCorrectionOutput = z.infer<typeof metaCorrectionOutputSchema>;

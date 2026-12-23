import { z } from 'zod';

function normalizeGender(val: unknown): 'male' | 'female' | 'other' | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (val === 'male' || val === 'female' || val === 'other') return val;
  const s = String(val).trim().toLowerCase();
  if (s === '男' || s === '男性' || s === 'man' || s === 'm') return 'male';
  if (s === '女' || s === '女性' || s === 'woman' || s === 'f') return 'female';
  return 'other';
}

function toOptionalNonEmptyString(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  if (Array.isArray(val)) {
    const joined = val.map((v) => String(v ?? '').trim()).filter(Boolean).join('、');
    return joined || undefined;
  }
  if (typeof val === 'object') return undefined;
  const s = String(val).trim();
  return s ? s : undefined;
}

function parseAffinity(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(-100, Math.min(100, Math.round(val)));
  }
  const match = String(val).match(/[+-]?\d+/);
  if (!match) return undefined;
  const num = Number(match[0]);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(-100, Math.min(100, Math.round(num)));
}

function normalizeSkillsList(val: unknown): Array<{ name: string; level: number }> | undefined {
  if (val === undefined || val === null) return undefined;
  const items: unknown[] =
    typeof val === 'string'
      ? val.split(/[,、\n]/).map((s) => s.trim()).filter(Boolean)
      : Array.isArray(val)
        ? val
        : [];
  const normalized: Array<{ name: string; level: number }> = [];
  for (const item of items) {
    if (typeof item === 'string') {
      const m = item.match(/^(.+?)(?:[:：]|\s*Lv\.?\s*)(\d+)$/i);
      const name = (m ? m[1] : item).trim();
      const lv = m ? Number(m[2]) : 50;
      if (name) {
        normalized.push({ name, level: Math.max(1, Math.min(100, Number.isFinite(lv) ? lv : 50)) });
      }
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const o = item as Record<string, unknown>;
      const name = toOptionalNonEmptyString(o.name ?? o.skill);
      if (!name) continue;
      const rawLv = Number(o.level ?? o.lv ?? 50);
      const level = Number.isFinite(rawLv) ? Math.max(1, Math.min(100, Math.round(rawLv))) : 50;
      normalized.push({ name, level });
    }
  }
  return normalized.length > 0 ? normalized : undefined;
}

function toStringArray(val: unknown): string[] | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || /^(なし|無し|none|null)$/i.test(trimmed)) return [];
    return trimmed
      .split(/[、,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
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
    .filter((s) => Boolean(s) && !/^(なし|無し|none|null)$/i.test(s));
}

const skillSchema = z.object({
  name: z.string().min(1),
  level: z.coerce.number().min(1).max(100).catch(50),
});

const causalityUpdateSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
    const obj = val as Record<string, unknown>;
    const rawAction = String(obj.action ?? 'upsert').trim().toLowerCase();
    const action =
      rawAction === 'resolve' || rawAction === 'expire' || rawAction === 'delete'
        ? rawAction
        : 'upsert';
    const id = toOptionalNonEmptyString(obj.id) ?? `c_${Date.now().toString(36)}`;
    return {
      id,
      action,
      cause: toOptionalNonEmptyString(obj.cause) ?? '',
      current_state: toOptionalNonEmptyString(obj.current_state ?? obj.currentState) ?? '',
      potential_outcome:
        toOptionalNonEmptyString(obj.potential_outcome ?? obj.potentialOutcome) ?? '',
      trigger_condition:
        toOptionalNonEmptyString(obj.trigger_condition ?? obj.triggerCondition) ?? '',
      status: toOptionalNonEmptyString(obj.status),
    };
  },
  z.object({
    id: z.string().min(1),
    action: z.enum(['upsert', 'resolve', 'expire', 'delete']).catch('upsert'),
    cause: z.string().optional().default(''),
    current_state: z.string().optional().default(''),
    potential_outcome: z.string().optional().default(''),
    trigger_condition: z.string().optional().default(''),
    status: z.enum(['active', 'triggered', 'resolved', 'expired']).optional().catch(undefined),
  })
);

function normalizeCharacterStatus(val: unknown): 'active' | 'deceased' | 'departed' | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const s = String(val).trim().toLowerCase();
  if (!s) return undefined;
  if (
    s === 'deceased' ||
    s === 'dead' ||
    s === 'killed' ||
    s === '死亡' ||
    s === '故人' ||
    s === '戦死' ||
    s === '絶命' ||
    s === '死去' ||
    s === '消滅'
  ) {
    return 'deceased';
  }
  if (
    s === 'departed' ||
    s === 'left' ||
    s === 'gone' ||
    s === 'missing' ||
    s === 'retired' ||
    s === '退場' ||
    s === '離脱' ||
    s === '行方不明' ||
    s === '別離'
  ) {
    return 'departed';
  }
  if (s === 'active' || s === 'alive' || s === '生存' || s === '活動中' || s === '健在') {
    return 'active';
  }
  return undefined;
}

function normalizePhysicalTraits(val: unknown): string[] | undefined {
  if (val === undefined || val === null) return undefined;
  const cleanItem = (s: string) =>
    s
      .replace(/^[\s・•\-*●▪︎▶︎>]+/, '')
      .trim();

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || /^(なし|無し|特記なし|不明|none|null)$/i.test(trimmed)) return undefined;
    const parts = trimmed
      .split(/\r?\n|[；;]|(?:\s*[・•]\s*)/)
      .map(cleanItem)
      .filter((s) => Boolean(s) && !/^(なし|無し|特記なし|none|null)$/i.test(s));
    return parts.length > 0 ? Array.from(new Set(parts)) : undefined;
  }

  if (Array.isArray(val)) {
    const parts = val
      .flatMap((item) => {
        if (typeof item === 'string') return item.split(/\r?\n/);
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const o = item as Record<string, unknown>;
          const label = toOptionalNonEmptyString(o.label ?? o.key ?? o.name);
          const value = toOptionalNonEmptyString(o.value ?? o.content ?? o.detail);
          if (label && value) return [`${label}: ${value}`];
          return [label ?? value ?? ''];
        }
        return [String(item ?? '')];
      })
      .map(cleanItem)
      .filter((s) => Boolean(s) && !/^(なし|無し|特記なし|none|null)$/i.test(s));
    return parts.length > 0 ? Array.from(new Set(parts)) : undefined;
  }

  return undefined;
}

const characterUpdateSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
    const obj = val as Record<string, unknown>;
    const mergeFrom = [
      ...(toStringArray(obj.merge_from ?? obj.mergeFrom) ?? []),
      ...(toStringArray(obj.previous_name ?? obj.previousName ?? obj.replaces ?? obj.old_name ?? obj.oldName) ?? []),
    ];
    const uniqueMergeFrom = Array.from(new Set(mergeFrom)).filter(Boolean);
    const rawAction = String(obj.action ?? '').trim().toLowerCase();
    const remove =
      obj.remove === true ||
      obj.delete === true ||
      rawAction === 'delete' ||
      rawAction === 'remove';
    const rawKnown = obj.observed_status_known ?? obj.observedStatusKnown;
    const observedStatusKnown =
      typeof rawKnown === 'boolean'
        ? rawKnown
        : typeof rawKnown === 'string'
          ? rawKnown.toLowerCase() === 'true'
          : undefined;
    // Notice: if obj.status is a lifecycle status ("deceased"|"departed"|"active"), map to lifecycle status rather than observed_state
    const parsedLifecycleStatus = normalizeCharacterStatus(
      obj.status ?? obj.lifecycle_status ?? obj.lifecycleStatus
    );
    const observedStateRaw =
      obj.observed_state ??
      obj.observedState ??
      obj.state ??
      (parsedLifecycleStatus ? undefined : obj.status);

    const physicalTraits = normalizePhysicalTraits(
      obj.physical_traits ??
        obj.physicalTraits ??
        obj.physical_notes ??
        obj.physicalNotes ??
        obj.body_traits ??
        obj.bodyTraits ??
        obj.appearance
    );

    return {
      name: String(obj.name ?? '').trim(),
      merge_from: uniqueMergeFrom.length > 0 ? uniqueMergeFrom : undefined,
      aliases: toStringArray(obj.aliases),
      status: parsedLifecycleStatus,
      status_note: toOptionalNonEmptyString(
        obj.status_note ?? obj.statusNote ?? obj.death_reason ?? obj.deathReason
      ),
      observed_status_known: observedStatusKnown,
      remove: remove || undefined,
      physical_traits: physicalTraits,
      gender: normalizeGender(obj.gender),
      skills: normalizeSkillsList(obj.skills),
      affinity: parseAffinity(obj.affinity),
      affinity_label: toOptionalNonEmptyString(obj.affinity_label ?? obj.affinityLabel),
      location: toOptionalNonEmptyString(obj.location),
      observed_location: toOptionalNonEmptyString(obj.observed_location ?? obj.observedLocation),
      values: toOptionalNonEmptyString(obj.values),
      goals: toOptionalNonEmptyString(obj.goals),
      speech_style: toOptionalNonEmptyString(obj.speech_style ?? obj.speechStyle),
      observed_state: toOptionalNonEmptyString(observedStateRaw),
      hidden_state: toOptionalNonEmptyString(obj.hidden_state ?? obj.hiddenState),
      met:
        typeof obj.met === 'boolean'
          ? obj.met
          : typeof obj.met === 'string'
            ? obj.met.toLowerCase() === 'true'
            : undefined,
    };
  },
  z.object({
    name: z.string().min(1),
    merge_from: z.array(z.string()).optional(),
    aliases: z.array(z.string()).optional(),
    status: z.enum(['active', 'deceased', 'departed']).optional(),
    status_note: z.string().optional(),
    observed_status_known: z.boolean().optional(),
    remove: z.boolean().optional(),
    physical_traits: z.array(z.string()).optional(),
    gender: z.enum(['male', 'female', 'other']).optional(),
    skills: z.array(skillSchema).optional(),
    affinity: z.number().min(-100).max(100).optional(),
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
      current_location: toOptionalNonEmptyString(
        obj.current_location ?? obj.currentLocation ?? obj.location
      ),
      summary: toOptionalNonEmptyString(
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
    'observedStatus',
    'writer_brief',
    'writerBrief',
    'time_advance',
    'timeAdvance',
    'world_time',
    'new_world_time',
    'current_location',
    'summary',
    'character_updates',
    'characterUpdates',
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

function normalizeLoreAdditions(val: unknown): Array<string | { category: string; content: string; keywords: string[] }> | undefined {
  if (!Array.isArray(val)) return undefined;
  const out: Array<string | { category: string; content: string; keywords: string[] }> = [];
  for (const item of val) {
    if (typeof item === 'string') {
      const s = item.trim();
      if (s) out.push(s);
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const o = item as Record<string, unknown>;
      const content = toOptionalNonEmptyString(o.content ?? o.text ?? o.description ?? o.rule);
      if (!content) continue;
      out.push({
        category: toOptionalNonEmptyString(o.category) ?? '世界設定',
        content,
        keywords: toStringArray(o.keywords) ?? [],
      });
    }
  }
  return out;
}

function normalizeStep1Root(val: unknown): unknown {
  const obj = unwrapPossibleContainer(val);
  if (!obj) return val;

  const rawTime = obj.time_advance ?? obj.timeAdvance;
  const topTime = toOptionalNonEmptyString(
    obj.new_world_time ?? obj.newWorldTime ?? obj.world_time ?? obj.worldTime ?? obj.time
  );
  const timeAdvance =
    typeof rawTime === 'string'
      ? { new_world_time: rawTime.trim(), elapsed_reason: '' }
      : rawTime && typeof rawTime === 'object' && !Array.isArray(rawTime)
        ? {
            new_world_time:
              toOptionalNonEmptyString(
                (rawTime as Record<string, unknown>).new_world_time ??
                  (rawTime as Record<string, unknown>).newWorldTime ??
                  (rawTime as Record<string, unknown>).world_time ??
                  (rawTime as Record<string, unknown>).time
              ) ??
              topTime ??
              '',
            elapsed_reason:
              toOptionalNonEmptyString(
                (rawTime as Record<string, unknown>).elapsed_reason ??
                  (rawTime as Record<string, unknown>).elapsedReason
              ) ?? '',
          }
        : topTime
          ? { new_world_time: topTime, elapsed_reason: '' }
          : undefined;

  // Support both nested observed_status_update AND flat top-level location/summary/active_npcs
  const rawOsu =
    obj.observed_status_update ??
    obj.observedStatusUpdate ??
    obj.observed_status ??
    obj.observedStatus ??
    obj.status_update ??
    obj.statusUpdate;
  let mergedOsu: unknown = rawOsu;
  const topLoc = toOptionalNonEmptyString(
    obj.current_location ?? obj.currentLocation ?? obj.location
  );
  const topSummary = toOptionalNonEmptyString(
    obj.summary ?? obj.status_summary ?? obj.statusSummary ?? obj.situation
  );
  const topActiveNpcs = toStringArray(obj.active_npcs ?? obj.activeNpcs ?? obj.npcs);

  if (rawOsu === undefined || rawOsu === null) {
    if (topLoc !== undefined || topSummary !== undefined || topActiveNpcs !== undefined) {
      mergedOsu = {
        ...(topLoc !== undefined ? { current_location: topLoc } : {}),
        ...(topSummary !== undefined ? { summary: topSummary } : {}),
        ...(topActiveNpcs !== undefined ? { active_npcs: topActiveNpcs } : {}),
      };
    }
  } else if (typeof rawOsu === 'object' && !Array.isArray(rawOsu)) {
    const osuObj = rawOsu as Record<string, unknown>;
    mergedOsu = {
      ...osuObj,
      ...(osuObj.current_location === undefined &&
      osuObj.currentLocation === undefined &&
      osuObj.location === undefined &&
      topLoc !== undefined
        ? { current_location: topLoc }
        : {}),
      ...(osuObj.summary === undefined &&
      osuObj.status_summary === undefined &&
      osuObj.statusSummary === undefined &&
      osuObj.description === undefined &&
      osuObj.situation === undefined &&
      topSummary !== undefined
        ? { summary: topSummary }
        : {}),
      ...(osuObj.active_npcs === undefined &&
      osuObj.activeNpcs === undefined &&
      osuObj.npcs === undefined &&
      topActiveNpcs !== undefined
        ? { active_npcs: topActiveNpcs }
        : {}),
    };
  }

  const rawCharUpdates = obj.character_updates ?? obj.characterUpdates ?? obj.characters;
  const normalizedCharList: Record<string, unknown>[] = Array.isArray(rawCharUpdates)
    ? rawCharUpdates.filter(
        (c): c is Record<string, unknown> =>
          Boolean(c) &&
          typeof c === 'object' &&
          !Array.isArray(c) &&
          String((c as Record<string, unknown>).name ?? '').trim().length > 0
      )
    : [];

  // Optional top-level character_merges: [{ from: "旧名", to: "本名" }]
  const rawMerges = obj.character_merges ?? obj.characterMerges;
  if (Array.isArray(rawMerges)) {
    for (const m of rawMerges) {
      if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
      const mo = m as Record<string, unknown>;
      const toName = toOptionalNonEmptyString(mo.to ?? mo.target ?? mo.into ?? mo.name);
      const fromNames = toStringArray(mo.from ?? mo.source ?? mo.merge_from ?? mo.previous_name);
      if (toName && fromNames && fromNames.length > 0) {
        normalizedCharList.push({ name: toName, merge_from: fromNames });
      }
    }
  }

  // Optional top-level removed_characters / deleted_characters: ["不要キャラ名"]
  const rawRemovedChars = toStringArray(
    obj.removed_characters ?? obj.removedCharacters ?? obj.deleted_characters ?? obj.deletedCharacters
  );
  if (rawRemovedChars && rawRemovedChars.length > 0) {
    for (const rmName of rawRemovedChars) {
      normalizedCharList.push({ name: rmName, remove: true });
    }
  }

  const filteredCharUpdates =
    normalizedCharList.length > 0 || Array.isArray(rawCharUpdates) ? normalizedCharList : undefined;

  const rawEvents = obj.true_event_log_additions ?? obj.trueEventLogAdditions ?? obj.events;
  const normalizedEvents = Array.isArray(rawEvents)
    ? rawEvents
        .map((e) => (typeof e === 'string' ? e.trim() : JSON.stringify(e)))
        .filter(Boolean)
    : undefined;

  const normalizedLore = normalizeLoreAdditions(
    obj.world_lore_additions ?? obj.worldLoreAdditions
  );

  const rawCausality = obj.causality_updates ?? obj.causalityUpdates;
  const filteredCausality = Array.isArray(rawCausality)
    ? rawCausality.filter((c) => c && typeof c === 'object' && !Array.isArray(c))
    : undefined;

  const rawBrief = obj.writer_brief ?? obj.writerBrief;
  const normalizedBrief =
    rawBrief && typeof rawBrief === 'object' && !Array.isArray(rawBrief)
      ? {
          scene_goal:
            toOptionalNonEmptyString(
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
            toOptionalNonEmptyString(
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
    thinking_summary: toOptionalNonEmptyString(obj.thinking_summary ?? obj.thinkingSummary) ?? '',
    ...(timeAdvance !== undefined ? { time_advance: timeAdvance } : {}),
    observed_status_update: mergedOsu,
    ...(filteredCharUpdates !== undefined ? { character_updates: filteredCharUpdates } : {}),
    ...(normalizedEvents !== undefined ? { true_event_log_additions: normalizedEvents } : {}),
    ...(normalizedLore !== undefined ? { world_lore_additions: normalizedLore } : {}),
    ...(filteredCausality !== undefined ? { causality_updates: filteredCausality } : {}),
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

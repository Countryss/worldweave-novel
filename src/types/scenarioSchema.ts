import { z } from 'zod';

function normalizeGender(val: unknown): 'male' | 'female' | 'other' {
  if (val === 'male' || val === 'female' || val === 'other') return val;
  const s = String(val ?? '').trim().toLowerCase();
  if (s === '男' || s === '男性' || s === 'man' || s === 'm') return 'male';
  if (s === '女' || s === '女性' || s === 'woman' || s === 'f') return 'female';
  return 'other';
}

function normalizeTraitsList(raw: unknown): string[] {
  const clean = (s: string) => s.replace(/^[\s・•\-*●]+/, '').trim();
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n|[；;]|(?:\s*[・•]\s*)/)
      .map(clean)
      .filter(Boolean);
  }
  if (Array.isArray(raw)) {
    return raw
      .map((item) => clean(String(item ?? '')))
      .filter(Boolean);
  }
  return [];
}

function normalizeNpc(raw: unknown): unknown {
  // Accept array ([{...}]) by taking the first element; empty array becomes undefined
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return undefined;
  }
  const obj = candidate as Record<string, unknown>;
  const name = String(obj.name ?? '').trim();
  if (!name) return undefined;
  const firstSkill =
    Array.isArray(obj.skills) && obj.skills[0] && typeof obj.skills[0] === 'object'
      ? (obj.skills[0] as Record<string, unknown>)
      : undefined;

  return {
    name,
    gender: normalizeGender(obj.gender),
    physicalTraits: normalizeTraitsList(
      obj.physicalTraits ?? obj.physical_traits ?? obj.appearance
    ),
    skillName: obj.skillName ?? obj.skill_name ?? firstSkill?.name ?? '一般技能',
    skillLevel: obj.skillLevel ?? obj.skill_level ?? firstSkill?.level ?? 60,
    affinity: obj.affinity ?? 0,
    affinityLabel: obj.affinityLabel ?? obj.affinity_label ?? '初対面',
    values: obj.values ?? '独自の価値観',
    goals: obj.goals ?? '独自の目的',
    speechStyle: obj.speechStyle ?? obj.speech_style ?? '自然な口調',
    observedState: obj.observedState ?? obj.observed_state ?? 'そこにいる',
    hiddenState: obj.hiddenState ?? obj.hidden_state ?? '秘密を抱えている',
  };
}

function normalizeScenarioRoot(val: unknown): unknown {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
  const obj = val as Record<string, unknown>;
  const rawLore = obj.lore ?? obj.world_lore ?? obj.worldLore;
  const lore = Array.isArray(rawLore)
    ? rawLore.map((item) =>
        typeof item === 'string'
          ? item
          : item && typeof item === 'object' && 'content' in item
            ? String((item as Record<string, unknown>).content ?? '')
            : String(item ?? '')
      ).filter((s) => s.trim().length > 0)
    : [];

  return {
    title: obj.title,
    synopsis: obj.synopsis ?? '',
    worldTime: obj.worldTime ?? obj.world_time ?? '04/12 18:00',
    location: obj.location ?? obj.current_location ?? '街角',
    openingSummary:
      obj.openingSummary ?? obj.opening_summary ?? '物語が始まった。',
    lore,
    npc: normalizeNpc(obj.npc ?? obj.npcs),
  };
}

export const aiGeneratedScenarioSchema = z.preprocess(
  normalizeScenarioRoot,
  z.object({
    title: z.string().min(1),
    synopsis: z.string().default(''),
    worldTime: z.string().default('04/12 18:00'),
    location: z.string().default('街角'),
    openingSummary: z.string().default('物語が始まった。'),
    lore: z.array(z.string()).default([]),
    npc: z
      .object({
        name: z.string().min(1),
        gender: z.enum(['male', 'female', 'other']).default('female'),
        physicalTraits: z.array(z.string()).default([]),
        skillName: z.string().default('一般技能'),
        skillLevel: z.coerce.number().min(1).max(100).catch(60),
        affinity: z.coerce.number().min(-100).max(100).catch(0),
        affinityLabel: z.string().default('初対面'),
        values: z.string().default('独自の価値観'),
        goals: z.string().default('独自の目的'),
        speechStyle: z.string().default('自然な口調'),
        observedState: z.string().default('そこにいる'),
        hiddenState: z.string().default('秘密を抱えている'),
      })
      .optional(),
  })
);

export type AiGeneratedScenario = z.infer<typeof aiGeneratedScenarioSchema>;

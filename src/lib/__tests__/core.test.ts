import { describe, expect, it } from 'vitest';
import { parseUserInput } from '../parser/inputParser';
import { parseAndValidateJson } from '../api/jsonRepair';
import { step1OutputSchema } from '../../types/step1Schema';
import {
  applyStep1Update,
  enforceAffinityLabelRule,
  reconstructStateAtMessageIndex,
} from '../engine/ledgerMerger';
import { retrieveRelevantContext } from '../engine/contextRetriever';
import type { Story, WorldState } from '../../types/story';

function createBaseWorldState(): WorldState {
  return {
    worldTime: '04/12 15:00',
    worldLore: [
      {
        id: 'lore_1',
        category: '経済',
        content: '港町の通貨は銀貨が主流。',
        keywords: ['港町', '銀貨'],
        createdTurn: 0,
      },
      {
        id: 'lore_2',
        category: '魔法',
        content: '王都の北塔には禁書庫がある。',
        keywords: ['禁書庫', '北塔'],
        createdTurn: 0,
      },
    ],
    trueEventLog: [],
    archivedEventSummaries: [],
    causalityLedger: [
      {
        id: 'c_1',
        cause: '港の密輸計画',
        currentState: '今夜実行予定',
        potentialOutcome: '衛兵と衝突',
        triggerCondition: '22:00以降',
        status: 'active',
        updatedTurn: 0,
      },
      {
        id: 'c_2',
        cause: '過去の喧嘩',
        currentState: '和解済み',
        potentialOutcome: 'なし',
        triggerCondition: 'なし',
        status: 'resolved',
        updatedTurn: 0,
      },
    ],
    observedStatus: {
      currentLocation: '黒猫亭',
      summary: '酒場で休憩中',
      activeNpcs: ['山田'],
    },
    characters: [
      {
        id: 'ch_yamada',
        name: '山田',
        gender: 'male',
        skills: [{ name: '大工', level: 70 }],
        affinity: -10,
        affinityLabel: '優秀な大工に少し訝しがられている',
        location: '黒猫亭',
        observedLocation: '黒猫亭',
        values: '義理堅い',
        goals: '報酬回収',
        speechStyle: 'ぶっきらぼう',
        observedState: '酒を飲んでいる',
        hiddenState: '警戒している',
        met: true,
        lastSeenTurn: 0,
      },
    ],
  };
}

describe('inputParser', () => {
  it('parses mixed dialogue, action, and meta while respecting 「」 nesting', () => {
    const res = parseUserInput(
      '#少し厳しめに# 「*おい*、どうした#1?」 *机を叩く* 周囲を見回す'
    );
    expect(res.isMetaOnly).toBe(false);
    expect(res.hasMetaDirectives).toBe(true);
    expect(res.metaDirectives).toEqual(['少し厳しめに']);
    expect(res.dialogues).toEqual(['*おい*、どうした#1?']);
    expect(res.actions).toEqual(['机を叩く', '周囲を見回す']);
  });

  it('detects meta-only input', () => {
    const res = parseUserInput('#山田の技能レベルを修正して#');
    expect(res.isMetaOnly).toBe(true);
    expect(res.metaDirectives).toEqual(['山田の技能レベルを修正して']);
  });

  it('detects empty input as continue writing', () => {
    const res = parseUserInput('   ');
    expect(res.isContinue).toBe(true);
    expect(res.isMetaOnly).toBe(false);
  });
});

describe('jsonRepair', () => {
  it('extracts thought blocks and repairs malformed JSON inside markdown fences', () => {
    const raw = `<thought>因果を確認する</thought>
\`\`\`json
{
  "thinking_summary": "整合性OK",
  "time_advance": { "new_world_time": "04/12 15:30", "elapsed_reason": "会話" },
  "world_lore_additions": [],
  "true_event_log_additions": ["04/12 15:25 [裏] 佐藤が港に着いた",],
  "writer_brief": {
    "scene_goal": "山田と会話する",
    "allowed_facts": ["山田は酒を飲んでいる"],
    "forbidden_leaks": ["佐藤が港に着いた"],
  }
}
\`\`\``;

    const parsed = parseAndValidateJson(raw, step1OutputSchema);
    expect(parsed.extractedThought).toBe('因果を確認する');
    expect(parsed.repaired).toBe(true);
    expect(parsed.data.time_advance.new_world_time).toBe('04/12 15:30');
    expect(parsed.data.writer_brief.forbidden_leaks).toEqual(['佐藤が港に着いた']);
  });
});

describe('ledgerMerger & affinity rule & rewind', () => {
  it('enforces same-sex friendship rule while allowing opposite-sex romance', () => {
    const sameSexLabel = enforceAffinityLabelRule('male', 'male', 95, '深い恋愛関係にある');
    expect(sameSexLabel).not.toContain('恋愛');
    expect(sameSexLabel).toContain('親友');

    const oppositeSexLabel = enforceAffinityLabelRule('male', 'female', 90, '深い恋愛関係にある');
    expect(oppositeSexLabel).toContain('恋愛');
  });

  it('reconstructs exact prior WorldState via checkpoint + deltas on rewind', () => {
    const init = createBaseWorldState();
    const step1Out = step1OutputSchema.parse({
      time_advance: { new_world_time: '04/12 16:00', elapsed_reason: '1時間経過' },
      true_event_log_additions: ['04/12 15:40 [表] 山田と握手した'],
      character_updates: [
        { name: '山田', affinity: 35, affinity_label: '少し打ち解けた大工' },
      ],
      observed_status_update: { current_location: '港の広場', summary: '広場へ移動した' },
    });

    const { nextState, delta } = applyStep1Update(init, step1Out, 'male', 1);

    const story: Story = {
      id: 'st_1',
      title: 'テスト',
      genre: 'fantasy',
      synopsis: '',
      protagonist: { name: '太郎', gender: 'male', description: '', skills: [], notes: '' },
      initialState: init,
      currentState: nextState,
      messages: [
        {
          id: 'm1',
          turnNumber: 1,
          role: 'assistant',
          content: 'テスト本文',
          createdAt: 1,
          stateDelta: delta,
        },
      ],
      totalUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
      createdAt: 1,
      updatedAt: 1,
      revision: 2,
    };

    const atTurn0 = reconstructStateAtMessageIndex(story, -1);
    expect(atTurn0.worldTime).toBe('04/12 15:00');
    expect(atTurn0.characters[0].affinity).toBe(-10);

    const atTurn1 = reconstructStateAtMessageIndex(story, 0);
    expect(atTurn1.worldTime).toBe('04/12 16:00');
    expect(atTurn1.characters[0].affinity).toBe(35);
    expect(atTurn1.observedStatus.currentLocation).toBe('港の広場');
  });
});

describe('contextRetriever (Layer 0)', () => {
  it('excludes resolved causalities and prioritizes relevant lore/characters', () => {
    const state = createBaseWorldState();
    const story: Story = {
      id: 'st_2',
      title: 'テスト',
      genre: 'fantasy',
      synopsis: '',
      protagonist: { name: '太郎', gender: 'male', description: '', skills: [], notes: '' },
      initialState: state,
      currentState: state,
      messages: [],
      totalUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
      createdAt: 1,
      updatedAt: 1,
      revision: 1,
    };

    const ctx = retrieveRelevantContext(story, '「山田、港町の銀貨について教えてくれ」');
    expect(ctx.activeCausalities.map((c) => c.id)).toEqual(['c_1']);
    expect(ctx.relevantLore[0].id).toBe('lore_1');
    expect(ctx.relevantCharacters[0].name).toBe('山田');
  });
});

describe('openrouterQuota & billingGuard', () => {
  it('blocks right before free limit, allows temporary unlock, and auto-reactivates after UTC reset (09:00 JST)', async () => {
    const { evaluateBillingGuard } = await import('../api/openrouterQuota');
    const { DEFAULT_SETTINGS } = await import('../../types/openrouter');

    const day1 = new Date('2026-12-21T08:00:00Z');
    const day2AfterReset = new Date('2026-12-22T00:05:00Z'); // 09:05 JST next day

    const freeSettings = {
      ...DEFAULT_SETTINGS,
      step1: { ...DEFAULT_SETTINGS.step1, model: 'google/gemma-4-31b-it:free' },
      step2: { ...DEFAULT_SETTINGS.step2, model: 'google/gemma-4-31b-it:free' },
      billingGuard: {
        ...DEFAULT_SETTINGS.billingGuard,
        stopBeforePaidEnabled: true,
        paidOverrideUtcDate: null,
      },
    };

    const nearLimitQuota = {
      freeUsed: 48,
      freeLimit: 50,
      freeRemaining: 2,
      usageDailyUsd: 0,
      usageWeeklyUsd: 0,
      usageMonthlyUsd: 0,
      usageTotalUsd: 0,
      keyLimitUsd: null,
      keyLimitRemainingUsd: null,
      keyLimitReset: null,
      isFreeTier: true,
      fetchedAt: Date.now(),
    };

    // 1. At 96% (2 remaining), guard blocks chat right before paid tier
    const blockedEval = evaluateBillingGuard(freeSettings, nearLimitQuota, day1);
    expect(blockedEval.freePercent).toBe(96);
    expect(blockedEval.isChatBlocked).toBe(true);

    // 2. When user temporarily unlocks on day1, chat is allowed on day1
    const unlockedSettings = {
      ...freeSettings,
      billingGuard: {
        ...freeSettings.billingGuard,
        paidOverrideUtcDate: '2026-12-21',
      },
    };
    const unlockedEval = evaluateBillingGuard(unlockedSettings, nearLimitQuota, day1);
    expect(unlockedEval.isTemporarilyUnlocked).toBe(true);
    expect(unlockedEval.isChatBlocked).toBe(false);

    // 3. After UTC 00:00 (09:00 JST) reset on day2, temporary unlock auto-expires & guard re-activates
    const paidModelSettings = {
      ...unlockedSettings,
      step2: { ...unlockedSettings.step2, model: 'google/gemma-4-31b-it' },
    };
    const afterResetEval = evaluateBillingGuard(paidModelSettings, { ...nearLimitQuota, freeUsed: 0, freeRemaining: 50 }, day2AfterReset);
    expect(afterResetEval.isTemporarilyUnlocked).toBe(false);
    expect(afterResetEval.isChatBlocked).toBe(true);
  });
});

describe('globalStoryNotes precedence in prompts', () => {
  it('injects global settings into Step 1 & Step 2 prompts with explicit story-specific override priority', async () => {
    const { buildStep1Messages, buildStep2Messages } = await import('../engine/prompts');
    const state = createBaseWorldState();
    const story: Story = {
      id: 'st_global',
      title: 'テスト',
      genre: 'modern',
      synopsis: '',
      protagonist: {
        name: '太郎',
        gender: 'male',
        description: 'ユーザーは30歳。',
        skills: [],
        notes: '',
      },
      initialState: state,
      currentState: state,
      messages: [],
      totalUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
      createdAt: 1,
      updatedAt: 1,
      revision: 1,
    };

    const parsed = parseUserInput('「おはよう」');
    const ctx = retrieveRelevantContext(story, '「おはよう」');
    const step1 = buildStep1Messages(story, ctx, parsed, undefined, 'ユーザーは20歳。');
    expect(step1[1].content).toContain('ユーザーは20歳。');
    expect(step1[1].content).toContain('個別物語側の設定を最優先');
    expect(step1[1].content).toContain('ユーザーは30歳。');

    const step2 = buildStep2Messages(
      story,
      { scene_goal: '挨拶', allowed_facts: [], forbidden_leaks: [], tone_and_pacing: '自然' },
      parsed,
      [],
      undefined,
      undefined,
      'ユーザーは20歳。'
    );
    expect(step2[1].content).toContain('ユーザーは20歳。');
    expect(step2[1].content).toContain('個別物語側の設定を最優先');
  });
});

describe('gistSync mergeTemplatesBundles', () => {
  it('merges templates from PC and mobile, respects deletions, and keeps newest global notes', async () => {
    const { mergeTemplatesBundles } = await import('../storage/gistSync');

    const local = {
      globalStoryNotes: 'ユーザーは20歳（旧）',
      globalNotesUpdatedAt: 1000,
      worldTemplates: [
        {
          id: 'wt_pc',
          name: 'PC世界観',
          genre: 'fantasy' as const,
          synopsis: '',
          worldTime: '01/01 09:00',
          location: '王都',
          openingSummary: '',
          loreLines: ['ルールA'],
          updatedAt: 2000,
        },
        {
          id: 'wt_deleted',
          name: '消す予定',
          genre: 'modern' as const,
          synopsis: '',
          worldTime: '',
          location: '',
          openingSummary: '',
          loreLines: [],
          updatedAt: 1500,
        },
      ],
      userTemplates: [],
      deletedTemplateIds: [],
    };

    const remote = {
      version: 1 as const,
      globalStoryNotes: 'ユーザーは22歳（スマホで更新）',
      globalNotesUpdatedAt: 3000,
      worldTemplates: [
        {
          id: 'wt_mobile',
          name: 'スマホ世界観',
          genre: 'scifi' as const,
          synopsis: '',
          worldTime: '',
          location: '軌道港',
          openingSummary: '',
          loreLines: ['ルールB'],
          updatedAt: 2500,
        },
      ],
      userTemplates: [
        {
          id: 'ut_mobile',
          name: 'スマホ主人公',
          protagonistName: 'レン',
          gender: 'male' as const,
          description: '',
          skillsText: '',
          notes: '',
          updatedAt: 2500,
        },
      ],
      deletedTemplateIds: ['wt_deleted'],
      updatedAt: 3000,
    };

    const { merged, shouldPush, shouldApplyLocal } = mergeTemplatesBundles(local, remote);
    expect(merged.globalStoryNotes).toBe('ユーザーは22歳（スマホで更新）');
    expect(merged.worldTemplates.map((t) => t.id).sort()).toEqual(['wt_mobile', 'wt_pc']);
    expect(merged.userTemplates.map((t) => t.id)).toEqual(['ut_mobile']);
    expect(shouldPush).toBe(true);
    expect(shouldApplyLocal).toBe(true);
  });
});

describe('NPC autonomy & npc_initiatives', () => {
  it('parses npc_initiatives with backward-compatible default and injects them into Step 2 prompt', async () => {
    const { buildStep1Messages, buildStep2Messages } = await import('../engine/prompts');

    const parsedWithout = step1OutputSchema.parse({ writer_brief: { scene_goal: '会話' } });
    expect(parsedWithout.writer_brief.npc_initiatives).toEqual([]);

    const parsedWith = step1OutputSchema.parse({
      writer_brief: {
        scene_goal: '酒場での駆け引き',
        npc_initiatives: ['山田：返答を待たずに道具を片付け始める'],
      },
    });
    expect(parsedWith.writer_brief.npc_initiatives).toEqual([
      '山田：返答を待たずに道具を片付け始める',
    ]);

    const state = createBaseWorldState();
    const story: Story = {
      id: 'st_auto',
      title: 'テスト',
      genre: 'fantasy',
      synopsis: '',
      protagonist: { name: '太郎', gender: 'male', description: '', skills: [], notes: '' },
      initialState: state,
      currentState: state,
      messages: [],
      totalUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
      createdAt: 1,
      updatedAt: 1,
      revision: 1,
    };

    const parsed = parseUserInput('「少し聞きたいことがある」');
    const ctx = retrieveRelevantContext(story, parsed.raw);
    const step1 = buildStep1Messages(story, ctx, parsed);
    expect(step1[0].content).toContain('指示待ちNPC');
    expect(step1[1].content).toContain('npc_initiatives');

    const step2 = buildStep2Messages(story, parsedWith.writer_brief, parsed, []);
    expect(step2[1].content).toContain('山田：返答を待たずに道具を片付け始める');
    expect(step2[1].content).toContain('機械的な確認・お伺い質問で締めず');
  });
});

describe('default safety flags', () => {
  it('defaults allow_fallbacks and stopBeforePaidEnabled to false', async () => {
    const { BUILTIN_PRESETS, DEFAULT_SETTINGS } = await import('../../types/openrouter');

    expect(DEFAULT_SETTINGS.step1.provider.allow_fallbacks).toBe(false);
    expect(DEFAULT_SETTINGS.step2.provider.allow_fallbacks).toBe(false);
    for (const preset of BUILTIN_PRESETS) {
      expect(preset.provider.allow_fallbacks).toBe(false);
    }
    expect(DEFAULT_SETTINGS.billingGuard.stopBeforePaidEnabled).toBe(false);
  });
});

describe('step1OutputSchema alias normalization', () => {
  it('normalizes aliased keys so status updates are not silently dropped', () => {
    const parsed = step1OutputSchema.parse({
      world_time: '04/12 19:10',
      observed_status: {
        location: '港の桟橋',
        description: '山田と別れ、夜の桟橋に着いた。',
        activeNpcs: ['リリア'],
      },
      characters: [
        {
          name: 'リリア',
          gender: 'female',
          observed_state: '海を見つめている',
        },
      ],
    });

    expect(parsed.time_advance.new_world_time).toBe('04/12 19:10');
    expect(parsed.observed_status_update.current_location).toBe('港の桟橋');
    expect(parsed.observed_status_update.summary).toBe('山田と別れ、夜の桟橋に着いた。');
    expect(parsed.observed_status_update.active_npcs).toEqual(['リリア']);
    expect(parsed.character_updates[0].name).toBe('リリア');
  });
});

describe('aiGeneratedScenarioSchema', () => {
  it('accepts npc as an array, normalizes Japanese gender, skills array, and snake_case keys', async () => {
    const { aiGeneratedScenarioSchema } = await import('../../types/scenarioSchema');

    const parsed = aiGeneratedScenarioSchema.parse({
      title: '灰色の廃都',
      world_time: '秋・夕暮れ',
      opening_summary: '廃屋で雨宿り中、見知らぬ女と出会った。',
      world_lore: ['治安機関が崩壊している', { content: '水と薬が通貨代わり' }],
      npc: [
        {
          name: 'セツナ',
          gender: '女性',
          skills: [{ name: '隠密', level: 82 }],
          affinity: -15,
          affinity_label: '警戒心の強い放浪者',
          hidden_state: '追手から逃げている',
        },
        {
          name: '二人目',
          gender: '男性',
        },
      ],
    });

    expect(parsed.title).toBe('灰色の廃都');
    expect(parsed.worldTime).toBe('秋・夕暮れ');
    expect(parsed.openingSummary).toBe('廃屋で雨宿り中、見知らぬ女と出会った。');
    expect(parsed.lore).toEqual(['治安機関が崩壊している', '水と薬が通貨代わり']);
    expect(parsed.npc?.name).toBe('セツナ');
    expect(parsed.npc?.gender).toBe('female');
    expect(parsed.npc?.skillName).toBe('隠密');
    expect(parsed.npc?.skillLevel).toBe(82);
    expect(parsed.npc?.affinityLabel).toBe('警戒心の強い放浪者');
  });

  it('handles empty npc array gracefully without failing validation', async () => {
    const { aiGeneratedScenarioSchema } = await import('../../types/scenarioSchema');
    const parsed = aiGeneratedScenarioSchema.parse({
      title: '静寂の荒野',
      npc: [],
    });
    expect(parsed.npc).toBeUndefined();
  });
});

describe('status update resilience & fallback synthesis', () => {
  it('handles wrapped JSON, null fields, string observed_status_update, and Japanese gender in character_updates', () => {
    const parsed = step1OutputSchema.parse({
      result: {
        time_advance: { new_world_time: '04/12 18:20', elapsed_reason: null },
        observed_status_update: '雨宿りの廃屋でセツナと焚き火を囲んでいる。',
        character_updates: [
          {
            name: 'セツナ',
            gender: '女性',
            affinity: null,
            affinityLabel: '警戒しつつも話を聞いている',
            observedState: '焚き火に手をかざしている',
          },
        ],
      },
    });

    expect(parsed.time_advance.new_world_time).toBe('04/12 18:20');
    expect(parsed.observed_status_update.summary).toBe(
      '雨宿りの廃屋でセツナと焚き火を囲んでいる。'
    );
    expect(parsed.character_updates[0].gender).toBe('female');
    expect(parsed.character_updates[0].observed_state).toBe('焚き火に手をかざしている');
    expect(parsed.character_updates[0].affinity_label).toBe('警戒しつつも話を聞いている');
  });

  it('synthesizes Fog-of-War-safe status from public [表] events when Step 1 repeats old summary, without leaking [裏]', () => {
    const init = createBaseWorldState();
    const staleOutput = step1OutputSchema.parse({
      observed_status_update: {
        current_location: '黒猫亭',
        summary: '酒場で休憩中', // verbatim copy of old summary
        active_npcs: ['山田'],
      },
      true_event_log_additions: [
        '04/12 15:10 [表] 山田から港の倉庫修理の依頼話を聞いた',
        '04/12 15:12 [裏] 密輸組織のリーダーが刺客を放った',
      ],
    });

    const { nextState, delta } = applyStep1Update(init, staleOutput, 'male', 2);
    expect(nextState.observedStatus.summary).toContain('港の倉庫修理の依頼話を聞いた');
    expect(nextState.observedStatus.summary).not.toContain('密輸組織');
    expect(delta.observedStatus?.summary).toContain('港の倉庫修理の依頼話を聞いた');
  });

  it('extracts JSON after leaked Gemma thought blocks and parses flat resync keys, string skills, and annotated affinity', () => {
    const raw = `<|thought|>まず{仮の思考メモ}を確認して本文から抽出する<|end_thought|>
{
  "world_time": "04/12 19:30",
  "current_location": "港の倉庫",
  "summary": "雨の中、港の倉庫へ到着し、エリスと合流して扉の鍵を調べている。",
  "active_npcs": ["主人公", "エリス"],
  "character_updates": [
    {
      "name": "主人公",
      "observed_state": "鍵を調べている"
    },
    {
      "name": "エリス",
      "gender": "女性",
      "skills": "剣術:75, 隠密:60",
      "affinity": "+25（信頼）",
      "observed_state": "周囲を警戒しながら松明を掲げている",
      "observed_location": ""
    }
  ]
}`;

    const parsed = parseAndValidateJson(raw, step1OutputSchema);
    expect(parsed.data.time_advance.new_world_time).toBe('04/12 19:30');
    expect(parsed.data.observed_status_update.current_location).toBe('港の倉庫');
    expect(parsed.data.observed_status_update.summary).toContain('エリスと合流');
    const erisUpdate = parsed.data.character_updates.find((c) => c.name === 'エリス');
    expect(erisUpdate?.affinity).toBe(25);
    expect(erisUpdate?.skills).toEqual([
      { name: '剣術', level: 75 },
      { name: '隠密', level: 60 },
    ]);

    const base = createBaseWorldState();
    base.characters.push({
      id: 'char_eris',
      name: 'エリス・ヴァレン',
      gender: 'female',
      skills: [{ name: '剣術', level: 70 }],
      affinity: 10,
      affinityLabel: '同行者',
      location: '黒猫亭',
      observedLocation: '黒猫亭',
      values: '義理堅い',
      goals: '倉庫を調べる',
      speechStyle: '丁寧',
      observedState: '待機中',
      hiddenState: '',
      met: false,
      lastSeenTurn: 1,
    });

    const { nextState } = applyStep1Update(base, parsed.data, 'male', 3, {
      protagonistName: '主人公',
      markUpdatedCharsMet: true,
    });

    // Protagonist excluded from NPCs and activeNpcs
    expect(nextState.characters.some((c) => c.name === '主人公')).toBe(false);
    expect(nextState.observedStatus.activeNpcs).toEqual(['エリス']);

    // Partial name matched existing character without creating duplicate, and met became true
    const erisChars = nextState.characters.filter((c) => c.name.includes('エリス'));
    expect(erisChars).toHaveLength(1);
    expect(erisChars[0].id).toBe('char_eris');
    expect(erisChars[0].met).toBe(true);
    expect(erisChars[0].affinity).toBe(25);
    expect(erisChars[0].observedLocation).toBe('黒猫亭'); // empty string did not wipe existing location
    expect(erisChars[0].observedState).toBe('周囲を警戒しながら松明を掲げている');
  });
});

describe('character lifecycle: identity reveal, duplicate merge, rename & deceased handling', () => {
  it('renames temporary character in-place via merge_from and prevents future split when old alias is referenced', async () => {
    const base = createBaseWorldState();
    base.characters.push({
      id: 'char_knight',
      name: '名もなき騎士',
      gender: 'male',
      skills: [{ name: '剣術', level: 82 }],
      affinity: 15,
      affinityLabel: '正体不明の凄腕騎士',
      location: '廃都の橋',
      observedLocation: '廃都の橋',
      values: '誇り高い',
      goals: '主君の仇を追う',
      speechStyle: '古風',
      observedState: '兜で顔を隠している',
      hiddenState: '実は元王宮騎士団長',
      met: true,
      lastSeenTurn: 1,
    });
    base.observedStatus.activeNpcs = ['名もなき騎士'];

    // Turn 2: reveals true name "ガウェイン"
    const revealOutput = step1OutputSchema.parse({
      observed_status_update: {
        current_location: '廃都の橋',
        summary: '名もなき騎士が兜を脱ぎ、ガウェインと名乗った。',
        active_npcs: ['名もなき騎士', 'ガウェイン'],
      },
      character_updates: [
        {
          name: 'ガウェイン',
          merge_from: ['名もなき騎士'],
          observed_state: '兜を外して名乗り出た',
        },
      ],
    });

    const { nextState: s2 } = applyStep1Update(base, revealOutput, 'male', 2);
    expect(s2.characters.filter((c) => c.id === 'char_knight')).toHaveLength(1);
    const gawain = s2.characters.find((c) => c.id === 'char_knight')!;
    expect(gawain.name).toBe('ガウェイン');
    expect(gawain.aliases).toContain('名もなき騎士');
    expect(gawain.skills).toEqual([{ name: '剣術', level: 82 }]);
    expect(gawain.affinity).toBe(15);
    expect(s2.observedStatus.activeNpcs).toEqual(['ガウェイン']);

    // Turn 3: if Step 1 accidentally uses the old alias "名もなき騎士", it updates ガウェイン without splitting
    const aliasMention = step1OutputSchema.parse({
      character_updates: [
        {
          name: '名もなき騎士',
          observed_state: '剣を鞘に収めた',
        },
      ],
    });
    const { nextState: s3 } = applyStep1Update(s2, aliasMention, 'male', 3);
    expect(s3.characters.filter((c) => c.name === '名もなき騎士')).toHaveLength(0);
    const gawainAfter = s3.characters.find((c) => c.id === 'char_knight')!;
    expect(gawainAfter.name).toBe('ガウェイン');
    expect(gawainAfter.observedState).toBe('剣を鞘に収めた');
  });

  it('merges already-split duplicate characters into one and records removedCharacterIds for rewind', async () => {
    const { applyDeltaToState } = await import('../engine/ledgerMerger');
    const base = createBaseWorldState();
    base.characters.push(
      {
        id: 'char_old',
        name: '名もなき騎士',
        gender: 'male',
        skills: [{ name: '剣術', level: 82 }],
        affinity: 20,
        affinityLabel: '頼れる無名の騎士',
        location: '黒猫亭',
        observedLocation: '黒猫亭',
        values: '誇り高い',
        goals: '仇討ち',
        speechStyle: '古風',
        observedState: '無言で立つ',
        hiddenState: '王家の秘密を知る',
        met: true,
        lastSeenTurn: 1,
      },
      {
        id: 'char_new',
        name: 'ガウェイン',
        gender: 'male',
        skills: [{ name: '馬術', level: 70 }],
        affinity: 30,
        affinityLabel: '元騎士団長',
        location: '黒猫亭',
        observedLocation: '黒猫亭',
        values: '独自の価値観で行動する',
        goals: '不明',
        speechStyle: '自然な口調',
        observedState: '名乗った直後',
        hiddenState: '',
        met: true,
        lastSeenTurn: 2,
      }
    );
    base.observedStatus.activeNpcs = ['名もなき騎士', 'ガウェイン'];

    const mergeOutput = step1OutputSchema.parse({
      character_merges: [{ from: '名もなき騎士', to: 'ガウェイン' }],
    });

    const { nextState, delta } = applyStep1Update(base, mergeOutput, 'male', 3);
    expect(nextState.characters.some((c) => c.id === 'char_old')).toBe(false);
    expect(delta.removedCharacterIds).toEqual(['char_old']);

    const merged = nextState.characters.find((c) => c.id === 'char_new')!;
    expect(merged.aliases).toContain('名もなき騎士');
    expect(merged.skills.map((s) => s.name).sort()).toEqual(['剣術', '馬術']);
    expect(merged.values).toBe('誇り高い');
    expect(merged.hiddenState).toBe('王家の秘密を知る');
    expect(nextState.observedStatus.activeNpcs).toEqual(['ガウェイン']);

    // Verify rewind reconstruction via applyDeltaToState matches
    const reconstructed = applyDeltaToState(base, delta);
    expect(reconstructed.characters.some((c) => c.id === 'char_old')).toBe(false);
    expect(reconstructed.characters.find((c) => c.id === 'char_new')?.aliases).toContain(
      '名もなき騎士'
    );
  });

  it('handles deceased/departed status with Fog of War and supports manual UI state helpers', async () => {
    const {
      deleteCharacterInState,
      isCharacterObservedInactive,
      mergeCharactersInState,
      renameCharacterInState,
      setCharacterStatusInState,
    } = await import('../engine/ledgerMerger');

    const base = createBaseWorldState();
    base.observedStatus.activeNpcs = ['山田'];

    // Observed death removes from activeNpcs and marks observed inactive
    const deathOutput = step1OutputSchema.parse({
      character_updates: [
        {
          name: '山田',
          status: '死亡',
          status_note: '港の襲撃で庇って絶命',
        },
      ],
    });
    const { nextState: deadState } = applyStep1Update(base, deathOutput, 'male', 4);
    const yamadaDead = deadState.characters.find((c) => c.name === '山田')!;
    expect(yamadaDead.status).toBe('deceased');
    expect(yamadaDead.statusNote).toBe('港の襲撃で庇って絶命');
    expect(isCharacterObservedInactive(yamadaDead)).toBe(true);
    expect(deadState.observedStatus.activeNpcs).not.toContain('山田');

    // Hidden death (Fog of War): status is deceased, but observedStatusKnown is false
    const hiddenDeathOutput = step1OutputSchema.parse({
      character_updates: [
        {
          name: '山田',
          status: 'deceased',
          status_note: '遠方で暗殺された',
          observed_status_known: false,
        },
      ],
    });
    const { nextState: hiddenDeadState } = applyStep1Update(base, hiddenDeathOutput, 'male', 4);
    const yamadaHidden = hiddenDeadState.characters.find((c) => c.name === '山田')!;
    expect(yamadaHidden.status).toBe('deceased');
    expect(isCharacterObservedInactive(yamadaHidden)).toBe(false);

    // Manual helpers: rename, merge, setStatus, delete
    const charId = base.characters[0].id;
    const renamed = renameCharacterInState(base, charId, '山田太郎');
    expect(renamed.characters[0].name).toBe('山田太郎');
    expect(renamed.characters[0].aliases).toContain('山田');
    expect(renamed.observedStatus.activeNpcs).toEqual(['山田太郎']);

    renamed.characters.push({
      ...renamed.characters[0],
      id: 'c_dup',
      name: '謎の大工',
      aliases: undefined,
    });
    const manualMerged = mergeCharactersInState(renamed, charId, 'c_dup');
    expect(manualMerged.characters).toHaveLength(1);
    expect(manualMerged.characters[0].aliases).toContain('謎の大工');

    const departed = setCharacterStatusInState(manualMerged, charId, 'departed', '旅立った');
    expect(departed.characters[0].status).toBe('departed');
    expect(departed.observedStatus.activeNpcs).toEqual([]);

    const deleted = deleteCharacterInState(departed, charId);
    expect(deleted.characters).toHaveLength(0);
  });
});

describe('character physicalTraits bulleted memo', () => {
  it('parses bulleted/array physical_traits, merges incrementally without erasing prior traits, refines matching prefixes, and injects into Step 2 prompt', async () => {
    const { updateCharacterPhysicalTraitsInState } = await import('../engine/ledgerMerger');
    const { buildStep2Messages } = await import('../engine/prompts');

    const base = createBaseWorldState();

    // Turn 1: create character with string bulleted physical_traits
    const t1 = step1OutputSchema.parse({
      character_updates: [
        {
          name: 'セツナ',
          gender: '女性',
          physical_traits: '・身長: 約165cm\n・スリーサイズ: B88/W57/H86\n・腰まである銀髪と紅い瞳',
          observed_state: '焚き火を見つめている',
        },
      ],
    });
    const { nextState: s1 } = applyStep1Update(base, t1, 'male', 1);
    const setsuna1 = s1.characters.find((c) => c.name === 'セツナ')!;
    expect(setsuna1.physicalTraits).toEqual([
      '身長: 約165cm',
      'スリーサイズ: B88/W57/H86',
      '腰まである銀髪と紅い瞳',
    ]);

    // Turn 2: refine height prefix and append a newly revealed scar without losing three sizes or hair/eye trait
    const t2 = step1OutputSchema.parse({
      character_updates: [
        {
          name: 'セツナ',
          physical_traits: ['身長: 166cm', '右肩に古い剣傷'],
        },
      ],
    });
    const { nextState: s2 } = applyStep1Update(s1, t2, 'male', 2);
    const setsuna2 = s2.characters.find((c) => c.name === 'セツナ')!;
    expect(setsuna2.physicalTraits).toEqual([
      '身長: 166cm',
      'スリーサイズ: B88/W57/H86',
      '腰まである銀髪と紅い瞳',
      '右肩に古い剣傷',
    ]);

    // Step 2 prompt receives physicalTraits for consistent prose
    const story: Story = {
      id: 'st_phys',
      title: 'テスト',
      genre: 'fantasy',
      synopsis: '',
      protagonist: { name: 'カイト', gender: 'male', description: '', skills: [], notes: '' },
      initialState: s2,
      currentState: s2,
      messages: [],
      totalUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      revision: 1,
    };
    const step2Msgs = buildStep2Messages(
      story,
      {
        scene_goal: '会話',
        allowed_facts: [],
        forbidden_leaks: [],
        tone_and_pacing: '自然',
        active_characters: ['セツナ'],
      },
      parseUserInput('「傷が痛むか？」', 'action'),
      []
    );
    expect(step2Msgs[1].content).toContain('スリーサイズ: B88/W57/H86');
    expect(step2Msgs[1].content).toContain('右肩に古い剣傷');

    // Manual edit helper updates traits cleanly
    const edited = updateCharacterPhysicalTraitsInState(s2, setsuna2.id, [
      '・身長: 166cm',
      '- 左手薬指に銀の指輪跡',
    ]);
    expect(edited.characters.find((c) => c.id === setsuna2.id)?.physicalTraits).toEqual([
      '身長: 166cm',
      '左手薬指に銀の指輪跡',
    ]);
  });
});








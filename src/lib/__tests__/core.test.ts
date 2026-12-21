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

import React, { useState } from 'react';
import { Loader2, RotateCcw, Sparkles, X } from 'lucide-react';
import { useStoryStore } from '../../store/useStoryStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { callOpenRouter } from '../../lib/api/openrouter';
import { parseAndValidateJson } from '../../lib/api/jsonRepair';
import {
  optimizeUserSettings,
  optimizeWorldSettings,
} from '../../lib/engine/settingOptimizer';
import { aiGeneratedScenarioSchema } from '../../types/scenarioSchema';
import type { Gender, GenreKey, Story, WorldState } from '../../types/story';

interface NewScenarioModalProps {
  onClose: () => void;
}

interface GenreTemplate {
  genre: GenreKey;
  label: string;
  title: string;
  synopsis: string;
  worldTime: string;
  location: string;
  lore: string[];
  protagonistDesc: string;
  protagonistSkill: string;
  initialNpc: {
    name: string;
    gender: Gender;
    physicalTraits?: string[];
    skillName: string;
    skillLevel: number;
    affinity: number;
    affinityLabel: string;
    values: string;
    goals: string;
    speechStyle: string;
    observedState: string;
    hiddenState: string;
  };
  openingSummary: string;
}

const TEMPLATES: GenreTemplate[] = [
  {
    genre: 'fantasy',
    label: 'ダーク・ローファンタジー',
    title: '灰の港と黒猫亭',
    synopsis: '交易都市の片隅で、それぞれの利害と思惑が交錯する現実的な冒険譚。',
    worldTime: '04/12 17:30',
    location: '王都の酒場『黒猫亭』',
    lore: [
      '通貨は銅貨・銀貨・金貨の十進法。一般職人の日当は銀貨2枚ほど。',
      '魔術師はギルド登録が義務付けられており、無許可の攻撃魔法行使は重罪となる。',
    ],
    protagonistDesc: '元傭兵の渡り職人。現実主義で慎重。',
    protagonistSkill: '剣術:55, 観察眼:60',
    initialNpc: {
      name: '山田',
      gender: 'male',
      physicalTraits: ['身長: 178cm', '体格: がっしりした職人の体躯', '特徴: 無精髭と日焼けした太い腕'],
      skillName: '大工',
      skillLevel: 70,
      affinity: -10,
      affinityLabel: '優秀な大工に少し訝しがられている',
      values: '職人の誇りと身内への義理を重んじ、よそ者を簡単には信用しない',
      goals: '港の倉庫修復の請負金を回収すること',
      speechStyle: 'ぶっきらぼうな職人言葉',
      observedState: '酒場のカウンターで安酒を傾けている',
      hiddenState: '港の倉庫で怪しい連中を見かけ、面倒に巻き込まれないか警戒している',
    },
    openingSummary: '夕暮れの酒場『黒猫亭』にいる。カウンターには腕の良さそうな大工の男が一人で酒を飲んでいる。',
  },
  {
    genre: 'modern',
    label: '現代ドラマ・サスペンス',
    title: '雨の雑居ビルと深夜の依頼',
    synopsis: '東京の裏路地にある小さな調査事務所を舞台に、人間の欲望と秘密が絡み合う現代劇。',
    worldTime: '10/24 21:15',
    location: '新宿三丁目・雑居ビルの喫茶店',
    lore: [
      '舞台は現代の東京。警察・興信所・反社勢力の間には暗黙の縄張りがある。',
      '違法行為や暴力沙汰には即座に法的・社会的リスクが伴う。',
    ],
    protagonistDesc: 'フリーの調査員。人当たりは悪くないが深入りは避けたい性分。',
    protagonistSkill: '調査術:65, 交渉術:55',
    initialNpc: {
      name: '佐伯 玲奈',
      gender: 'female',
      physicalTraits: [
        '身長: 164cm',
        'スリーサイズ: B86/W58/H87',
        '髪・瞳: 肩で切り揃えた黒髪と涼しげな切れ長の瞳',
      ],
      skillName: '経理・情報収集',
      skillLevel: 75,
      affinity: 5,
      affinityLabel: '有能な依頼人候補だがまだ腹の内を見せない',
      values: '実利と自己防衛を最優先し、感情論を嫌う',
      goals: '勤務先の不正会計の証拠を安全に処分または取引材料にすること',
      speechStyle: '丁寧だがどこか突き放した敬語',
      observedState: '窓際の席で冷めたコーヒーを前に手帳を見つめている',
      hiddenState: 'すでに別の興信所にも接触しており、主人公が使えるか値踏みしている',
    },
    openingSummary: '雨の夜、指定された喫茶店で依頼人候補の女性・佐伯玲奈と向かい合っている。',
  },
  {
    genre: 'scifi',
    label: 'サイバーパンク・SF',
    title: '軌道エレベーター下層区',
    synopsis: '巨大企業が支配する低軌道港湾都市で、情報と生存を賭けた非情な日々。',
    worldTime: '2148/06/03 23:40',
    location: '下層第7区・ジャンクバー『ノード』',
    lore: [
      '生体インプラントは企業ライセンス制。違法改造は治安ドローンの検知対象になる。',
      '下層区では企業通貨よりも暗号クレジットと実物パーツが信用される。',
    ],
    protagonistDesc: 'フリーのハードウェア修復屋。',
    protagonistSkill: '電子工作:65, ハッキング:50',
    initialNpc: {
      name: 'カイン',
      gender: 'male',
      physicalTraits: ['身長: 175cm', '体格: 細身で俊敏', '特徴: 左こめかみに旧式データ端子と淡い銀髪'],
      skillName: '情報屋',
      skillLevel: 80,
      affinity: 0,
      affinityLabel: '損得勘定で動く冷徹な情報屋',
      values: '情報は対価と引き換え。貸し借りはきっちり精算する',
      goals: '企業から流出した暗号チップの買い手を見つけること',
      speechStyle: '軽薄だが油断のない口調',
      observedState: '奥のブースで端末を操作しながら周囲を窺っている',
      hiddenState: '企業保安部に尾行されていることに気づき、誰かを囮にできないか考えている',
    },
    openingSummary: 'ネオンが滲むジャンクバー『ノード』のカウンターにいる。奥のブースには情報屋カインの姿がある。',
  },
  {
    genre: 'custom',
    label: '白紙・カスタム',
    title: '新しい物語',
    synopsis: '',
    worldTime: '1日目 09:00',
    location: 'はじまりの場所',
    lore: [],
    protagonistDesc: '',
    protagonistSkill: '',
    initialNpc: {
      name: '',
      gender: 'female',
      physicalTraits: [],
      skillName: '',
      skillLevel: 50,
      affinity: 0,
      affinityLabel: '初対面',
      values: '',
      goals: '',
      speechStyle: '',
      observedState: '',
      hiddenState: '',
    },
    openingSummary: '物語が始まろうとしている。',
  },
];

function parseSkillsText(raw: string) {
  return raw
    .split(/[,、\n]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name, lvStr] = part.split(/[:：]/);
      const level = Math.max(1, Math.min(100, Number(lvStr) || 50));
      return { name: name.trim(), level };
    })
    .filter((s) => s.name.length > 0);
}

export const NewScenarioModal: React.FC<NewScenarioModalProps> = ({ onClose }) => {
  const { createStory } = useStoryStore();
  const { settings } = useSettingsStore();

  const [selectedGenre, setSelectedGenre] = useState<GenreKey>('fantasy');
  const [title, setTitle] = useState(TEMPLATES[0].title);
  const [synopsis, setSynopsis] = useState(TEMPLATES[0].synopsis);
  const [worldTime, setWorldTime] = useState(TEMPLATES[0].worldTime);
  const [location, setLocation] = useState(TEMPLATES[0].location);
  const [loreText, setLoreText] = useState(TEMPLATES[0].lore.join('\n'));
  const [openingSummary, setOpeningSummary] = useState(TEMPLATES[0].openingSummary);

  const [protagName, setProtagName] = useState('主人公');
  const [protagGender, setProtagGender] = useState<Gender>('male');
  const [protagDesc, setProtagDesc] = useState(TEMPLATES[0].protagonistDesc);
  const [protagSkills, setProtagSkills] = useState(TEMPLATES[0].protagonistSkill);

  const [npc, setNpc] = useState(TEMPLATES[0].initialNpc);

  const [aiIdea, setAiIdea] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [optUserLoading, setOptUserLoading] = useState(false);
  const [optUserMsg, setOptUserMsg] = useState<string | null>(null);
  const [optUserErr, setOptUserErr] = useState<string | null>(null);
  const [prevUserState, setPrevUserState] = useState<{
    name: string;
    gender: Gender;
    desc: string;
    skills: string;
  } | null>(null);

  const [optWorldLoading, setOptWorldLoading] = useState(false);
  const [optWorldMsg, setOptWorldMsg] = useState<string | null>(null);
  const [optWorldErr, setOptWorldErr] = useState<string | null>(null);
  const [prevWorldState, setPrevWorldState] = useState<{
    synopsis: string;
    worldTime: string;
    location: string;
    loreText: string;
    openingSummary: string;
  } | null>(null);

  const handleOptimizeUser = async () => {
    setOptUserLoading(true);
    setOptUserErr(null);
    setOptUserMsg(null);
    try {
      setPrevUserState({
        name: protagName,
        gender: protagGender,
        desc: protagDesc,
        skills: protagSkills,
      });
      const res = await optimizeUserSettings({
        protagonistName: protagName,
        gender: protagGender,
        description: protagDesc,
        skillsText: protagSkills,
      });
      setProtagName(res.protagonistName);
      setProtagGender(res.gender);
      setProtagDesc(res.description);
      setProtagSkills(res.skillsText);
      setOptUserMsg(res.changeNote);
    } catch (err) {
      setOptUserErr(err instanceof Error ? err.message : '最適化に失敗しました');
    } finally {
      setOptUserLoading(false);
    }
  };

  const handleOptimizeWorld = async () => {
    setOptWorldLoading(true);
    setOptWorldErr(null);
    setOptWorldMsg(null);
    try {
      setPrevWorldState({
        synopsis,
        worldTime,
        location,
        loreText,
        openingSummary,
      });
      const res = await optimizeWorldSettings({
        synopsis,
        worldTime,
        location,
        openingSummary,
        loreLines: loreText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
      });
      setSynopsis(res.synopsis);
      setWorldTime(res.worldTime);
      setLocation(res.location);
      setLoreText(res.loreLines.join('\n'));
      setOpeningSummary(res.openingSummary);
      setOptWorldMsg(res.changeNote);
    } catch (err) {
      setOptWorldErr(err instanceof Error ? err.message : '最適化に失敗しました');
    } finally {
      setOptWorldLoading(false);
    }
  };

  const applyTemplate = (tpl: GenreTemplate) => {
    setSelectedGenre(tpl.genre);
    setTitle(tpl.title);
    setSynopsis(tpl.synopsis);
    setWorldTime(tpl.worldTime);
    setLocation(tpl.location);
    setLoreText(tpl.lore.join('\n'));
    setOpeningSummary(tpl.openingSummary);
    setProtagDesc(tpl.protagonistDesc);
    setProtagSkills(tpl.protagonistSkill);
    setNpc({ ...tpl.initialNpc });
  };

  const handleAiGenerate = async () => {
    if (!aiIdea.trim()) return;
    if (!settings.openRouterApiKey.trim()) {
      setAiError('AI自動生成には設定画面で OpenRouter APIキーの入力が必要です。');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await callOpenRouter({
        apiKey: settings.openRouterApiKey,
        model: settings.step1.model,
        provider: settings.step1.provider,
        temperature: 0.75,
        maxTokens: 2200,
        jsonMode: !/gemma-4/i.test(settings.step1.model),
        messages: [
          {
            role: 'system',
            content:
              'あなたは自律世界小説のシナリオ設計者です。ユーザーのテーマから、現実的でシビアな初期設定をJSONのみで出力してください。キー: title, synopsis, worldTime, location, openingSummary, lore (string[]), npc (配列ではなく単一オブジェクト: {name, gender ("male"|"female"|"other"), physicalTraits (身長・スリーサイズ・髪色/瞳色・体格・傷跡など不変的な身体的特徴の箇条書きstring[]), skillName, skillLevel (1-100), affinity (-100..100), affinityLabel, values, goals, speechStyle, observedState, hiddenState})',
          },
          {
            role: 'user',
            content: `テーマ・アイデア: ${aiIdea}\n主人公: ${protagName}（${protagGender}）`,
          },
        ],
      });
      const parsed = parseAndValidateJson(res.content, aiGeneratedScenarioSchema);
      const d = parsed.data;
      setTitle(d.title);
      setSynopsis(d.synopsis);
      setWorldTime(d.worldTime);
      setLocation(d.location);
      setOpeningSummary(d.openingSummary);
      setLoreText(d.lore.join('\n'));
      if (d.npc) setNpc(d.npc);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI生成に失敗しました');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const loreEntries = loreText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((content, idx) => ({
        id: `lore_init_${idx}`,
        category: '初期設定',
        content,
        keywords: [],
        createdTurn: 0,
      }));

    const cleanedNpcTraits = (npc.physicalTraits ?? [])
      .map((t) => t.replace(/^[\s・•\-*●]+/, '').trim())
      .filter(Boolean);

    const characters = npc.name.trim()
      ? [
          {
            id: `char_init_1`,
            name: npc.name.trim(),
            physicalTraits: cleanedNpcTraits.length > 0 ? cleanedNpcTraits : undefined,
            gender: npc.gender,
            skills: npc.skillName.trim()
              ? [{ name: npc.skillName.trim(), level: npc.skillLevel }]
              : [],
            affinity: npc.affinity,
            affinityLabel: npc.affinityLabel || '初対面',
            location: location.trim() || '不明',
            observedLocation: location.trim() || '不明',
            values: npc.values || '独自の価値観',
            goals: npc.goals || '不明',
            speechStyle: npc.speechStyle || '自然な口調',
            observedState: npc.observedState || '近くにいる',
            hiddenState: npc.hiddenState || '',
            met: true,
            lastSeenTurn: 0,
          },
        ]
      : [];

    const initialState: WorldState = {
      worldTime: worldTime.trim() || '1日目 09:00',
      worldLore: loreEntries,
      trueEventLog: [
        {
          id: 'ev_init_0',
          timestamp: worldTime.trim() || '1日目 09:00',
          visibility: 'public',
          summary: openingSummary.trim() || '物語が始まった。',
          involvedNames: characters.map((c) => c.name),
          turn: 0,
        },
      ],
      archivedEventSummaries: [],
      causalityLedger: [],
      observedStatus: {
        currentLocation: location.trim() || 'はじまりの場所',
        summary: openingSummary.trim() || '物語が始まろうとしている。',
        activeNpcs: characters.map((c) => c.name),
      },
      characters,
    };

    const newStory: Story = {
      id: `story_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim() || '無題の物語',
      genre: selectedGenre,
      synopsis: synopsis.trim(),
      protagonist: {
        name: protagName.trim() || '主人公',
        gender: protagGender,
        description: protagDesc.trim(),
        skills: parseSkillsText(protagSkills),
        notes: '',
      },
      initialState: structuredClone(initialState),
      currentState: structuredClone(initialState),
      messages: [],
      totalUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      revision: 1,
    };

    await createStory(newStory);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6">
      <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl bg-[#141824] border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            新規シナリオ作成ウィザード
          </h2>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          {/* Saved World Templates */}
          {settings.worldTemplates.length > 0 && (
            <div className="rounded-xl bg-emerald-950/20 border border-emerald-500/30 p-3 space-y-2">
              <label className="text-xs font-medium text-emerald-300 block">
                保存済み世界観テンプレートから呼び出す
              </label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const found = settings.worldTemplates.find((t) => t.id === e.target.value);
                  if (!found) return;
                  setSelectedGenre(found.genre);
                  setTitle(found.name);
                  setSynopsis(found.synopsis);
                  setWorldTime(found.worldTime);
                  setLocation(found.location);
                  setLoreText(found.loreLines.join('\n'));
                  setOpeningSummary(found.openingSummary);
                }}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100"
              >
                <option value="">-- 世界観テンプレを選択 --</option>
                {settings.worldTemplates.map((wt) => (
                  <option key={wt.id} value={wt.id}>
                    {wt.name}（{wt.genre} / ルール{wt.loreLines.length}件）
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Genre Template Selector */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-400">ジャンルテンプレート</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.genre}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border text-left transition-colors ${
                    selectedGenre === tpl.genre
                      ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Optional AI Scenario Generator */}
          <div className="rounded-xl bg-indigo-950/25 border border-indigo-500/25 p-3.5 space-y-2">
            <label className="text-xs font-medium text-indigo-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              AIに初期設定を自動生成させる（任意）
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={aiIdea}
                onChange={(e) => setAiIdea(e.target.value)}
                placeholder="例：冬の辺境領で借金を背負った鍛冶屋と、秘密を抱えた女騎士"
                className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => void handleAiGenerate()}
                disabled={aiLoading || !aiIdea.trim()}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 shrink-0"
              >
                {aiLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                自動生成
              </button>
            </div>
            {aiError && <p className="text-xs text-rose-400">{aiError}</p>}
          </div>

          {/* Basic Story Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">物語タイトル</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">開始時刻</label>
                <input
                  value={worldTime}
                  onChange={(e) => setWorldTime(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">開始地点</label>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-slate-100"
                />
              </div>
            </div>
          </div>

          {/* Protagonist */}
          <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-300">
                主人公設定（異性愛・友情ルールの基準）
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {prevUserState && (
                  <button
                    type="button"
                    onClick={() => {
                      setProtagName(prevUserState.name);
                      setProtagGender(prevUserState.gender);
                      setProtagDesc(prevUserState.desc);
                      setProtagSkills(prevUserState.skills);
                      setPrevUserState(null);
                      setOptUserMsg(null);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 text-[10px] text-slate-300 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> 元に戻す
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleOptimizeUser()}
                  disabled={optUserLoading}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600/85 hover:bg-indigo-600 disabled:opacity-40 text-white text-[11px] font-medium flex items-center gap-1"
                  title="Step 1 AIでルールに沿った簡潔な表現へ最適化（情報欠落なし）"
                >
                  {optUserLoading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  Step 1 AIで最適化
                </button>
                {settings.userTemplates.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const found = settings.userTemplates.find((t) => t.id === e.target.value);
                      if (!found) return;
                      setProtagName(found.protagonistName);
                      setProtagGender(found.gender);
                      setProtagDesc(found.description);
                      setProtagSkills(found.skillsText);
                    }}
                    className="rounded-lg bg-slate-950 border border-sky-500/40 px-2.5 py-1 text-[11px] text-sky-200"
                  >
                    <option value="">ユーザー設定テンプレから呼出...</option>
                    {settings.userTemplates.map((ut) => (
                      <option key={ut.id} value={ut.id}>
                        {ut.name}（{ut.protagonistName}）
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            {optUserMsg && <p className="text-[11px] text-emerald-300">✓ {optUserMsg}</p>}
            {optUserErr && <p className="text-[11px] text-rose-400">{optUserErr}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">名前</label>
                <input
                  value={protagName}
                  onChange={(e) => setProtagName(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">性別</label>
                <select
                  value={protagGender}
                  onChange={(e) => setProtagGender(e.target.value as Gender)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="male">男性（同性男性＝友情のみ）</option>
                  <option value="female">女性（同性女性＝友情のみ）</option>
                  <option value="other">その他</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">技能（例: 剣術:55, 交渉:60）</label>
                <input
                  value={protagSkills}
                  onChange={(e) => setProtagSkills(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">立場・特徴・年齢など</label>
              <input
                value={protagDesc}
                onChange={(e) => setProtagDesc(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
          </div>

          {/* World Lore & Opening */}
          <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-300">世界観台帳・冒頭の状況</div>
              <div className="flex items-center gap-1.5">
                {prevWorldState && (
                  <button
                    type="button"
                    onClick={() => {
                      setSynopsis(prevWorldState.synopsis);
                      setWorldTime(prevWorldState.worldTime);
                      setLocation(prevWorldState.location);
                      setLoreText(prevWorldState.loreText);
                      setOpeningSummary(prevWorldState.openingSummary);
                      setPrevWorldState(null);
                      setOptWorldMsg(null);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 text-[10px] text-slate-300 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> 元に戻す
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleOptimizeWorld()}
                  disabled={optWorldLoading}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600/85 hover:bg-indigo-600 disabled:opacity-40 text-white text-[11px] font-medium flex items-center gap-1"
                  title="Step 1 AIで情報を削らずに簡潔な世界観ルールへ最適化"
                >
                  {optWorldLoading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  Step 1 AIで最適化
                </button>
              </div>
            </div>
            {optWorldMsg && <p className="text-[11px] text-emerald-300">✓ {optWorldMsg}</p>}
            {optWorldErr && <p className="text-[11px] text-rose-400">{optWorldErr}</p>}

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                初期世界観台帳（1行に1ルール・自由記述後に最適化可）
              </label>
              <textarea
                rows={3}
                value={loreText}
                onChange={(e) => setLoreText(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100 leading-relaxed"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">冒頭の状況（ユーザー視点）</label>
              <textarea
                rows={2}
                value={openingSummary}
                onChange={(e) => setOpeningSummary(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
            </div>
          </div>

          {/* Initial NPC */}
          <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-slate-300">初期登場NPC（任意・空欄可）</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input
                placeholder="名前"
                value={npc.name}
                onChange={(e) => setNpc({ ...npc, name: e.target.value })}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <select
                value={npc.gender}
                onChange={(e) => setNpc({ ...npc, gender: e.target.value as Gender })}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="male">男性</option>
                <option value="female">女性</option>
                <option value="other">その他</option>
              </select>
              <input
                placeholder="代表技能名"
                value={npc.skillName}
                onChange={(e) => setNpc({ ...npc, skillName: e.target.value })}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <input
                type="number"
                min={1}
                max={100}
                placeholder="技能Lv"
                value={npc.skillLevel}
                onChange={(e) => setNpc({ ...npc, skillLevel: Number(e.target.value) || 50 })}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                placeholder="価値観・性格"
                value={npc.values}
                onChange={(e) => setNpc({ ...npc, values: e.target.value })}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <input
                placeholder="裏の目的・本音"
                value={npc.hiddenState}
                onChange={(e) => setNpc({ ...npc, hiddenState: e.target.value })}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                身体的特徴メモ（箇条書き・1行1項目：身長・スリーサイズ・髪色/瞳色など）
              </label>
              <textarea
                rows={2}
                placeholder={'身長: 165cm\nスリーサイズ: B88/W58/H86\n黒髪ロング・左鎖骨に古傷'}
                value={(npc.physicalTraits ?? []).join('\n')}
                onChange={(e) =>
                  setNpc({
                    ...npc,
                    physicalTraits: e.target.value.split('\n'),
                  })
                }
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 leading-snug"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
            >
              キャンセル
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              この世界を開始する
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

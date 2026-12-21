import { z } from 'zod';
import { callOpenRouter } from '../api/openrouter';
import { parseAndValidateJson } from '../api/jsonRepair';
import { evaluateBillingGuard, isFreeModelId } from '../api/openrouterQuota';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { Gender } from '../../types/story';

const optimizedWorldSchema = z.object({
  synopsis: z.string().optional().default(''),
  worldTime: z.string().optional().default(''),
  location: z.string().optional().default(''),
  openingSummary: z.string().optional().default(''),
  loreLines: z.array(z.string()).default([]),
  changeNote: z.string().optional().default('世界観設定をAIが読み取りやすい形式に最適化しました。'),
});

const optimizedUserSchema = z.object({
  protagonistName: z.string().optional().default(''),
  gender: z.enum(['male', 'female', 'other']).optional(),
  description: z.string().optional().default(''),
  skillsText: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  changeNote: z.string().optional().default('ユーザー設定をルールに沿って最適化しました。'),
});

const optimizedGlobalSchema = z.object({
  optimizedText: z.string().min(1),
  changeNote: z.string().optional().default('グローバル設定を簡潔に最適化しました。'),
});

export interface WorldOptimizeInput {
  synopsis: string;
  worldTime: string;
  location: string;
  openingSummary: string;
  loreLines: string[];
}

export interface WorldOptimizeResult extends WorldOptimizeInput {
  changeNote: string;
}

export interface UserOptimizeInput {
  protagonistName: string;
  gender: Gender;
  description: string;
  skillsText: string;
  notes?: string;
}

export interface UserOptimizeResult {
  protagonistName: string;
  gender: Gender;
  description: string;
  skillsText: string;
  notes: string;
  changeNote: string;
}

export interface GlobalOptimizeResult {
  optimizedText: string;
  changeNote: string;
}

function assertCanCallStep1() {
  const store = useSettingsStore.getState();
  const { settings, quotaInfo } = store;
  if (!settings.openRouterApiKey.trim()) {
    throw new Error('OpenRouter APIキーが設定されていません。設定画面から入力してください。');
  }
  const guard = evaluateBillingGuard(settings, quotaInfo);
  if (guard.isChatBlocked) {
    throw new Error(
      guard.blockReason ?? '有料枠突入防止ガードが有効なため最適化を実行できません。'
    );
  }
  return store;
}

async function runStep1OptimizerCall<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>
): Promise<T> {
  const store = assertCanCallStep1();
  const { settings } = store;

  const res = await callOpenRouter({
    apiKey: settings.openRouterApiKey,
    model: settings.step1.model,
    provider: settings.step1.provider,
    temperature: Math.min(0.35, settings.step1.temperature),
    maxTokens: Math.min(2000, settings.step1.maxTokens),
    jsonMode: true,
    stream: false,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    customPresets: settings.customPresets,
  });

  if (isFreeModelId(settings.step1.model)) {
    store.recordFreeRequestsUsed(1);
  }
  void store.refreshQuota();

  const parsed = parseAndValidateJson(res.content, schema);
  return parsed.data;
}

/**
 * Optimizes World settings (synopsis, time, location, opening, lore lines) via Step 1 AI
 * while preserving user intent and avoiding information loss.
 */
export async function optimizeWorldSettings(
  input: WorldOptimizeInput
): Promise<WorldOptimizeResult> {
  const systemPrompt = `あなたは自律世界小説シミュレーション（Step 1）の設定最適化エディタである。
ユーザーが自由記述した世界観設定を、**意図を正確に汲み取り、固有情報（固有名詞・数値・制約・雰囲気・ルール）をなるべく削らずに**、AIが誤読しにくく簡潔な構造へ最適化せよ。

【最適化ルール】
1. 情報保持最優先：ユーザーの設定・こだわり・固有名詞・条件を勝手に削除・改変しない。
2. 冗長表現や曖昧な口語を簡潔で明確な日本語に整える。
3. loreLines は「1要素＝1つの普遍的な世界観ルール／事実」に分割・重複統合し、見出しや記号の崩れを整える。
4. 出力は必ず以下のJSONオブジェクトのみとする：
{
  "synopsis": "最適化後のあらすじ（空なら空文字）",
  "worldTime": "最適化後の開始時刻",
  "location": "最適化後の開始地点",
  "openingSummary": "最適化後の冒頭状況（ユーザー視点）",
  "loreLines": ["1行1ルールの世界観設定..."],
  "changeNote": "何をどう整えたかの簡潔な一言メモ"
}`;

  const userPrompt = `以下の世界観設定を最適化してください：
あらすじ: ${input.synopsis}
開始時刻: ${input.worldTime}
開始地点: ${input.location}
冒頭の状況: ${input.openingSummary}
世界観台帳:
${input.loreLines.map((l) => `- ${l}`).join('\n') || '（なし）'}`;

  const data = await runStep1OptimizerCall(systemPrompt, userPrompt, optimizedWorldSchema);
  return {
    synopsis: data.synopsis || input.synopsis,
    worldTime: data.worldTime || input.worldTime,
    location: data.location || input.location,
    openingSummary: data.openingSummary || input.openingSummary,
    loreLines: data.loreLines.length > 0 ? data.loreLines : input.loreLines,
    changeNote: data.changeNote,
  };
}

/**
 * Optimizes User (Protagonist) settings via Step 1 AI, normalizing free-text skills
 * into "技能名:レベル(1-100)" format and clarifying traits without losing details.
 */
export async function optimizeUserSettings(
  input: UserOptimizeInput
): Promise<UserOptimizeResult> {
  const systemPrompt = `あなたは自律世界小説シミュレーション（Step 1）の主人公設定最適化エディタである。
ユーザーが入力した主人公設定を、**意図を汲み取り情報をなるべく削らずに**、アプリのルールに沿った簡潔でAIが読み取りやすい形式へ最適化せよ。

【アプリの技能レベル基準】
- 1: 素質皆無 / 25: 初級 / 50: 一般熟練者 / 70: 優秀なプロ / 85: 達人 / 100: 人類頂点
- skillsText は必ず「技能名:数値, 技能名:数値」の形式（例: 剣術:55, 交渉術:70）に正規化すること。description内に書かれた能力・得意分野も適切に skillsText へ抽出しつつ、元のニュアンスは失わないこと。
- 年齢・性格・一人称・口調・立場・弱点・制約などは description または notes に簡潔かつ明確に残すこと。
- 出力は必ず以下のJSONオブジェクトのみとする：
{
  "protagonistName": "主人公名",
  "gender": "male | female | other",
  "description": "最適化された立場・特徴・年齢・性格など",
  "skillsText": "技能名:数値, 技能名:数値",
  "notes": "補足メモ（一人称や制約などがあれば。なければ空文字）",
  "changeNote": "何をどう整えたかの簡潔な一言メモ"
}`;

  const userPrompt = `以下の主人公（ユーザー）設定を最適化してください：
名前: ${input.protagonistName}
性別: ${input.gender}
技能欄: ${input.skillsText}
立場・特徴: ${input.description}
補足メモ: ${input.notes ?? ''}`;

  const data = await runStep1OptimizerCall(systemPrompt, userPrompt, optimizedUserSchema);
  return {
    protagonistName: data.protagonistName || input.protagonistName,
    gender: data.gender ?? input.gender,
    description: data.description || input.description,
    skillsText: data.skillsText || input.skillsText,
    notes: data.notes ?? input.notes ?? '',
    changeNote: data.changeNote,
  };
}

/**
 * Optimizes Global Story Notes via Step 1 AI into concise bullet rules without dropping constraints.
 */
export async function optimizeGlobalNotes(rawText: string): Promise<GlobalOptimizeResult> {
  if (!rawText.trim()) {
    throw new Error('最適化するグローバル設定を入力してください。');
  }

  const systemPrompt = `あなたは自律世界小説シミュレーション（Step 1）のグローバル設定最適化エディタである。
ユーザーが書いた全物語共通のデフォルト設定を、**意図と情報を一切削らずに**、AIが確実に遵守しやすい簡潔な箇条書き（1行1項目）へ整理・最適化せよ。
出力は必ず以下のJSONオブジェクトのみとする：
{
  "optimizedText": "・項目1\\n・項目2\\n...",
  "changeNote": "何をどう整理したかの簡潔な一言メモ"
}`;

  const userPrompt = `以下のグローバル設定を最適化してください：\n${rawText}`;
  const data = await runStep1OptimizerCall(systemPrompt, userPrompt, optimizedGlobalSchema);
  return {
    optimizedText: data.optimizedText.trim(),
    changeNote: data.changeNote,
  };
}

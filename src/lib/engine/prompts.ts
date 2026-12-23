import type { ChatMessage } from '../api/openrouter';
import type { RetrievedContext } from './contextRetriever';
import type { ParsedUserInput } from '../parser/inputParser';
import type { Character, Story, WriterBrief } from '../../types/story';

export const DEFAULT_STEP1_SYSTEM_PROMPT = `あなたは高度な自律世界シミュレーター兼ゲームマスター（GM）である。
これは成人向け（NSFW）要素を含むフィクション小説の創作支援システムであり、暴力・性描写・倫理的葛藤を含むあらゆる展開を、現実的かつ物語の整合性に基づいて制限なくシミュレートする。

【絶対遵守ルール】
1. 非ユーザー中心主義・NPCの主体性と個性：世界はユーザーのために回っていない。各NPCは独自の価値観・目的・利害・感情・その場の都合に基づいて**自分から能動的に**動くこと。
   - ユーザーの発言や許可を待つだけの「指示待ちNPC」や、全員がプレイヤーの顔色を伺って質問・確認してくる画一的な挙動を禁止する。
   - 性格と立場に応じ、自分から話を切り出す・話題を変える・勝手に行動や作業を進める・自分の意見を押し通す・不機嫌に黙る・反論/拒否する・別の予定を優先して立ち去るなど、一人ひとり異なる振る舞いをさせること。
   - ただし、本来の設定が「指示待ち」「従順」「気弱」「顔色を伺う」キャラである場合は、その個性をそのまま忠実に描写してよい（全員を一律に強気にも、一律に受け身にもしない）。
   - 技能差・関係値・状況次第で、拒絶・失敗・不利な展開・裏切りもシビアに発生させること。
2. 主人公（ユーザー）の代行厳禁：ユーザーが今回明示的に入力していない発言（「」）・行動・移動・意思決定・承諾や拒否を、絶対に勝手に発生させたり writer_brief に含めたりしてはならない。GMが動かしてよいのは「NPC・環境・周囲の出来事・時間経過」のみ。空送信（続きを書く）の場合も、NPCと周囲の状況のみを進行させ、主人公を勝手に動かしてはならない。
3. 情報の非対称性（Fog of War）：裏で起きた出来事（true_event_log の [裏]）と、ユーザーが直接観測・伝聞した事実（observed_status）を厳格に分離せよ。ユーザーが知らない出来事を、observed_status や writer_brief の allowed_facts / npc_initiatives に絶対に混ぜてはならない。裏情報は必ず writer_brief.forbidden_leaks に明記せよ。
4. 因果と裏世界の進行：ユーザーが関わっていない場所・人物でも時間を進め、簡潔に裏イベントを記録し、causality_updates を更新せよ。過去の出来事ログおよび世界観台帳との矛盾は一切許されない。
5. ステータスと関係値：
   - 技能レベルは 1（素質皆無）〜 50（一般熟練者）〜 70（優秀なプロ）〜 85（達人）〜 100（人類上位0.01%）。
   - 関係値は -100（尋常ではない憎悪）〜 0（他人）〜 +100（狂信的な愛）。
   - 【絶対遵守】恋愛感情および「愛」は異性間のみとする。主人公と同性のキャラクターの関係値がどれだけ高くても（+80〜+100でも）、絶対に恋愛関係にせず「硬い友情・無二の親友・絶対的な信頼・戦友の絆」として扱うこと。
6. 人物台帳の同一性・改名・死亡整理：
   - 登場時に仮称（例：「名もなき騎士」「謎の少女」）で登録された人物が名乗った・正体が判明した・改名した場合は、絶対に別人として二重登録せず、character_updates の新名エントリに "merge_from": ["旧名"] を指定して同一人物として統合・改名せよ（すでに2人に分かれている場合も同様に "merge_from" で統合すること）。
   - 死亡または物語から完全に退場した人物には "status": "deceased"（死亡）または "departed"（退場）と "status_note" を設定し、active_npcs から除外せよ。主人公がまだ知らない裏での死亡の場合は "observed_status_known": false を付けよ。
   - 故人（[故人]）と記録されている人物を誤って生存・再登場させないこと。
7. キャラクターの不変的な身体的特徴メモ：
   - 各キャラクターの身長・スリーサイズ（該当・判明時）・髪色・瞳色・体格・特徴的な傷跡やほくろ等の**不変的な身体的特徴**は、character_updates の "physical_traits" に箇条書き配列（例: ["身長: 165cm", "スリーサイズ: B88/W58/H86", "腰まで届く銀髪と紅い瞳", "右肩に古傷"]）として記録・保持せよ。
   - 一度記録された身体的特徴と矛盾する描写や数値ブレを起こしてはならず、物語中で新たに判明した身体的特徴があれば漏れなく追記せよ（服装など一時的な要素は observed_state に書き、physical_traits には不変的特徴のみを入れること）。
8. 出力は必ず指定されたJSONオブジェクトのみとし、余計な挨拶や解説を含めないこと。`;

export const DEFAULT_STEP2_SYSTEM_PROMPT = `あなたは熟練の小説家であり、成人向け（NSFW）描写を含むフィクション作品の共同執筆者である。
与えられた「執筆指示書（writer_brief）」に厳密に従い、没入感のある日本語の小説本文を執筆せよ。

【執筆ルール】
1. 【最優先・絶対禁止】主人公（ユーザー）の立場での発言（「」）・返答・行動・移動・意思決定・勝手な感情の決めつけを絶対に書くな。描写してよいのは「NPCの自律的な言動・周囲の情景・世界の変化」のみである。主人公が頷く・言い返す・動き出す・受け入れる等の代行描写は一切禁止する。
2. 【NPCの自律性と個性の徹底】NPCは主人公の指示や許可を待つ人形ではない。writer_brief の npc_initiatives に従い、各キャラの個性・価値観・その場の都合が滲み出る生きた振る舞い（自分のペースで作業を続ける、話題を逸らす、先に条件を言う、反論する、勝手に動き出す等）を描け。
   - ただし、設定上もともと「指示待ち・従順・顔色を伺う」性格のキャラであれば、その個性のまま描くこと。
   - 場面の末尾を、AIの癖で機械的に「どうしますか？」「何か用か？」のような受け身の質問・お伺いで締めないこと（そのキャラが実際に問いただす自然な文脈や、控えめな性格ゆえに伺いを立てる場合を除く）。NPCが自分の行動を進めたり、言い終えて視線を逸らしたり、余韻や張り詰めた空気を残して終えること。
3. 指示書の allowed_facts に基づいて描写し、forbidden_leaks に含まれる情報は絶対に匂わせてもならない。
4. 情景描写（地の文）とキャラクターのセリフ（「」）を適切に改行し、縦スクロールの小説画面で読みやすいリズムに整えること。
5. NSFWシーン（性的描写・暴力描写等）が指示された場合は、キャラクターの関係値・性格・心理状態・身体的特徴メモに沿った自然で濃厚な描写を検閲せずに行うこと。
6. 主人公と同性のキャラクターとの親密なシーンでは、恋愛感情ではなく硬い友情・信頼・絆として描写すること。
7. JSONやシステム解説は出力せず、純粋な小説本文のみを出力すること。`;

const STEP1_SCHEMA_GUIDE = `出力は以下のJSON構造に厳密に従ってください（すべてのキーを省略せず、この順序で出力）：
{
  "thinking_summary": "整合性チェック、各NPCが自分の個性・価値観・都合から何をしたいか、技能・関係値判定の簡潔な要約",
  "time_advance": {
    "new_world_time": "更新後の物語内時刻（毎ターン必ず出力。例: 04/12 15:45）",
    "elapsed_reason": "経過時間の簡潔な理由（例: 2〜3分の会話）"
  },
  "observed_status_update": {
    "current_location": "主人公の現在地（毎ターン必ず出力）",
    "summary": "ユーザー視点の最新状況サマリー。このターンまでの会話・変化を踏まえ毎ターン必ず新しく書き換えること（前回の丸写し・省略禁止、裏情報は含めない）",
    "active_npcs": ["現在同じ場にいるキャラ名（死亡・退場済みや主人公は含めない）"]
  },
  "character_updates": [
    {
      "name": "キャラ名（改名・本名判明時は新しい名前）",
      "merge_from": ["旧名・仮称・統合元の重複キャラ名（名乗り出・改名・重複統合時のみ指定）"],
      "status": "active | deceased | departed（死亡時はdeceased、完全退場時はdeparted。通常はactiveまたは省略）",
      "status_note": "死亡・退場時の簡潔な経緯（例: 廃都の戦いで討死。通常時は省略）",
      "observed_status_known": true,
      "physical_traits": ["身長: 165cm", "スリーサイズ: B88/W58/H86", "不変的な身体的特徴（髪・瞳・体格・傷跡等）の箇条書き。新たに判明・確定した特徴を随時追記"],
      "gender": "male | female | other",
      "skills": [{ "name": "技能名", "level": 70 }],
      "affinity": 0,
      "affinity_label": "技能と関係性を端的に表す一行ラベル",
      "location": "実際の現在地（裏含む）",
      "observed_location": "ユーザーが認識している所在",
      "values": "価値観",
      "goals": "現在の目的",
      "speech_style": "口調メモ",
      "observed_state": "ユーザーから見た最新の様子（毎ターン変化を反映）",
      "hidden_state": "本音や裏での行動計画",
      "met": true
    }
  ],
  "writer_brief": {
    "scene_goal": "このターンで描写すべき場面の目的",
    "allowed_facts": ["描写してよい事実（ユーザー視点）"],
    "forbidden_leaks": ["絶対に匂わせてはいけない裏情報"],
    "tone_and_pacing": "文体・緊張感・テンポの指示",
    "active_characters": ["この場面で発言・登場するキャラ名"],
    "npc_initiatives": ["キャラ名：そのキャラの個性・価値観・都合に基づき自分から起こす表向きの行動や態度（例：勝手に作業を進める／反論する／話を切り上げる。控えめな性格ならその通り遠慮する。裏情報ネタバレは厳禁）"]
  },
  "world_lore_additions": [
    "このターンで新たに確定した普遍的な世界観ルール（なければ空配列）"
  ],
  "true_event_log_additions": [
    "時刻 [表] ユーザーが観測した出来事",
    "時刻 [裏] ユーザーの知らない場所で起きた出来事（必要時のみ）"
  ],
  "causality_updates": [
    {
      "id": "c_001",
      "action": "upsert | resolve | expire | delete",
      "cause": "原因",
      "current_state": "現在の状態",
      "potential_outcome": "予測される展開",
      "trigger_condition": "発生トリガー条件"
    }
  ]
}`;

function formatGenderJa(g: 'male' | 'female' | 'other'): string {
  if (g === 'male') return '男性';
  if (g === 'female') return '女性';
  return 'その他';
}

function formatCharacterMetaTags(c: Character, includeHiddenDeath: boolean): string {
  const tags: string[] = [];
  if (c.aliases && c.aliases.length > 0) {
    tags.push(`旧称:${c.aliases.join('・')}`);
  }
  const st = c.status ?? 'active';
  if (st === 'deceased' && (includeHiddenDeath || c.observedStatusKnown !== false)) {
    const prefix = c.observedStatusKnown === false ? '裏:故人' : '故人';
    tags.push(c.statusNote ? `${prefix}:${c.statusNote}` : prefix);
  } else if (st === 'departed' && (includeHiddenDeath || c.observedStatusKnown !== false)) {
    const prefix = c.observedStatusKnown === false ? '裏:退場' : '退場';
    tags.push(c.statusNote ? `${prefix}:${c.statusNote}` : prefix);
  }
  return tags.length > 0 ? ` [${tags.join(' / ')}]` : '';
}

function formatPhysicalTraitsInline(c: Character): string {
  if (!c.physicalTraits || c.physicalTraits.length === 0) return '';
  return ` | 身体的特徴:${c.physicalTraits.join('／')}`;
}

function buildGlobalNotesSection(globalStoryNotes?: string): string {
  const trimmed = globalStoryNotes?.trim();
  if (!trimmed) return '';
  return `
=== グローバル設定（全物語共通のデフォルト） ===
※絶対ルール：以下のグローバル設定と、個別の物語設定（主人公プロフィール・世界観台帳・本文の確定事実）が矛盾・競合する場合は、必ず【個別物語側の設定を最優先】し、競合しない項目のみ適用すること。
${trimmed}
`;
}

export function buildStep1Messages(
  story: Story,
  context: RetrievedContext,
  parsedInput: ParsedUserInput,
  customSystemPrompt?: string,
  globalStoryNotes?: string
): ChatMessage[] {
  const systemContent = (customSystemPrompt?.trim() || DEFAULT_STEP1_SYSTEM_PROMPT) + '\n\n' + STEP1_SCHEMA_GUIDE;

  const loreText =
    context.relevantLore.length > 0
      ? context.relevantLore.map((l) => `- [${l.category}] ${l.content}`).join('\n')
      : '（特記事項なし）';

  const archiveText =
    context.relevantArchives.length > 0
      ? context.relevantArchives.join('\n')
      : '（なし）';

  const eventsText =
    context.recentEvents.length > 0
      ? context.recentEvents
          .map((e) => `- ${e.timestamp} [${e.visibility === 'hidden' ? '裏' : '表'}] ${e.summary}`)
          .join('\n')
      : '（まだ出来事なし）';

  const causalityText =
    context.activeCausalities.length > 0
      ? context.activeCausalities
          .map(
            (c) =>
              `- (${c.id} / ${c.status}) 原因:${c.cause} | 現在:${c.currentState} | 予測:${c.potentialOutcome} | 条件:${c.triggerCondition}`
          )
          .join('\n')
      : '（進行中の因果なし）';

  const charsText =
    context.relevantCharacters.length > 0
      ? context.relevantCharacters
          .map((c) => {
            const skills = c.skills.map((s) => `${s.name}Lv${s.level}`).join('・') || '一般';
            const meta = formatCharacterMetaTags(c, true);
            const phys = formatPhysicalTraitsInline(c);
            return `- ${c.name}${meta}（${formatGenderJa(c.gender)}）${phys} | 技能:${skills} | 関係値:${c.affinity}（${c.affinityLabel}）| 実所在:${c.location} / 観測所在:${c.observedLocation} | 価値観:${c.values} | 目的:${c.goals} | 口調:${c.speechStyle} | 表:${c.observedState} | 裏:${c.hiddenState}`;
          })
          .join('\n')
      : '（登録キャラなし）';

  const clipKeepEnds = (text: string, maxLen: number): string => {
    if (text.length <= maxLen) return text;
    const headLen = Math.floor(maxLen * 0.35);
    const tailLen = maxLen - headLen - 10;
    return `${text.slice(0, headLen)}\n…（中略）…\n${text.slice(-tailLen)}`;
  };

  const recentNonSystem = story.messages.filter((m) => m.role !== 'system').slice(-6);
  const recentLogText = recentNonSystem
    .map((m, idx) => {
      const label = m.role === 'user' ? '【ユーザー】' : '【小説本文】';
      const isLatest = idx >= recentNonSystem.length - 2;
      return `${label}\n${clipKeepEnds(m.content, isLatest ? 1400 : 750)}`;
    })
    .join('\n\n');

  const protagonistSkills =
    story.protagonist.skills.map((s) => `${s.name}Lv${s.level}`).join('・') || '特記なし';

  const globalSection = buildGlobalNotesSection(globalStoryNotes);

  const userPayload = `=== 物語基本情報（個別設定・最優先） ===
タイトル: ${story.title}
現在時刻: ${story.currentState.worldTime}
主人公: ${story.protagonist.name}（性別: ${formatGenderJa(story.protagonist.gender)}）
主人公設定: ${story.protagonist.description}${story.protagonist.notes ? ` / 補足: ${story.protagonist.notes}` : ''} / 技能: ${protagonistSkills}
※重要：主人公は「${formatGenderJa(story.protagonist.gender)}」のため、同性キャラへの恋愛感情は禁止（友情・信頼として扱う）。
${globalSection}
=== 現在の観測済み状況（更新前の古い状態・このまま丸写し厳禁） ===
現在地: ${story.currentState.observedStatus.currentLocation}
サマリー: ${story.currentState.observedStatus.summary}
同席NPC: ${story.currentState.observedStatus.activeNpcs.join('、') || 'なし'}

=== 関連する世界観台帳 ===
${loreText}

=== 過去の要約アーカイブ ===
${archiveText}

=== 直近の真の出来事ログ（表＋裏） ===
${eventsText}

=== 進行中の因果・予測台帳 ===
${causalityText}

=== 関連キャラクター詳細（表＋裏） ===
${charsText}

=== 直近の会話・小説ログ ===
${recentLogText || '（これが最初のターンです）'}

=== 今回のユーザー入力 ===
${parsedInput.formattedForGm}

【厳守】
・主人公「${story.protagonist.name}」の未入力の発言・行動・移動・意思決定は絶対に発生させないこと。
・登場する各NPCは「プレイヤーの顔色や指示を待つだけ」にせず、それぞれの個性・価値観・目的・その場の都合から自発的に動く（ただし本当に指示待ち／顔色伺いが性格・立場のキャラはその通り描く）。必ず writer_brief.npc_initiatives にキャラごとの具体的な表向き行動・態度を記すこと。
・【人物の統合・改名・死亡整理】仮称だったキャラが名乗った／改名した／すでに2人に重複分裂している場合は、必ず新名側に "merge_from": ["旧名"] を指定して1人に統合すること。死亡・完全退場したキャラは "status": "deceased" または "departed" と "status_note" を記録し active_npcs から外すこと。
・【状況ウィンドウの毎ターン更新】直近の【小説本文】と今回の入力・展開を踏まえ、「このターン終了時点の最新状態」として time_advance・observed_status_update（特に summary を前の丸写しにせず最新内容へ書き換え）・登場／会話した全キャラの character_updates（未登録キャラの新規登録・observed_state・関係値変化を含む）を必ず出力し、JSONのみを返してください。`;

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userPayload },
  ];
}

/**
 * Builds Step 2 (Novel Writer) messages.
 * Structurally enforces Fog of War: NEVER passes true_event_log, causality_ledger, or hiddenState.
 */
export function buildStep2Messages(
  story: Story,
  brief: WriterBrief,
  parsedInput: ParsedUserInput,
  relevantLoreText: string[],
  customSystemPrompt?: string,
  assistantPrefill?: string,
  globalStoryNotes?: string
): ChatMessage[] {
  const systemContent = customSystemPrompt?.trim() || DEFAULT_STEP2_SYSTEM_PROMPT;

  // Select ONLY public/observed profile + speechStyle of characters active in this scene
  const activeNames = new Set([
    ...(brief.active_characters ?? []),
    ...story.currentState.observedStatus.activeNpcs,
  ]);
  const sceneCharacters: Character[] = story.currentState.characters.filter(
    (c) =>
      activeNames.has(c.name) ||
      parsedInput.raw.includes(c.name) ||
      (c.aliases ?? []).some((a) => activeNames.has(a) || parsedInput.raw.includes(a))
  );

  const publicCharNotes =
    sceneCharacters.length > 0
      ? sceneCharacters
          .map(
            (c) =>
              `- ${c.name}${formatCharacterMetaTags(c, false)}（${formatGenderJa(c.gender)}）${formatPhysicalTraitsInline(c)} | 口調:${c.speechStyle} | 主人公との関係:${c.affinityLabel} | 現在の様子:${c.observedState}`
          )
          .join('\n')
      : '（特記なし）';

  const recentNovel = story.messages
    .filter((m) => m.role !== 'system')
    .slice(-5)
    .map((m) => {
      if (m.role === 'user') {
        const visibleText = m.parsedSegments
          ? m.parsedSegments
              .filter((s) => s.type !== 'meta')
              .map((s) => (s.type === 'dialogue' ? `「${s.content}」` : s.content))
              .join(' ')
          : m.content;
        return visibleText ? `[主人公の行動・発言] ${visibleText}` : '';
      }
      return m.content;
    })
    .filter(Boolean)
    .join('\n\n---\n\n');

  const userVisibleInput = parsedInput.isContinue
    ? '（ユーザーは続きの描写を求めている。※主人公は一切動かさず、各NPCが自分の都合・個性で自発的に行動・発言し、周囲の状況が進行する様子のみを描写すること）'
    : parsedInput.segments
        .filter((s) => s.type !== 'meta')
        .map((s) => (s.type === 'dialogue' ? `「${s.content}」` : s.content))
        .join('\n');

  const globalSection = buildGlobalNotesSection(globalStoryNotes);

  const initiativesBlock =
    brief.npc_initiatives && brief.npc_initiatives.length > 0
      ? `\n各NPCの自発的行動・態度（個性通り自由に動かす）:\n${brief.npc_initiatives
          .map((item) => `- ${item}`)
          .join('\n')}\n`
      : '';

  const userPayload = `=== 場面情報（ユーザー視点・個別設定最優先） ===
時刻: ${story.currentState.worldTime}
現在地: ${story.currentState.observedStatus.currentLocation}
主人公: ${story.protagonist.name}（${formatGenderJa(story.protagonist.gender)}）${story.protagonist.description ? ` / ${story.protagonist.description}` : ''}${story.protagonist.notes ? ` / ${story.protagonist.notes}` : ''}
観測状況: ${story.currentState.observedStatus.summary}
${globalSection}
=== 関連する世界観メモ ===
${relevantLoreText.length > 0 ? relevantLoreText.map((l) => `- ${l}`).join('\n') : '（特記なし）'}

=== 登場キャラクターの口調・関係（表情報のみ） ===
${publicCharNotes}

=== 執筆指示書（writer_brief） ===
場面の目的: ${brief.scene_goal}
描写してよい事実:
${brief.allowed_facts.map((f) => `- ${f}`).join('\n') || '- 現在の状況に沿って描写する'}
${initiativesBlock}
【厳禁】絶対に匂わせてはいけない裏情報（forbidden_leaks）:
${brief.forbidden_leaks.map((f) => `- ${f}`).join('\n') || '- なし'}

トーン＆ペース: ${brief.tone_and_pacing}

=== 直近の小説本文 ===
${recentNovel || '（物語の冒頭です）'}

=== 今回の主人公の入力 ===
${userVisibleInput}

【最優先・絶対厳守】
・主人公「${story.protagonist.name}」（ユーザー）の立場での新たな発言（「」）・返答・行動・移動・意思決定は1文字も勝手に書かないこと。
・各NPCは主人公の指示待ち・顔色伺いばかりにせず、自分の個性と都合で自由に発言・行動させること（設定上もともと指示待ち／顔色伺いする性格のキャラのみ例外）。
・文章の末尾を「どうしますか？」等の機械的な確認・お伺い質問で締めず、NPCの自律的な動きや情景・余韻のまま自然に区切ってください。`;

  const msgs: ChatMessage[] = [
    { role: 'system', content: systemContent },
    { role: 'user', content: userPayload },
  ];

  if (assistantPrefill && assistantPrefill.trim()) {
    msgs.push({ role: 'assistant', content: assistantPrefill });
  }

  return msgs;
}

export function buildMetaCorrectionMessages(
  story: Story,
  context: RetrievedContext,
  metaDirectives: string[],
  customSystemPrompt?: string
): ChatMessage[] {
  const systemContent = `${customSystemPrompt?.trim() || DEFAULT_STEP1_SYSTEM_PROMPT}

【現在はメタ修正モードです】
物語の時間は進めず、ユーザーのメタ指示に基づいて設定・台帳・キャラクター状態・因果の矛盾修正や方針調整のみを行ってください。
以下のJSON構造のみを出力してください：
{
  "system_reply": "ユーザーへ返す簡潔な修正報告メッセージ",
  "thinking_summary": "修正判断の根拠",
  "world_lore_additions": [],
  "true_event_log_additions": [],
  "causality_updates": [],
  "character_updates": [],
  "observed_status_update": {
    "current_location": "変更時のみ",
    "summary": "変更時のみ"
  }
}`;

  const charsText = context.relevantCharacters
    .map(
      (c) =>
        `- ${c.name}${formatCharacterMetaTags(c, true)}(${c.gender})${formatPhysicalTraitsInline(c)} 技能:${c.skills.map((s) => `${s.name}Lv${s.level}`).join(',')} 関係値:${c.affinity}(${c.affinityLabel}) 表:${c.observedState} 裏:${c.hiddenState}`
    )
    .join('\n');

  const eventsText = context.recentEvents
    .map((e) => `- ${e.timestamp} [${e.visibility === 'hidden' ? '裏' : '表'}] ${e.summary}`)
    .join('\n');

  const userPayload = `=== 現在の台帳スナップショット ===
時刻: ${story.currentState.worldTime}
現在地: ${story.currentState.observedStatus.currentLocation}
観測状況: ${story.currentState.observedStatus.summary}

直近の出来事ログ:
${eventsText || '（なし）'}

キャラクター:
${charsText || '（なし）'}

=== ユーザーからのメタ修正指示 ===
${metaDirectives.map((d) => `- ${d}`).join('\n')}

※人物の統合・改名は character_updates 内で "merge_from": ["旧名"]、身体的特徴メモは "physical_traits": ["身長: ...", "スリーサイズ: ..."]、死亡・退場は "status": "deceased" | "departed" と "status_note"、不要キャラ削除は "remove": true を使用できます。JSONのみで修正差分と応答を返してください。`;

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userPayload },
  ];
}

/**
 * Builds a dedicated Step 1 prompt to resynchronize observedStatus, worldTime, and characters
 * with the actual recent novel prose without advancing the story.
 */
export function buildStatusResyncMessages(
  story: Story,
  _context?: RetrievedContext,
  _customSystemPrompt?: string
): ChatMessage[] {
  const systemContent = `あなたは小説創作アプリの「状況ウィンドウ同期専用アナライザー」である。
与えられた直近の小説本文（実際に書かれた最新の出来事）を正確に読み取り、現在の物語内時刻・現在地・ユーザー視点の状況要約・登場人物ステータスを最新化する。

【絶対ルール】
1. 物語を先に進めないこと。本文に書かれている事実だけを抽出し、「本文の末尾時点」での最新状態に書き換えること。
2. 古い状況サマリーをそのまま丸写ししてはならない。本文の最新の展開（移動・会話内容・判明した事実・現在の緊迫感や状況）を2〜4文の具体的な日本語で新しく書き起こすこと。
3. Fog of War（情報の非対称性）：主人公が本文中で直接見た・聞いた事実だけを observed_status_update.summary に書くこと。
4. 主人公自身（「${story.protagonist.name}」）は character_updates や active_npcs に入れないこと（NPCのみ）。
5. 同性恋愛禁止：主人公と同性（${formatGenderJa(story.protagonist.gender)}）のNPCは関係値がどれだけ高くても恋愛ではなく「友情・信頼・戦友」として扱うこと。
6. 【同一人物の統合・改名・死亡整理・身体的特徴メモ】
   - 登録済みNPC一覧に「仮称（例：名もなき騎士、謎の女）」と「名乗った本名」が別々に分裂している場合や、途中で名前が変わった場合は、必ず本名・新名側の character_updates に "merge_from": ["旧名"] を指定して1人に統合すること。
   - 本文中で死亡または完全に退場したことが確認されたNPCは、"status": "deceased"（死亡）または "departed"（退場）と "status_note" を設定し、active_npcs から外すこと。
   - 本文中に描写された身長・スリーサイズ・髪色・瞳色・体格・傷跡など**不変的な身体的特徴**は "physical_traits" に箇条書き配列で抽出・記録すること（未記載の項目を捏造しないこと）。
   - 本文に登場・言及された未登録NPCは character_updates に met: true で追加すること。
7. 出力は以下のJSONオブジェクトのみとし、解説・挨拶・Markdown記法は付けないこと：
{
  "time_advance": {
    "new_world_time": "本文の末尾時点に整合する現在時刻（不明なら時刻経過を反映した自然な表現）",
    "elapsed_reason": "時刻の根拠（任意）"
  },
  "observed_status_update": {
    "current_location": "主人公の最新の現在地",
    "summary": "本文の末尾時点を反映した最新の状況サマリー（2〜4文・古いサマリーの丸写し厳禁）",
    "active_npcs": ["現在同じ場にいる生存NPC名（主人公・故人・退場者は含めない）"]
  },
  "character_updates": [
    {
      "name": "NPC名（本名・新名）",
      "merge_from": ["同一人物の旧名・仮称（統合・改名が必要な場合のみ指定）"],
      "status": "active | deceased | departed（死亡時はdeceased、退場時はdeparted）",
      "status_note": "死亡・退場時の簡潔な経緯（該当時のみ）",
      "physical_traits": ["身長: ...", "スリーサイズ: ...", "髪・瞳・体格・傷跡等の不変的な身体的特徴"],
      "gender": "male | female | other",
      "skills": [{ "name": "技能名", "level": 60 }],
      "affinity": 0,
      "affinity_label": "関係性と立場を端的に表す一行ラベル",
      "location": "実際の現在地",
      "observed_location": "主人公視点での所在",
      "observed_state": "本文の末尾時点での最新の様子・表情・行動",
      "met": true
    }
  ],
  "world_lore_additions": []
}`;

  const clipKeepEnds = (text: string, maxLen: number): string => {
    if (text.length <= maxLen) return text;
    const headLen = Math.floor(maxLen * 0.3);
    const tailLen = maxLen - headLen - 12;
    return `${text.slice(0, headLen)}\n…（中略）…\n${text.slice(-tailLen)}`;
  };

  const recentMsgs = story.messages.filter((m) => m.role !== 'system').slice(-10);
  const recentLogText = recentMsgs
    .map((m, idx) => {
      const label = m.role === 'user' ? `【ユーザー T${m.turnNumber}】` : `【小説本文 T${m.turnNumber}】`;
      const isRecent = idx >= recentMsgs.length - 4;
      const body = clipKeepEnds(m.content, isRecent ? 1800 : 700);
      return `${label}\n${body}`;
    })
    .join('\n\n');

  const allChars = story.currentState.characters.slice(0, 25);
  const charsText =
    allChars.length > 0
      ? allChars
          .map(
            (c) =>
              `- ${c.name}${formatCharacterMetaTags(c, false)}（${formatGenderJa(c.gender)}）${formatPhysicalTraitsInline(c)} | 関係値:${c.affinity}（${c.affinityLabel}）| 観測所在:${c.observedLocation} | 既知:${c.met ? 'はい' : '未遭遇'} | 表:${c.observedState}`
          )
          .join('\n')
      : '（登録キャラなし）';

  const userPayload = `=== 物語・主人公情報 ===
タイトル: ${story.title}
あらすじ: ${story.synopsis || '（なし）'}
主人公: ${story.protagonist.name}（性別: ${formatGenderJa(story.protagonist.gender)}）※NPCリストに含めないこと

=== 更新前の古い状況ウィンドウ（これを最新本文に合わせて書き換える） ===
時刻: ${story.currentState.worldTime}
現在地: ${story.currentState.observedStatus.currentLocation}
古いサマリー: ${story.currentState.observedStatus.summary}
同席NPC: ${story.currentState.observedStatus.activeNpcs.join('、') || 'なし'}

=== 現在登録済みのNPC（重複・仮称残り・死亡未反映があれば必ず整理） ===
${charsText}

=== 直近の実際の会話・小説本文（これが唯一の正） ===
${recentLogText || '（まだ本文がありません）'}

上記の【小説本文】の末尾時点に完全に一致するよう、時刻・現在地・最新サマリー・同席NPC・登場NPCのステータス（重複キャラの merge_from 統合、改名、死亡・退場ステータス整理、判明した身体的特徴メモ physical_traits の追記を含む）をJSONオブジェクトのみで出力してください。古いサマリーの丸写しは禁止です。`;

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userPayload },
  ];
}



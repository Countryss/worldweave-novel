import React, { useState } from 'react';
import {
  BookmarkPlus,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Eye,
  GitMerge,
  Heart,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Skull,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useStoryStore } from '../../store/useStoryStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
  deleteCharacterInState,
  describeSkillLevel,
  isCharacterObservedInactive,
  mergeCharactersInState,
  renameCharacterInState,
  setCharacterStatusInState,
  updateCharacterPhysicalTraitsInState,
} from '../../lib/engine/ledgerMerger';
import { optimizeWorldSettings } from '../../lib/engine/settingOptimizer';
import type { CausalityStatus, Character, CharacterStatus } from '../../types/story';

interface StatusPanelProps {
  onCloseMobile?: () => void;
}

type TabKey = 'status' | 'lore' | 'god';

export const StatusPanel: React.FC<StatusPanelProps> = ({ onCloseMobile }) => {
  const { activeStory, phase, resyncingStatus, updateCurrentWorldState, resyncStatusFromProse } =
    useStoryStore();
  const { settings, saveWorldTemplate, saveUserTemplate } = useSettingsStore();
  const [tab, setTab] = useState<TabKey>('status');
  const [newLoreText, setNewLoreText] = useState('');
  const [newLoreCat, setNewLoreCat] = useState('世界設定');
  const [eventFilter, setEventFilter] = useState<'all' | 'public' | 'hidden'>('all');
  const [notice, setNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [optimizingLore, setOptimizingLore] = useState(false);
  const [managingCharId, setManagingCharId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [statusNoteDraft, setStatusNoteDraft] = useState('');
  const [traitsDraft, setTraitsDraft] = useState('');
  const [showInactiveChars, setShowInactiveChars] = useState(false);

  const showNotice = (
    text: string,
    tone: 'success' | 'warning' | 'error' = 'success',
    autoHideMs = tone === 'success' ? 5000 : 0
  ) => {
    setNotice({ tone, text });
    if (autoHideMs > 0) {
      setTimeout(() => {
        setNotice((cur) => (cur?.text === text ? null : cur));
      }, autoHideMs);
    }
  };

  if (!activeStory) {
    return (
      <div className="p-5 text-xs text-slate-500">
        物語を選択または作成すると、ここに状況ウィンドウが表示されます。
      </div>
    );
  }

  const handleSaveCurrentUserAsTemplate = () => {
    const defaultName = `${activeStory.protagonist.name}（${activeStory.title}）`;
    const name = window.prompt('ユーザー設定テンプレート名を入力してください:', defaultName);
    if (!name || !name.trim()) return;
    const skillsText = activeStory.protagonist.skills
      .map((s) => `${s.name}:${s.level}`)
      .join(', ');
    saveUserTemplate({
      id: `utpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      protagonistName: activeStory.protagonist.name,
      gender: activeStory.protagonist.gender,
      description: activeStory.protagonist.description,
      skillsText,
      notes: activeStory.protagonist.notes,
      updatedAt: Date.now(),
    });
    showNotice(`ユーザー設定テンプレ「${name.trim()}」を保存しました`);
  };

  const handleSaveCurrentWorldAsTemplate = () => {
    const defaultName = `${activeStory.title}の世界観`;
    const name = window.prompt('世界観テンプレート名を入力してください:', defaultName);
    if (!name || !name.trim()) return;
    saveWorldTemplate({
      id: `wtpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      genre: activeStory.genre,
      synopsis: activeStory.synopsis,
      worldTime: activeStory.currentState.worldTime,
      location: activeStory.currentState.observedStatus.currentLocation,
      openingSummary: activeStory.currentState.observedStatus.summary,
      loreLines: activeStory.currentState.worldLore.map((l) => l.content),
      updatedAt: Date.now(),
    });
    showNotice(`世界観テンプレ「${name.trim()}」を保存しました`);
  };

  const handleOptimizeCurrentLore = async () => {
    if (activeStory.currentState.worldLore.length === 0) return;
    setOptimizingLore(true);
    try {
      const res = await optimizeWorldSettings({
        synopsis: activeStory.synopsis,
        worldTime: activeStory.currentState.worldTime,
        location: activeStory.currentState.observedStatus.currentLocation,
        openingSummary: activeStory.currentState.observedStatus.summary,
        loreLines: activeStory.currentState.worldLore.map((l) => l.content),
      });
      await updateCurrentWorldState((s) => {
        s.worldLore = res.loreLines.map((content, idx) => ({
          id: `lore_opt_${Date.now().toString(36)}_${idx}`,
          category: '世界設定',
          content,
          keywords: [],
          createdTurn: activeStory.messages.length,
        }));
        return s;
      });
      showNotice(`Step 1 AIで最適化しました: ${res.changeNote}`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : '最適化に失敗しました', 'error');
    } finally {
      setOptimizingLore(false);
    }
  };

  const handleResyncStatus = async () => {
    if (resyncingStatus || phase !== 'idle') return;
    setNotice(null);
    if (tab !== 'status') setTab('status');
    try {
      const { changedFields } = await resyncStatusFromProse();
      if (changedFields.length > 0) {
        showNotice(`最新化完了（更新: ${changedFields.join('・')}）`, 'success', 6000);
      } else {
        showNotice(
          '直近の本文を解析しましたが、現在の状況ウィンドウからの変化は検出されませんでした。',
          'warning'
        );
      }
    } catch (err) {
      showNotice(
        `状況の最新化に失敗: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const hasNonSystemMessages = activeStory.messages.some((m) => m.role !== 'system');

  const lastStatusUpdatedTurn = [...activeStory.messages]
    .reverse()
    .find((m) => m.stateDelta?.observedStatus)?.turnNumber;

  const state = activeStory.currentState;
  const protagonistGender = activeStory.protagonist.gender;

  // When god mode is turned off while viewing god tab, bounce back to status
  const effectiveTab: TabKey = !settings.godMode && tab === 'god' ? 'status' : tab;

  const handleAddLore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLoreText.trim()) return;
    await updateCurrentWorldState((s) => {
      s.worldLore.push({
        id: `lore_${Date.now().toString(36)}`,
        category: newLoreCat.trim() || '世界設定',
        content: newLoreText.trim(),
        keywords: [],
        createdTurn: activeStory.messages.length,
      });
      return s;
    });
    setNewLoreText('');
  };

  const handleDeleteLore = async (id: string) => {
    await updateCurrentWorldState((s) => {
      s.worldLore = s.worldLore.filter((l) => l.id !== id);
      return s;
    });
  };

  const handleUpdateCausalityStatus = async (id: string, status: CausalityStatus) => {
    await updateCurrentWorldState((s) => {
      const target = s.causalityLedger.find((c) => c.id === id);
      if (target) target.status = status;
      return s;
    });
  };

  const visibleCharacters = settings.godMode
    ? state.characters
    : state.characters.filter((c) => c.met);

  const activeCharacters = visibleCharacters.filter((c) => !isCharacterObservedInactive(c));
  const inactiveCharacters = visibleCharacters.filter((c) => isCharacterObservedInactive(c));

  const openManageChar = (char: Character) => {
    if (managingCharId === char.id) {
      setManagingCharId(null);
      return;
    }
    setManagingCharId(char.id);
    setRenameDraft(char.name);
    setStatusNoteDraft(char.statusNote ?? '');
    setTraitsDraft((char.physicalTraits ?? []).join('\n'));
    const firstOther = state.characters.find((c) => c.id !== char.id);
    setMergeTargetId(firstOther?.id ?? '');
  };

  const handleSaveCharTraits = async (char: Character) => {
    const lines = traitsDraft
      .split(/\r?\n/)
      .map((l) => l.replace(/^[\s・•\-*●]+/, '').trim())
      .filter(Boolean);
    await updateCurrentWorldState((s) =>
      updateCharacterPhysicalTraitsInState(s, char.id, lines)
    );
    setManagingCharId(null);
    showNotice(`「${char.name}」の身体的特徴メモを更新しました`, 'success', 5000);
  };

  const handleRenameChar = async (char: Character) => {
    const nextName = renameDraft.trim();
    if (!nextName || nextName === char.name.trim()) return;
    await updateCurrentWorldState((s) => renameCharacterInState(s, char.id, nextName));
    setManagingCharId(null);
    showNotice(`「${char.name}」を「${nextName}」へ改名しました（旧称を保持）`, 'success', 5000);
  };

  const handleMergeChar = async (sourceChar: Character) => {
    if (!mergeTargetId || mergeTargetId === sourceChar.id) return;
    const targetChar = state.characters.find((c) => c.id === mergeTargetId);
    if (!targetChar) return;
    if (
      !window.confirm(
        `「${sourceChar.name}」を「${targetChar.name}」に同一人物として統合しますか？\n（技能・旧称・履歴を引き継ぎ、「${sourceChar.name}」の重複カードを削除します）`
      )
    ) {
      return;
    }
    await updateCurrentWorldState((s) => mergeCharactersInState(s, targetChar.id, sourceChar.id));
    setManagingCharId(null);
    showNotice(`「${sourceChar.name}」を「${targetChar.name}」に統合しました`, 'success', 5000);
  };

  const handleChangeCharStatus = async (char: Character, nextStatus: CharacterStatus) => {
    await updateCurrentWorldState((s) =>
      setCharacterStatusInState(s, char.id, nextStatus, statusNoteDraft)
    );
    setManagingCharId(null);
    if (nextStatus === 'deceased') {
      setShowInactiveChars(true);
      showNotice(`「${char.name}」を故人として整理しました`, 'success', 5000);
    } else if (nextStatus === 'departed') {
      setShowInactiveChars(true);
      showNotice(`「${char.name}」を退場済みとして整理しました`, 'success', 5000);
    } else {
      showNotice(`「${char.name}」を生存（活動中）へ戻しました`, 'success', 5000);
    }
  };

  const handleDeleteChar = async (char: Character) => {
    if (!window.confirm(`人物「${char.name}」を状況ウィンドウから完全に削除しますか？`)) {
      return;
    }
    await updateCurrentWorldState((s) => deleteCharacterInState(s, char.id));
    setManagingCharId(null);
    showNotice(`「${char.name}」を削除しました`, 'success', 5000);
  };

  const filteredEvents = state.trueEventLog.filter((ev) => {
    if (eventFilter === 'all') return true;
    return ev.visibility === eventFilter;
  });

  return (
    <div className="flex flex-col h-full bg-[#131620] text-slate-200">
      {/* Panel Header & Tabs */}
      <div className="shrink-0 px-3.5 pt-3 pb-2 border-b border-slate-800/90 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wide text-slate-300 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-indigo-400" />
            状況ウィンドウ
          </span>
          <div className="flex items-center gap-1">
            {hasNonSystemMessages && (
              <button
                type="button"
                onClick={() => void handleResyncStatus()}
                disabled={resyncingStatus || phase !== 'idle'}
                className="px-2 py-1 rounded-md bg-slate-800/90 hover:bg-indigo-600/35 border border-slate-700/80 text-[10px] text-indigo-300 flex items-center gap-1 disabled:opacity-40 transition-colors"
                title="直近の小説本文を読み直して状況・人物ステータスを最新化"
              >
                <RefreshCw className={`w-3 h-3 ${resyncingStatus ? 'animate-spin' : ''}`} />
                {resyncingStatus ? '解析中...' : '最新化'}
              </button>
            )}
            {onCloseMobile && (
              <button
                onClick={onCloseMobile}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-slate-950/80 p-1 rounded-lg border border-slate-800/80">
          <button
            onClick={() => setTab('status')}
            className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
              effectiveTab === 'status'
                ? 'bg-indigo-600/90 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            観測状況・人物
          </button>
          <button
            onClick={() => setTab('lore')}
            className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
              effectiveTab === 'lore'
                ? 'bg-indigo-600/90 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            世界観台帳 ({state.worldLore.length})
          </button>
          {settings.godMode && (
            <button
              onClick={() => setTab('god')}
              className={`col-span-2 py-1.5 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors ${
                effectiveTab === 'god'
                  ? 'bg-purple-600/90 text-white'
                  : 'text-purple-300/90 hover:bg-purple-950/40'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              神視点（裏ログ・因果・本音）
            </button>
          )}
        </div>

        {resyncingStatus && (
          <div className="rounded-lg bg-indigo-950/70 border border-indigo-500/40 px-2.5 py-2 text-[11px] text-indigo-200 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>直近の小説本文から状況を解析・最新化しています...</span>
          </div>
        )}

        {notice && !resyncingStatus && (
          <div
            className={`rounded-lg px-2.5 py-2 text-[11px] font-medium flex items-start justify-between gap-2 border ${
              notice.tone === 'error'
                ? 'bg-rose-950/80 border-rose-500/50 text-rose-200'
                : notice.tone === 'warning'
                  ? 'bg-amber-950/75 border-amber-500/45 text-amber-200'
                  : 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
            }`}
          >
            <span className="leading-snug break-words">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="opacity-70 hover:opacity-100 shrink-0 mt-0.5"
              title="閉じる"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* TAB 1: Observed Status & Characters (Fog of War Surface) */}
        {effectiveTab === 'status' && (
          <>
            <section className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-indigo-300 font-medium">
                  <Clock className="w-3.5 h-3.5" />
                  {state.worldTime}
                </span>
                <span className="flex items-center gap-1 text-slate-300 truncate max-w-[60%]">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{state.observedStatus.currentLocation}</span>
                </span>
              </div>
              <p className="text-xs text-slate-300/95 leading-relaxed pt-1 border-t border-slate-800/70">
                {state.observedStatus.summary}
              </p>
              <div className="pt-1 flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-500">
                  {lastStatusUpdatedTurn !== undefined
                    ? `状況更新: T${lastStatusUpdatedTurn}時点`
                    : '状況更新: 初期状態'}
                </span>
                <button
                  type="button"
                  onClick={handleSaveCurrentWorldAsTemplate}
                  className="px-2 py-1 rounded-md bg-slate-800/90 hover:bg-emerald-700/40 border border-slate-700/80 text-[10px] text-emerald-300 flex items-center gap-1 transition-colors"
                >
                  <BookmarkPlus className="w-3 h-3" />
                  現在の世界観をテンプレ保存
                </button>
              </div>
            </section>

            {/* Protagonist brief */}
            <section className="rounded-xl bg-slate-900/50 border border-slate-800/80 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-medium text-slate-400">主人公</div>
                <button
                  type="button"
                  onClick={handleSaveCurrentUserAsTemplate}
                  className="px-2 py-0.5 rounded-md bg-slate-800/90 hover:bg-sky-700/40 border border-slate-700/80 text-[10px] text-sky-300 flex items-center gap-1 transition-colors"
                >
                  <BookmarkPlus className="w-3 h-3" />
                  ユーザー設定をテンプレ保存
                </button>
              </div>
              <div className="text-xs font-semibold text-slate-100">
                {activeStory.protagonist.name}
                <span className="ml-1.5 font-normal text-slate-400">
                  （{protagonistGender === 'male' ? '男性' : protagonistGender === 'female' ? '女性' : 'その他'}）
                </span>
              </div>
              {activeStory.protagonist.description && (
                <p className="text-[11px] text-slate-400 leading-snug">
                  {activeStory.protagonist.description}
                </p>
              )}
              {activeStory.protagonist.skills.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {activeStory.protagonist.skills.map((sk) => (
                    <span
                      key={sk.name}
                      className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300"
                    >
                      {sk.name} Lv.{sk.level}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Characters (Observed view) */}
            {(() => {
              const renderCharacterCard = (char: Character, muted = false) => {
                const isSameSex =
                  (protagonistGender === 'male' && char.gender === 'male') ||
                  (protagonistGender === 'female' && char.gender === 'female');
                const isPositive = char.affinity >= 20;
                const isNegative = char.affinity <= -15;
                const isManaging = managingCharId === char.id;
                const otherChars = state.characters.filter((c) => c.id !== char.id);
                const lifecycleStatus = char.status ?? 'active';
                const hiddenInactiveInGodMode =
                  settings.godMode &&
                  lifecycleStatus !== 'active' &&
                  char.observedStatusKnown === false;

                return (
                  <div
                    key={char.id}
                    className={`rounded-xl border p-3 space-y-1.5 ${
                      muted
                        ? 'bg-slate-900/45 border-slate-800/70 opacity-85'
                        : 'bg-slate-900/80 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span
                          className={`font-semibold text-sm truncate ${
                            muted ? 'text-slate-300' : 'text-slate-100'
                          }`}
                        >
                          {char.name}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                          {char.gender === 'male' ? '男' : char.gender === 'female' ? '女' : '他'}
                        </span>
                        {lifecycleStatus === 'deceased' && char.observedStatusKnown !== false && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-950/70 border border-rose-500/35 text-rose-300 flex items-center gap-0.5">
                            <Skull className="w-2.5 h-2.5" />
                            故人
                          </span>
                        )}
                        {lifecycleStatus === 'departed' && char.observedStatusKnown !== false && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
                            退場
                          </span>
                        )}
                        {hiddenInactiveInGodMode && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-950/70 border border-purple-500/40 text-purple-200">
                            {lifecycleStatus === 'deceased' ? '裏:故人' : '裏:退場'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-xs font-semibold flex items-center gap-1 ${
                            isNegative
                              ? 'text-rose-400'
                              : isPositive
                                ? isSameSex
                                  ? 'text-sky-400'
                                  : 'text-pink-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {isPositive && !isSameSex ? (
                            <Heart className="w-3 h-3 fill-current" />
                          ) : (
                            <Shield className="w-3 h-3" />
                          )}
                          {char.affinity > 0 ? `+${char.affinity}` : char.affinity}
                        </span>
                        <button
                          type="button"
                          onClick={() => openManageChar(char)}
                          className={`p-1 rounded-md border transition-colors ${
                            isManaging
                              ? 'bg-indigo-600/35 border-indigo-500/50 text-indigo-200'
                              : 'bg-slate-800/70 border-slate-700/70 text-slate-400 hover:text-slate-200'
                          }`}
                          title="統合・改名・死亡/退場・削除"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {char.aliases && char.aliases.length > 0 && (
                      <div className="text-[10px] text-slate-500">
                        旧称: {char.aliases.join(' / ')}
                      </div>
                    )}

                    {char.statusNote &&
                      lifecycleStatus !== 'active' &&
                      (char.observedStatusKnown !== false || settings.godMode) && (
                        <div className="text-[11px] text-amber-300/90 bg-slate-950/60 border border-slate-800 rounded px-2 py-1">
                          経緯: {char.statusNote}
                        </div>
                      )}

                    {char.skills.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {char.skills.map((sk) => (
                          <span
                            key={sk.name}
                            className="px-1.5 py-0.5 rounded bg-indigo-950/60 border border-indigo-500/25 text-[10px] text-indigo-200"
                            title={describeSkillLevel(sk.level)}
                          >
                            {sk.name} Lv.{sk.level}
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="text-[11px] text-slate-300 leading-snug">{char.affinityLabel}</p>

                    {char.physicalTraits && char.physicalTraits.length > 0 && (
                      <div className="rounded-lg bg-slate-950/60 border border-slate-800/80 px-2.5 py-1.5 space-y-0.5">
                        <div className="text-[10px] font-medium text-slate-400">
                          身体的特徴メモ
                        </div>
                        <ul className="space-y-0.5 text-[11px] text-slate-300/95 leading-snug">
                          {char.physicalTraits.map((trait, idx) => (
                            <li key={`${char.id}_pt_${idx}`} className="flex items-start gap-1.5">
                              <span className="text-indigo-400 shrink-0">・</span>
                              <span className="break-words">{trait}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70 space-y-0.5">
                      <div>所在（観測）: {char.observedLocation || '不明'}</div>
                      <div>状況: {char.observedState}</div>
                    </div>

                    {/* Inline Organize Drawer: Rename / Traits / Merge / Status / Delete */}
                    {isManaging && (
                      <div className="mt-2 pt-2.5 border-t border-indigo-500/30 space-y-2.5 bg-slate-950/70 -mx-1 px-2.5 py-2 rounded-lg">
                        <div className="text-[10px] font-semibold text-indigo-300">
                          人物データの整理
                        </div>

                        {/* Physical Traits Memo */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-400 block">
                            身体的特徴メモ（箇条書き・1行1項目：身長・スリーサイズ等）
                          </label>
                          <textarea
                            rows={3}
                            value={traitsDraft}
                            onChange={(e) => setTraitsDraft(e.target.value)}
                            className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-100 leading-snug focus:outline-none focus:border-indigo-500"
                            placeholder={'身長: 165cm\nスリーサイズ: B88/W58/H86\n黒髪ロング・左目下にほくろ'}
                          />
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleSaveCharTraits(char)}
                              className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-[10px] text-white font-medium"
                            >
                              特徴メモを保存
                            </button>
                          </div>
                        </div>

                        {/* Rename */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-400 block">
                            名前変更（旧名は自動保持）
                          </label>
                          <div className="flex gap-1">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              className="flex-1 min-w-0 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-indigo-500"
                              placeholder="新しい名前"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameChar(char)}
                              disabled={!renameDraft.trim() || renameDraft.trim() === char.name}
                              className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-[10px] text-white font-medium shrink-0"
                            >
                              変更
                            </button>
                          </div>
                        </div>

                        {/* Merge into another character */}
                        {otherChars.length > 0 && (
                          <div className="space-y-1">
                            <label className="text-[10px] text-slate-400 flex items-center gap-1">
                              <GitMerge className="w-3 h-3 text-sky-400" />
                              同一人物として統合（このカードを統合先へ吸収）
                            </label>
                            <div className="flex gap-1">
                              <select
                                value={mergeTargetId}
                                onChange={(e) => setMergeTargetId(e.target.value)}
                                className="flex-1 min-w-0 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-sky-500"
                              >
                                {otherChars.map((oc) => (
                                  <option key={oc.id} value={oc.id}>
                                    → {oc.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleMergeChar(char)}
                                className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-[10px] text-white font-medium shrink-0"
                              >
                                統合
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Lifecycle Status */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-400 block">
                            状態切替（故人・退場は別欄へ整理）
                          </label>
                          <input
                            type="text"
                            value={statusNoteDraft}
                            onChange={(e) => setStatusNoteDraft(e.target.value)}
                            className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500"
                            placeholder="経緯メモ（任意・例: 城門の戦いで戦死）"
                          />
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                ['active', '生存'],
                                ['deceased', '故人'],
                                ['departed', '退場'],
                              ] as const
                            ).map(([stKey, label]) => (
                              <button
                                key={stKey}
                                type="button"
                                onClick={() => void handleChangeCharStatus(char, stKey)}
                                className={`py-1 rounded text-[10px] font-medium border transition-colors ${
                                  lifecycleStatus === stKey
                                    ? stKey === 'deceased'
                                      ? 'bg-rose-900/60 border-rose-500/60 text-rose-100'
                                      : stKey === 'departed'
                                        ? 'bg-slate-700 border-slate-500 text-white'
                                        : 'bg-emerald-900/60 border-emerald-500/60 text-emerald-100'
                                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Delete */}
                        <div className="pt-1 border-t border-slate-800 flex justify-between items-center">
                          <button
                            type="button"
                            onClick={() => void handleDeleteChar(char)}
                            className="text-[10px] text-rose-400 hover:text-rose-300 flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            この人物を削除
                          </button>
                          <button
                            type="button"
                            onClick={() => setManagingCharId(null)}
                            className="text-[10px] text-slate-400 hover:text-slate-200"
                          >
                            閉じる
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              };

              return (
                <>
                  <section className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5" />
                        関わった人物 ({activeCharacters.length})
                      </span>
                      {visibleCharacters.length > 0 && (
                        <span className="text-[10px] text-slate-500">鉛筆で統合・改名・整理</span>
                      )}
                    </div>

                    {activeCharacters.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">
                        {inactiveCharacters.length > 0
                          ? '現在活動中の観測人物はいません。'
                          : 'まだ観測した人物はいません。'}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {activeCharacters.map((char) => renderCharacterCard(char, false))}
                      </div>
                    )}
                  </section>

                  {inactiveCharacters.length > 0 && (
                    <section className="space-y-2 pt-1 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => setShowInactiveChars((v) => !v)}
                        className="w-full flex items-center justify-between text-xs font-medium text-slate-400 hover:text-slate-200 py-1 transition-colors"
                      >
                        <span className="flex items-center gap-1.5">
                          <Skull className="w-3.5 h-3.5 text-slate-500" />
                          故人・退場した人物 ({inactiveCharacters.length})
                        </span>
                        {showInactiveChars ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {showInactiveChars && (
                        <div className="space-y-2">
                          {inactiveCharacters.map((char) => renderCharacterCard(char, true))}
                        </div>
                      )}
                    </section>
                  )}
                </>
              );
            })()}
          </>
        )}

        {/* TAB 2: World Lore Ledger */}
        {effectiveTab === 'lore' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={handleSaveCurrentWorldAsTemplate}
                className="w-full py-2 rounded-xl bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-500/35 text-emerald-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                現在の世界観設定をテンプレート保存
              </button>
              <button
                type="button"
                onClick={() => void handleOptimizeCurrentLore()}
                disabled={optimizingLore || state.worldLore.length === 0}
                className="w-full py-2 rounded-xl bg-indigo-950/45 hover:bg-indigo-900/50 disabled:opacity-40 border border-indigo-500/35 text-indigo-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                title="蓄積した世界観ルールを Step 1 AI で情報欠落なく簡潔に整理"
              >
                {optimizingLore ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                現在の世界観台帳を Step 1 AIで最適化
              </button>
            </div>

            <form onSubmit={handleAddLore} className="space-y-2 rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                世界観ルールを手動追加
              </div>
              <input
                type="text"
                value={newLoreCat}
                onChange={(e) => setNewLoreCat(e.target.value)}
                placeholder="カテゴリ（地理、魔法、組織など）"
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              />
              <textarea
                value={newLoreText}
                onChange={(e) => setNewLoreText(e.target.value)}
                rows={2}
                placeholder="確定した普遍的な設定・事実を入力..."
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> 追加
              </button>
            </form>

            {state.worldLore.length === 0 ? (
              <p className="text-xs text-slate-500">まだ世界観台帳に項目がありません。</p>
            ) : (
              <div className="space-y-2">
                {state.worldLore.map((lore) => (
                  <div
                    key={lore.id}
                    className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5 space-y-1 group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 font-medium">
                        {lore.category}
                      </span>
                      <button
                        onClick={() => void handleDeleteLore(lore.id)}
                        className="text-slate-600 hover:text-rose-400 opacity-70 group-hover:opacity-100"
                        title="削除"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{lore.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: God Mode (Hidden Ledgers) */}
        {effectiveTab === 'god' && settings.godMode && (
          <div className="space-y-5">
            {/* Causality Ledger */}
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-purple-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                因果・予測台帳 ({state.causalityLedger.length})
              </h3>
              {state.causalityLedger.length === 0 ? (
                <p className="text-xs text-slate-500">記録された因果はまだありません。</p>
              ) : (
                <div className="space-y-2">
                  {state.causalityLedger.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-lg border border-purple-500/25 bg-purple-950/20 p-2.5 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-purple-300">{c.id}</span>
                        <select
                          value={c.status}
                          onChange={(e) =>
                            void handleUpdateCausalityStatus(c.id, e.target.value as CausalityStatus)
                          }
                          className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-200"
                        >
                          <option value="active">進行中 (active)</option>
                          <option value="triggered">発火 (triggered)</option>
                          <option value="resolved">解決 (resolved)</option>
                          <option value="expired">消滅 (expired)</option>
                        </select>
                      </div>
                      <p className="text-slate-200 font-medium">{c.cause}</p>
                      <p className="text-slate-400">現在: {c.currentState}</p>
                      <p className="text-purple-200/80">予測: {c.potentialOutcome}</p>
                      <p className="text-[11px] text-slate-500">条件: {c.triggerCondition}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Hidden Character Minds */}
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-purple-300">
                キャラクター裏状態・本音 ({state.characters.length})
              </h3>
              <div className="space-y-2">
                {state.characters.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-1 text-[11px]"
                  >
                    <div className="flex justify-between gap-2 font-medium text-slate-200">
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span>{ch.name}</span>
                        {ch.status === 'deceased' && (
                          <span className="text-[10px] px-1 rounded bg-rose-950/70 border border-rose-500/40 text-rose-300">
                            {ch.observedStatusKnown === false ? '裏:故人' : '故人'}
                          </span>
                        )}
                        {ch.status === 'departed' && (
                          <span className="text-[10px] px-1 rounded bg-slate-800 text-slate-300">
                            {ch.observedStatusKnown === false ? '裏:退場' : '退場'}
                          </span>
                        )}
                      </span>
                      <span className="text-purple-300 shrink-0">実所在: {ch.location}</span>
                    </div>
                    {ch.aliases && ch.aliases.length > 0 && (
                      <div className="text-[10px] text-slate-500">
                        旧称: {ch.aliases.join(' / ')}
                      </div>
                    )}
                    {ch.statusNote && ch.status && ch.status !== 'active' && (
                      <div className="text-[10px] text-rose-300/90">経緯: {ch.statusNote}</div>
                    )}
                    {ch.physicalTraits && ch.physicalTraits.length > 0 && (
                      <div className="text-slate-300">
                        身体的特徴: {ch.physicalTraits.map((t) => `・${t}`).join(' ')}
                      </div>
                    )}
                    <div className="text-slate-400">価値観: {ch.values}</div>
                    <div className="text-slate-400">目的: {ch.goals}</div>
                    <div className="text-slate-400">口調: {ch.speechStyle}</div>
                    <div className="text-amber-300/90 pt-1 border-t border-slate-800/80">
                      裏・本音: {ch.hiddenState || '（特記なし）'}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* True Event Log */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-purple-300">
                  真の出来事ログ ({state.trueEventLog.length})
                </h3>
                <div className="flex gap-1 text-[10px]">
                  {(['all', 'public', 'hidden'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setEventFilter(f)}
                      className={`px-1.5 py-0.5 rounded ${
                        eventFilter === f
                          ? 'bg-purple-600 text-white'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {f === 'all' ? '全て' : f === 'public' ? '表' : '裏'}
                    </button>
                  ))}
                </div>
              </div>

              {state.archivedEventSummaries.length > 0 && (
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-2 space-y-1 text-[11px] text-slate-400">
                  <div className="font-medium text-slate-300">圧縮済み過去アーカイブ</div>
                  {state.archivedEventSummaries.map((sum, i) => (
                    <p key={i} className="leading-relaxed">
                      {sum}
                    </p>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                {[...filteredEvents].reverse().map((ev) => (
                  <div
                    key={ev.id}
                    className={`rounded-md p-2 text-[11px] border ${
                      ev.visibility === 'hidden'
                        ? 'bg-purple-950/25 border-purple-500/25 text-purple-100'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[10px] opacity-75 mb-0.5">
                      <span>{ev.timestamp}</span>
                      <span
                        className={`px-1 rounded ${
                          ev.visibility === 'hidden'
                            ? 'bg-purple-600/40 text-purple-200'
                            : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        {ev.visibility === 'hidden' ? '裏' : '表'}
                      </span>
                    </div>
                    <p className="leading-snug">{ev.summary}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

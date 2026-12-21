import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  Edit3,
  Globe,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
  optimizeGlobalNotes,
  optimizeUserSettings,
  optimizeWorldSettings,
} from '../../lib/engine/settingOptimizer';
import type { UserTemplate, WorldTemplate } from '../../types/openrouter';
import type { Gender, GenreKey } from '../../types/story';

function genTplId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const GlobalTemplatesSection: React.FC = () => {
  const {
    settings,
    updateSettings,
    saveWorldTemplate,
    deleteWorldTemplate,
    saveUserTemplate,
    deleteUserTemplate,
  } = useSettingsStore();

  // Global notes optimizer state
  const [globalOptLoading, setGlobalOptLoading] = useState(false);
  const [globalOptMsg, setGlobalOptMsg] = useState<string | null>(null);
  const [globalOptErr, setGlobalOptErr] = useState<string | null>(null);
  const [prevGlobalNotes, setPrevGlobalNotes] = useState<string | null>(null);

  // World template edit & optimizer state
  const [editingWorld, setEditingWorld] = useState<WorldTemplate | null>(null);
  const [worldLoreDraft, setWorldLoreDraft] = useState('');
  const [worldOptLoading, setWorldOptLoading] = useState(false);
  const [worldOptMsg, setWorldOptMsg] = useState<string | null>(null);
  const [worldOptErr, setWorldOptErr] = useState<string | null>(null);
  const [prevWorldDraft, setPrevWorldDraft] = useState<{
    tpl: WorldTemplate;
    lore: string;
  } | null>(null);

  // User template edit & optimizer state
  const [editingUser, setEditingUser] = useState<UserTemplate | null>(null);
  const [userOptLoading, setUserOptLoading] = useState(false);
  const [userOptMsg, setUserOptMsg] = useState<string | null>(null);
  const [userOptErr, setUserOptErr] = useState<string | null>(null);
  const [prevUserDraft, setPrevUserDraft] = useState<UserTemplate | null>(null);

  const handleOptimizeGlobal = async () => {
    setGlobalOptLoading(true);
    setGlobalOptErr(null);
    setGlobalOptMsg(null);
    try {
      const before = settings.globalStoryNotes;
      const res = await optimizeGlobalNotes(before);
      setPrevGlobalNotes(before);
      updateSettings({ globalStoryNotes: res.optimizedText });
      setGlobalOptMsg(res.changeNote);
    } catch (err) {
      setGlobalOptErr(err instanceof Error ? err.message : '最適化に失敗しました');
    } finally {
      setGlobalOptLoading(false);
    }
  };

  const openNewWorld = () => {
    setEditingWorld({
      id: genTplId('wtpl'),
      name: '新しい世界観テンプレ',
      genre: 'fantasy',
      synopsis: '',
      worldTime: '04/12 18:00',
      location: 'はじまりの場所',
      openingSummary: '',
      loreLines: [],
      updatedAt: Date.now(),
    });
    setWorldLoreDraft('');
    setWorldOptMsg(null);
    setWorldOptErr(null);
    setPrevWorldDraft(null);
  };

  const openEditWorld = (tpl: WorldTemplate) => {
    setEditingWorld({ ...tpl });
    setWorldLoreDraft(tpl.loreLines.join('\n'));
    setWorldOptMsg(null);
    setWorldOptErr(null);
    setPrevWorldDraft(null);
  };

  const handleOptimizeWorld = async () => {
    if (!editingWorld) return;
    setWorldOptLoading(true);
    setWorldOptErr(null);
    setWorldOptMsg(null);
    try {
      setPrevWorldDraft({ tpl: { ...editingWorld }, lore: worldLoreDraft });
      const res = await optimizeWorldSettings({
        synopsis: editingWorld.synopsis,
        worldTime: editingWorld.worldTime,
        location: editingWorld.location,
        openingSummary: editingWorld.openingSummary,
        loreLines: worldLoreDraft
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
      });
      setEditingWorld({
        ...editingWorld,
        synopsis: res.synopsis,
        worldTime: res.worldTime,
        location: res.location,
        openingSummary: res.openingSummary,
      });
      setWorldLoreDraft(res.loreLines.join('\n'));
      setWorldOptMsg(res.changeNote);
    } catch (err) {
      setWorldOptErr(err instanceof Error ? err.message : '最適化に失敗しました');
    } finally {
      setWorldOptLoading(false);
    }
  };

  const handleSaveWorld = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWorld || !editingWorld.name.trim()) return;
    saveWorldTemplate({
      ...editingWorld,
      name: editingWorld.name.trim(),
      loreLines: worldLoreDraft
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      updatedAt: Date.now(),
    });
    setEditingWorld(null);
  };

  const openNewUser = () => {
    setEditingUser({
      id: genTplId('utpl'),
      name: '新しいユーザー設定テンプレ',
      protagonistName: '主人公',
      gender: 'male',
      description: '',
      skillsText: '',
      notes: '',
      updatedAt: Date.now(),
    });
    setUserOptMsg(null);
    setUserOptErr(null);
    setPrevUserDraft(null);
  };

  const openEditUser = (tpl: UserTemplate) => {
    setEditingUser({ ...tpl });
    setUserOptMsg(null);
    setUserOptErr(null);
    setPrevUserDraft(null);
  };

  const handleOptimizeUser = async () => {
    if (!editingUser) return;
    setUserOptLoading(true);
    setUserOptErr(null);
    setUserOptMsg(null);
    try {
      setPrevUserDraft({ ...editingUser });
      const res = await optimizeUserSettings({
        protagonistName: editingUser.protagonistName,
        gender: editingUser.gender,
        description: editingUser.description,
        skillsText: editingUser.skillsText,
        notes: editingUser.notes,
      });
      setEditingUser({
        ...editingUser,
        protagonistName: res.protagonistName,
        gender: res.gender,
        description: res.description,
        skillsText: res.skillsText,
        notes: res.notes,
      });
      setUserOptMsg(res.changeNote);
    } catch (err) {
      setUserOptErr(err instanceof Error ? err.message : '最適化に失敗しました');
    } finally {
      setUserOptLoading(false);
    }
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || !editingUser.name.trim()) return;
    saveUserTemplate({
      ...editingUser,
      name: editingUser.name.trim(),
      updatedAt: Date.now(),
    });
    setEditingUser(null);
  };

  return (
    <div className="space-y-5">
      {/* 1. Global Story Settings */}
      <section className="rounded-xl bg-slate-900/75 border border-indigo-500/30 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-indigo-200 flex items-center gap-1.5">
            <Globe className="w-4 h-4 text-indigo-400" />
            グローバル設定（すべての物語のデフォルト設定）
          </div>
          <div className="flex items-center gap-1.5">
            {prevGlobalNotes !== null && (
              <button
                type="button"
                onClick={() => {
                  updateSettings({ globalStoryNotes: prevGlobalNotes });
                  setPrevGlobalNotes(null);
                  setGlobalOptMsg(null);
                }}
                className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> 元に戻す
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleOptimizeGlobal()}
              disabled={globalOptLoading || !settings.globalStoryNotes.trim()}
              className="px-2.5 py-1 rounded-md bg-indigo-600/80 hover:bg-indigo-600 disabled:opacity-40 text-[11px] text-white font-medium flex items-center gap-1"
              title="Step 1 AIで情報を削らずに読みやすい形式へ最適化"
            >
              {globalOptLoading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              Step 1 AIで最適化
            </button>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          ここに書いた内容（例：「ユーザーは20歳」「一人称は『俺』」）はすべての物語に自動適用されます。個別の物語設定と競合する場合は、<strong>個別物語側が優先</strong>されます。
        </p>
        <textarea
          rows={4}
          value={settings.globalStoryNotes}
          onChange={(e) => updateSettings({ globalStoryNotes: e.target.value })}
          placeholder="例：&#10;ユーザーは20歳。&#10;主人公の一人称は『俺』。&#10;世界観を問わず、現実的でシビアな描写を基本とする。"
          className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-indigo-500"
        />
        {globalOptMsg && <p className="text-[11px] text-emerald-300">✓ {globalOptMsg}</p>}
        {globalOptErr && <p className="text-[11px] text-rose-400">{globalOptErr}</p>}
      </section>

      {/* 2. World Templates */}
      <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-emerald-400" />
            世界観テンプレート ({settings.worldTemplates.length})
          </div>
          <button
            type="button"
            onClick={openNewWorld}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-emerald-300 flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> 新規作成
          </button>
        </div>

        {editingWorld && (
          <form
            onSubmit={handleSaveWorld}
            className="rounded-lg bg-slate-950 border border-emerald-500/40 p-3 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-300 font-medium">
              <span>世界観テンプレの編集</span>
              <div className="flex items-center gap-1.5">
                {prevWorldDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingWorld(prevWorldDraft.tpl);
                      setWorldLoreDraft(prevWorldDraft.lore);
                      setPrevWorldDraft(null);
                      setWorldOptMsg(null);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 text-[10px] text-slate-300 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> 元に戻す
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleOptimizeWorld()}
                  disabled={worldOptLoading}
                  className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-[11px] text-white flex items-center gap-1"
                >
                  {worldOptLoading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  Step 1 AIで最適化
                </button>
                <button
                  type="button"
                  onClick={() => setEditingWorld(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {worldOptMsg && <p className="text-[11px] text-emerald-300">✓ {worldOptMsg}</p>}
            {worldOptErr && <p className="text-[11px] text-rose-400">{worldOptErr}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">テンプレ名</label>
                <input
                  required
                  value={editingWorld.name}
                  onChange={(e) => setEditingWorld({ ...editingWorld, name: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">ジャンル</label>
                <select
                  value={editingWorld.genre}
                  onChange={(e) =>
                    setEditingWorld({ ...editingWorld, genre: e.target.value as GenreKey })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="fantasy">ファンタジー</option>
                  <option value="modern">現代</option>
                  <option value="scifi">SF</option>
                  <option value="historical">歴史</option>
                  <option value="custom">カスタム</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">開始時刻</label>
                <input
                  value={editingWorld.worldTime}
                  onChange={(e) => setEditingWorld({ ...editingWorld, worldTime: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">開始地点</label>
                <input
                  value={editingWorld.location}
                  onChange={(e) => setEditingWorld({ ...editingWorld, location: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">あらすじ・概要</label>
              <input
                value={editingWorld.synopsis}
                onChange={(e) => setEditingWorld({ ...editingWorld, synopsis: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                世界観台帳（1行に1ルール・雑多に書いて「Step 1 AIで最適化」可）
              </label>
              <textarea
                rows={4}
                value={worldLoreDraft}
                onChange={(e) => setWorldLoreDraft(e.target.value)}
                className="w-full rounded bg-slate-900 border border-slate-700 p-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">冒頭の状況</label>
              <textarea
                rows={2}
                value={editingWorld.openingSummary}
                onChange={(e) =>
                  setEditingWorld({ ...editingWorld, openingSummary: e.target.value })
                }
                className="w-full rounded bg-slate-900 border border-slate-700 p-2 text-xs text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingWorld(null)}
                className="px-3 py-1 rounded bg-slate-800 text-slate-300"
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" /> 保存
              </button>
            </div>
          </form>
        )}

        {settings.worldTemplates.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            保存済みの世界観テンプレはまだありません。各物語の状況ウィンドウ（世界観台帳タブ）からも保存できます。
          </p>
        ) : (
          <div className="space-y-2">
            {settings.worldTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-lg bg-slate-950/75 border border-slate-800 p-2.5 flex items-start justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-slate-100 truncate">{tpl.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {tpl.genre} / {tpl.location} / ルール {tpl.loreLines.length}件
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditWorld(tpl)}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                    title="テンプレ名・内容を編集"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`世界観テンプレ「${tpl.name}」を削除しますか？`)) {
                        deleteWorldTemplate(tpl.id);
                      }
                    }}
                    className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-300"
                    title="削除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. User (Protagonist) Templates */}
      <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <User className="w-4 h-4 text-sky-400" />
            ユーザー（主人公）設定テンプレート ({settings.userTemplates.length})
          </div>
          <button
            type="button"
            onClick={openNewUser}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-sky-300 flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> 新規作成
          </button>
        </div>

        {editingUser && (
          <form
            onSubmit={handleSaveUser}
            className="rounded-lg bg-slate-950 border border-sky-500/40 p-3 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-sky-300 font-medium">
              <span>ユーザー設定テンプレの編集</span>
              <div className="flex items-center gap-1.5">
                {prevUserDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUser(prevUserDraft);
                      setPrevUserDraft(null);
                      setUserOptMsg(null);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 text-[10px] text-slate-300 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> 元に戻す
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleOptimizeUser()}
                  disabled={userOptLoading}
                  className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-[11px] text-white flex items-center gap-1"
                >
                  {userOptLoading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  Step 1 AIで最適化
                </button>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {userOptMsg && <p className="text-[11px] text-emerald-300">✓ {userOptMsg}</p>}
            {userOptErr && <p className="text-[11px] text-rose-400">{userOptErr}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">テンプレ名</label>
                <input
                  required
                  value={editingUser.name}
                  onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">主人公名</label>
                <input
                  value={editingUser.protagonistName}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, protagonistName: e.target.value })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">性別</label>
                <select
                  value={editingUser.gender}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, gender: e.target.value as Gender })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="male">男性</option>
                  <option value="female">女性</option>
                  <option value="other">その他</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                技能（例: 剣術:55, 交渉術:60 ※自然文で書いて最適化も可）
              </label>
              <input
                value={editingUser.skillsText}
                onChange={(e) => setEditingUser({ ...editingUser, skillsText: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">立場・特徴・年齢など</label>
              <textarea
                rows={2}
                value={editingUser.description}
                onChange={(e) => setEditingUser({ ...editingUser, description: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 p-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">補足メモ（任意）</label>
              <input
                value={editingUser.notes}
                onChange={(e) => setEditingUser({ ...editingUser, notes: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-3 py-1 rounded bg-slate-800 text-slate-300"
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" /> 保存
              </button>
            </div>
          </form>
        )}

        {settings.userTemplates.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            保存済みのユーザー設定テンプレはまだありません。各物語の状況ウィンドウ（主人公欄）からも保存できます。
          </p>
        ) : (
          <div className="space-y-2">
            {settings.userTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-lg bg-slate-950/75 border border-slate-800 p-2.5 flex items-start justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-slate-100 truncate">{tpl.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {tpl.protagonistName}（{tpl.gender === 'male' ? '男' : tpl.gender === 'female' ? '女' : '他'}）
                    {tpl.description ? ` / ${tpl.description}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditUser(tpl)}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                    title="テンプレ名・内容を編集"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`ユーザー設定テンプレ「${tpl.name}」を削除しますか？`)) {
                        deleteUserTemplate(tpl.id);
                      }
                    }}
                    className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-300"
                    title="削除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

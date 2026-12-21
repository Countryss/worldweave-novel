import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  GitBranch,
  History,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useStoryStore } from '../../store/useStoryStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { TurnMessage } from '../../types/story';

interface NovelStreamProps {
  readerMode: boolean;
}

/**
 * Renders novel prose with crisp typographic separation between narration and 「dialogue」 lines,
 * matching f.bubblechat.ai's immersive novel mode (not messaging bubbles).
 */
function NovelTextRenderer({
  text,
  fontClass,
  sizeClass,
}: {
  text: string;
  fontClass: string;
  sizeClass: string;
}) {
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <div className={`${fontClass} ${sizeClass} space-y-3.5 leading-[1.95] tracking-[0.02em]`}>
      {paragraphs.map((para, idx) => {
        const isDialogue = para.startsWith('「') || para.startsWith('『');
        return (
          <p
            key={idx}
            className={
              isDialogue
                ? 'text-slate-100 pl-1.5 border-l-2 border-indigo-400/35'
                : 'text-slate-300/95 indent-[1em]'
            }
          >
            {para}
          </p>
        );
      })}
    </div>
  );
}

export const NovelStream: React.FC<NovelStreamProps> = ({ readerMode }) => {
  const {
    activeStory,
    phase,
    phaseDetail,
    streamingText,
    lastError,
    refusalDetected,
    rerollLastTurn,
    editMessageContent,
    rewindToMessage,
    branchFromMessage,
    clearError,
  } = useStoryStore();

  const { settings, getAllPresets } = useSettingsStore();
  const bottomRef = useRef<HTMLDivElement>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [openThoughtIds, setOpenThoughtIds] = useState<Record<string, boolean>>({});
  const [confirmRewindId, setConfirmRewindId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeStory?.messages.length, streamingText, phase]);

  if (!activeStory) return null;

  const fontClass = settings.fontFamily === 'serif' ? 'font-novel' : 'font-sans-novel';
  const sizeClass =
    settings.fontSize === 'sm'
      ? 'text-[14.5px]'
      : settings.fontSize === 'lg'
        ? 'text-[17.5px]'
        : 'text-[16px]';

  const isBusy = phase !== 'idle';

  const toggleThought = (id: string) => {
    setOpenThoughtIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const startEdit = (msg: TurnMessage) => {
    setEditingId(msg.id);
    setEditDraft(msg.content);
  };

  const saveEdit = async () => {
    if (!editingId) return;
    await editMessageContent(editingId, editDraft);
    setEditingId(null);
    setEditDraft('');
  };

  const handleFallbackReroll = async () => {
    const fallbackPreset = getAllPresets().find((p) => p.id === settings.fallbackPresetId);
    if (!fallbackPreset) {
      await rerollLastTurn('step2');
      return;
    }
    await rerollLastTurn('step2', {
      presetId: fallbackPreset.id,
      model: fallbackPreset.model,
      provider: { ...fallbackPreset.provider },
      temperature: fallbackPreset.temperature,
      maxTokens: fallbackPreset.maxTokens,
    });
  };

  const lastAssistantIdx = [...activeStory.messages]
    .map((m, i) => ({ role: m.role, i }))
    .filter((x) => x.role === 'assistant')
    .pop()?.i;

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 scroll-smooth">
      <div className="max-w-3xl mx-auto space-y-7 pb-12">
        {/* Story Opening Header */}
        <header className="pb-5 border-b border-slate-800/80">
          <div className="flex items-center gap-2 text-xs text-indigo-400/90 mb-1.5">
            <span className="uppercase tracking-wider font-medium">{activeStory.genre}</span>
            <span>•</span>
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {activeStory.currentState.worldTime}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-100 tracking-tight">
            {activeStory.title}
          </h1>
          {activeStory.synopsis && (
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">{activeStory.synopsis}</p>
          )}
        </header>

        {/* Empty story hint */}
        {activeStory.messages.length === 0 && !isBusy && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center space-y-2">
            <Sparkles className="w-6 h-6 text-indigo-400 mx-auto" />
            <p className="text-sm text-slate-300">
              物語の準備が整いました。下の入力欄から行動やセリフを入力するか、空のまま「続きを書く」を押して物語を開始してください。
            </p>
            <p className="text-xs text-slate-500">
              記法: 「セリフ」 / *行動・出来事* / #GMへのメタ指示#
            </p>
          </div>
        )}

        {/* Messages rendered as continuous novel stream */}
        {activeStory.messages.map((msg, idx) => {
          // System (Meta correction) message
          if (msg.role === 'system') {
            if (readerMode) return null;
            return (
              <div
                key={msg.id}
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-200/95"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{msg.content}</span>
                  <span className="text-[11px] text-amber-400/70 shrink-0">Turn {msg.turnNumber}</span>
                </div>
              </div>
            );
          }

          // User turn (rendered as subtle inline novel action/dialogue block, NOT a chat bubble)
          if (msg.role === 'user') {
            const visibleSegments = msg.parsedSegments
              ? msg.parsedSegments.filter((s) => s.type !== 'meta')
              : [{ type: 'action' as const, content: msg.content }];

            if (visibleSegments.length === 0 && readerMode) return null;

            return (
              <div key={msg.id} className="group relative">
                {editingId === msg.id ? (
                  <div className="space-y-2 rounded-lg border border-indigo-500/40 bg-slate-900 p-3">
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={3}
                      className="w-full bg-slate-950 text-slate-100 text-sm rounded p-2.5 border border-slate-700 focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1 text-xs rounded bg-slate-800 text-slate-300 hover:bg-slate-700"
                      >
                        キャンセル
                      </button>
                      <button
                        onClick={saveEdit}
                        className="px-3 py-1 text-xs rounded bg-indigo-600 text-white hover:bg-indigo-500 flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" /> 保存
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pl-4 py-1.5 border-l-2 border-slate-600/70 bg-slate-900/35 rounded-r-lg">
                    <div className={`${fontClass} ${sizeClass} space-y-1.5 leading-relaxed`}>
                      {visibleSegments.map((seg, sIdx) =>
                        seg.type === 'dialogue' ? (
                          <p key={sIdx} className="text-indigo-200 font-medium">
                            「{seg.content}」
                          </p>
                        ) : (
                          <p key={sIdx} className="text-slate-400 italic">
                            {seg.content}
                          </p>
                        )
                      )}
                    </div>
                    {!readerMode && (
                      <div className="mt-1.5 flex items-center gap-2 opacity-60 group-hover:opacity-100 transition-opacity">
                        <span className="text-[10px] text-slate-500">
                          {activeStory.protagonist.name}
                        </span>
                        <button
                          onClick={() => startEdit(msg)}
                          className="text-[11px] text-slate-500 hover:text-slate-200 flex items-center gap-0.5"
                          title="入力を編集"
                        >
                          <Edit3 className="w-3 h-3" /> 編集
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          }

          // Assistant turn (Novel prose)
          const isLastAssistant = idx === lastAssistantIdx;
          const thoughtOpen = Boolean(openThoughtIds[msg.id]);

          return (
            <article key={msg.id} className="group space-y-3">
              {/* God Mode ONLY: Step 1 Thinking Summary collapsible */}
              {!readerMode && settings.godMode && msg.thinkingSummary && (
                <div className="rounded-lg border border-purple-500/25 bg-purple-950/20 overflow-hidden">
                  <button
                    onClick={() => toggleThought(msg.id)}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-xs text-purple-300/90 hover:bg-purple-950/40"
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      <Brain className="w-3.5 h-3.5" />
                      GM思考プロセス（神視点）
                    </span>
                    {thoughtOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {thoughtOpen && (
                    <div className="px-3 pb-3 pt-1 text-xs text-purple-200/80 whitespace-pre-wrap border-t border-purple-500/15 leading-relaxed">
                      {msg.thinkingSummary}
                    </div>
                  )}
                </div>
              )}

              {/* Subtle scene/time marker */}
              {!readerMode && msg.elapsedReason && (
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <span className="h-px flex-1 bg-slate-800/80" />
                  <span>{msg.elapsedReason}</span>
                  <span className="h-px flex-1 bg-slate-800/80" />
                </div>
              )}

              {/* Prose body or editor */}
              {editingId === msg.id ? (
                <div className="space-y-2 rounded-lg border border-indigo-500/40 bg-slate-900 p-3">
                  <textarea
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    rows={10}
                    className={`w-full bg-slate-950 text-slate-100 ${fontClass} text-sm leading-relaxed rounded p-3 border border-slate-700 focus:outline-none focus:border-indigo-500`}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 text-xs rounded bg-slate-800 text-slate-300 hover:bg-slate-700"
                    >
                      キャンセル
                    </button>
                    <button
                      onClick={saveEdit}
                      className="px-3 py-1.5 text-xs rounded bg-indigo-600 text-white hover:bg-indigo-500 flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> 本文を保存
                    </button>
                  </div>
                </div>
              ) : (
                <NovelTextRenderer text={msg.content} fontClass={fontClass} sizeClass={sizeClass} />
              )}

              {/* Lightweight action bar below each novel block */}
              {!readerMode && editingId !== msg.id && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/50 text-[11px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <button
                      onClick={() => startEdit(msg)}
                      disabled={isBusy}
                      className="px-2 py-1 rounded hover:bg-slate-800 hover:text-slate-200 flex items-center gap-1 transition-colors disabled:opacity-40"
                    >
                      <Edit3 className="w-3 h-3" /> 編集
                    </button>

                    {isLastAssistant && (
                      <>
                        <button
                          onClick={() => void rerollLastTurn('step2')}
                          disabled={isBusy}
                          className="px-2 py-1 rounded hover:bg-slate-800 hover:text-indigo-300 flex items-center gap-1 transition-colors disabled:opacity-40"
                          title="世界状態はそのままに、描写（Step 2）のみ高速再生成"
                        >
                          <RefreshCw className="w-3 h-3" /> 描写リロール
                        </button>
                        <button
                          onClick={() => void rerollLastTurn('full')}
                          disabled={isBusy}
                          className="px-2 py-1 rounded hover:bg-slate-800 hover:text-purple-300 flex items-center gap-1 transition-colors disabled:opacity-40"
                          title="Step 1（世界シミュレーター）から展開ごと再生成"
                        >
                          <RotateCcw className="w-3 h-3" /> 展開から再生成
                        </button>
                      </>
                    )}

                    <button
                      onClick={() => void branchFromMessage(msg.id)}
                      disabled={isBusy}
                      className="px-2 py-1 rounded hover:bg-slate-800 hover:text-emerald-300 flex items-center gap-1 transition-colors disabled:opacity-40"
                      title="この時点から別ルートの物語として分岐作成"
                    >
                      <GitBranch className="w-3 h-3" /> 分岐
                    </button>

                    {confirmRewindId === msg.id ? (
                      <span className="flex items-center gap-1 bg-rose-950/60 border border-rose-500/40 px-2 py-0.5 rounded text-rose-200">
                        ここまで巻戻す？
                        <button
                          onClick={async () => {
                            await rewindToMessage(msg.id);
                            setConfirmRewindId(null);
                          }}
                          className="font-bold underline hover:text-white ml-1"
                        >
                          実行
                        </button>
                        <button
                          onClick={() => setConfirmRewindId(null)}
                          className="text-slate-400 hover:text-white ml-1"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ) : (
                      !isLastAssistant && (
                        <button
                          onClick={() => setConfirmRewindId(msg.id)}
                          disabled={isBusy}
                          className="px-2 py-1 rounded hover:bg-slate-800 hover:text-rose-300 flex items-center gap-1 transition-colors disabled:opacity-40"
                          title="このターン以降を削除し、台帳もこの時点へ完全復元"
                        >
                          <History className="w-3 h-3" /> 巻戻し
                        </button>
                      )
                    )}
                  </div>

                  <div className="text-[10px] text-slate-600 flex items-center gap-2">
                    <span>T{msg.turnNumber}</span>
                    {msg.providerUsed && <span>{msg.providerUsed}</span>}
                    {msg.usage && <span>{msg.usage.totalTokens.toLocaleString()} tok</span>}
                  </div>
                </div>
              )}
            </article>
          );
        })}

        {/* Live Phase Indicator & Streaming Novel Text */}
        {isBusy && (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 text-xs text-indigo-300 bg-indigo-950/35 border border-indigo-500/25 rounded-lg px-3.5 py-2.5">
              <span className="inline-block w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
              <span>{phaseDetail || '処理中...'}</span>
            </div>
            {streamingText && (
              <div className="opacity-95">
                <NovelTextRenderer
                  text={streamingText}
                  fontClass={fontClass}
                  sizeClass={sizeClass}
                />
              </div>
            )}
          </div>
        )}

        {/* Error & Refusal Fallback Banner */}
        {lastError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/35 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 text-sm text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">{lastError}</p>
              </div>
              <button onClick={clearError} className="text-rose-400 hover:text-rose-200">
                <X className="w-4 h-4" />
              </button>
            </div>
            {refusalDetected && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  onClick={handleFallbackReroll}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  予備モデル/別プロバイダーで即リロール
                </button>
              </div>
            )}
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
};

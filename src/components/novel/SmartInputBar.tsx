import React, { useRef, useState } from 'react';
import { AlertTriangle, FastForward, ShieldAlert, Send, Square, Unlock } from 'lucide-react';
import { useStoryStore } from '../../store/useStoryStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { evaluateBillingGuard } from '../../lib/api/openrouterQuota';

interface SmartInputBarProps {
  onOpenSettings?: () => void;
}

export const SmartInputBar: React.FC<SmartInputBarProps> = ({ onOpenSettings }) => {
  const { activeStory, phase, sendInput, stopGeneration } = useStoryStore();
  const { settings, quotaInfo, unlockPaidUntilReset, switchBothStepsToFree } = useSettingsStore();
  const [text, setText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  if (!activeStory) return null;

  const isBusy = phase !== 'idle';
  const guardEval = evaluateBillingGuard(settings, quotaInfo);
  const isBlocked = guardEval.isChatBlocked;
  const step1FallbackOn = settings.step1.provider.allow_fallbacks;
  const step2FallbackOn = settings.step2.provider.allow_fallbacks;
  const anyFallbackOn = step1FallbackOn || step2FallbackOn;
  const fallbackTargetLabel =
    step1FallbackOn && step2FallbackOn
      ? 'Step 1・2'
      : step1FallbackOn
        ? 'Step 1'
        : 'Step 2';

  /**
   * Wraps currently selected text with prefix/suffix, or inserts pair and places caret inside.
   */
  const insertNotation = (prefix: string, suffix: string) => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${prefix}${suffix}`);
      return;
    }

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = text.slice(start, end);
    const nextValue = text.slice(0, start) + prefix + selected + suffix + text.slice(end);
    setText(nextValue);

    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = selected.length > 0 ? end + prefix.length + suffix.length : start + prefix.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const insertCharacterName = (name: string) => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${name}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const nextValue = text.slice(0, start) + name + text.slice(end);
    setText(nextValue);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + name.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSend = async (forceContinue = false) => {
    if (isBusy || isBlocked) return;
    const payload = forceContinue ? '' : text;
    if (!forceContinue) setText('');
    await sendInput(payload);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl+Enter or Cmd+Enter to send on PC
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSend(false);
    }
  };

  // Characters present in current scene or recently met (excluding confirmed deceased/departed)
  const inactiveNames = new Set(
    activeStory.currentState.characters
      .filter((c) => (c.status ?? 'active') !== 'active' && c.observedStatusKnown !== false)
      .flatMap((c) => [c.name, ...(c.aliases ?? [])])
  );
  const activeNpcNames = Array.from(
    new Set([
      ...activeStory.currentState.observedStatus.activeNpcs.filter((n) => !inactiveNames.has(n)),
      ...activeStory.currentState.characters
        .filter(
          (c) =>
            c.met &&
            !((c.status ?? 'active') !== 'active' && c.observedStatusKnown !== false)
        )
        .slice(0, 5)
        .map((c) => c.name),
    ])
  ).slice(0, 6);

  return (
    <div
      className="shrink-0 border-t border-slate-800/90 bg-[#12151f]/95 backdrop-blur-md px-3 sm:px-6 pt-2"
      style={{ paddingBottom: 'calc(0.65rem + var(--safe-bottom))' }}
    >
      <div className="max-w-3xl mx-auto space-y-2">
        {/* Paid-tier guard banner when chat is locked before paid usage */}
        {isBlocked && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/35 px-3.5 py-2.5 space-y-2">
            <div className="flex items-start gap-2 text-xs text-amber-200 leading-relaxed">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{guardEval.blockReason}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={unlockPaidUntilReset}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Unlock className="w-3.5 h-3.5" />
                ガードを一時解除して有料枠で続ける（09:00 JSTに自動復帰）
              </button>
              {guardEval.isUsingPaidModel && !guardEval.isNearOrAtFreeLimit && (
                <button
                  type="button"
                  onClick={switchBothStepsToFree}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-200 border border-slate-700 text-[11px] font-medium transition-colors"
                >
                  無料モデル (:free) へ切り替える
                </button>
              )}
            </div>
          </div>
        )}

        {/* Small warning badge near chat input when provider fallback is enabled */}
        {anyFallbackOn && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-950/50 hover:bg-amber-900/60 border border-amber-500/40 text-[10px] font-medium text-amber-300 transition-colors"
              title="プロバイダーのフォールバックが有効です（タップして設定を開く）"
            >
              <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
              <span>フォールバックオン（{fallbackTargetLabel}）</span>
            </button>
          </div>
        )}

        {/* One-tap notation & character quick-insert bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          <button
            type="button"
            onClick={() => insertNotation('「', '」')}
            disabled={isBusy || isBlocked}
            className="shrink-0 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-indigo-600/30 border border-slate-700/80 text-xs font-medium text-indigo-200 transition-colors disabled:opacity-40"
            title="セリフを挿入"
          >
            「」 セリフ
          </button>
          <button
            type="button"
            onClick={() => insertNotation('*', '*')}
            disabled={isBusy || isBlocked}
            className="shrink-0 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors disabled:opacity-40"
            title="行動・出来事描写を挿入"
          >
            ** 行動
          </button>
          <button
            type="button"
            onClick={() => insertNotation('#', '#')}
            disabled={isBusy || isBlocked}
            className="shrink-0 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-amber-600/25 border border-slate-700/80 text-xs font-medium text-amber-200 transition-colors disabled:opacity-40"
            title="GMへのメタ指示を挿入"
          >
            ## メタ指示
          </button>

          {activeNpcNames.length > 0 && (
            <span className="text-slate-700 mx-0.5 shrink-0">|</span>
          )}

          {activeNpcNames.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => insertCharacterName(name)}
              disabled={isBusy || isBlocked}
              className="shrink-0 px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-400 hover:text-slate-200 transition-colors disabled:opacity-40"
            >
              {name}
            </button>
          ))}
        </div>

        {/* Input box + action buttons */}
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isBusy || isBlocked}
            rows={2}
            placeholder={
              isBlocked
                ? '有料枠突入防止ガードが作動中です（上のボタンで解除または無料モデルへ切替できます）'
                : '「セリフ」や *行動*、#GMへの修正指示# を入力... (Ctrl+Enterで送信)'
            }
            className="flex-1 resize-none rounded-xl bg-slate-950/90 border border-slate-700/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 max-h-40 leading-relaxed disabled:opacity-50"
          />

          {isBusy ? (
            <button
              type="button"
              onClick={stopGeneration}
              className="shrink-0 h-11 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
              title="生成を停止"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span className="hidden sm:inline">停止</span>
            </button>
          ) : text.trim().length > 0 ? (
            <button
              type="button"
              disabled={isBlocked}
              onClick={() => void handleSend(false)}
              className="shrink-0 h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
              title="送信"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">送信</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isBlocked}
              onClick={() => void handleSend(true)}
              className="shrink-0 h-11 px-3.5 rounded-xl bg-slate-800 hover:bg-indigo-600 disabled:opacity-40 text-slate-200 hover:text-white border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-colors"
              title="空送信でAIに続きを書かせる"
            >
              <FastForward className="w-4 h-4" />
              <span>続きを書く</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

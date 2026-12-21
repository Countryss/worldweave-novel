import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useStoryStore } from '../../store/useStoryStore';

export const ConflictModal: React.FC = () => {
  const { pendingConflicts, resolveConflict } = useStoryStore();

  if (pendingConflicts.length === 0) return null;
  const conflict = pendingConflicts[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#161a26] border border-amber-500/40 p-5 space-y-4 shadow-2xl">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-bold text-amber-200">Gist同期の競合を検出しました</h3>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              物語「<strong>{conflict.storyTitle}</strong>」は、別の端末（PC/スマホ）でも更新されています。どちらを優先しますか？
            </p>
          </div>
        </div>

        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-3 text-[11px] text-slate-400 space-y-1">
          <div>
            ローカル: Rev.{conflict.localRevision} ({new Date(conflict.localUpdatedAt).toLocaleString('ja-JP')})
          </div>
          <div>
            リモート: Rev.{conflict.remoteRevision} ({new Date(conflict.remoteUpdatedAt).toLocaleString('ja-JP')})
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            onClick={() => void resolveConflict(conflict.storyId, 'remote')}
            className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
          >
            リモート（Gist側）を取り込む
          </button>
          <button
            onClick={() => void resolveConflict(conflict.storyId, 'local')}
            className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
          >
            ローカル（この端末）で上書きする
          </button>
          <button
            onClick={() => void resolveConflict(conflict.storyId, 'duplicate')}
            className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            両方を別々の物語として保持する（安全）
          </button>
        </div>
      </div>
    </div>
  );
};

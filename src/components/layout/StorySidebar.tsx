import React from 'react';
import { BookMarked, Plus, Trash2, X } from 'lucide-react';
import { useStoryStore } from '../../store/useStoryStore';

interface StorySidebarProps {
  onNewScenario: () => void;
  onCloseMobile?: () => void;
}

export const StorySidebar: React.FC<StorySidebarProps> = ({
  onNewScenario,
  onCloseMobile,
}) => {
  const { summaries, activeStory, selectStory, deleteStory } = useStoryStore();

  const handleSelect = async (id: string) => {
    await selectStory(id);
    onCloseMobile?.();
  };

  const handleDelete = async (e: React.MouseEvent, id: string, title: string) => {
    e.stopPropagation();
    if (window.confirm(`物語「${title}」を削除しますか？`)) {
      await deleteStory(id);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#11141d] border-r border-slate-800/90 text-slate-200">
      <div className="p-3.5 border-b border-slate-800/90 flex items-center justify-between">
        <span className="text-xs font-bold tracking-wider text-indigo-300 flex items-center gap-1.5">
          <BookMarked className="w-4 h-4" />
          WORLDWEAVE
        </span>
        {onCloseMobile && (
          <button onClick={onCloseMobile} className="p-1 text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-3">
        <button
          onClick={() => {
            onNewScenario();
            onCloseMobile?.();
          }}
          className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Plus className="w-4 h-4" /> 新しい物語を作成
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-1.5">
        {summaries.length === 0 ? (
          <p className="text-xs text-slate-500 px-2 py-4 text-center">
            物語がまだありません
          </p>
        ) : (
          summaries.map((s) => {
            const isActive = activeStory?.id === s.id;
            return (
              <div
                key={s.id}
                onClick={() => void handleSelect(s.id)}
                className={`group rounded-xl p-2.5 cursor-pointer border transition-colors ${
                  isActive
                    ? 'bg-indigo-600/20 border-indigo-500/50 text-slate-100'
                    : 'bg-transparent border-transparent hover:bg-slate-800/60 text-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-xs truncate">{s.title}</div>
                  <button
                    onClick={(e) => void handleDelete(e, s.id, s.title)}
                    className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-0.5 transition-opacity"
                    title="削除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                  <span className="truncate max-w-[65%]">{s.location}</span>
                  <span>{s.turnCount}T</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

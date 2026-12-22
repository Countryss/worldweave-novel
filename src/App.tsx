import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Cloud,
  CloudOff,
  Compass,
  Eye,
  Menu,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import { useStoryStore } from './store/useStoryStore';
import { useSettingsStore } from './store/useSettingsStore';
import { StorySidebar } from './components/layout/StorySidebar';
import { NovelStream } from './components/novel/NovelStream';
import { SmartInputBar } from './components/novel/SmartInputBar';
import { StatusPanel } from './components/status/StatusPanel';
import { NewScenarioModal } from './components/wizard/NewScenarioModal';
import { SettingsModal } from './components/settings/SettingsModal';
import { ConflictModal } from './components/layout/ConflictModal';

export const App: React.FC = () => {
  const {
    activeStory,
    loading,
    syncStatus,
    initialize,
    triggerGistSync,
  } = useStoryStore();
  const { settings, toggleGodMode, refreshQuota } = useSettingsStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileStatusOpen, setMobileStatusOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [readerMode, setReaderMode] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    void initialize();
    void refreshQuota();
  }, [initialize, refreshQuota]);

  useEffect(() => {
    const handleFocus = () => {
      void refreshQuota();
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshQuota]);

  // Auto-retry Gist sync when browser comes back online
  useEffect(() => {
    const handleOnline = () => {
      if (settings.autoSyncGist && settings.gistToken.trim()) {
        void triggerGistSync();
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [settings.autoSyncGist, settings.gistToken, triggerGistSync]);

  const hasApiKey = settings.openRouterApiKey.trim().length > 0;

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-[#0f1117] text-[#e6e8ef]">
      {/* Desktop Left Sidebar */}
      {desktopSidebarOpen && !readerMode && (
        <aside className="hidden lg:block w-60 shrink-0 h-full">
          <StorySidebar onNewScenario={() => setShowWizard(true)} />
        </aside>
      )}

      {/* Mobile Left Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-72 max-w-[82vw] h-full shadow-2xl">
            <StorySidebar
              onNewScenario={() => setShowWizard(true)}
              onCloseMobile={() => setMobileMenuOpen(false)}
            />
          </div>
          <div
            className="flex-1 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Center Main Column (Header + Novel Stream + Input Bar) */}
      <main className="flex-1 flex flex-col min-w-0 h-full">
        {/* Top Bar */}
        <header
          className="shrink-0 h-12 px-3 sm:px-4 border-b border-slate-800/90 bg-[#12151f]/95 backdrop-blur-md flex items-center justify-between gap-2"
          style={{ paddingTop: 'var(--safe-top)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              title="物語一覧"
            >
              <Menu className="w-4 h-4" />
            </button>
            {!readerMode && (
              <button
                onClick={() => setDesktopSidebarOpen((v) => !v)}
                className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                title="サイドバー切替"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}

            <div className="truncate text-sm font-semibold text-slate-100">
              {activeStory ? activeStory.title : 'WorldWeave Novel'}
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Gist Sync Indicator */}
            {settings.gistToken.trim() && (
              <button
                onClick={() => void triggerGistSync()}
                className="p-1.5 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-slate-800 transition-colors"
                title={`Gist同期状態: ${syncStatus}`}
              >
                {syncStatus === 'syncing' ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
                ) : syncStatus === 'offline' || syncStatus === 'error' ? (
                  <CloudOff className="w-4 h-4 text-amber-400" />
                ) : (
                  <Cloud className="w-4 h-4 text-emerald-400" />
                )}
              </button>
            )}

            {/* God Mode Quick Toggle */}
            <button
              onClick={toggleGodMode}
              className={`p-1.5 rounded-lg transition-colors ${
                settings.godMode
                  ? 'bg-purple-600/30 text-purple-300 border border-purple-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
              title={settings.godMode ? '神視点モード: ON' : '神視点モード: OFF'}
            >
              <Eye className="w-4 h-4" />
            </button>

            {/* Reader Mode Toggle */}
            {activeStory && (
              <button
                onClick={() => setReaderMode((v) => !v)}
                className={`p-1.5 rounded-lg transition-colors ${
                  readerMode
                    ? 'bg-indigo-600/30 text-indigo-300 border border-indigo-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
                title="小説リーダーモード切替"
              >
                <BookOpen className="w-4 h-4" />
              </button>
            )}

            {/* Mobile Status Sheet Toggle */}
            {activeStory && !readerMode && (
              <button
                onClick={() => setMobileStatusOpen(true)}
                className="lg:hidden px-2 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-indigo-300 text-xs font-medium flex items-center gap-1"
                title="状況ウィンドウ"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>状況</span>
              </button>
            )}

            {/* Settings */}
            <button
              onClick={() => setShowSettings(true)}
              className={`p-1.5 rounded-lg transition-colors relative ${
                !hasApiKey
                  ? 'text-amber-300 bg-amber-500/15 border border-amber-500/40'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="設定"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
            読み込み中...
          </div>
        ) : activeStory ? (
          <>
            <NovelStream readerMode={readerMode} />
            {!readerMode && <SmartInputBar onOpenSettings={() => setShowSettings(true)} />}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/60 p-7 text-center space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6 text-indigo-400" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-slate-100">WorldWeave Novel</h1>
                <p className="text-xs text-slate-400 leading-relaxed">
                  表の小説描写と裏の自律世界シミュレーションを分離した、Gemma 4（OpenRouter）ベースの小説創作アプリです。
                </p>
              </div>
              <div className="flex flex-col gap-2.5">
                <button
                  onClick={() => setShowWizard(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> 新しい物語をはじめる
                </button>
                <button
                  onClick={() => setShowSettings(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Settings className="w-4 h-4" />
                  {hasApiKey ? '設定・Gist同期を開く' : 'まず OpenRouter APIキーを設定する'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Desktop Right Permanent Status Window */}
      {activeStory && !readerMode && (
        <aside className="hidden lg:block w-80 xl:w-96 shrink-0 h-full border-l border-slate-800/90">
          <StatusPanel />
        </aside>
      )}

      {/* Mobile Status Window Bottom/Right Sheet */}
      {mobileStatusOpen && activeStory && (
        <div className="fixed inset-0 z-40 lg:hidden flex justify-end">
          <div
            className="flex-1 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileStatusOpen(false)}
          />
          <div className="w-[88vw] max-w-sm h-full shadow-2xl border-l border-slate-800">
            <StatusPanel onCloseMobile={() => setMobileStatusOpen(false)} />
          </div>
        </div>
      )}

      {/* Modals */}
      {showWizard && <NewScenarioModal onClose={() => setShowWizard(false)} />}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      <ConflictModal />
    </div>
  );
};

export default App;

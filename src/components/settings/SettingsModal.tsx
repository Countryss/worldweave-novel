import React, { useState } from 'react';
import {
  AlertCircle,
  Cloud,
  Copy,
  Download,
  Eye,
  Key,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Upload,
  X,
} from 'lucide-react';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useStoryStore } from '../../store/useStoryStore';
import {
  exportStoryAsJson,
  exportStoryAsMarkdown,
  parseImportedStoryJson,
} from '../../lib/storage/db';
import {
  decryptSettingsBundle,
  encryptSettingsBundle,
} from '../../lib/crypto/settingsExport';

interface SettingsModalProps {
  onClose: () => void;
}

type SettingsTab = 'ai' | 'sync' | 'display';

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const {
    settings,
    updateSettings,
    updateStepConfig,
    applyPresetToStep,
    getAllPresets,
    importSettings,
  } = useSettingsStore();

  const {
    activeStory,
    syncStatus,
    syncError,
    lastSyncedAt,
    triggerGistSync,
    createStory,
  } = useStoryStore();

  const [tab, setTab] = useState<SettingsTab>('ai');
  const [passphrase, setPassphrase] = useState('');
  const [bundleText, setBundleText] = useState('');
  const [bundleMsg, setBundleMsg] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const presets = getAllPresets();

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportStoryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const story = parseImportedStoryJson(text);
      await createStory(story);
      setImportMsg(`「${story.title}」をインポートしました。`);
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'インポートに失敗しました');
    }
  };

  const handleEncryptSettings = async () => {
    try {
      const enc = await encryptSettingsBundle(settings, passphrase);
      setBundleText(enc);
      await navigator.clipboard?.writeText(enc).catch(() => {});
      setBundleMsg('暗号化テキストを生成しクリップボードへコピーしました。スマホ側で貼り付けて復号してください。');
    } catch (err) {
      setBundleMsg(err instanceof Error ? err.message : '暗号化に失敗しました');
    }
  };

  const handleDecryptSettings = async () => {
    try {
      const dec = await decryptSettingsBundle(bundleText, passphrase);
      importSettings(dec);
      setBundleMsg('設定（APIキー・Gist設定含む）を復元しました！');
      setBundleText('');
    } catch (err) {
      setBundleMsg(err instanceof Error ? err.message : '復号に失敗しました');
    }
  };

  const totalCostJpy = activeStory
    ? Math.round(activeStory.totalUsage.estimatedCostUsd * 155 * 10) / 10
    : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6">
      <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl bg-[#141824] border border-slate-700/80 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-indigo-400" />
            設定・同期・モデル構成
          </h2>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 px-5 pt-3 pb-2 border-b border-slate-800/80 bg-slate-900/40">
          {(
            [
              { id: 'ai', label: 'AI・プロバイダー' },
              { id: 'sync', label: 'Gist同期・移行' },
              { id: 'display', label: '表示・神視点' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`py-2 text-xs font-medium rounded-lg transition-colors ${
                tab === t.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {tab === 'ai' && (
            <>
              {/* OpenRouter API Key */}
              <section className="space-y-2">
                <label className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-indigo-400" />
                  OpenRouter APIキー（ブラウザ内 localStorage のみに保存）
                </label>
                <input
                  type="password"
                  value={settings.openRouterApiKey}
                  onChange={(e) => updateSettings({ openRouterApiKey: e.target.value })}
                  placeholder="sk-or-v1-..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 font-mono"
                />
                <div className="rounded-lg bg-amber-950/30 border border-amber-500/30 p-2.5 text-[11px] text-amber-200/90 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>プライバシー注意：</strong>OpenRouter の無料枠（<code>:free</code>）はプロバイダー側でプロンプトが学習・ログ保存される場合があります。NSFW創作のプライバシーを重視する場合は有料枠＋OpenRouterアカウント設定で「Zero Data Retention / ログ無効」を推奨します。
                  </span>
                </div>
              </section>

              {/* Step 1 & Step 2 Separate Model Config */}
              {(['step1', 'step2'] as const).map((stepKey) => {
                const cfg = settings[stepKey];
                const title =
                  stepKey === 'step1'
                    ? 'Step 1：世界シミュレーター（論理・JSON判定）'
                    : 'Step 2：小説ライター（本文描写・NSFW）';
                return (
                  <section
                    key={stepKey}
                    className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3"
                  >
                    <div className="font-semibold text-slate-200">{title}</div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">プリセット選択</label>
                        <select
                          value={cfg.presetId}
                          onChange={(e) => applyPresetToStep(stepKey, e.target.value)}
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                        >
                          {presets.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">モデルID</label>
                        <input
                          value={cfg.model}
                          onChange={(e) => updateStepConfig(stepKey, { model: e.target.value })}
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          優先プロバイダー (provider.order / カンマ区切り)
                        </label>
                        <input
                          value={cfg.provider.order.join(', ')}
                          onChange={(e) =>
                            updateStepConfig(stepKey, {
                              provider: {
                                ...cfg.provider,
                                order: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            })
                          }
                          placeholder="DeepInfra, Novita, Featherless"
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          除外プロバイダー (provider.ignore)
                        </label>
                        <input
                          value={cfg.provider.ignore.join(', ')}
                          onChange={(e) =>
                            updateStepConfig(stepKey, {
                              provider: {
                                ...cfg.provider,
                                ignore: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            })
                          }
                          placeholder="Google AI Studio, Google Vertex"
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 items-center">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Temperature ({cfg.temperature})
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.05}
                          value={cfg.temperature}
                          onChange={(e) =>
                            updateStepConfig(stepKey, { temperature: Number(e.target.value) })
                          }
                          className="w-full accent-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Max Tokens</label>
                        <input
                          type="number"
                          min={256}
                          max={16000}
                          value={cfg.maxTokens}
                          onChange={(e) =>
                            updateStepConfig(stepKey, { maxTokens: Number(e.target.value) || 2400 })
                          }
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-slate-300 pt-4 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfg.provider.allow_fallbacks}
                          onChange={(e) =>
                            updateStepConfig(stepKey, {
                              provider: { ...cfg.provider, allow_fallbacks: e.target.checked },
                            })
                          }
                          className="accent-indigo-500"
                        />
                        フォールバック許可
                      </label>
                    </div>
                  </section>
                );
              })}

              {/* Fallback Preset & NSFW Prefill */}
              <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
                <div className="font-semibold text-slate-200">NSFW寛容化・拒否時フォールバック設定</div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    拒否応答時のワンタップ切替先（予備モデルプリセット）
                  </label>
                  <select
                    value={settings.fallbackPresetId}
                    onChange={(e) => updateSettings({ fallbackPresetId: e.target.value })}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.enableAssistantPrefill}
                    onChange={(e) =>
                      updateSettings({ enableAssistantPrefill: e.target.checked })
                    }
                    className="accent-indigo-500"
                  />
                  Assistant Prefill を有効にする（対応プロバイダーでの描写拒否を緩和）
                </label>

                {settings.enableAssistantPrefill && (
                  <input
                    value={settings.assistantPrefillText}
                    onChange={(e) => updateSettings({ assistantPrefillText: e.target.value })}
                    placeholder="例：空気が張り詰める中、"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  />
                )}
              </section>

              {/* Custom System Prompts */}
              <section className="space-y-2">
                <div className="font-semibold text-slate-200">カスタムシステムプロンプト（空欄で標準を使用）</div>
                <textarea
                  rows={3}
                  value={settings.customStep1Prompt}
                  onChange={(e) => updateSettings({ customStep1Prompt: e.target.value })}
                  placeholder="Step 1（世界シミュレーター）カスタムプロンプト上書き..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-slate-200"
                />
                <textarea
                  rows={3}
                  value={settings.customStep2Prompt}
                  onChange={(e) => updateSettings({ customStep2Prompt: e.target.value })}
                  placeholder="Step 2（小説ライター）カスタムプロンプト上書き..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-slate-200"
                />
              </section>
            </>
          )}

          {tab === 'sync' && (
            <>
              {/* Private GitHub Gist Sync */}
              <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Cloud className="w-4 h-4 text-sky-400" />
                    非公開 GitHub Gist 自動同期（PC ⇔ スマホ）
                  </span>
                  <button
                    type="button"
                    onClick={() => void triggerGistSync()}
                    disabled={!settings.gistToken.trim() || syncStatus === 'syncing'}
                    className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-medium flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                    今すぐ同期
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    GitHub Personal Access Token（<code>gist</code> スコープのみ付与）
                  </label>
                  <input
                    type="password"
                    value={settings.gistToken}
                    onChange={(e) => updateSettings({ gistToken: e.target.value })}
                    placeholder="ghp_... または github_pat_..."
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 font-mono"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      同期先 Gist ID（空欄なら自動検索／新規非公開作成）
                    </label>
                    <input
                      value={settings.gistId}
                      onChange={(e) => updateSettings({ gistId: e.target.value })}
                      placeholder="自動検出されます"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-slate-300 pt-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.autoSyncGist}
                      onChange={(e) => updateSettings({ autoSyncGist: e.target.checked })}
                      className="accent-sky-500"
                    />
                    ターン完了時に自動同期する
                  </label>
                </div>

                {lastSyncedAt && (
                  <p className="text-[11px] text-emerald-400">
                    最終同期: {new Date(lastSyncedAt).toLocaleString('ja-JP')}
                  </p>
                )}
                {syncError && (
                  <p className="text-[11px] text-rose-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {syncError}
                  </p>
                )}
              </section>

              {/* Story Backup Export / Import */}
              <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-2.5">
                <div className="font-semibold text-slate-200">物語データの書き出し・読み込み</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!activeStory}
                    onClick={() =>
                      activeStory &&
                      downloadFile(
                        `${activeStory.title}.worldweave.json`,
                        exportStoryAsJson(activeStory),
                        'application/json'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> JSONバックアップ
                  </button>
                  <button
                    type="button"
                    disabled={!activeStory}
                    onClick={() =>
                      activeStory &&
                      downloadFile(
                        `${activeStory.title}.md`,
                        exportStoryAsMarkdown(activeStory),
                        'text/markdown'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> 小説本文 (.md)
                  </button>
                  <label className="px-3 py-1.5 rounded-lg bg-indigo-600/80 hover:bg-indigo-600 text-white flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> JSONインポート
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleImportStoryFile}
                      className="hidden"
                    />
                  </label>
                </div>
                {importMsg && <p className="text-[11px] text-indigo-300">{importMsg}</p>}
              </section>

              {/* Encrypted Settings Transfer (PC <-> Mobile) */}
              <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-2.5">
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  暗号化設定移行（PC ⇔ スマホでAPIキー・PATを安全に一括コピー）
                </div>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="任意のパスフレーズ（4文字以上）"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-slate-100"
                />
                <textarea
                  rows={3}
                  value={bundleText}
                  onChange={(e) => setBundleText(e.target.value)}
                  placeholder="暗号化データの生成結果、または移行先で貼り付ける暗号化データ..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-[11px] font-mono text-slate-300"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleEncryptSettings()}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" /> 暗号化してコピー
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDecryptSettings()}
                    disabled={!bundleText.trim()}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200"
                  >
                    貼り付けた設定を復号・適用
                  </button>
                </div>
                {bundleMsg && <p className="text-[11px] text-emerald-300">{bundleMsg}</p>}
              </section>
            </>
          )}

          {tab === 'display' && (
            <>
              {/* God Mode Toggle */}
              <section className="rounded-xl bg-purple-950/25 border border-purple-500/30 p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-purple-200 flex items-center gap-1.5">
                    <Eye className="w-4 h-4" />
                    神視点（デバッグ）モード
                  </div>
                  <p className="text-[11px] text-purple-300/80 mt-1">
                    ONにすると、通常非表示の「真の出来事ログ」「因果・予測台帳」「キャラの本音・裏所在」「Step 1思考プロセス」を閲覧・編集できます。
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.godMode}
                  onChange={(e) => updateSettings({ godMode: e.target.checked })}
                  className="w-5 h-5 accent-purple-500 shrink-0 cursor-pointer"
                />
              </section>

              {/* Typography */}
              <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
                <div className="font-semibold text-slate-200">小説ビュー表示設定</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">書体</label>
                    <select
                      value={settings.fontFamily}
                      onChange={(e) =>
                        updateSettings({ fontFamily: e.target.value as 'serif' | 'sans' })
                      }
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                    >
                      <option value="serif">明朝体（小説向け）</option>
                      <option value="sans">ゴシック体</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">文字サイズ</label>
                    <select
                      value={settings.fontSize}
                      onChange={(e) =>
                        updateSettings({ fontSize: e.target.value as 'sm' | 'base' | 'lg' })
                      }
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                    >
                      <option value="sm">小</option>
                      <option value="base">標準</option>
                      <option value="lg">大</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    記号なし入力のデフォルト解釈
                  </label>
                  <select
                    value={settings.defaultPlainTextType}
                    onChange={(e) =>
                      updateSettings({
                        defaultPlainTextType: e.target.value as 'action' | 'dialogue',
                      })
                    }
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="action">行動・出来事描写（*〇〇* 扱い）</option>
                    <option value="dialogue">セリフ（「〇〇」扱い）</option>
                  </select>
                </div>
              </section>

              {/* Cost Monitoring */}
              {activeStory && (
                <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-1.5">
                  <div className="font-semibold text-slate-200">現在の物語のトークン・推定利用額</div>
                  <div className="text-slate-300">
                    累計トークン: {activeStory.totalUsage.totalTokens.toLocaleString()} tok（入力:{' '}
                    {activeStory.totalUsage.promptTokens.toLocaleString()} / 出力:{' '}
                    {activeStory.totalUsage.completionTokens.toLocaleString()}）
                  </div>
                  <div className="text-emerald-400 font-semibold">
                    推定コスト: 約 ¥{totalCostJpy}（\$
                    {activeStory.totalUsage.estimatedCostUsd.toFixed(4)}）
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

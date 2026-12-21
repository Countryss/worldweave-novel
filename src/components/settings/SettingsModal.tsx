import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  Key,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Unlock,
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
import { evaluateBillingGuard, fetchOpenRouterKeyQuota } from '../../lib/api/openrouterQuota';
import { GlobalTemplatesSection } from './GlobalTemplatesSection';

interface SettingsModalProps {
  onClose: () => void;
}

type SettingsTab = 'ai' | 'global' | 'sync' | 'display';

function formatKeyPreview(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '未設定';
  if (trimmed.length <= 14) return `${trimmed.slice(0, 4)}...（${trimmed.length}文字）`;
  return `${trimmed.slice(0, 10)}...${trimmed.slice(-4)}（${trimmed.length}文字）`;
}

function splitCsvList(text: string): string[] {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const {
    settings,
    quotaInfo,
    quotaLoading,
    quotaError,
    updateSettings,
    updateStepConfig,
    updateBillingGuard,
    applyPresetToStep,
    switchBothStepsToFree,
    getAllPresets,
    importSettings,
    refreshQuota,
    unlockPaidUntilReset,
    relockPaidGuard,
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

  // Autofill-proof local drafts for sensitive keys & comma-separated provider lists
  const [orKeyDraft, setOrKeyDraft] = useState(settings.openRouterApiKey);
  const [showOrKey, setShowOrKey] = useState(false);
  const [orKeyTestStatus, setOrKeyTestStatus] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [orKeyTestMsg, setOrKeyTestMsg] = useState<string | null>(null);

  const [gistTokenDraft, setGistTokenDraft] = useState(settings.gistToken);
  const [showGistToken, setShowGistToken] = useState(false);

  const [providerDrafts, setProviderDrafts] = useState({
    step1Order: settings.step1.provider.order.join(', '),
    step1Ignore: settings.step1.provider.ignore.join(', '),
    step2Order: settings.step2.provider.order.join(', '),
    step2Ignore: settings.step2.provider.ignore.join(', '),
  });

  // Keep provider drafts synced if user switches preset
  useEffect(() => {
    setProviderDrafts({
      step1Order: settings.step1.provider.order.join(', '),
      step1Ignore: settings.step1.provider.ignore.join(', '),
      step2Order: settings.step2.provider.order.join(', '),
      step2Ignore: settings.step2.provider.ignore.join(', '),
    });
  }, [settings.step1.presetId, settings.step2.presetId]);

  // Keep key drafts synced when settings are decrypted/imported
  useEffect(() => {
    setOrKeyDraft(settings.openRouterApiKey);
  }, [settings.openRouterApiKey]);

  useEffect(() => {
    setGistTokenDraft(settings.gistToken);
  }, [settings.gistToken]);

  useEffect(() => {
    void refreshQuota();
  }, [refreshQuota]);

  const commitAllDrafts = () => {
    updateSettings({
      openRouterApiKey: orKeyDraft,
      gistToken: gistTokenDraft,
    });
    updateStepConfig('step1', {
      provider: {
        ...settings.step1.provider,
        order: splitCsvList(providerDrafts.step1Order),
        ignore: splitCsvList(providerDrafts.step1Ignore),
      },
    });
    updateStepConfig('step2', {
      provider: {
        ...settings.step2.provider,
        order: splitCsvList(providerDrafts.step2Order),
        ignore: splitCsvList(providerDrafts.step2Ignore),
      },
    });
  };

  const handleSaveAndTestOrKey = async () => {
    updateSettings({ openRouterApiKey: orKeyDraft });
    const savedKey = useSettingsStore.getState().settings.openRouterApiKey;
    setOrKeyDraft(savedKey);

    if (!savedKey) {
      setOrKeyTestStatus('idle');
      setOrKeyTestMsg('OpenRouter APIキーをクリアしました。');
      return;
    }

    setOrKeyTestStatus('testing');
    setOrKeyTestMsg(null);
    try {
      await fetchOpenRouterKeyQuota(savedKey);
      await refreshQuota();
      setOrKeyTestStatus('ok');
      setOrKeyTestMsg(`保存＆接続確認OK（${formatKeyPreview(savedKey)}）`);
    } catch (err) {
      setOrKeyTestStatus('error');
      setOrKeyTestMsg(
        `保存しましたが接続テストに失敗しました: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  };

  const presets = getAllPresets();
  const guardEval = evaluateBillingGuard(settings, quotaInfo);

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
          <button
            onClick={() => {
              commitAllDrafts();
              onClose();
            }}
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 px-5 pt-3 pb-2 border-b border-slate-800/80 bg-slate-900/40">
          {(
            [
              { id: 'ai', label: 'AI・プロバイダー' },
              { id: 'global', label: 'グローバル・テンプレ' },
              { id: 'sync', label: 'Gist同期・移行' },
              { id: 'display', label: '表示・課金・神視点' },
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
          {tab === 'global' && <GlobalTemplatesSection />}
          {tab === 'ai' && (
            <>
              {/* OpenRouter API Key */}
              <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-indigo-400" />
                    OpenRouter APIキー（ブラウザ内 localStorage のみに保存）
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">
                    保存中: {formatKeyPreview(settings.openRouterApiKey)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    name="ww_or_api_key_field"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    value={orKeyDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOrKeyDraft(val);
                      updateSettings({ openRouterApiKey: val });
                    }}
                    placeholder="sk-or-v1-..."
                    className={`flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-500 ${
                      showOrKey ? '' : 'mask-secret'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowOrKey((v) => !v)}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 shrink-0"
                    title={showOrKey ? 'キーを隠す' : 'キーを表示して確認'}
                  >
                    {showOrKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  {orKeyDraft && (
                    <button
                      type="button"
                      onClick={() => {
                        setOrKeyDraft('');
                        updateSettings({ openRouterApiKey: '' });
                        setOrKeyTestStatus('idle');
                        setOrKeyTestMsg('OpenRouter APIキーをクリアしました。');
                      }}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-200 border border-slate-700 shrink-0"
                      title="キーをクリア"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveAndTestOrKey()}
                    disabled={orKeyTestStatus === 'testing'}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-medium flex items-center gap-1.5"
                  >
                    {orKeyTestStatus === 'testing' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    保存＆接続テスト
                  </button>
                  {orKeyTestMsg && (
                    <span
                      className={`text-[11px] ${
                        orKeyTestStatus === 'ok'
                          ? 'text-emerald-400'
                          : orKeyTestStatus === 'error'
                            ? 'text-rose-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {orKeyTestMsg}
                    </span>
                  )}
                </div>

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
                const orderKey = stepKey === 'step1' ? 'step1Order' : 'step2Order';
                const ignoreKey = stepKey === 'step1' ? 'step1Ignore' : 'step2Ignore';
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
                          value={providerDrafts[orderKey]}
                          onChange={(e) => {
                            const val = e.target.value;
                            setProviderDrafts((prev) => ({ ...prev, [orderKey]: val }));
                          }}
                          onBlur={() =>
                            updateStepConfig(stepKey, {
                              provider: {
                                ...cfg.provider,
                                order: splitCsvList(providerDrafts[orderKey]),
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
                          value={providerDrafts[ignoreKey]}
                          onChange={(e) => {
                            const val = e.target.value;
                            setProviderDrafts((prev) => ({ ...prev, [ignoreKey]: val }));
                          }}
                          onBlur={() =>
                            updateStepConfig(stepKey, {
                              provider: {
                                ...cfg.provider,
                                ignore: splitCsvList(providerDrafts[ignoreKey]),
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
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-slate-400">
                      GitHub Personal Access Token（<code>gist</code> スコープのみ付与）
                    </label>
                    <span className="text-[10px] text-slate-500 font-mono">
                      保存中: {formatKeyPreview(settings.gistToken)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      name="ww_gist_pat_field"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-lpignore="true"
                      data-1p-ignore="true"
                      value={gistTokenDraft}
                      onChange={(e) => {
                        const val = e.target.value;
                        setGistTokenDraft(val);
                        updateSettings({ gistToken: val });
                      }}
                      placeholder="ghp_... または github_pat_..."
                      className={`flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-sky-500 ${
                        showGistToken ? '' : 'mask-secret'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowGistToken((v) => !v)}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 shrink-0"
                      title={showGistToken ? 'トークンを隠す' : 'トークンを表示'}
                    >
                      {showGistToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                    {gistTokenDraft && (
                      <button
                        type="button"
                        onClick={() => {
                          setGistTokenDraft('');
                          updateSettings({ gistToken: '' });
                        }}
                        className="p-2 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-200 border border-slate-700 shrink-0"
                        title="トークンをクリア"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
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

              {/* Free-tier Quota, Auto-stop Guard, Paid Spend & Current Story Cost */}
              <section className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-100">
                    無料枠・利用額 ＆ 有料枠突入防止ガード
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshQuota()}
                    disabled={quotaLoading || !settings.openRouterApiKey.trim()}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${quotaLoading ? 'animate-spin' : ''}`} />
                    最新取得
                  </button>
                </div>

                {/* 1. Free-tier usage % & progress bar */}
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300 font-medium">本日の無料枠（:free）使用率</span>
                    <span
                      className={`font-bold ${
                        guardEval.freePercent >= 90
                          ? 'text-rose-400'
                          : guardEval.freePercent >= 70
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                      }`}
                    >
                      {guardEval.freePercent}%（{guardEval.freeUsed} / {guardEval.freeLimit} 回）
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        guardEval.freePercent >= 90
                          ? 'bg-rose-500'
                          : guardEval.freePercent >= 70
                            ? 'bg-amber-400'
                            : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, guardEval.freePercent)}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
                    <span>
                      残り {guardEval.freeRemaining} リクエスト（約{' '}
                      {Math.floor(guardEval.freeRemaining / 2)} ターン分）
                    </span>
                    <span className="flex items-center gap-1 text-indigo-300">
                      <Clock className="w-3 h-3" />
                      リセット: {guardEval.resetInfo.jstLabel}（{guardEval.resetInfo.remainingText}）
                    </span>
                  </div>
                  {guardEval.source === 'local' && (
                    <div className="text-[10px] text-slate-500">
                      ※APIから日次無料回数が未返却のためローカル計測を表示中（日次上限目安: {guardEval.freeLimit}回）
                    </div>
                  )}
                </div>

                {/* 2. Paid-tier stop guard switch (auto-reactivates on reset) */}
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                        {guardEval.guardEnabled ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-slate-500" />
                        )}
                        有料枠突入寸前でチャットを自動停止する
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        ONのとき、無料枠残り2回以下または有料モデル選択時に送信をブロックします。一時解除しても、毎日 09:00 JST（無料枠リセット時）に自動で再有効化されます。
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.billingGuard.stopBeforePaidEnabled}
                      onChange={(e) =>
                        updateBillingGuard({
                          stopBeforePaidEnabled: e.target.checked,
                          paidOverrideUtcDate: e.target.checked
                            ? settings.billingGuard.paidOverrideUtcDate
                            : null,
                        })
                      }
                      className="w-5 h-5 accent-emerald-500 shrink-0 cursor-pointer mt-0.5"
                    />
                  </div>

                  {/* Current guard status & quick toggle buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
                    {!guardEval.guardEnabled ? (
                      <span className="text-slate-400">状態: ガードOFF（有料枠での利用を常時許可）</span>
                    ) : guardEval.isTemporarilyUnlocked ? (
                      <>
                        <span className="text-amber-300 font-medium">
                          状態: 一時解除中（有料枠で続行可能／次回 09:00 JST に自動再有効化）
                        </span>
                        <button
                          type="button"
                          onClick={relockPaidGuard}
                          className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-medium"
                        >
                          今すぐガードを再有効化
                        </button>
                      </>
                    ) : guardEval.isChatBlocked ? (
                      <>
                        <span className="text-rose-300 font-medium">
                          状態: 停止中（有料枠突入をブロック中）
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={unlockPaidUntilReset}
                            className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium flex items-center gap-1"
                          >
                            <Unlock className="w-3 h-3" />
                            一時解除して有料枠で続ける
                          </button>
                          {guardEval.isUsingPaidModel && (
                            <button
                              type="button"
                              onClick={switchBothStepsToFree}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-200 border border-slate-700"
                            >
                              無料(:free)へ切替
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <span className="text-emerald-400 font-medium">
                        状態: 有効（無料枠内で安全に動作中）
                      </span>
                    )}
                  </div>
                </div>

                {/* 3. OpenRouter Live Paid Spend (USD & JPY) */}
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 space-y-2">
                  <div className="font-medium text-slate-200">
                    有料枠の実利用額（OpenRouter APIキー集計）
                  </div>
                  {quotaInfo ? (
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-md bg-slate-900/90 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">本日 (UTC)</div>
                        <div className="text-sm font-bold text-emerald-400 mt-0.5">
                          ¥{(quotaInfo.usageDailyUsd * 155).toFixed(1)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          ${quotaInfo.usageDailyUsd.toFixed(4)}
                        </div>
                      </div>
                      <div className="rounded-md bg-slate-900/90 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">今月</div>
                        <div className="text-sm font-bold text-sky-400 mt-0.5">
                          ¥{(quotaInfo.usageMonthlyUsd * 155).toFixed(1)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          ${quotaInfo.usageMonthlyUsd.toFixed(4)}
                        </div>
                      </div>
                      <div className="rounded-md bg-slate-900/90 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">累計</div>
                        <div className="text-sm font-bold text-slate-200 mt-0.5">
                          ¥{(quotaInfo.usageTotalUsd * 155).toFixed(1)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          ${quotaInfo.usageTotalUsd.toFixed(4)}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      {settings.openRouterApiKey.trim()
                        ? quotaError || '「最新取得」を押すとOpenRouterの実利用額を表示します。'
                        : 'OpenRouter APIキーを設定すると実利用額を自動表示します。'}
                    </p>
                  )}
                  {quotaInfo && quotaInfo.keyLimitUsd !== null && (
                    <div className="text-[11px] text-slate-400">
                      APIキー上限残高: ${quotaInfo.keyLimitRemainingUsd?.toFixed(4) ?? '0.0000'} / $
                      {quotaInfo.keyLimitUsd.toFixed(2)}
                    </div>
                  )}
                </div>

                {/* 4. Current Story Token & Estimated Cost */}
                {activeStory && (
                  <div className="pt-2 border-t border-slate-800/80 space-y-1">
                    <div className="font-medium text-slate-300">現在の物語のトークン・推定利用額</div>
                    <div className="text-slate-400">
                      累計トークン: {activeStory.totalUsage.totalTokens.toLocaleString()} tok（入力:{' '}
                      {activeStory.totalUsage.promptTokens.toLocaleString()} / 出力:{' '}
                      {activeStory.totalUsage.completionTokens.toLocaleString()}）
                    </div>
                    <div className="text-emerald-400 font-semibold">
                      この物語の推定コスト: 約 ¥{totalCostJpy}（$
                      {activeStory.totalUsage.estimatedCostUsd.toFixed(4)}）
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {/* Footer with explicit commit & close */}
        <div className="shrink-0 px-5 py-3 border-t border-slate-800 bg-slate-900/60 flex items-center justify-between gap-3">
          <span className="text-[11px] text-emerald-400/90 flex items-center gap-1">
            <Check className="w-3.5 h-3.5" />
            変更はこのブラウザに自動保存されます
          </span>
          <button
            type="button"
            onClick={() => {
              commitAllDrafts();
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
          >
            設定を確定して閉じる
          </button>
        </div>
      </div>
    </div>
  );
};

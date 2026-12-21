import type { AppSettings, BillingGuardSettings } from '../../types/openrouter';

export interface OpenRouterKeyQuota {
  /** Free tier daily requests from OpenRouter API (null if omitted by API) */
  freeUsed: number | null;
  freeLimit: number | null;
  freeRemaining: number | null;
  /** Paid credit spend in USD reported by OpenRouter */
  usageDailyUsd: number;
  usageWeeklyUsd: number;
  usageMonthlyUsd: number;
  usageTotalUsd: number;
  /** Optional per-key spending cap in USD */
  keyLimitUsd: number | null;
  keyLimitRemainingUsd: number | null;
  keyLimitReset: string | null;
  isFreeTier: boolean;
  fetchedAt: number;
}

export interface ResetCountdownInfo {
  utcDateKey: string;
  nextResetDate: Date;
  jstLabel: string;
  remainingText: string;
}

export interface BillingGuardEvaluation {
  freeUsed: number;
  freeLimit: number;
  freeRemaining: number;
  freePercent: number;
  source: 'api' | 'local';
  resetInfo: ResetCountdownInfo;
  guardEnabled: boolean;
  isTemporarilyUnlocked: boolean;
  isUsingPaidModel: boolean;
  isNearOrAtFreeLimit: boolean;
  isChatBlocked: boolean;
  blockReason: string | null;
}

export function getUtcDateKey(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes next OpenRouter daily free-tier reset (00:00 UTC = 09:00 JST).
 */
export function getNextUtcResetInfo(now: Date = new Date()): ResetCountdownInfo {
  const utcDateKey = getUtcDateKey(now);
  const nextResetMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  const nextResetDate = new Date(nextResetMs);
  const diffMs = Math.max(0, nextResetMs - now.getTime());
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  // Format in JST (UTC+9) explicitly so it is always clear for Japanese users
  const jstFormatter = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return {
    utcDateKey,
    nextResetDate,
    jstLabel: `${jstFormatter.format(nextResetDate)} JST（毎日 09:00）`,
    remainingText: `あと ${hours}時間${minutes}分`,
  };
}

export function isFreeModelId(modelId: string): boolean {
  const normalized = modelId.trim().toLowerCase();
  return normalized.endsWith(':free') || normalized === 'openrouter/free';
}

/**
 * Fetches live quota & spend from OpenRouter GET /api/v1/key (costs 0 credits/quota).
 */
export async function fetchOpenRouterKeyQuota(apiKey: string): Promise<OpenRouterKeyQuota> {
  if (!apiKey.trim()) {
    throw new Error('OpenRouter APIキーが未設定です。');
  }

  const res = await fetch('https://openrouter.ai/api/v1/key', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
    },
  });

  if (!res.ok) {
    throw new Error(`OpenRouter残高取得エラー (HTTP ${res.status})`);
  }

  const json = await res.json();
  const data = json?.data ?? json ?? {};
  const freeObj = data.free_model_daily_requests;

  const freeLimit =
    typeof freeObj?.limit === 'number'
      ? freeObj.limit
      : typeof data.is_free_tier === 'boolean'
        ? data.is_free_tier
          ? 50
          : 1000
        : null;

  const freeUsed = typeof freeObj?.used === 'number' ? freeObj.used : null;
  const freeRemaining =
    typeof freeObj?.remaining === 'number'
      ? freeObj.remaining
      : freeLimit !== null && freeUsed !== null
        ? Math.max(0, freeLimit - freeUsed)
        : null;

  return {
    freeUsed,
    freeLimit,
    freeRemaining,
    usageDailyUsd: Number(data.usage_daily ?? 0),
    usageWeeklyUsd: Number(data.usage_weekly ?? 0),
    usageMonthlyUsd: Number(data.usage_monthly ?? 0),
    usageTotalUsd: Number(data.usage ?? 0),
    keyLimitUsd: typeof data.limit === 'number' ? data.limit : null,
    keyLimitRemainingUsd:
      typeof data.limit_remaining === 'number' ? data.limit_remaining : null,
    keyLimitReset: typeof data.limit_reset === 'string' ? data.limit_reset : null,
    isFreeTier: Boolean(data.is_free_tier),
    fetchedAt: Date.now(),
  };
}

/**
 * Evaluates free-tier usage %, UTC reset auto-reactivation, and whether chat should be blocked
 * right before entering paid usage.
 */
export function evaluateBillingGuard(
  settings: AppSettings,
  quota: OpenRouterKeyQuota | null,
  now: Date = new Date()
): BillingGuardEvaluation {
  const guard: BillingGuardSettings = settings.billingGuard;
  const resetInfo = getNextUtcResetInfo(now);
  const currentUtcDate = resetInfo.utcDateKey;

  // Determine free tier used / limit (prefer live API data, fallback to local UTC counter)
  const localUsedToday =
    guard.localFreeCountUtcDate === currentUtcDate ? guard.localFreeCountUsed : 0;

  let freeLimit = guard.manualFreeDailyLimit || 50;
  let freeUsed = localUsedToday;
  let source: 'api' | 'local' = 'local';

  if (quota && quota.freeLimit !== null) {
    freeLimit = quota.freeLimit;
  }
  if (quota && quota.freeUsed !== null) {
    freeUsed = Math.max(quota.freeUsed, localUsedToday);
    source = 'api';
  }

  const freeRemaining = Math.max(0, freeLimit - freeUsed);
  const freePercent =
    freeLimit > 0 ? Math.min(100, Math.round((freeUsed / freeLimit) * 1000) / 10) : 0;

  // Temporary unlock is valid ONLY for the UTC day it was unlocked;
  // once UTC 00:00 (JST 09:00) passes, the guard automatically re-enables!
  const isTemporarilyUnlocked =
    guard.stopBeforePaidEnabled && guard.paidOverrideUtcDate === currentUtcDate;

  const isUsingPaidModel =
    !isFreeModelId(settings.step1.model) || !isFreeModelId(settings.step2.model);

  // 1 turn uses up to 2 requests (Step 1 + Step 2). Stop right before exhausting free quota.
  const isNearOrAtFreeLimit = freeRemaining <= 2;

  let isChatBlocked = false;
  let blockReason: string | null = null;

  if (guard.stopBeforePaidEnabled && !isTemporarilyUnlocked) {
    if (isUsingPaidModel) {
      isChatBlocked = true;
      blockReason =
        '有料枠突入防止ガードが有効です（現在 Step 1 または Step 2 に有料モデルが設定されています）。無料モデル(:free)へ切り替えるか、ガードを一時解除してください。';
    } else if (isNearOrAtFreeLimit) {
      isChatBlocked = true;
      blockReason = `本日の無料枠が上限寸前（残り ${freeRemaining} リクエスト / ${freePercent}% 使用済み）のため、有料枠突入前にチャットを停止しました。${resetInfo.jstLabel} に自動リセットされます。`;
    }
  }

  return {
    freeUsed,
    freeLimit,
    freeRemaining,
    freePercent,
    source,
    resetInfo,
    guardEnabled: guard.stopBeforePaidEnabled,
    isTemporarilyUnlocked,
    isUsingPaidModel,
    isNearOrAtFreeLimit,
    isChatBlocked,
    blockReason,
  };
}

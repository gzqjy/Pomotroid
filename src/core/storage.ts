import {
  DEFAULT_TIMER_CONFIG,
  type DailyStats,
  type TimerConfig,
} from './types';
import { MAX_DURATION_MINUTES, MIN_DURATION_MINUTES } from './validation';

/** 版本化配置存储键名 */
export const CONFIG_STORAGE_KEY = 'pomotroid.config.v1';

/** 版本化每日统计存储键名 */
export const STATS_STORAGE_KEY = 'pomotroid.stats.v1';

/** 最小存储接口抽象，便于单元测试注入模拟对象 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * 返回基于本地时区的 YYYY-MM-DD 日期键（不使用 UTC，避免跨日偏差）。
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 安全获取浏览器 localStorage，不可用时返回 null */
function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isValidDuration(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= MIN_DURATION_MINUTES &&
    value <= MAX_DURATION_MINUTES
  );
}

function isValidInterval(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 12
  );
}

/**
 * 读取并校验持久化配置。
 * 对 Storage 异常、JSON 损坏、字段缺失或越界进行安全降级，回退默认值。
 */
export function loadConfig(storage?: StorageLike | null): TimerConfig {
  const target = resolveStorage(storage);
  if (!target) {
    return { ...DEFAULT_TIMER_CONFIG };
  }

  try {
    const raw = target.getItem(CONFIG_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_TIMER_CONFIG };
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_TIMER_CONFIG };
    }

    const record = parsed as Record<string, unknown>;
    return {
      focusMinutes: isValidDuration(record.focusMinutes)
        ? record.focusMinutes
        : DEFAULT_TIMER_CONFIG.focusMinutes,
      shortBreakMinutes: isValidDuration(record.shortBreakMinutes)
        ? record.shortBreakMinutes
        : DEFAULT_TIMER_CONFIG.shortBreakMinutes,
      longBreakMinutes: isValidDuration(record.longBreakMinutes)
        ? record.longBreakMinutes
        : DEFAULT_TIMER_CONFIG.longBreakMinutes,
      longBreakInterval: isValidInterval(record.longBreakInterval)
        ? record.longBreakInterval
        : DEFAULT_TIMER_CONFIG.longBreakInterval,
      muted:
        typeof record.muted === 'boolean'
          ? record.muted
          : DEFAULT_TIMER_CONFIG.muted,
    };
  } catch {
    return { ...DEFAULT_TIMER_CONFIG };
  }
}

/**
 * 保存配置到本地存储；发生配额或权限异常时静默返回 false。
 */
export function saveConfig(
  config: TimerConfig,
  storage?: StorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (!target) {
    return false;
  }

  try {
    target.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取今日完成统计；若跨日或数据损坏则自动归零为今日初始值。
 */
export function loadDailyStats(
  storage?: StorageLike | null,
  dateProvider: () => string = () => getLocalDateKey(),
): DailyStats {
  const today = dateProvider();
  const fallback: DailyStats = { date: today, completedCount: 0 };
  const target = resolveStorage(storage);
  if (!target) {
    return fallback;
  }

  try {
    const raw = target.getItem(STATS_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return fallback;
    }

    const record = parsed as Record<string, unknown>;
    if (record.date !== today) {
      return fallback;
    }
    if (
      typeof record.completedCount !== 'number' ||
      !Number.isFinite(record.completedCount) ||
      !Number.isInteger(record.completedCount) ||
      record.completedCount < 0
    ) {
      return fallback;
    }

    return {
      date: today,
      completedCount: record.completedCount,
    };
  } catch {
    return fallback;
  }
}

/**
 * 保存每日统计到本地存储；异常时静默返回 false。
 */
export function saveDailyStats(
  stats: DailyStats,
  storage?: StorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (!target) {
    return false;
  }

  try {
    target.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
    return true;
  } catch {
    return false;
  }
}

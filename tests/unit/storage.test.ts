import { describe, expect, it } from 'vitest';
import {
  CONFIG_STORAGE_KEY,
  STATS_STORAGE_KEY,
  getLocalDateKey,
  loadConfig,
  loadDailyStats,
  saveConfig,
  saveDailyStats,
  type StorageLike,
} from '../../src/core/storage';
import { DEFAULT_TIMER_CONFIG } from '../../src/core/types';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
}

describe('storage 本地持久化层', () => {
  it('getLocalDateKey 返回本地日期 YYYY-MM-DD 格式并自动补零', () => {
    const date = new Date(2026, 0, 5, 23, 59, 59);
    expect(getLocalDateKey(date)).toBe('2026-01-05');
  });

  it('正常保存并恢复配置与静音状态', () => {
    const storage = createMemoryStorage();
    const saved = saveConfig(
      {
        focusMinutes: 35,
        shortBreakMinutes: 7,
        longBreakMinutes: 20,
        longBreakInterval: 4,
        muted: true,
      },
      storage,
    );

    expect(saved).toBe(true);
    expect(storage.store.has(CONFIG_STORAGE_KEY)).toBe(true);
    expect(loadConfig(storage)).toEqual({
      focusMinutes: 35,
      shortBreakMinutes: 7,
      longBreakMinutes: 20,
      longBreakInterval: 4,
      muted: true,
    });
  });

  it('正常保存并恢复今日统计，跨日时自动清零', () => {
    const storage = createMemoryStorage();
    expect(
      saveDailyStats({ date: '2026-12-14', completedCount: 5 }, storage),
    ).toBe(true);
    expect(storage.store.has(STATS_STORAGE_KEY)).toBe(true);

    // 同一天读取保留计数
    expect(loadDailyStats(storage, () => '2026-12-14')).toEqual({
      date: '2026-12-14',
      completedCount: 5,
    });

    // 跨日后读取自动重置为 0
    expect(loadDailyStats(storage, () => '2026-12-15')).toEqual({
      date: '2026-12-15',
      completedCount: 0,
    });
  });

  it('对损坏 JSON 与非法字段值进行安全容错降级', () => {
    const storage = createMemoryStorage();

    // 损坏 JSON
    storage.setItem(CONFIG_STORAGE_KEY, '{invalid-json');
    storage.setItem(STATS_STORAGE_KEY, 'not-json');
    expect(loadConfig(storage)).toEqual(DEFAULT_TIMER_CONFIG);
    expect(loadDailyStats(storage, () => '2026-12-14')).toEqual({
      date: '2026-12-14',
      completedCount: 0,
    });

    // 字段越界或类型非法时仅非法字段回退默认值
    storage.setItem(
      CONFIG_STORAGE_KEY,
      JSON.stringify({
        focusMinutes: 999,
        shortBreakMinutes: 8,
        longBreakMinutes: 1.5,
        longBreakInterval: 0,
        muted: 'true',
      }),
    );
    expect(loadConfig(storage)).toEqual({
      focusMinutes: DEFAULT_TIMER_CONFIG.focusMinutes,
      shortBreakMinutes: 8,
      longBreakMinutes: DEFAULT_TIMER_CONFIG.longBreakMinutes,
      longBreakInterval: DEFAULT_TIMER_CONFIG.longBreakInterval,
      muted: DEFAULT_TIMER_CONFIG.muted,
    });

    // 统计计数为负数时归零
    storage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({ date: '2026-12-14', completedCount: -3 }),
    );
    expect(loadDailyStats(storage, () => '2026-12-14')).toEqual({
      date: '2026-12-14',
      completedCount: 0,
    });
  });

  it('Storage 抛出安全或配额异常时不中断运行，安全返回默认值/false', () => {
    const brokenStorage: StorageLike = {
      getItem(): string | null {
        throw new Error('SecurityError');
      },
      setItem(): void {
        throw new Error('QuotaExceededError');
      },
    };

    expect(loadConfig(brokenStorage)).toEqual(DEFAULT_TIMER_CONFIG);
    expect(loadDailyStats(brokenStorage, () => '2026-12-14')).toEqual({
      date: '2026-12-14',
      completedCount: 0,
    });
    expect(saveConfig(DEFAULT_TIMER_CONFIG, brokenStorage)).toBe(false);
    expect(
      saveDailyStats({ date: '2026-12-14', completedCount: 1 }, brokenStorage),
    ).toBe(false);
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebAudioSoundPlayer, type SoundPlayer } from '../../src/core/sound';
import {
  CONFIG_STORAGE_KEY,
  STATS_STORAGE_KEY,
  type StorageLike,
} from '../../src/core/storage';
import { mountPomodoroApp, type PomodoroAppHandle } from '../../src/ui/app';

function createSpySoundPlayer(): SoundPlayer & {
  unlock: ReturnType<typeof vi.fn>;
  playPhaseComplete: ReturnType<typeof vi.fn>;
} {
  return {
    unlock: vi.fn(),
    playPhaseComplete: vi.fn(),
  };
}

describe('PomodoroApp 集成测试（jsdom）', () => {
  let container: HTMLDivElement;
  let app: PomodoroAppHandle | null = null;
  const originalVisibilityDescriptor = Object.getOwnPropertyDescriptor(
    document,
    'visibilityState',
  );

  function setVisibilityState(value: DocumentVisibilityState): void {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value,
    });
  }

  function restoreVisibilityState(): void {
    if (originalVisibilityDescriptor) {
      Object.defineProperty(
        document,
        'visibilityState',
        originalVisibilityDescriptor,
      );
    } else {
      delete (document as unknown as Record<string, unknown>).visibilityState;
    }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    app?.destroy();
    app = null;
    container.remove();
    restoreVisibilityState();
    vi.useRealTimers();
  });

  it('完成初始 DOM 渲染并支持开始、倒计时、暂停、重置、跳过与标题同步', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    const root = container.querySelector<HTMLElement>('[data-testid="pomodoro-app"]')!;
    const phaseLabel = container.querySelector<HTMLElement>('[data-testid="phase-label"]')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;
    const cycleProgress = container.querySelector<HTMLElement>('[data-testid="cycle-progress"]')!;
    const todayCount = container.querySelector<HTMLElement>('[data-testid="today-count"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    const pauseBtn = container.querySelector<HTMLButtonElement>('[data-testid="pause-btn"]')!;
    const resetBtn = container.querySelector<HTMLButtonElement>('[data-testid="reset-btn"]')!;
    const skipBtn = container.querySelector<HTMLButtonElement>('[data-testid="skip-btn"]')!;

    expect(root.dataset.phase).toBe('focus');
    expect(phaseLabel.textContent).toBe('专注');
    expect(timeDisplay.textContent).toBe('25:00');
    expect(cycleProgress.textContent).toBe('第 1 / 4 轮');
    expect(todayCount.textContent).toBe('0');
    expect(startBtn.disabled).toBe(false);
    expect(pauseBtn.disabled).toBe(true);
    expect(document.title).toBe('25:00 - 专注 | Pomotroid');

    // 开始计时并推进 3 秒
    startBtn.click();
    expect(soundPlayer.unlock).toHaveBeenCalledTimes(1);
    expect(startBtn.disabled).toBe(true);
    expect(pauseBtn.disabled).toBe(false);

    now += 3000;
    vi.advanceTimersByTime(300);
    expect(timeDisplay.textContent).toBe('24:57');
    expect(document.title).toBe('24:57 - 专注 | Pomotroid');

    // 暂停后冻结倒计时且标题带 [已暂停] 前缀
    pauseBtn.click();
    expect(startBtn.disabled).toBe(false);
    expect(pauseBtn.disabled).toBe(true);
    expect(document.title).toBe('[已暂停] 24:57 - 专注 | Pomotroid');

    now += 5000;
    vi.advanceTimersByTime(500);
    expect(timeDisplay.textContent).toBe('24:57');

    // 重置恢复 25:00
    resetBtn.click();
    expect(timeDisplay.textContent).toBe('25:00');
    expect(document.title).toBe('25:00 - 专注 | Pomotroid');

    // 跳过切到短休，不发声且不增加计数
    skipBtn.click();
    expect(root.dataset.phase).toBe('shortBreak');
    expect(phaseLabel.textContent).toBe('短休');
    expect(timeDisplay.textContent).toBe('05:00');
    expect(todayCount.textContent).toBe('0');
    expect(soundPlayer.playPhaseComplete).not.toHaveBeenCalled();
  });

  it('校验拦截非法自定义时长且不覆盖有效配置，保存合法配置后正确生效', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    const focusInput = container.querySelector<HTMLInputElement>('[data-testid="focus-input"]')!;
    const shortInput = container.querySelector<HTMLInputElement>('[data-testid="short-break-input"]')!;
    const longInput = container.querySelector<HTMLInputElement>('[data-testid="long-break-input"]')!;
    const saveBtn = container.querySelector<HTMLButtonElement>('[data-testid="save-config-btn"]')!;
    const feedback = container.querySelector<HTMLElement>('[data-testid="config-feedback"]')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;

    // 非法输入：0 / 小数 / 超上限
    focusInput.value = '0';
    shortInput.value = '1.5';
    longInput.value = '181';
    saveBtn.click();

    expect(feedback.dataset.tone).toBe('error');
    expect(feedback.textContent).toContain('专注时长');
    expect(timeDisplay.textContent).toBe('25:00');
    expect(localStorage.getItem(CONFIG_STORAGE_KEY)).toBeNull();

    // 合法输入保存，idle 下立即生效
    focusInput.value = '1';
    shortInput.value = '2';
    longInput.value = '10';
    saveBtn.click();

    expect(feedback.dataset.tone).toBe('success');
    expect(timeDisplay.textContent).toBe('01:00');
    expect(JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY)!)).toMatchObject({
      focusMinutes: 1,
      shortBreakMinutes: 2,
      longBreakMinutes: 10,
    });

    // 运行中修改配置不中断当前倒计时
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    startBtn.click();
    now += 10_000;
    vi.advanceTimersByTime(200);
    expect(timeDisplay.textContent).toBe('00:50');

    focusInput.value = '30';
    saveBtn.click();
    expect(feedback.textContent).toContain('下次重置或切段后生效');
    expect(timeDisplay.textContent).toBe('00:50');
  });

  it('支持静音开关切换、自然切段触发提示音及销毁重载后状态持久化恢复', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    const focusInput = container.querySelector<HTMLInputElement>('[data-testid="focus-input"]')!;
    const saveBtn = container.querySelector<HTMLButtonElement>('[data-testid="save-config-btn"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    const muteBtn = container.querySelector<HTMLButtonElement>('[data-testid="mute-toggle"]')!;

    // 先将专注设为 1 分钟并完成 1 轮（未静音）
    focusInput.value = '1';
    saveBtn.click();

    expect(muteBtn.getAttribute('aria-pressed')).toBe('false');
    startBtn.click();
    now += 60_000;
    vi.advanceTimersByTime(200);

    expect(soundPlayer.playPhaseComplete).toHaveBeenCalledWith(false);
    expect(container.querySelector('[data-testid="today-count"]')?.textContent).toBe('1');
    expect(container.querySelector('[data-testid="phase-label"]')?.textContent).toBe('短休');
    expect(JSON.parse(localStorage.getItem(STATS_STORAGE_KEY)!)).toEqual({
      date: '2026-12-14',
      completedCount: 1,
    });

    // 切换为静音并持久化
    muteBtn.click();
    expect(muteBtn.getAttribute('aria-pressed')).toBe('true');
    expect(muteBtn.textContent).toContain('已静音');

    // 销毁并重新挂载模拟页面刷新
    app.destroy();
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    expect(
      container.querySelector<HTMLInputElement>('[data-testid="focus-input"]')?.value,
    ).toBe('1');
    expect(container.querySelector('[data-testid="time-display"]')?.textContent).toBe('01:00');
    expect(container.querySelector('[data-testid="today-count"]')?.textContent).toBe('1');
    expect(
      container.querySelector('[data-testid="mute-toggle"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('WebAudioSoundPlayer 在 jsdom 无 AudioContext 环境及静音模式下安全静默不抛错', () => {
    const player = new WebAudioSoundPlayer();
    expect(() => player.unlock()).not.toThrow();
    expect(() => player.playPhaseComplete(false)).not.toThrow();
    expect(() => player.playPhaseComplete(true)).not.toThrow();
  });

  it('页面通过 visibilitychange 切回可见状态后立即补算倒计时并同步标题', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;

    startBtn.click();
    setVisibilityState('hidden');
    document.dispatchEvent(new Event('visibilitychange'));

    // 模拟后台停留 45 秒且轮询未触发，切回前台后应立刻补算
    now += 45_000;
    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(timeDisplay.textContent).toBe('24:15');
    expect(document.title).toBe('24:15 - 专注 | Pomotroid');
  });

  it('idle 与 paused 状态隔夜切回 visible 时自动归零今日计数并覆写本地存储', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    let currentDate = '2026-12-14';
    localStorage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({ date: '2026-12-14', completedCount: 2 }),
    );

    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => currentDate,
      pollIntervalMs: 100,
    });

    const todayCount = container.querySelector<HTMLElement>('[data-testid="today-count"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    const pauseBtn = container.querySelector<HTMLButtonElement>('[data-testid="pause-btn"]')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;

    // 场景 1：idle 状态下隔夜切回 visible
    expect(todayCount.textContent).toBe('2');
    currentDate = '2026-12-15';
    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(todayCount.textContent).toBe('0');
    expect(JSON.parse(localStorage.getItem(STATS_STORAGE_KEY)!)).toEqual({
      date: '2026-12-15',
      completedCount: 0,
    });

    // 场景 2：先完成 1 轮专注并进入短休暂停态，再隔夜切回 visible
    const focusInput = container.querySelector<HTMLInputElement>('[data-testid="focus-input"]')!;
    const saveBtn = container.querySelector<HTMLButtonElement>('[data-testid="save-config-btn"]')!;
    focusInput.value = '1';
    saveBtn.click();

    startBtn.click();
    now += 60_000;
    vi.advanceTimersByTime(200);
    expect(todayCount.textContent).toBe('1');
    expect(JSON.parse(localStorage.getItem(STATS_STORAGE_KEY)!)).toEqual({
      date: '2026-12-15',
      completedCount: 1,
    });

    // 启动短休后暂停进入 paused 状态
    startBtn.click();
    now += 5_000;
    vi.advanceTimersByTime(200);
    pauseBtn.click();
    expect(timeDisplay.textContent).toBe('04:55');

    // 再次跨日切回 visible：今日计数归零且存储被覆写，暂停剩余时间保留
    currentDate = '2026-12-16';
    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(todayCount.textContent).toBe('0');
    expect(timeDisplay.textContent).toBe('04:55');
    expect(JSON.parse(localStorage.getItem(STATS_STORAGE_KEY)!)).toEqual({
      date: '2026-12-16',
      completedCount: 0,
    });
  });

  it('跨日后点击开始或运行中 tick 均会归零今日计数并覆写 STATS_STORAGE_KEY 为新日期 0', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    let currentDate = '2026-12-14';
    localStorage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({ date: '2026-12-14', completedCount: 3 }),
    );

    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => currentDate,
      pollIntervalMs: 100,
    });

    const todayCount = container.querySelector<HTMLElement>('[data-testid="today-count"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;

    // 路径 1：跨日后直接点击“开始”
    expect(todayCount.textContent).toBe('3');
    currentDate = '2026-12-15';
    startBtn.click();

    expect(todayCount.textContent).toBe('0');
    expect(JSON.parse(localStorage.getItem(STATS_STORAGE_KEY)!)).toEqual({
      date: '2026-12-15',
      completedCount: 0,
    });

    // 路径 2：先写入 2026-12-15 的完成计数，重新挂载并启动后在运行中跨日触发 tick
    app.destroy();
    localStorage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({ date: '2026-12-15', completedCount: 4 }),
    );
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => currentDate,
      pollIntervalMs: 100,
    });

    const startBtn2 = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    const todayCount2 = container.querySelector<HTMLElement>('[data-testid="today-count"]')!;
    expect(todayCount2.textContent).toBe('4');

    startBtn2.click();
    currentDate = '2026-12-16';
    now += 2_000;
    vi.advanceTimersByTime(200);

    expect(todayCount2.textContent).toBe('0');
    expect(JSON.parse(localStorage.getItem(STATS_STORAGE_KEY)!)).toEqual({
      date: '2026-12-16',
      completedCount: 0,
    });
  });

  it('系统时间回拨后自动重锚定，随后正向推进恢复正常递减而不假死', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;

    startBtn.click();
    now += 5_000;
    vi.advanceTimersByTime(200);
    expect(timeDisplay.textContent).toBe('24:55');

    // 系统时间回拨 1 小时，轮询后应重锚定而不回退或假死
    now -= 3_600_000;
    vi.advanceTimersByTime(200);
    expect(timeDisplay.textContent).toBe('24:55');

    // 随后正向推进 3 秒，立即恢复正常递减
    now += 3_000;
    vi.advanceTimersByTime(200);
    expect(timeDisplay.textContent).toBe('24:52');
  });

  it('静音状态下自然完成专注时调用 playPhaseComplete(true)', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    const focusInput = container.querySelector<HTMLInputElement>('[data-testid="focus-input"]')!;
    const saveBtn = container.querySelector<HTMLButtonElement>('[data-testid="save-config-btn"]')!;
    const muteBtn = container.querySelector<HTMLButtonElement>('[data-testid="mute-toggle"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;

    focusInput.value = '1';
    saveBtn.click();
    muteBtn.click();
    expect(muteBtn.getAttribute('aria-pressed')).toBe('true');

    startBtn.click();
    now += 60_000;
    vi.advanceTimersByTime(200);

    expect(soundPlayer.playPhaseComplete).toHaveBeenCalledTimes(1);
    expect(soundPlayer.playPhaseComplete).toHaveBeenCalledWith(true);
    expect(container.querySelector('[data-testid="today-count"]')?.textContent).toBe('1');
  });

  it('destroy() 后推进定时器、操作按钮、提交表单与触发 visibilitychange 均无副作用且重复调用幂等', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    let currentDate = '2026-12-14';
    app = mountPomodoroApp(container, {
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => currentDate,
      pollIntervalMs: 100,
    });

    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;
    const pauseBtn = container.querySelector<HTMLButtonElement>('[data-testid="pause-btn"]')!;
    const resetBtn = container.querySelector<HTMLButtonElement>('[data-testid="reset-btn"]')!;
    const skipBtn = container.querySelector<HTMLButtonElement>('[data-testid="skip-btn"]')!;
    const muteBtn = container.querySelector<HTMLButtonElement>('[data-testid="mute-toggle"]')!;
    const focusInput = container.querySelector<HTMLInputElement>('[data-testid="focus-input"]')!;
    const configForm = container.querySelector<HTMLFormElement>('[data-testid="config-form"]')!;
    const feedback = container.querySelector<HTMLElement>('[data-testid="config-feedback"]')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;

    startBtn.click();
    now += 2_000;
    vi.advanceTimersByTime(200);
    expect(timeDisplay.textContent).toBe('24:58');
    expect(soundPlayer.unlock).toHaveBeenCalledTimes(1);

    const titleBefore = document.title;
    const snapshotBefore = app.getSnapshot();

    // 销毁并重复销毁（幂等）
    app.destroy();
    expect(() => app?.destroy()).not.toThrow();

    // 推进定时器
    now += 30_000;
    vi.advanceTimersByTime(1000);

    // 点击全部交互按钮
    pauseBtn.click();
    resetBtn.click();
    skipBtn.click();
    startBtn.click();
    muteBtn.click();

    // 提交配置表单（手动拦截原生提交以免 jsdom 报导航未实现）
    focusInput.value = '15';
    const submitEvent = new Event('submit', { cancelable: true });
    configForm.dispatchEvent(submitEvent);

    // 跨日并触发 visibilitychange
    currentDate = '2026-12-15';
    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(timeDisplay.textContent).toBe('24:58');
    expect(document.title).toBe(titleBefore);
    expect(feedback.textContent).toBe('');
    expect(soundPlayer.unlock).toHaveBeenCalledTimes(1);
    expect(soundPlayer.playPhaseComplete).not.toHaveBeenCalled();
    expect(localStorage.getItem(CONFIG_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull();
    expect(app.getSnapshot()).toEqual(snapshotBefore);
  });

  it('存储写入失败时提交配置显示 warning 提示且不含“设置已保存”', () => {
    const soundPlayer = createSpySoundPlayer();
    let now = 1_700_000_000_000;
    const failingStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    app = mountPomodoroApp(container, {
      storage: failingStorage,
      soundPlayer,
      nowProvider: () => now,
      dateProvider: () => '2026-12-14',
      pollIntervalMs: 100,
    });

    const focusInput = container.querySelector<HTMLInputElement>('[data-testid="focus-input"]')!;
    const shortInput = container.querySelector<HTMLInputElement>('[data-testid="short-break-input"]')!;
    const longInput = container.querySelector<HTMLInputElement>('[data-testid="long-break-input"]')!;
    const saveBtn = container.querySelector<HTMLButtonElement>('[data-testid="save-config-btn"]')!;
    const feedback = container.querySelector<HTMLElement>('[data-testid="config-feedback"]')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-btn"]')!;

    // 1. idle 状态写入失败
    focusInput.value = '10';
    shortInput.value = '3';
    longInput.value = '12';
    saveBtn.click();

    expect(feedback.dataset.tone).toBe('warning');
    expect(feedback.textContent).toBe(
      '本地存储写入失败，当前设置仅本次会话立即生效，刷新后将恢复默认',
    );
    expect(feedback.textContent).not.toContain('设置已保存');
    expect(timeDisplay.textContent).toBe('10:00');

    // 2. 运行中状态写入失败
    startBtn.click();
    now += 5_000;
    vi.advanceTimersByTime(200);
    expect(timeDisplay.textContent).toBe('09:55');

    focusInput.value = '20';
    saveBtn.click();

    expect(feedback.dataset.tone).toBe('warning');
    expect(feedback.textContent).toBe(
      '本地存储写入失败，当前设置仅本次会话在下次重置或切段后生效，刷新后将恢复默认',
    );
    expect(feedback.textContent).not.toContain('设置已保存');
    expect(timeDisplay.textContent).toBe('09:55');
  });

  it('无障碍语义属性符合预期：仅状态区播报且倒计时具备 role="timer"', () => {
    const soundPlayer = createSpySoundPlayer();
    app = mountPomodoroApp(container, {
      soundPlayer,
      dateProvider: () => '2026-12-14',
    });

    const stage = container.querySelector<HTMLElement>('.pomo-stage')!;
    const stageMeta = container.querySelector<HTMLElement>('.pomo-stage-meta')!;
    const timeDisplay = container.querySelector<HTMLElement>('[data-testid="time-display"]')!;

    expect(stage.getAttribute('aria-live')).toBeNull();
    expect(stageMeta.getAttribute('aria-live')).toBe('polite');
    expect(timeDisplay.getAttribute('role')).toBe('timer');
  });
});

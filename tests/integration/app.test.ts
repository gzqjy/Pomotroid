// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebAudioSoundPlayer, type SoundPlayer } from '../../src/core/sound';
import { CONFIG_STORAGE_KEY, STATS_STORAGE_KEY } from '../../src/core/storage';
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
});

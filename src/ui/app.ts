import { WebAudioSoundPlayer, type SoundPlayer } from '../core/sound';
import {
  getLocalDateKey,
  loadConfig,
  loadDailyStats,
  saveConfig,
  saveDailyStats,
  type StorageLike,
} from '../core/storage';
import { PomodoroTimer, formatTime } from '../core/timer';
import { PHASE_LABELS, type TimerSnapshot } from '../core/types';
import {
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  validateDurationConfig,
} from '../core/validation';

/** 应用挂载可选依赖，便于测试环境注入 */
export interface PomodoroAppOptions {
  storage?: StorageLike | null;
  soundPlayer?: SoundPlayer;
  nowProvider?: () => number;
  dateProvider?: () => string;
  /** 内部轮询检测间隔（毫秒），默认 250ms */
  pollIntervalMs?: number;
}

/** 应用挂载句柄 */
export interface PomodoroAppHandle {
  destroy(): void;
  getSnapshot(): TimerSnapshot;
}

/** 状态文案映射 */
const STATUS_HINTS: Readonly<Record<TimerSnapshot['status'], string>> = {
  idle: '待开始',
  running: '计时中',
  paused: '已暂停',
};

/**
 * 挂载 Pomotroid 番茄时钟视图与交互控制层。
 */
export function mountPomodoroApp(
  container: HTMLElement,
  options: PomodoroAppOptions = {},
): PomodoroAppHandle {
  const storage = options.storage;
  const soundPlayer: SoundPlayer =
    options.soundPlayer ?? new WebAudioSoundPlayer();
  const nowProvider = options.nowProvider ?? (() => Date.now());
  const dateProvider = options.dateProvider ?? (() => getLocalDateKey());
  const pollIntervalMs = options.pollIntervalMs ?? 250;

  const initialConfig = loadConfig(storage);
  const initialStats = loadDailyStats(storage, dateProvider);
  let lastPersistedStatsDate = initialStats.date;

  const timer = new PomodoroTimer({
    config: initialConfig,
    initialStats,
    dateProvider,
    onPhaseComplete: (event) => {
      saveDailyStats(
        {
          date: event.statsDate,
          completedCount: event.todayCompletedCount,
        },
        storage,
      );
      lastPersistedStatsDate = event.statsDate;
      soundPlayer.playPhaseComplete(timer.getSnapshot().config.muted);
    },
  });

  container.innerHTML = `
    <main class="pomo-shell" data-testid="pomodoro-app" data-phase="focus">
      <section class="pomo-card" aria-label="番茄时钟主面板">
        <header class="pomo-header">
          <div class="pomo-brand">
            <span class="pomo-logo" aria-hidden="true">🍅</span>
            <div>
              <h1 class="pomo-title">Pomotroid</h1>
              <p class="pomo-subtitle">专注与休息的轻量节奏助手</p>
            </div>
          </div>
          <button
            type="button"
            class="pomo-mute-btn"
            data-testid="mute-toggle"
            aria-pressed="false"
          >
            提示音：已开启
          </button>
        </header>

        <section class="pomo-stage">
          <div class="pomo-stage-meta" aria-live="polite">
            <span class="pomo-phase-badge" data-testid="phase-label">专注</span>
            <span class="pomo-status-pill" data-testid="status-label">待开始</span>
          </div>

          <div class="pomo-time" data-testid="time-display" role="timer">25:00</div>

          <div class="pomo-progress-track" aria-hidden="true">
            <div class="pomo-progress-fill" data-testid="progress-fill"></div>
          </div>

          <div class="pomo-stats-row">
            <div class="pomo-stat-item">
              <span class="pomo-stat-label">当前周期</span>
              <strong class="pomo-stat-value" data-testid="cycle-progress">第 1 / 4 轮</strong>
            </div>
            <div class="pomo-stat-item">
              <span class="pomo-stat-label">今日已完成番茄</span>
              <strong class="pomo-stat-value" data-testid="today-count">0</strong>
            </div>
          </div>
        </section>

        <section class="pomo-controls" aria-label="计时控制">
          <button
            type="button"
            class="pomo-btn pomo-btn-primary"
            data-testid="start-btn"
          >
            开始
          </button>
          <button
            type="button"
            class="pomo-btn pomo-btn-secondary"
            data-testid="pause-btn"
            disabled
          >
            暂停
          </button>
          <button
            type="button"
            class="pomo-btn pomo-btn-ghost"
            data-testid="reset-btn"
          >
            重置
          </button>
          <button
            type="button"
            class="pomo-btn pomo-btn-ghost"
            data-testid="skip-btn"
          >
            跳过
          </button>
        </section>

        <section class="pomo-settings" aria-label="自定义时长设置">
          <h2 class="pomo-settings-title">自定义时长（${MIN_DURATION_MINUTES} ~ ${MAX_DURATION_MINUTES} 分钟）</h2>
          <form class="pomo-form" data-testid="config-form" novalidate>
            <div class="pomo-field-grid">
              <label class="pomo-field">
                <span class="pomo-field-label">专注（分钟）</span>
                <input
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  class="pomo-input"
                  name="focusMinutes"
                  data-testid="focus-input"
                />
              </label>
              <label class="pomo-field">
                <span class="pomo-field-label">短休（分钟）</span>
                <input
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  class="pomo-input"
                  name="shortBreakMinutes"
                  data-testid="short-break-input"
                />
              </label>
              <label class="pomo-field">
                <span class="pomo-field-label">长休（分钟）</span>
                <input
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  class="pomo-input"
                  name="longBreakMinutes"
                  data-testid="long-break-input"
                />
              </label>
            </div>

            <div class="pomo-form-actions">
              <button
                type="submit"
                class="pomo-btn pomo-btn-save"
                data-testid="save-config-btn"
              >
                保存设置
              </button>
              <p
                class="pomo-feedback"
                data-testid="config-feedback"
                role="status"
                aria-live="polite"
              ></p>
            </div>
          </form>
        </section>
      </section>
    </main>
  `;

  const appRoot = container.querySelector<HTMLElement>(
    '[data-testid="pomodoro-app"]',
  )!;
  const phaseLabelEl = container.querySelector<HTMLElement>(
    '[data-testid="phase-label"]',
  )!;
  const statusLabelEl = container.querySelector<HTMLElement>(
    '[data-testid="status-label"]',
  )!;
  const timeDisplayEl = container.querySelector<HTMLElement>(
    '[data-testid="time-display"]',
  )!;
  const progressFillEl = container.querySelector<HTMLElement>(
    '[data-testid="progress-fill"]',
  )!;
  const cycleProgressEl = container.querySelector<HTMLElement>(
    '[data-testid="cycle-progress"]',
  )!;
  const todayCountEl = container.querySelector<HTMLElement>(
    '[data-testid="today-count"]',
  )!;
  const startBtn = container.querySelector<HTMLButtonElement>(
    '[data-testid="start-btn"]',
  )!;
  const pauseBtn = container.querySelector<HTMLButtonElement>(
    '[data-testid="pause-btn"]',
  )!;
  const resetBtn = container.querySelector<HTMLButtonElement>(
    '[data-testid="reset-btn"]',
  )!;
  const skipBtn = container.querySelector<HTMLButtonElement>(
    '[data-testid="skip-btn"]',
  )!;
  const muteToggleBtn = container.querySelector<HTMLButtonElement>(
    '[data-testid="mute-toggle"]',
  )!;
  const configForm = container.querySelector<HTMLFormElement>(
    '[data-testid="config-form"]',
  )!;
  const focusInput = container.querySelector<HTMLInputElement>(
    '[data-testid="focus-input"]',
  )!;
  const shortBreakInput = container.querySelector<HTMLInputElement>(
    '[data-testid="short-break-input"]',
  )!;
  const longBreakInput = container.querySelector<HTMLInputElement>(
    '[data-testid="long-break-input"]',
  )!;
  const feedbackEl = container.querySelector<HTMLElement>(
    '[data-testid="config-feedback"]',
  )!;

  let intervalId: ReturnType<typeof setInterval> | null = null;
  let lastAnchorTimeMs: number | null = null;
  let destroyed = false;

  /** 将当前配置值同步回设置输入框 */
  function syncInputsFromConfig(): void {
    const { config } = timer.getSnapshot();
    focusInput.value = String(config.focusMinutes);
    shortBreakInput.value = String(config.shortBreakMinutes);
    longBreakInput.value = String(config.longBreakMinutes);
  }

  /** 设置配置表单反馈文案 */
  function setFeedback(
    message: string,
    tone: 'idle' | 'success' | 'warning' | 'error',
  ): void {
    feedbackEl.textContent = message;
    feedbackEl.dataset.tone = tone;
  }

  /** 停止后台轮询定时器 */
  function stopTicker(): void {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    lastAnchorTimeMs = null;
  }

  /** 基于真实时间戳差值推进计时器，避免后台标签页节流漂移 */
  function flushElapsedTime(): void {
    if (destroyed || lastAnchorTimeMs === null) {
      return;
    }

    const snapshotBefore = timer.getSnapshot();
    if (snapshotBefore.status !== 'running') {
      stopTicker();
      return;
    }

    const now = nowProvider();
    const deltaMs = now - lastAnchorTimeMs;
    if (deltaMs < 0) {
      lastAnchorTimeMs = now;
      return;
    }

    const elapsedSeconds = Math.floor(deltaMs / 1000);
    if (elapsedSeconds <= 0) {
      return;
    }

    lastAnchorTimeMs += elapsedSeconds * 1000;
    timer.tick(elapsedSeconds);

    const snapshotAfter = timer.getSnapshot();
    if (snapshotAfter.status !== 'running') {
      stopTicker();
    }
    render();
  }

  /** 启动基于时间戳差值的轮询推进 */
  function startTicker(): void {
    stopTicker();
    lastAnchorTimeMs = nowProvider();
    intervalId = setInterval(flushElapsedTime, pollIntervalMs);
  }

  /** 将状态机快照渲染到 DOM 与浏览器标签页标题 */
  function render(): void {
    if (destroyed) {
      return;
    }

    timer.syncDate();
    const snapshot = timer.getSnapshot();
    if (snapshot.statsDate !== lastPersistedStatsDate) {
      saveDailyStats(
        {
          date: snapshot.statsDate,
          completedCount: snapshot.todayCompletedCount,
        },
        storage,
      );
      lastPersistedStatsDate = snapshot.statsDate;
    }

    const phaseLabel = PHASE_LABELS[snapshot.phase];
    const formattedTime = formatTime(snapshot.remainingSeconds);

    appRoot.dataset.phase = snapshot.phase;
    phaseLabelEl.textContent = phaseLabel;
    statusLabelEl.textContent = STATUS_HINTS[snapshot.status];
    timeDisplayEl.textContent = formattedTime;
    cycleProgressEl.textContent = `第 ${snapshot.currentRound} / ${snapshot.cycleLength} 轮`;
    todayCountEl.textContent = String(snapshot.todayCompletedCount);

    const progressRatio =
      snapshot.totalSeconds > 0
        ? Math.min(
            1,
            Math.max(
              0,
              (snapshot.totalSeconds - snapshot.remainingSeconds) /
                snapshot.totalSeconds,
            ),
          )
        : 0;
    progressFillEl.style.width = `${(progressRatio * 100).toFixed(2)}%`;

    startBtn.disabled = snapshot.status === 'running';
    pauseBtn.disabled = snapshot.status !== 'running';

    muteToggleBtn.setAttribute('aria-pressed', String(snapshot.config.muted));
    muteToggleBtn.textContent = snapshot.config.muted
      ? '提示音：已静音'
      : '提示音：已开启';

    const titlePrefix = snapshot.status === 'paused' ? '[已暂停] ' : '';
    document.title = `${titlePrefix}${formattedTime} - ${phaseLabel} | Pomotroid`;
  }

  const handleStart = (): void => {
    soundPlayer.unlock();
    timer.start();
    startTicker();
    render();
  };

  const handlePause = (): void => {
    flushElapsedTime();
    timer.pause();
    stopTicker();
    render();
  };

  const handleReset = (): void => {
    timer.reset();
    stopTicker();
    render();
  };

  const handleSkip = (): void => {
    timer.skip();
    stopTicker();
    render();
  };

  const handleMuteToggle = (): void => {
    const currentMuted = timer.getSnapshot().config.muted;
    const nextMuted = !currentMuted;
    if (!nextMuted) {
      soundPlayer.unlock();
    }
    timer.updateConfig({ muted: nextMuted });
    saveConfig(timer.getSnapshot().config, storage);
    render();
  };

  const handleConfigSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    const validation = validateDurationConfig({
      focusMinutes: focusInput.value,
      shortBreakMinutes: shortBreakInput.value,
      longBreakMinutes: longBreakInput.value,
    });

    if (!validation.valid || !validation.value) {
      setFeedback(
        validation.summary ?? '输入时长不合法，请检查后重试',
        'error',
      );
      return;
    }

    const statusBefore = timer.getSnapshot().status;
    timer.updateConfig(validation.value);
    const updatedConfig = timer.getSnapshot().config;
    const persisted = saveConfig(updatedConfig, storage);
    syncInputsFromConfig();
    render();

    if (persisted) {
      if (statusBefore === 'idle') {
        setFeedback('设置已保存并立即生效', 'success');
      } else {
        setFeedback('设置已保存，将在下次重置或切段后生效', 'success');
      }
    } else if (statusBefore === 'idle') {
      setFeedback(
        '本地存储写入失败，当前设置仅本次会话立即生效，刷新后将恢复默认',
        'warning',
      );
    } else {
      setFeedback(
        '本地存储写入失败，当前设置仅本次会话在下次重置或切段后生效，刷新后将恢复默认',
        'warning',
      );
    }
  };

  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      if (lastAnchorTimeMs !== null) {
        flushElapsedTime();
      } else {
        render();
      }
    }
  };

  startBtn.addEventListener('click', handleStart);
  pauseBtn.addEventListener('click', handlePause);
  resetBtn.addEventListener('click', handleReset);
  skipBtn.addEventListener('click', handleSkip);
  muteToggleBtn.addEventListener('click', handleMuteToggle);
  configForm.addEventListener('submit', handleConfigSubmit);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  syncInputsFromConfig();
  render();

  return {
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      stopTicker();
      startBtn.removeEventListener('click', handleStart);
      pauseBtn.removeEventListener('click', handlePause);
      resetBtn.removeEventListener('click', handleReset);
      skipBtn.removeEventListener('click', handleSkip);
      muteToggleBtn.removeEventListener('click', handleMuteToggle);
      configForm.removeEventListener('submit', handleConfigSubmit);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    },
    getSnapshot(): TimerSnapshot {
      return timer.getSnapshot();
    },
  };
}

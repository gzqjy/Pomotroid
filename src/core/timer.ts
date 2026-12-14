import { getLocalDateKey } from './storage';
import {
  DEFAULT_TIMER_CONFIG,
  type DailyStats,
  type Phase,
  type PhaseCompleteCallback,
  type TimerConfig,
  type TimerSnapshot,
  type TimerStatus,
} from './types';

/** 番茄钟状态机构造参数 */
export interface PomodoroTimerOptions {
  config?: Partial<TimerConfig>;
  initialStats?: DailyStats;
  dateProvider?: () => string;
  onPhaseComplete?: PhaseCompleteCallback;
}

/**
 * 将总秒数格式化为 MM:SS 字符串。
 * 对负数、非有限值及小数做安全钳制与向下取整。
 */
export function formatTime(totalSeconds: number): string {
  const safeSeconds =
    Number.isFinite(totalSeconds) && totalSeconds > 0
      ? Math.floor(totalSeconds)
      : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * 番茄钟核心状态机（与 DOM/定时器解耦，支持确定性推进与单测）。
 */
export class PomodoroTimer {
  private config: TimerConfig;
  private phase: Phase = 'focus';
  private status: TimerStatus = 'idle';
  private remainingSeconds: number;
  private totalSeconds: number;
  private completedFocusInCycle = 0;
  private todayCompletedCount = 0;
  private statsDate: string;
  private readonly dateProvider: () => string;
  private readonly onPhaseComplete?: PhaseCompleteCallback;

  constructor(options: PomodoroTimerOptions = {}) {
    this.config = {
      ...DEFAULT_TIMER_CONFIG,
      ...options.config,
    };
    this.dateProvider = options.dateProvider ?? (() => getLocalDateKey());
    this.onPhaseComplete = options.onPhaseComplete;

    const today = this.dateProvider();
    if (options.initialStats && options.initialStats.date === today) {
      this.statsDate = today;
      this.todayCompletedCount = Math.max(
        0,
        Math.floor(options.initialStats.completedCount),
      );
    } else {
      this.statsDate = today;
      this.todayCompletedCount = 0;
    }

    this.totalSeconds = this.getPhaseDurationSeconds(this.phase);
    this.remainingSeconds = this.totalSeconds;
  }

  /** 根据阶段获取配置对应的完整秒数 */
  private getPhaseDurationSeconds(phase: Phase): number {
    switch (phase) {
      case 'focus':
        return this.config.focusMinutes * 60;
      case 'shortBreak':
        return this.config.shortBreakMinutes * 60;
      case 'longBreak':
        return this.config.longBreakMinutes * 60;
    }
  }

  /** 计算当前用于展示的周期轮次（1 ~ longBreakInterval） */
  private computeCurrentRound(): number {
    const interval = this.config.longBreakInterval;
    if (this.phase === 'focus') {
      return Math.min(this.completedFocusInCycle + 1, interval);
    }
    return Math.max(1, Math.min(this.completedFocusInCycle, interval));
  }

  /**
   * 同步本地日期；若已跨日则自动将今日已完成番茄数清零。
   * @returns 是否发生了跨日清零
   */
  public syncDate(overrideDate?: string): boolean {
    const currentDate = overrideDate ?? this.dateProvider();
    if (currentDate !== this.statsDate) {
      this.statsDate = currentDate;
      this.todayCompletedCount = 0;
      return true;
    }
    return false;
  }

  /** 开始或恢复计时；已在 running 状态时保持幂等 */
  public start(): void {
    this.syncDate();
    if (this.status === 'running') {
      return;
    }
    this.status = 'running';
  }

  /** 暂停计时并冻结剩余秒数；非 running 状态时保持幂等 */
  public pause(): void {
    if (this.status !== 'running') {
      return;
    }
    this.status = 'paused';
  }

  /**
   * 重置当前阶段倒计时至完整配置时长并将状态置为 idle。
   * 不切换阶段、不清零今日番茄数、不重置周期内连续专注计数。
   */
  public reset(): void {
    this.status = 'idle';
    this.totalSeconds = this.getPhaseDurationSeconds(this.phase);
    this.remainingSeconds = this.totalSeconds;
  }

  /**
   * 手动跳过当前阶段：
   * - focus -> shortBreak；shortBreak / longBreak -> focus；
   * - 状态置为 idle 并载入下一阶段完整时长；
   * - 不增加今日完成番茄数、不累计连续专注轮次、不触发阶段完成回调（不发声）。
   */
  public skip(): void {
    let nextPhase: Phase;
    if (this.phase === 'focus') {
      nextPhase = 'shortBreak';
    } else if (this.phase === 'longBreak') {
      nextPhase = 'focus';
      // 长休结束后（含手动跳过）进入新一轮周期
      this.completedFocusInCycle = 0;
    } else {
      nextPhase = 'focus';
    }

    this.phase = nextPhase;
    this.status = 'idle';
    this.totalSeconds = this.getPhaseDurationSeconds(nextPhase);
    this.remainingSeconds = this.totalSeconds;
  }

  /**
   * 推进倒计时（仅在 running 状态下有效）。
   * 支持传入任意正整数秒，供单元测试与 UI 的时间戳差值驱动使用。
   */
  public tick(seconds = 1): boolean {
    if (this.status !== 'running') {
      return false;
    }
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return false;
    }

    const step = Math.floor(seconds);
    if (step <= 0) {
      return false;
    }

    this.syncDate();
    this.remainingSeconds = Math.max(0, this.remainingSeconds - step);

    if (this.remainingSeconds === 0) {
      this.handleNaturalPhaseComplete();
    }
    return true;
  }

  /** 处理倒计时自然归零后的切段与计数逻辑 */
  private handleNaturalPhaseComplete(): void {
    const completedPhase = this.phase;
    let nextPhase: Phase;

    if (completedPhase === 'focus') {
      this.todayCompletedCount += 1;
      this.completedFocusInCycle += 1;
      nextPhase =
        this.completedFocusInCycle % this.config.longBreakInterval === 0
          ? 'longBreak'
          : 'shortBreak';
    } else if (completedPhase === 'longBreak') {
      nextPhase = 'focus';
      this.completedFocusInCycle = 0;
    } else {
      nextPhase = 'focus';
    }

    this.phase = nextPhase;
    this.status = 'idle';
    this.totalSeconds = this.getPhaseDurationSeconds(nextPhase);
    this.remainingSeconds = this.totalSeconds;

    if (this.onPhaseComplete) {
      this.onPhaseComplete({
        completedPhase,
        nextPhase,
        todayCompletedCount: this.todayCompletedCount,
        completedFocusInCycle: this.completedFocusInCycle,
        statsDate: this.statsDate,
      });
    }
  }

  /**
   * 更新配置（时长或静音状态）。
   * 若修改了时长且当前处于 idle 状态，立即刷新当前阶段剩余秒数；
   * 若当前为 running 或 paused，保持本轮倒计时不中断。
   */
  public updateConfig(partial: Partial<TimerConfig>): void {
    const durationChanged =
      (partial.focusMinutes !== undefined &&
        partial.focusMinutes !== this.config.focusMinutes) ||
      (partial.shortBreakMinutes !== undefined &&
        partial.shortBreakMinutes !== this.config.shortBreakMinutes) ||
      (partial.longBreakMinutes !== undefined &&
        partial.longBreakMinutes !== this.config.longBreakMinutes);

    this.config = {
      ...this.config,
      ...partial,
    };

    if (durationChanged && this.status === 'idle') {
      this.totalSeconds = this.getPhaseDurationSeconds(this.phase);
      this.remainingSeconds = this.totalSeconds;
    }
  }

  /** 返回只读结构化状态快照 */
  public getSnapshot(): TimerSnapshot {
    return {
      phase: this.phase,
      status: this.status,
      remainingSeconds: this.remainingSeconds,
      totalSeconds: this.totalSeconds,
      completedFocusInCycle: this.completedFocusInCycle,
      cycleLength: this.config.longBreakInterval,
      currentRound: this.computeCurrentRound(),
      todayCompletedCount: this.todayCompletedCount,
      statsDate: this.statsDate,
      config: { ...this.config },
    };
  }
}

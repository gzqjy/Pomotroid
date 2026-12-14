/** 番茄钟当前所处阶段 */
export type Phase = 'focus' | 'shortBreak' | 'longBreak';

/** 计时器运行状态 */
export type TimerStatus = 'idle' | 'running' | 'paused';

/** 番茄钟持久化配置 */
export interface TimerConfig {
  /** 专注时长（分钟） */
  focusMinutes: number;
  /** 短休时长（分钟） */
  shortBreakMinutes: number;
  /** 长休时长（分钟） */
  longBreakMinutes: number;
  /** 进入长休前需完成的连续专注轮次 */
  longBreakInterval: number;
  /** 是否静音提示音 */
  muted: boolean;
}

/** 可自定义的时长字段子集 */
export type DurationConfig = Pick<
  TimerConfig,
  'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes'
>;

/** 时长字段键名 */
export type DurationField = keyof DurationConfig;

/** 待校验的时长表单原始输入 */
export interface DurationConfigInput {
  focusMinutes: unknown;
  shortBreakMinutes: unknown;
  longBreakMinutes: unknown;
}

/** 时长配置校验结果 */
export interface ValidationResult {
  valid: boolean;
  value?: DurationConfig;
  errors: Partial<Record<DurationField, string>>;
  summary?: string;
}

/** 每日完成统计数据 */
export interface DailyStats {
  /** 本地日期键（YYYY-MM-DD） */
  date: string;
  /** 当日自然完成的专注番茄数 */
  completedCount: number;
}

/** 计时器当前对外快照 */
export interface TimerSnapshot {
  phase: Phase;
  status: TimerStatus;
  remainingSeconds: number;
  totalSeconds: number;
  completedFocusInCycle: number;
  cycleLength: number;
  currentRound: number;
  todayCompletedCount: number;
  statsDate: string;
  config: TimerConfig;
}

/** 阶段自然完成事件载荷 */
export interface PhaseCompleteEvent {
  completedPhase: Phase;
  nextPhase: Phase;
  todayCompletedCount: number;
  completedFocusInCycle: number;
  statsDate: string;
}

/** 阶段自然完成回调函数类型 */
export type PhaseCompleteCallback = (event: PhaseCompleteEvent) => void;

/** 默认计时配置 */
export const DEFAULT_TIMER_CONFIG: Readonly<TimerConfig> = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakInterval: 4,
  muted: false,
};

/** 阶段中文展示名称 */
export const PHASE_LABELS: Readonly<Record<Phase, string>> = {
  focus: '专注',
  shortBreak: '短休',
  longBreak: '长休',
};

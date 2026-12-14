import { describe, expect, it, vi } from 'vitest';
import { PomodoroTimer, formatTime } from '../../src/core/timer';

describe('formatTime 时间格式化', () => {
  it('正确格式化常规秒数为 MM:SS', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(5)).toBe('00:05');
    expect(formatTime(59)).toBe('00:59');
    expect(formatTime(60)).toBe('01:00');
    expect(formatTime(1500)).toBe('25:00');
    expect(formatTime(180 * 60)).toBe('180:00');
  });

  it('对负数、小数及非有限值进行安全钳制', () => {
    expect(formatTime(-10)).toBe('00:00');
    expect(formatTime(Number.NaN)).toBe('00:00');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('00:00');
    expect(formatTime(61.9)).toBe('01:01');
  });
});

describe('PomodoroTimer 核心状态机', () => {
  it('初始化处于专注阶段 idle 状态且倒计时为 25:00', () => {
    const timer = new PomodoroTimer({
      dateProvider: () => '2026-12-14',
    });

    const snap = timer.getSnapshot();
    expect(snap.phase).toBe('focus');
    expect(snap.status).toBe('idle');
    expect(snap.remainingSeconds).toBe(25 * 60);
    expect(formatTime(snap.remainingSeconds)).toBe('25:00');
    expect(snap.completedFocusInCycle).toBe(0);
    expect(snap.currentRound).toBe(1);
    expect(snap.todayCompletedCount).toBe(0);
  });

  it('支持开始、幂等开始、每秒递减、暂停冻结与恢复', () => {
    const timer = new PomodoroTimer({
      dateProvider: () => '2026-12-14',
    });

    // idle 状态下 tick 不生效
    expect(timer.tick(1)).toBe(false);
    expect(timer.getSnapshot().remainingSeconds).toBe(1500);

    timer.start();
    timer.start(); // 幂等
    expect(timer.getSnapshot().status).toBe('running');

    expect(timer.tick(1)).toBe(true);
    expect(timer.getSnapshot().remainingSeconds).toBe(1499);

    timer.pause();
    timer.pause(); // 幂等
    expect(timer.getSnapshot().status).toBe('paused');

    // paused 状态下冻结剩余秒数
    expect(timer.tick(10)).toBe(false);
    expect(timer.getSnapshot().remainingSeconds).toBe(1499);

    // 恢复运行后继续递减
    timer.start();
    expect(timer.tick(5)).toBe(true);
    expect(timer.getSnapshot().remainingSeconds).toBe(1494);
  });

  it('重置仅恢复当前阶段时长并置为 idle，保留今日计数与周期轮次', () => {
    const timer = new PomodoroTimer({
      config: { focusMinutes: 1, shortBreakMinutes: 1, longBreakMinutes: 2 },
      dateProvider: () => '2026-12-14',
    });

    // 先自然完成 1 轮专注进入短休
    timer.start();
    timer.tick(60);
    expect(timer.getSnapshot().phase).toBe('shortBreak');
    expect(timer.getSnapshot().todayCompletedCount).toBe(1);
    expect(timer.getSnapshot().completedFocusInCycle).toBe(1);

    // 在短休中开始计时并重置
    timer.start();
    timer.tick(20);
    expect(timer.getSnapshot().remainingSeconds).toBe(40);

    timer.reset();
    const snap = timer.getSnapshot();
    expect(snap.phase).toBe('shortBreak');
    expect(snap.status).toBe('idle');
    expect(snap.remainingSeconds).toBe(60);
    expect(snap.todayCompletedCount).toBe(1);
    expect(snap.completedFocusInCycle).toBe(1);
  });

  it('跳过会立即切段并置为 idle，不增加计数、不累计轮次、不触发完成回调', () => {
    const onPhaseComplete = vi.fn();
    const timer = new PomodoroTimer({
      config: { focusMinutes: 2, shortBreakMinutes: 1, longBreakMinutes: 3 },
      dateProvider: () => '2026-12-14',
      onPhaseComplete,
    });

    timer.start();
    timer.tick(30);

    // 从专注跳过进入短休
    timer.skip();
    let snap = timer.getSnapshot();
    expect(snap.phase).toBe('shortBreak');
    expect(snap.status).toBe('idle');
    expect(snap.remainingSeconds).toBe(60);
    expect(snap.todayCompletedCount).toBe(0);
    expect(snap.completedFocusInCycle).toBe(0);
    expect(onPhaseComplete).not.toHaveBeenCalled();

    // 从短休跳过回到专注
    timer.skip();
    snap = timer.getSnapshot();
    expect(snap.phase).toBe('focus');
    expect(snap.status).toBe('idle');
    expect(snap.remainingSeconds).toBe(120);
    expect(snap.todayCompletedCount).toBe(0);
    expect(snap.completedFocusInCycle).toBe(0);
    expect(onPhaseComplete).not.toHaveBeenCalled();
  });

  it('遵循 4 轮完整周期：第 1~3 轮进短休，第 4 轮进长休，长休结束后开启新一轮', () => {
    const events: Array<{ completedPhase: string; nextPhase: string }> = [];
    const timer = new PomodoroTimer({
      config: {
        focusMinutes: 1,
        shortBreakMinutes: 1,
        longBreakMinutes: 2,
        longBreakInterval: 4,
      },
      dateProvider: () => '2026-12-14',
      onPhaseComplete: (event) => {
        events.push({
          completedPhase: event.completedPhase,
          nextPhase: event.nextPhase,
        });
      },
    });

    // 第 1 ~ 3 轮：专注 -> 短休 -> 专注
    for (let round = 1; round <= 3; round += 1) {
      expect(timer.getSnapshot().phase).toBe('focus');
      expect(timer.getSnapshot().currentRound).toBe(round);

      timer.start();
      timer.tick(60);

      expect(timer.getSnapshot().phase).toBe('shortBreak');
      expect(timer.getSnapshot().status).toBe('idle');
      expect(timer.getSnapshot().todayCompletedCount).toBe(round);
      expect(timer.getSnapshot().completedFocusInCycle).toBe(round);

      // 短休自然结束回到专注，不增加番茄数
      timer.start();
      timer.tick(60);

      expect(timer.getSnapshot().phase).toBe('focus');
      expect(timer.getSnapshot().status).toBe('idle');
      expect(timer.getSnapshot().todayCompletedCount).toBe(round);
    }

    // 第 4 轮专注自然结束进入长休
    expect(timer.getSnapshot().currentRound).toBe(4);
    timer.start();
    timer.tick(60);

    let snap = timer.getSnapshot();
    expect(snap.phase).toBe('longBreak');
    expect(snap.status).toBe('idle');
    expect(snap.remainingSeconds).toBe(120);
    expect(snap.todayCompletedCount).toBe(4);
    expect(snap.completedFocusInCycle).toBe(4);
    expect(snap.currentRound).toBe(4);

    // 长休自然结束回到专注，周期计数归零开启新一轮 1 / 4
    timer.start();
    timer.tick(120);

    snap = timer.getSnapshot();
    expect(snap.phase).toBe('focus');
    expect(snap.status).toBe('idle');
    expect(snap.remainingSeconds).toBe(60);
    expect(snap.todayCompletedCount).toBe(4);
    expect(snap.completedFocusInCycle).toBe(0);
    expect(snap.currentRound).toBe(1);

    expect(events).toEqual([
      { completedPhase: 'focus', nextPhase: 'shortBreak' },
      { completedPhase: 'shortBreak', nextPhase: 'focus' },
      { completedPhase: 'focus', nextPhase: 'shortBreak' },
      { completedPhase: 'shortBreak', nextPhase: 'focus' },
      { completedPhase: 'focus', nextPhase: 'shortBreak' },
      { completedPhase: 'shortBreak', nextPhase: 'focus' },
      { completedPhase: 'focus', nextPhase: 'longBreak' },
      { completedPhase: 'longBreak', nextPhase: 'focus' },
    ]);
  });

  it('在长休阶段点击跳过时回到专注并重置周期轮次为新一轮 1 / 4', () => {
    const timer = new PomodoroTimer({
      config: {
        focusMinutes: 1,
        shortBreakMinutes: 1,
        longBreakMinutes: 2,
        longBreakInterval: 2,
      },
      dateProvider: () => '2026-12-14',
    });

    // 完成 2 轮进入长休
    timer.start();
    timer.tick(60);
    timer.start();
    timer.tick(60);
    timer.start();
    timer.tick(60);
    expect(timer.getSnapshot().phase).toBe('longBreak');

    timer.skip();
    const snap = timer.getSnapshot();
    expect(snap.phase).toBe('focus');
    expect(snap.completedFocusInCycle).toBe(0);
    expect(snap.currentRound).toBe(1);
    expect(snap.todayCompletedCount).toBe(2);
  });

  it('配置更新在 idle 下立即生效，在 running/paused 下不中断本轮倒计时', () => {
    const timer = new PomodoroTimer({
      dateProvider: () => '2026-12-14',
    });

    // idle 状态下修改立即刷新剩余秒数
    timer.updateConfig({ focusMinutes: 10 });
    expect(timer.getSnapshot().remainingSeconds).toBe(600);

    // running 状态下修改时长保持当前倒计时不中断
    timer.start();
    timer.tick(15);
    expect(timer.getSnapshot().remainingSeconds).toBe(585);
    timer.updateConfig({ focusMinutes: 40 });
    expect(timer.getSnapshot().status).toBe('running');
    expect(timer.getSnapshot().remainingSeconds).toBe(585);

    // paused 状态下修改时长同样保持冻结剩余秒数不中断
    timer.pause();
    timer.updateConfig({ focusMinutes: 30 });
    expect(timer.getSnapshot().status).toBe('paused');
    expect(timer.getSnapshot().remainingSeconds).toBe(585);

    // 重置后按新配置生效
    timer.reset();
    expect(timer.getSnapshot().remainingSeconds).toBe(1800);
  });

  it('支持跨日自动清零今日已完成番茄数', () => {
    let currentDay = '2026-12-14';
    const timer = new PomodoroTimer({
      config: { focusMinutes: 1 },
      initialStats: { date: '2026-12-14', completedCount: 3 },
      dateProvider: () => currentDay,
    });

    expect(timer.getSnapshot().todayCompletedCount).toBe(3);

    // 跨日后开始并完成一轮专注，新的一天应从 0 开始计为 1
    currentDay = '2026-12-15';
    timer.start();
    expect(timer.getSnapshot().todayCompletedCount).toBe(0);
    expect(timer.getSnapshot().statsDate).toBe('2026-12-15');

    timer.tick(60);
    expect(timer.getSnapshot().todayCompletedCount).toBe(1);
  });
});

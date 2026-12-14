import { describe, expect, it } from 'vitest';
import {
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  validateDurationConfig,
} from '../../src/core/validation';

describe('validateDurationConfig 时长配置校验', () => {
  it('接受最小与最大合法边界值（1 与 180）', () => {
    const minResult = validateDurationConfig({
      focusMinutes: MIN_DURATION_MINUTES,
      shortBreakMinutes: MIN_DURATION_MINUTES,
      longBreakMinutes: MIN_DURATION_MINUTES,
    });
    expect(minResult.valid).toBe(true);
    expect(minResult.value).toEqual({
      focusMinutes: 1,
      shortBreakMinutes: 1,
      longBreakMinutes: 1,
    });
    expect(minResult.errors).toEqual({});

    const maxResult = validateDurationConfig({
      focusMinutes: MAX_DURATION_MINUTES,
      shortBreakMinutes: MAX_DURATION_MINUTES,
      longBreakMinutes: MAX_DURATION_MINUTES,
    });
    expect(maxResult.valid).toBe(true);
    expect(maxResult.value).toEqual({
      focusMinutes: 180,
      shortBreakMinutes: 180,
      longBreakMinutes: 180,
    });
  });

  it('接受包含前后空白的合法整数字符串并规范化为数字', () => {
    const result = validateDurationConfig({
      focusMinutes: ' 30 ',
      shortBreakMinutes: '5',
      longBreakMinutes: ' 15',
    });
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({
      focusMinutes: 30,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
    });
  });

  it.each([
    ['0', 0],
    ['负数 -5', -5],
    ['小数 1.5', 1.5],
    ['超上限 181', 181],
    ['空字符串', ''],
    ['纯空白字符串', '   '],
    ['非数字字符串', 'abc'],
    ['数字混字符', '25min'],
    ['小数字符串 1.0', '1.0'],
    ['科学计数法字符串', '1e2'],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['null', null],
    ['undefined', undefined],
    ['布尔值', true],
  ])('拒绝非法输入：%s', (_label, invalidValue) => {
    const result = validateDurationConfig({
      focusMinutes: invalidValue,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
    });
    expect(result.valid).toBe(false);
    expect(result.value).toBeUndefined();
    expect(result.errors.focusMinutes).toBeTruthy();
    expect(result.summary).toContain('专注时长');
  });

  it('同时校验多个非法字段并汇总中文错误提示，且不修改原输入对象', () => {
    const rawInput = {
      focusMinutes: '0',
      shortBreakMinutes: '1.5',
      longBreakMinutes: '181',
    };
    const snapshot = { ...rawInput };

    const result = validateDurationConfig(rawInput);

    expect(result.valid).toBe(false);
    expect(result.errors.focusMinutes).toContain('1 到 180');
    expect(result.errors.shortBreakMinutes).toContain('整数');
    expect(result.errors.longBreakMinutes).toContain('1 到 180');
    expect(result.summary).toContain('；');
    expect(rawInput).toEqual(snapshot);
  });
});

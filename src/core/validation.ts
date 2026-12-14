import type {
  DurationConfig,
  DurationConfigInput,
  DurationField,
  ValidationResult,
} from './types';

/** 允许的最小单阶段时长（分钟） */
export const MIN_DURATION_MINUTES = 1;

/** 允许的最大单阶段时长（分钟） */
export const MAX_DURATION_MINUTES = 180;

const FIELD_LABELS: Readonly<Record<DurationField, string>> = {
  focusMinutes: '专注时长',
  shortBreakMinutes: '短休时长',
  longBreakMinutes: '长休时长',
};

/** 匹配普通十进制数字字面量（允许正负号与小数点，拒绝科学计数法与混入字符） */
const NUMERIC_LITERAL_PATTERN = /^[+-]?\d+(\.\d+)?$/;

interface FieldValidationOutcome {
  valid: boolean;
  value?: number;
  error?: string;
}

/**
 * 校验单个时长字段输入。
 * 仅允许 1 ~ 180 范围内的有限正整数（支持数字或纯整数字符串）。
 */
function validateSingleDuration(
  raw: unknown,
  label: string,
): FieldValidationOutcome {
  if (raw === null || raw === undefined) {
    return { valid: false, error: `${label}不能为空` };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { valid: false, error: `${label}必须是有效数字` };
    }
    if (!Number.isInteger(raw)) {
      return { valid: false, error: `${label}必须为整数` };
    }
    if (raw < MIN_DURATION_MINUTES || raw > MAX_DURATION_MINUTES) {
      return {
        valid: false,
        error: `${label}须在 ${MIN_DURATION_MINUTES} 到 ${MAX_DURATION_MINUTES} 分钟之间`,
      };
    }
    return { valid: true, value: raw };
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return { valid: false, error: `${label}不能为空` };
    }
    if (!NUMERIC_LITERAL_PATTERN.test(trimmed)) {
      return { valid: false, error: `${label}必须是有效数字` };
    }
    if (trimmed.includes('.')) {
      return { valid: false, error: `${label}必须为整数` };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || !Number.isSafeInteger(parsed)) {
      return { valid: false, error: `${label}必须是有效数字` };
    }
    if (parsed < MIN_DURATION_MINUTES || parsed > MAX_DURATION_MINUTES) {
      return {
        valid: false,
        error: `${label}须在 ${MIN_DURATION_MINUTES} 到 ${MAX_DURATION_MINUTES} 分钟之间`,
      };
    }
    return { valid: true, value: parsed };
  }

  return { valid: false, error: `${label}必须是有效数字` };
}

/**
 * 校验专注、短休、长休三项时长配置。
 * 校验失败时仅返回错误明细，不修改外部任何配置对象。
 */
export function validateDurationConfig(
  input: DurationConfigInput,
): ValidationResult {
  const fields: DurationField[] = [
    'focusMinutes',
    'shortBreakMinutes',
    'longBreakMinutes',
  ];

  const errors: Partial<Record<DurationField, string>> = {};
  const normalized: Partial<DurationConfig> = {};

  for (const field of fields) {
    const result = validateSingleDuration(input[field], FIELD_LABELS[field]);
    if (!result.valid || result.value === undefined) {
      errors[field] = result.error ?? `${FIELD_LABELS[field]}输入无效`;
    } else {
      normalized[field] = result.value;
    }
  }

  const errorMessages = Object.values(errors).filter(
    (msg): msg is string => typeof msg === 'string' && msg.length > 0,
  );

  if (errorMessages.length > 0) {
    return {
      valid: false,
      errors,
      summary: errorMessages.join('；'),
    };
  }

  return {
    valid: true,
    value: {
      focusMinutes: normalized.focusMinutes as number,
      shortBreakMinutes: normalized.shortBreakMinutes as number,
      longBreakMinutes: normalized.longBreakMinutes as number,
    },
    errors: {},
  };
}

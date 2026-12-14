// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebAudioSoundPlayer } from '../../src/core/sound';

interface MockOscillatorNode {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockGainNode {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
}

interface MockAudioContextInstance {
  state: AudioContextState;
  currentTime: number;
  destination: Record<string, never>;
  resume: ReturnType<typeof vi.fn>;
  createOscillator: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  oscillators: MockOscillatorNode[];
  gains: MockGainNode[];
}

function createMockAudioContext(
  initialState: AudioContextState,
  initialTime = 1.5,
  resumeImpl?: (ctx: MockAudioContextInstance) => Promise<void>,
): MockAudioContextInstance {
  const oscillators: MockOscillatorNode[] = [];
  const gains: MockGainNode[] = [];

  const ctx: MockAudioContextInstance = {
    state: initialState,
    currentTime: initialTime,
    destination: {},
    oscillators,
    gains,
    resume: vi.fn(() => {
      if (resumeImpl) {
        return resumeImpl(ctx);
      }
      ctx.state = 'running';
      return Promise.resolve();
    }),
    createOscillator: vi.fn(() => {
      const osc: MockOscillatorNode = {
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const gain: MockGainNode = {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
  };

  return ctx;
}

const originalAudioContextDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'AudioContext',
);
const originalWebkitAudioContextDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'webkitAudioContext',
);

function restoreAudioGlobals(): void {
  vi.unstubAllGlobals();
  if (originalAudioContextDescriptor) {
    Object.defineProperty(window, 'AudioContext', originalAudioContextDescriptor);
  } else {
    delete (window as unknown as Record<string, unknown>).AudioContext;
  }
  if (originalWebkitAudioContextDescriptor) {
    Object.defineProperty(
      window,
      'webkitAudioContext',
      originalWebkitAudioContextDescriptor,
    );
  } else {
    delete (window as unknown as Record<string, unknown>).webkitAudioContext;
  }
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

interface NodeProcessLike {
  on?: (event: string, listener: (reason: unknown) => void) => void;
  off?: (event: string, listener: (reason: unknown) => void) => void;
}

/** 同时监听 Node 与浏览器层的未捕获 Promise 拒绝事件，不依赖 @types/node */
function trackUnhandledRejections(): {
  rejections: unknown[];
  dispose: () => void;
} {
  const rejections: unknown[] = [];
  const onNodeUnhandled = (reason: unknown): void => {
    rejections.push(reason);
  };
  const onWindowUnhandled = (event: PromiseRejectionEvent): void => {
    rejections.push(event.reason);
  };

  const nodeProcess = (globalThis as { process?: NodeProcessLike }).process;
  nodeProcess?.on?.('unhandledRejection', onNodeUnhandled);
  window.addEventListener('unhandledrejection', onWindowUnhandled);

  return {
    rejections,
    dispose: () => {
      nodeProcess?.off?.('unhandledRejection', onNodeUnhandled);
      window.removeEventListener('unhandledrejection', onWindowUnhandled);
    },
  };
}

describe('WebAudioSoundPlayer 单元测试', () => {
  afterEach(() => {
    restoreAudioGlobals();
  });

  it('AudioContext 处于 running 状态时同步按当前 currentTime 调度 2 个音节且不调用 resume()', () => {
    const mockCtx = createMockAudioContext('running', 12.5);
    const MockCtor = vi.fn(() => mockCtx);
    vi.stubGlobal('AudioContext', MockCtor);

    const player = new WebAudioSoundPlayer();
    player.playPhaseComplete(false);

    expect(MockCtor).toHaveBeenCalledTimes(1);
    expect(mockCtx.resume).not.toHaveBeenCalled();
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(2);
    expect(mockCtx.createGain).toHaveBeenCalledTimes(2);

    const [firstOsc, secondOsc] = mockCtx.oscillators;
    const [firstGain, secondGain] = mockCtx.gains;

    expect(firstOsc.frequency.setValueAtTime).toHaveBeenCalledWith(523.25, 12.5);
    expect(firstOsc.start).toHaveBeenCalledWith(12.5);
    expect(firstOsc.stop).toHaveBeenCalledWith(12.5 + 0.18 + 0.01);
    expect(firstOsc.connect).toHaveBeenCalledWith(firstGain);
    expect(firstGain.connect).toHaveBeenCalledWith(mockCtx.destination);

    expect(secondOsc.frequency.setValueAtTime).toHaveBeenCalledWith(659.25, 12.7);
    expect(secondOsc.start).toHaveBeenCalledWith(12.7);
    expect(secondOsc.stop).toHaveBeenCalledWith(12.7 + 0.24 + 0.01);
    expect(secondOsc.connect).toHaveBeenCalledWith(secondGain);
    expect(secondGain.connect).toHaveBeenCalledWith(mockCtx.destination);
  });

  it('AudioContext 处于 suspended 时同步不创建节点，resume() resolve 且变为 running 后按最新 currentTime 调度 2 个音节', async () => {
    let resolveResume!: () => void;
    const mockCtx = createMockAudioContext('suspended', 2.0, () => {
      return new Promise<void>((resolve) => {
        resolveResume = resolve;
      });
    });
    vi.stubGlobal('AudioContext', vi.fn(() => mockCtx));

    const player = new WebAudioSoundPlayer();
    player.playPhaseComplete(false);

    // 同步阶段不得提前创建任何音频节点
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
    expect(mockCtx.createOscillator).not.toHaveBeenCalled();
    expect(mockCtx.createGain).not.toHaveBeenCalled();

    // 模拟浏览器异步恢复，恢复后 currentTime 已推进
    mockCtx.state = 'running';
    mockCtx.currentTime = 8.4;
    resolveResume();
    await flushMicrotasks();

    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(2);
    expect(mockCtx.createGain).toHaveBeenCalledTimes(2);
    expect(mockCtx.oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(
      523.25,
      8.4,
    );
    expect(mockCtx.oscillators[0].start).toHaveBeenCalledWith(8.4);
    expect(mockCtx.oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(
      659.25,
      8.4 + 0.2,
    );
    expect(mockCtx.oscillators[1].start).toHaveBeenCalledWith(8.4 + 0.2);
  });

  it('AudioContext 处于 suspended 且 resume() reject 时静默放弃、无未捕获拒绝且不创建节点', async () => {
    const tracker = trackUnhandledRejections();

    try {
      const mockCtx = createMockAudioContext('suspended', 1.0, () =>
        Promise.reject(new Error('Autoplay blocked')),
      );
      vi.stubGlobal('AudioContext', vi.fn(() => mockCtx));

      const player = new WebAudioSoundPlayer();
      expect(() => player.playPhaseComplete(false)).not.toThrow();

      await flushMicrotasks();

      expect(mockCtx.resume).toHaveBeenCalledTimes(1);
      expect(mockCtx.createOscillator).toHaveBeenCalledTimes(0);
      expect(mockCtx.createGain).toHaveBeenCalledTimes(0);
      expect(tracker.rejections).toHaveLength(0);
    } finally {
      tracker.dispose();
    }
  });

  it('AudioContext 处于 suspended 且 resume() resolve 但状态仍非 running 时放弃播放且不创建节点', async () => {
    const mockCtx = createMockAudioContext('suspended', 3.0, () => {
      // resolve 后状态仍保持 suspended
      return Promise.resolve();
    });
    vi.stubGlobal('AudioContext', vi.fn(() => mockCtx));

    const player = new WebAudioSoundPlayer();
    player.playPhaseComplete(false);
    await flushMicrotasks();

    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(0);
    expect(mockCtx.createGain).toHaveBeenCalledTimes(0);
  });

  it('AudioContext 处于 closed 等其他状态时放弃播放，不调用 resume() 也不创建节点', () => {
    const mockCtx = createMockAudioContext('closed', 5.0);
    vi.stubGlobal('AudioContext', vi.fn(() => mockCtx));

    const player = new WebAudioSoundPlayer();
    player.playPhaseComplete(false);

    expect(mockCtx.resume).not.toHaveBeenCalled();
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(0);
    expect(mockCtx.createGain).toHaveBeenCalledTimes(0);
  });

  it('静音、缺少 AudioContext 以及 unlock() 异常时均安全静默不抛错', async () => {
    // 1. 静音模式直接返回，不创建上下文或节点
    const mockCtx = createMockAudioContext('running', 1.0);
    const MockCtor = vi.fn(() => mockCtx);
    vi.stubGlobal('AudioContext', MockCtor);

    const mutedPlayer = new WebAudioSoundPlayer();
    mutedPlayer.playPhaseComplete(true);
    expect(MockCtor).not.toHaveBeenCalled();
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(0);

    // 2. 无 AudioContext / webkitAudioContext 时安全静默
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, 'webkitAudioContext', {
      configurable: true,
      value: undefined,
    });
    const noAudioPlayer = new WebAudioSoundPlayer();
    expect(() => noAudioPlayer.unlock()).not.toThrow();
    expect(() => noAudioPlayer.playPhaseComplete(false)).not.toThrow();

    // 3. unlock() 时 resume() 同步抛错或异步 reject 均安全静默
    const tracker = trackUnhandledRejections();

    try {
      const throwingCtx = createMockAudioContext('suspended', 1.0, () => {
        throw new Error('Sync resume failure');
      });
      Object.defineProperty(window, 'AudioContext', {
        configurable: true,
        value: vi.fn(() => throwingCtx),
      });
      const syncThrowPlayer = new WebAudioSoundPlayer();
      expect(() => syncThrowPlayer.unlock()).not.toThrow();

      const rejectingCtx = createMockAudioContext('suspended', 1.0, () =>
        Promise.reject(new Error('Async resume failure')),
      );
      Object.defineProperty(window, 'AudioContext', {
        configurable: true,
        value: vi.fn(() => rejectingCtx),
      });
      const asyncRejectPlayer = new WebAudioSoundPlayer();
      expect(() => asyncRejectPlayer.unlock()).not.toThrow();

      await flushMicrotasks();
      expect(tracker.rejections).toHaveLength(0);
    } finally {
      tracker.dispose();
    }
  });
});

/** 提示音播放器抽象接口 */
export interface SoundPlayer {
  unlock(): void;
  playPhaseComplete(muted: boolean): void;
}

type AudioContextConstructor = typeof AudioContext;

interface WindowWithAudio extends Window {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
}

/**
 * 基于 Web Audio API 的零资源提示音播放器。
 * 在静音、不支持 AudioContext（如 jsdom）或调用异常时安全静默降级。
 */
export class WebAudioSoundPlayer implements SoundPlayer {
  private context: AudioContext | null = null;

  private getOrCreateContext(): AudioContext | null {
    if (this.context) {
      return this.context;
    }
    try {
      if (typeof window === 'undefined') {
        return null;
      }
      const win = window as WindowWithAudio;
      const Ctor = win.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) {
        return null;
      }
      this.context = new Ctor();
      return this.context;
    } catch {
      return null;
    }
  }

  /** 在用户交互事件中解锁音频上下文，避免被浏览器自动播放策略拦截 */
  public unlock(): void {
    try {
      const ctx = this.getOrCreateContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    } catch {
      // 安全降级，不影响主流程
    }
  }

  /** 以调用时刻的音频上下文时间为基准排程双音节提示音 */
  private schedulePhaseCompleteTones(ctx: AudioContext): void {
    const now = ctx.currentTime;
    this.scheduleTone(ctx, 523.25, now, 0.18, 0.16);
    this.scheduleTone(ctx, 659.25, now + 0.2, 0.24, 0.18);
  }

  /** 播放温和的双音节阶段完成提示音 */
  public playPhaseComplete(muted: boolean): void {
    if (muted) {
      return;
    }
    try {
      const ctx = this.getOrCreateContext();
      if (!ctx) {
        return;
      }
      if (ctx.state === 'running') {
        this.schedulePhaseCompleteTones(ctx);
      } else if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            if (ctx.state === 'running') {
              this.schedulePhaseCompleteTones(ctx);
            }
          })
          .catch(() => {});
      }
    } catch {
      // 安全静默失败，绝不抛出未捕获异常
    }
  }

  private scheduleTone(
    ctx: AudioContext,
    frequency: number,
    startTime: number,
    duration: number,
    peakGain: number,
  ): void {
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, startTime);

    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.01);
  }
}

export interface DubQueueItem {
  id: string;
  enqueuedAt: number;
  play: (playbackRate: number) => Promise<void>;
  cancel?: () => void;
}

export interface DubQueueOptions {
  /** Base playback speed (default 1.0) */
  baseRate?: number;
  /** Whether to automatically speed up when multiple items are waiting */
  adaptiveCatchUp?: boolean;
  /** Maximum queue size before oldest pending items are dropped */
  maxQueueSize?: number;
  /** Maximum age (ms) of a queued item before it is skipped as stale */
  maxAgeMs?: number;
  /** Delay (ms) after finishing playback before releasing audio ducking */
  duckReleaseDelayMs?: number;
  /** Callback fired when ducking state toggles (true = duck original tab audio) */
  onDuckChange?: (ducked: boolean) => void;
  /** Clock provider (injectable for deterministic tests) */
  now?: () => number;
}

/**
 * Serialized dubbing playback queue with:
 * - Adaptive playback-rate catch-up so dubbing never drifts behind the video
 * - Stale-segment shedding during network spikes
 * - Smooth debounced audio-ducking signals for the original video stream
 */
export class DubAudioQueue {
  private queue: DubQueueItem[] = [];
  private isPlaying = false;
  private isDucked = false;
  private duckReleaseTimer: ReturnType<typeof setTimeout> | null = null;
  private activeItem: DubQueueItem | null = null;

  private baseRate: number;
  private adaptiveCatchUp: boolean;
  private readonly maxQueueSize: number;
  private readonly maxAgeMs: number;
  private readonly duckReleaseDelayMs: number;
  private readonly onDuckChange?: (ducked: boolean) => void;
  private readonly now: () => number;

  constructor(options: DubQueueOptions = {}) {
    this.baseRate = options.baseRate ?? 1.0;
    this.adaptiveCatchUp = options.adaptiveCatchUp ?? true;
    this.maxQueueSize = options.maxQueueSize ?? 4;
    this.maxAgeMs = options.maxAgeMs ?? 12000;
    this.duckReleaseDelayMs = options.duckReleaseDelayMs ?? 240;
    this.onDuckChange = options.onDuckChange;
    this.now = options.now ?? (() => Date.now());
  }

  public updateOptions(patch: Pick<DubQueueOptions, 'baseRate' | 'adaptiveCatchUp'>): void {
    if (patch.baseRate !== undefined) this.baseRate = patch.baseRate;
    if (patch.adaptiveCatchUp !== undefined) this.adaptiveCatchUp = patch.adaptiveCatchUp;
  }

  public get pendingCount(): number {
    return this.queue.length;
  }

  public get playing(): boolean {
    return this.isPlaying;
  }

  public computePlaybackRate(backlogCount: number): number {
    const base = Math.max(0.75, Math.min(1.5, this.baseRate));
    if (!this.adaptiveCatchUp || backlogCount <= 0) {
      return Number(base.toFixed(2));
    }
    const boost = backlogCount === 1 ? 0.12 : Math.min(0.32, 0.12 + (backlogCount - 1) * 0.1);
    return Number(Math.min(1.45, base + boost).toFixed(2));
  }

  public enqueue(item: DubQueueItem): void {
    // Shed oldest queued items if backlog exceeds maxQueueSize
    while (this.queue.length >= this.maxQueueSize) {
      this.queue.shift();
    }
    this.queue.push(item);
    if (!this.isPlaying) {
      void this.drain();
    }
  }

  public clear(): void {
    this.queue = [];
    if (this.activeItem?.cancel) {
      try {
        this.activeItem.cancel();
      } catch {
        // Ignore cancel errors
      }
    }
    this.activeItem = null;
    this.isPlaying = false;
    this.releaseDuckImmediately();
  }

  private async drain(): Promise<void> {
    if (this.isPlaying) return;
    this.isPlaying = true;

    while (this.queue.length > 0) {
      const next = this.queue.shift()!;
      const age = this.now() - next.enqueuedAt;
      if (age > this.maxAgeMs) {
        continue;
      }

      this.acquireDuck();
      this.activeItem = next;
      const rate = this.computePlaybackRate(this.queue.length);
      try {
        await next.play(rate);
      } catch {
        // Skip broken audio clip and continue draining
      } finally {
        if (this.activeItem === next) {
          this.activeItem = null;
        }
      }
    }

    this.isPlaying = false;
    this.scheduleDuckRelease();
  }

  private acquireDuck(): void {
    if (this.duckReleaseTimer !== null) {
      clearTimeout(this.duckReleaseTimer);
      this.duckReleaseTimer = null;
    }
    if (!this.isDucked) {
      this.isDucked = true;
      this.onDuckChange?.(true);
    }
  }

  private scheduleDuckRelease(): void {
    if (!this.isDucked) return;
    if (this.duckReleaseTimer !== null) {
      clearTimeout(this.duckReleaseTimer);
    }
    if (this.duckReleaseDelayMs <= 0) {
      this.releaseDuckImmediately();
      return;
    }
    this.duckReleaseTimer = setTimeout(() => {
      this.duckReleaseTimer = null;
      if (!this.isPlaying && this.queue.length === 0 && this.isDucked) {
        this.isDucked = false;
        this.onDuckChange?.(false);
      }
    }, this.duckReleaseDelayMs);
  }

  private releaseDuckImmediately(): void {
    if (this.duckReleaseTimer !== null) {
      clearTimeout(this.duckReleaseTimer);
      this.duckReleaseTimer = null;
    }
    if (this.isDucked) {
      this.isDucked = false;
      this.onDuckChange?.(false);
    }
  }
}

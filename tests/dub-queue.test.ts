import { describe, expect, it } from 'vitest';
import { DubAudioQueue } from '../src/core/dub-queue';

describe('DubAudioQueue', () => {
  it('plays queued items sequentially and triggers ducking lifecycle', async () => {
    const events: string[] = [];
    const duckStates: boolean[] = [];

    const queue = new DubAudioQueue({
      baseRate: 1.0,
      adaptiveCatchUp: true,
      duckReleaseDelayMs: 0,
      onDuckChange: (ducked) => duckStates.push(ducked)
    });

    const rates: number[] = [];
    const p = new Promise<void>((resolve) => {
      queue.enqueue({
        id: '1',
        enqueuedAt: Date.now(),
        play: async (rate) => {
          rates.push(rate);
          events.push('start-1');
          await new Promise((r) => setTimeout(r, 20));
          events.push('end-1');
        }
      });

      queue.enqueue({
        id: '2',
        enqueuedAt: Date.now(),
        play: async (rate) => {
          rates.push(rate);
          events.push('start-2');
          await new Promise((r) => setTimeout(r, 15));
          events.push('end-2');
          resolve();
        }
      });
    });

    await p;
    await new Promise((r) => setTimeout(r, 10));

    expect(events).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
    expect(duckStates).toEqual([true, false]);
    expect(rates[0]).toBe(1.0);
    expect(rates[1]).toBe(1.0);
  });

  it('accelerates playback rate adaptively when backlog builds up', () => {
    const queue = new DubAudioQueue({ baseRate: 1.0, adaptiveCatchUp: true });
    expect(queue.computePlaybackRate(0)).toBe(1.0);
    expect(queue.computePlaybackRate(1)).toBe(1.12);
    expect(queue.computePlaybackRate(2)).toBe(1.22);
    expect(queue.computePlaybackRate(5)).toBeLessThanOrEqual(1.45);

    queue.updateOptions({ adaptiveCatchUp: false });
    expect(queue.computePlaybackRate(3)).toBe(1.0);
  });

  it('drops stale items older than maxAgeMs', async () => {
    let fakeNow = 20000;
    const played: string[] = [];

    const queue = new DubAudioQueue({
      maxAgeMs: 5000,
      duckReleaseDelayMs: 0,
      now: () => fakeNow
    });

    queue.enqueue({
      id: 'stale',
      enqueuedAt: 10000,
      play: async () => {
        played.push('stale');
      }
    });

    queue.enqueue({
      id: 'fresh',
      enqueuedAt: 19500,
      play: async () => {
        played.push('fresh');
      }
    });

    await new Promise((r) => setTimeout(r, 25));
    expect(played).toEqual(['fresh']);
  });

  it('invokes active item cancel() and immediately releases ducking on clear()', async () => {
    const duckStates: boolean[] = [];
    let cancelled = false;

    const queue = new DubAudioQueue({
      duckReleaseDelayMs: 500,
      onDuckChange: (d) => duckStates.push(d)
    });

    queue.enqueue({
      id: 'active-clip',
      enqueuedAt: Date.now(),
      play: () => new Promise<void>(() => { /* hangs until cancelled */ }),
      cancel: () => {
        cancelled = true;
      }
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(duckStates).toEqual([true]);

    queue.clear();
    expect(cancelled).toBe(true);
    expect(duckStates).toEqual([true, false]);
  });
});

import { describe, expect, it } from 'vitest';
import { AdaptiveVadSegmenter } from '../src/core/vad';

function makeFrame(sampleCount: number, amplitude: number): Float32Array {
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = Math.sin((i / 16000) * 2 * Math.PI * 440) * amplitude;
  }
  return out;
}

describe('AdaptiveVadSegmenter', () => {
  const FRAME_100MS = 1600;

  it('ignores pure silence and low ambient hum', () => {
    const vad = new AdaptiveVadSegmenter({ sampleRate: 16000, threshold: 0.015 });
    for (let i = 0; i < 20; i++) {
      expect(vad.push(makeFrame(FRAME_100MS, 0.002))).toHaveLength(0);
    }
    expect(vad.flush()).toBeNull();
  });

  it('captures speech with pre-roll and emits segment after pause', () => {
    const vad = new AdaptiveVadSegmenter({
      sampleRate: 16000,
      threshold: 0.02,
      silenceMs: 400,
      minSpeechMs: 300,
      preRollMs: 200
    });

    // 300ms silence -> populates pre-roll
    for (let i = 0; i < 3; i++) {
      expect(vad.push(makeFrame(FRAME_100MS, 0.001))).toHaveLength(0);
    }

    // 600ms speech
    for (let i = 0; i < 6; i++) {
      expect(vad.push(makeFrame(FRAME_100MS, 0.25))).toHaveLength(0);
    }

    // 400ms silence -> triggers emission on the 4th silent frame
    let emittedCount = 0;
    let durationMs = 0;
    for (let i = 0; i < 4; i++) {
      const segs = vad.push(makeFrame(FRAME_100MS, 0.001));
      if (segs.length > 0) {
        emittedCount += segs.length;
        durationMs = segs[0].durationMs;
      }
    }

    expect(emittedCount).toBe(1);
    // Should include pre-roll + speech + small trailing pad (> 700ms)
    expect(durationMs).toBeGreaterThanOrEqual(700);
    expect(durationMs).toBeLessThanOrEqual(1100);
  });

  it('filters out brief clicks shorter than minSpeechMs', () => {
    const vad = new AdaptiveVadSegmenter({
      sampleRate: 16000,
      threshold: 0.02,
      silenceMs: 300,
      minSpeechMs: 400
    });

    // Only 100ms burst
    vad.push(makeFrame(FRAME_100MS, 0.3));
    let emitted = 0;
    for (let i = 0; i < 5; i++) {
      emitted += vad.push(makeFrame(FRAME_100MS, 0.0)).length;
    }
    expect(emitted).toBe(0);
  });

  it('splits continuous monologues cleanly at maxSegmentMs', () => {
    const vad = new AdaptiveVadSegmenter({
      sampleRate: 16000,
      threshold: 0.02,
      silenceMs: 500,
      maxSegmentMs: 2000,
      minSpeechMs: 300
    });

    const emitted: number[] = [];
    for (let i = 0; i < 26; i++) {
      // Introduce a brief quieter dip around 1.6s
      const amp = i === 16 ? 0.04 : 0.28;
      const segs = vad.push(makeFrame(FRAME_100MS, amp));
      for (const s of segs) emitted.push(s.durationMs);
    }

    expect(emitted.length).toBeGreaterThanOrEqual(1);
    expect(emitted[0]).toBeGreaterThanOrEqual(1200);
    expect(emitted[0]).toBeLessThanOrEqual(2100);
  });
});

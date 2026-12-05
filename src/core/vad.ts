import { float32ToInt16 } from './wav';

export interface VadOptions {
  sampleRate?: number;
  /** Minimum RMS threshold to count as speech */
  threshold?: number;
  /** Silence duration (ms) before closing a speech segment */
  silenceMs?: number;
  /** Maximum duration (ms) of a single speech segment before forced clean split */
  maxSegmentMs?: number;
  /** Minimum speech duration (ms) required to emit a segment (filters clicks/coughs) */
  minSpeechMs?: number;
  /** Pre-roll audio kept before speech onset so first syllables are not clipped */
  preRollMs?: number;
}

export interface SpeechSegment {
  pcm16: Int16Array;
  sampleRate: number;
  durationMs: number;
}

/**
 * Adaptive Voice Activity Detection (VAD) segmenter.
 * Buffers 16kHz audio frames, tracks ambient noise floor, preserves a pre-roll buffer,
 * and splits speech cleanly at natural pauses (or lowest-energy dip at maxSegmentMs).
 */
export class AdaptiveVadSegmenter {
  private readonly sampleRate: number;
  private threshold: number;
  private silenceMs: number;
  private maxSegmentMs: number;
  private minSpeechMs: number;
  private readonly preRollSamples: number;

  private preRollChunks: Float32Array[] = [];
  private preRollLength = 0;

  private speechChunks: Float32Array[] = [];
  private speechSamples = 0;
  private activeSpeechSamples = 0;
  private trailingSilenceSamples = 0;
  private isSpeaking = false;
  private noiseFloor = 0.004;

  constructor(options: VadOptions = {}) {
    this.sampleRate = options.sampleRate ?? 16000;
    this.threshold = options.threshold ?? 0.015;
    this.silenceMs = options.silenceMs ?? 550;
    this.maxSegmentMs = options.maxSegmentMs ?? 6500;
    this.minSpeechMs = options.minSpeechMs ?? 450;
    this.preRollSamples = Math.round(((options.preRollMs ?? 300) / 1000) * this.sampleRate);
  }

  public updateOptions(patch: Partial<VadOptions>): void {
    if (patch.threshold !== undefined) this.threshold = patch.threshold;
    if (patch.silenceMs !== undefined) this.silenceMs = patch.silenceMs;
    if (patch.maxSegmentMs !== undefined) this.maxSegmentMs = patch.maxSegmentMs;
    if (patch.minSpeechMs !== undefined) this.minSpeechMs = patch.minSpeechMs;
  }

  public push(frame: Float32Array): SpeechSegment[] {
    if (frame.length === 0) return [];

    const emitted: SpeechSegment[] = [];
    const rms = computeRms(frame);
    const dynamicThreshold = Math.max(this.threshold, this.noiseFloor * 2.4);
    const voiceActive = rms >= dynamicThreshold;

    if (!this.isSpeaking) {
      if (voiceActive) {
        this.isSpeaking = true;
        this.trailingSilenceSamples = 0;
        this.activeSpeechSamples = frame.length;
        // Prepend pre-roll so the first syllable is preserved
        for (const pre of this.preRollChunks) {
          this.speechChunks.push(pre);
          this.speechSamples += pre.length;
        }
        this.preRollChunks = [];
        this.preRollLength = 0;

        const copy = new Float32Array(frame);
        this.speechChunks.push(copy);
        this.speechSamples += copy.length;
      } else {
        // Slowly adapt noise floor while silent
        this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04;
        this.pushPreRoll(frame);
      }
      return emitted;
    }

    // Currently inside a speech segment
    const copy = new Float32Array(frame);
    this.speechChunks.push(copy);
    this.speechSamples += copy.length;

    if (voiceActive) {
      this.activeSpeechSamples += frame.length;
      this.trailingSilenceSamples = 0;
    } else {
      this.trailingSilenceSamples += frame.length;
    }

    const silenceSamplesLimit = Math.round((this.silenceMs / 1000) * this.sampleRate);
    const maxSamplesLimit = Math.round((this.maxSegmentMs / 1000) * this.sampleRate);

    if (this.trailingSilenceSamples >= silenceSamplesLimit) {
      const seg = this.finalizeSegment(true);
      if (seg) emitted.push(seg);
    } else if (this.speechSamples >= maxSamplesLimit) {
      // Split at the quietest boundary in the trailing ~800ms so we don't cut mid-syllable
      const seg = this.splitAtLowestEnergyBoundary();
      if (seg) emitted.push(seg);
    }

    return emitted;
  }

  public flush(): SpeechSegment | null {
    if (!this.isSpeaking || this.speechSamples === 0) {
      this.reset();
      return null;
    }
    return this.finalizeSegment(false);
  }

  public reset(): void {
    this.preRollChunks = [];
    this.preRollLength = 0;
    this.speechChunks = [];
    this.speechSamples = 0;
    this.activeSpeechSamples = 0;
    this.trailingSilenceSamples = 0;
    this.isSpeaking = false;
  }

  private pushPreRoll(frame: Float32Array): void {
    this.preRollChunks.push(new Float32Array(frame));
    this.preRollLength += frame.length;
    while (this.preRollLength > this.preRollSamples && this.preRollChunks.length > 1) {
      const dropped = this.preRollChunks.shift()!;
      this.preRollLength -= dropped.length;
    }
  }

  private finalizeSegment(trimExcessSilence: boolean): SpeechSegment | null {
    const minSpeechSamples = Math.round((this.minSpeechMs / 1000) * this.sampleRate);
    const hadEnoughSpeech = this.activeSpeechSamples >= minSpeechSamples;

    const merged = concatFloat32(this.speechChunks, this.speechSamples);
    // Keep at most 180ms of trailing silence so the decoder has natural end context
    const keepTrailing = Math.round(0.18 * this.sampleRate);
    const trimAmount = trimExcessSilence
      ? Math.max(0, this.trailingSilenceSamples - keepTrailing)
      : 0;
    const endIdx = Math.max(0, merged.length - trimAmount);

    this.speechChunks = [];
    this.speechSamples = 0;
    this.activeSpeechSamples = 0;
    this.trailingSilenceSamples = 0;
    this.isSpeaking = false;

    if (!hadEnoughSpeech || endIdx < minSpeechSamples) {
      return null;
    }

    const slice = merged.subarray(0, endIdx);
    return {
      pcm16: float32ToInt16(slice),
      sampleRate: this.sampleRate,
      durationMs: Math.round((slice.length / this.sampleRate) * 1000)
    };
  }

  private splitAtLowestEnergyBoundary(): SpeechSegment | null {
    const merged = concatFloat32(this.speechChunks, this.speechSamples);
    const searchWindow = Math.min(Math.round(0.8 * this.sampleRate), Math.floor(merged.length / 3));
    const step = Math.round(0.04 * this.sampleRate); // 40ms window

    let bestSplit = merged.length;
    let lowestRms = Number.POSITIVE_INFINITY;

    const startSearch = Math.max(step, merged.length - searchWindow);
    for (let pos = startSearch; pos <= merged.length - step; pos += step) {
      const windowRms = computeRms(merged.subarray(pos, pos + step));
      if (windowRms < lowestRms) {
        lowestRms = windowRms;
        bestSplit = pos + Math.floor(step / 2);
      }
    }

    const head = merged.subarray(0, bestSplit);
    const tail = merged.subarray(bestSplit);

    this.speechChunks = tail.length > 0 ? [new Float32Array(tail)] : [];
    this.speechSamples = tail.length;
    this.activeSpeechSamples = tail.length;
    this.trailingSilenceSamples = 0;
    this.isSpeaking = tail.length > 0;

    return {
      pcm16: float32ToInt16(head),
      sampleRate: this.sampleRate,
      durationMs: Math.round((head.length / this.sampleRate) * 1000)
    };
  }
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

function concatFloat32(chunks: Float32Array[], totalLength: number): Float32Array {
  const out = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

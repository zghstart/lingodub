import { describe, expect, it } from 'vitest';
import {
  base64ToUint8,
  downsampleBuffer,
  encodePcm16ToWav,
  float32ToInt16,
  int16ToFloat32,
  pcm16BytesToInt16,
  uint8ToBase64
} from '../src/core/wav';

describe('wav & PCM helpers', () => {
  it('downsamples 48kHz audio cleanly to 16kHz (3:1)', () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) {
      input[i] = 0.5;
    }
    const out = downsampleBuffer(input, 48000, 16000);
    expect(out.length).toBe(160);
    expect(out[0]).toBeCloseTo(0.5, 4);
    expect(out[159]).toBeCloseTo(0.5, 4);
  });

  it('converts Float32 <-> Int16 with proper clamping', () => {
    const src = new Float32Array([-1.5, -1.0, 0, 0.5, 1.0, 1.5]);
    const i16 = float32ToInt16(src);
    expect(Array.from(i16)).toEqual([-32768, -32768, 0, 16384, 32767, 32767]);
    const f32 = int16ToFloat32(i16);
    expect(f32[1]).toBeCloseTo(-1, 3);
    expect(f32[3]).toBeCloseTo(0.5, 3);
    expect(f32[4]).toBeCloseTo(1, 3);
  });

  it('encodes valid 16kHz mono 16-bit RIFF/WAVE binary', () => {
    const samples = new Int16Array([0, 1000, -1000, 32767, -32768]);
    const wav = encodePcm16ToWav(samples, 16000);
    expect(wav.byteLength).toBe(44 + samples.length * 2);

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const riff = String.fromCharCode(...wav.subarray(0, 4));
    const wave = String.fromCharCode(...wav.subarray(8, 12));
    const fmt = String.fromCharCode(...wav.subarray(12, 16));
    const dataTag = String.fromCharCode(...wav.subarray(36, 40));

    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(fmt).toBe('fmt ');
    expect(dataTag).toBe('data');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(16000); // Sample rate
    expect(view.getUint16(34, true)).toBe(16); // Bits per sample
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
    expect(view.getInt16(46, true)).toBe(1000);
    expect(view.getInt16(48, true)).toBe(-1000);
  });

  it('round-trips base64 and PCM16 bytes cleanly', () => {
    const original = new Int16Array([-12345, 0, 24680, 32000]);
    const bytes = new Uint8Array(original.buffer);
    const b64 = uint8ToBase64(bytes);
    const decodedBytes = base64ToUint8(b64);
    const decodedInt16 = pcm16BytesToInt16(decodedBytes);
    expect(Array.from(decodedInt16)).toEqual(Array.from(original));
  });
});

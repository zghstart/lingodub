import type { LingoDubSettings, SessionStatus, SubtitlePayload } from '../shared/types';

export interface EngineCallbacks {
  onSubtitle: (payload: SubtitlePayload) => void;
  /** Emitted when the engine produces an encoded audio file (e.g. MP3/WAV from TTS API) */
  onEncodedDubAudio: (audioData: ArrayBuffer, id: string) => void;
  /** Emitted when the engine produces raw PCM16 24kHz audio (e.g. Gemini Live) */
  onPcm24kDubAudio: (pcm16: Int16Array, id: string) => void;
  /** Emitted when browser SpeechSynthesis fallback should speak a line */
  onBrowserSpeechDub: (text: string, lang: string, id: string) => void;
  onStatus: (status: SessionStatus, errorMessage?: string | null, latencyMs?: number | null) => void;
}

export interface TranslationEngine {
  start(): Promise<void>;
  /** Feed 16kHz mono Float32 PCM audio frames continuously */
  pushAudioFrame(frame16k: Float32Array): void;
  updateSettings(settings: LingoDubSettings): void;
  stop(): Promise<void>;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  modelsCount?: number;
}

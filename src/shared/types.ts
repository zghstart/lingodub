export type EngineType = 'openai-compatible' | 'gemini-live';

export type OpenAIPipelineMode = 'direct-audio' | 'asr-then-llm';

export type TtsProviderMode = 'openai-compatible' | 'browser-speech' | 'off';

export type SubtitleDisplayMode = 'bilingual' | 'target-only';

export type SessionStatus = 'idle' | 'connecting' | 'running' | 'reconnecting' | 'error';

export interface LingoDubSettings {
  /** Selected preset identifier (informational; custom edits still persist) */
  presetId: string;
  /** Primary engine: OpenAI-compatible REST gateway (ZenMux, etc.) or Gemini Live WebSocket */
  engine: EngineType;

  /** Target translation language (BCP-47 or readable name, default zh-CN) */
  targetLanguage: string;
  /** Source language hint ('auto', 'en', 'ja', 'ko', etc.) */
  sourceLanguage: string;

  /** OpenAI-compatible gateway settings (ZenMux, OpenRouter, custom) */
  apiBaseUrl: string;
  apiKey: string;
  pipelineMode: OpenAIPipelineMode;
  /** Multimodal audio-to-text model (e.g. qwen/qwen3.8-omni-flash, google/gemini-3.8-flash) */
  directAudioModel: string;
  /** Dedicated ASR model when pipelineMode === 'asr-then-llm' */
  asrModel: string;
  /** Text LLM model when pipelineMode === 'asr-then-llm' */
  llmModel: string;

  /** TTS simultaneous dubbing settings for OpenAI-compatible engine */
  dubbingEnabled: boolean;
  ttsProvider: TtsProviderMode;
  ttsModel: string;
  ttsVoice: string;
  ttsSpeed: number;
  /** Optional separate TTS API base URL / key (falls back to apiBaseUrl / apiKey when empty) */
  ttsBaseUrl: string;
  ttsApiKey: string;

  /** Gemini Live direct WebSocket settings */
  geminiApiKey: string;
  geminiLiveModel: string;

  /** Audio ducking & playback controls */
  /** Volume of original tab video while AI dubbing is speaking (0.0 to 1.0) */
  duckingVolume: number;
  /** Volume of AI dubbing speech (0.0 to 1.5) */
  dubVolume: number;
  /** Auto-accelerate queued dubbing segments if falling behind */
  adaptiveCatchUp: boolean;

  /** VAD segmentation tuning (for OpenAI-compatible engine) */
  vadSilenceMs: number;
  vadMaxSegmentMs: number;
  vadMinSpeechMs: number;
  vadThreshold: number;

  /** Context & prompt customization */
  glossary: string;
  customPrompt: string;

  /** Subtitle overlay appearance */
  subtitleMode: SubtitleDisplayMode;
  subtitleFontSize: number;
  subtitleOpacity: number;
  subtitleMaxLines: number;
  subtitleBottomOffset: number;
}

export interface SubtitlePayload {
  id: string;
  source: string;
  translation: string;
  isFinal: boolean;
  timestamp: number;
  latencyMs?: number;
}

export interface SessionState {
  status: SessionStatus;
  tabId: number | null;
  engine: EngineType;
  dubbingEnabled: boolean;
  subtitleMode: SubtitleDisplayMode;
  latencyMs: number | null;
  segmentsProcessed: number;
  errorMessage: string | null;
}

export interface TranslationTurn {
  source: string;
  translation: string;
}

export interface PresetConfig {
  id: string;
  name: string;
  description: string;
  badge: string;
  patch: Partial<LingoDubSettings>;
}

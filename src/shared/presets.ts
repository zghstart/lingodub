import type { LingoDubSettings, PresetConfig } from './types';

export const DEFAULT_SETTINGS: LingoDubSettings = {
  presetId: 'zenmux-gemini-lite-fast',
  engine: 'openai-compatible',

  targetLanguage: 'zh-CN',
  sourceLanguage: 'auto',

  apiBaseUrl: 'https://zenmux.ai/api/v1',
  apiKey: '',
  pipelineMode: 'direct-audio',
  directAudioModel: 'google/gemini-3.5-flash-lite',
  asrModel: 'openai/gpt-transcribe',
  llmModel: 'qwen/qwen3.8-flash',

  dubbingEnabled: false,
  ttsProvider: 'openai-compatible',
  ttsModel: 'google/gemini-3.8-flash-lite-tts',
  ttsVoice: 'Aoede',
  ttsSpeed: 1.05,
  ttsBaseUrl: '',
  ttsApiKey: '',

  geminiApiKey: '',
  geminiLiveModel: 'gemini-3.5-live-translate-preview',

  duckingVolume: 0.18,
  dubVolume: 1.0,
  adaptiveCatchUp: true,

  vadSilenceMs: 550,
  vadMaxSegmentMs: 6500,
  vadMinSpeechMs: 450,
  vadThreshold: 0.015,

  glossary: '',
  customPrompt: '',

  subtitleMode: 'bilingual',
  subtitleFontSize: 20,
  subtitleOpacity: 0.82,
  subtitleMaxLines: 2,
  subtitleBottomOffset: 56
};

export const PRESETS: PresetConfig[] = [
  {
    id: 'zenmux-gemini-lite-fast',
    name: 'ZenMux · Gemini 3.5 Flash-Lite 极速直译 + Gemini TTS',
    description: '实测综合首选（~2.8s 响应）。英/日语精准直译，配合 Gemini 3.8 Flash-Lite TTS 自然中文同传。',
    badge: '实测推荐',
    patch: {
      presetId: 'zenmux-gemini-lite-fast',
      engine: 'openai-compatible',
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      pipelineMode: 'direct-audio',
      directAudioModel: 'google/gemini-3.5-flash-lite',
      ttsProvider: 'openai-compatible',
      ttsModel: 'google/gemini-3.8-flash-lite-tts',
      ttsVoice: 'Aoede'
    }
  },
  {
    id: 'zenmux-gemini-flash-hq',
    name: 'ZenMux · Gemini 3.8 Flash 精翻 + Gemini TTS',
    description: '英美俚语与日语口语理解更细腻，适合影视剧、深度访谈和复杂语境。',
    badge: '高精准',
    patch: {
      presetId: 'zenmux-gemini-flash-hq',
      engine: 'openai-compatible',
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      pipelineMode: 'direct-audio',
      directAudioModel: 'google/gemini-3.8-flash',
      ttsProvider: 'openai-compatible',
      ttsModel: 'google/gemini-3.8-flash-tts',
      ttsVoice: 'Kore'
    }
  },
  {
    id: 'zenmux-qwen-omni',
    name: 'ZenMux · Qwen3.8 Omni 经济直译 + 免费本地同传',
    description: '超低单价音频直译模型，搭配浏览器内置语音合成实现零额外 TTS 费用同传。',
    badge: '超省钱',
    patch: {
      presetId: 'zenmux-qwen-omni',
      engine: 'openai-compatible',
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      pipelineMode: 'direct-audio',
      directAudioModel: 'qwen/qwen3.8-omni-flash',
      ttsProvider: 'browser-speech'
    }
  },
  {
    id: 'gemini-live-direct',
    name: 'Google AI Studio · Gemini Live 原生同传',
    description: 'WebSocket 全双工端到端同声传译，1~2 秒超低延迟（支持 AI Studio 免费/Pro 额度）。',
    badge: '超低延迟',
    patch: {
      presetId: 'gemini-live-direct',
      engine: 'gemini-live',
      geminiLiveModel: 'gemini-3.5-live-translate-preview'
    }
  },
  {
    id: 'custom-openai',
    name: '自定义 OpenAI 兼容网关',
    description: '自由接入 OpenRouter、硅基流动、One-API 或本地代理，支持标准音频直译或 ASR+LLM。',
    badge: '通用',
    patch: {
      presetId: 'custom-openai',
      engine: 'openai-compatible',
      pipelineMode: 'direct-audio',
      ttsProvider: 'openai-compatible',
      ttsModel: 'tts-1',
      ttsVoice: 'alloy'
    }
  }
];

export const TARGET_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'zh-CN', label: '简体中文 (zh-CN)' },
  { code: 'zh-TW', label: '繁體中文 (zh-TW)' },
  { code: 'en', label: 'English (en)' },
  { code: 'ja', label: '日本語 (ja)' },
  { code: 'ko', label: '한국어 (ko)' },
  { code: 'es', label: 'Español (es)' },
  { code: 'fr', label: 'Français (fr)' },
  { code: 'de', label: 'Deutsch (de)' }
];

export const SOURCE_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'auto', label: '自动检测 (Auto)' },
  { code: 'en', label: '英语 (English)' },
  { code: 'ja', label: '日语 (Japanese)' },
  { code: 'ko', label: '韩语 (Korean)' },
  { code: 'fr', label: '法语 (French)' },
  { code: 'de', label: '德语 (German)' },
  { code: 'es', label: '西班牙语 (Spanish)' },
  { code: 'ru', label: '俄语 (Russian)' }
];

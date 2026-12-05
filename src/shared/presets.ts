import type { LingoDubSettings, PresetConfig } from './types';

export const DEFAULT_SETTINGS: LingoDubSettings = {
  presetId: 'zenmux-qwen-omni-doubao',
  engine: 'openai-compatible',

  targetLanguage: 'zh-CN',
  sourceLanguage: 'auto',

  apiBaseUrl: 'https://zenmux.ai/api/v1',
  apiKey: '',
  pipelineMode: 'direct-audio',
  directAudioModel: 'qwen/qwen3.8-omni-flash',
  asrModel: 'bytedance/doubao-seed-asr-2.0',
  llmModel: 'qwen/qwen3.8-flash',

  dubbingEnabled: false,
  ttsProvider: 'openai-compatible',
  ttsModel: 'bytedance/doubao-seed-tts-3.0',
  ttsVoice: 'alloy',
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
    id: 'zenmux-qwen-omni-doubao',
    name: 'ZenMux · Qwen3.8 Omni 直译 + 豆包 3.0 同传',
    description: '性价比最高。单次音频直译英/日语并附带上下文，配音采用豆包 3.0 中文语音。',
    badge: '推荐',
    patch: {
      presetId: 'zenmux-qwen-omni-doubao',
      engine: 'openai-compatible',
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      pipelineMode: 'direct-audio',
      directAudioModel: 'qwen/qwen3.8-omni-flash',
      ttsProvider: 'openai-compatible',
      ttsModel: 'bytedance/doubao-seed-tts-3.0',
      ttsVoice: 'alloy'
    }
  },
  {
    id: 'zenmux-gemini-flash',
    name: 'ZenMux · Gemini 3.8 Flash 直译 + Gemini TTS',
    description: '英美俚语与日语口语理解极强，适合影视剧、访谈和深度播客。',
    badge: '高精准',
    patch: {
      presetId: 'zenmux-gemini-flash',
      engine: 'openai-compatible',
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      pipelineMode: 'direct-audio',
      directAudioModel: 'google/gemini-3.8-flash',
      ttsProvider: 'openai-compatible',
      ttsModel: 'google/gemini-3.8-flash-lite-tts',
      ttsVoice: 'Aoede'
    }
  },
  {
    id: 'zenmux-asr-llm',
    name: 'ZenMux · 豆包 ASR + Qwen 精翻 + 豆包 TTS',
    description: '经典两段式流水线，适合需要极高识别准确率或自由替换任意纯文本大模型的场景。',
    badge: '两段式',
    patch: {
      presetId: 'zenmux-asr-llm',
      engine: 'openai-compatible',
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      pipelineMode: 'asr-then-llm',
      asrModel: 'bytedance/doubao-seed-asr-2.0',
      llmModel: 'qwen/qwen3.8-flash',
      ttsProvider: 'openai-compatible',
      ttsModel: 'bytedance/doubao-seed-tts-3.0',
      ttsVoice: 'alloy'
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
    description: '自由接入 OpenRouter、硅基流动、One-API 或本地代理，支持浏览器自带语音免费配音。',
    badge: '通用',
    patch: {
      presetId: 'custom-openai',
      engine: 'openai-compatible',
      pipelineMode: 'direct-audio',
      ttsProvider: 'browser-speech'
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

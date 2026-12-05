import { AdaptiveVadSegmenter, type SpeechSegment } from '../core/vad';
import {
  buildDirectAudioSystemPrompt,
  buildTextTranslationSystemPrompt,
  parseTranslationResponse
} from '../core/translation-prompt';
import { base64ToUint8, encodePcm16ToWav, uint8ToBase64 } from '../core/wav';
import { normalizeBaseUrl } from '../shared/storage';
import type { LingoDubSettings, TranslationTurn } from '../shared/types';
import type { ConnectionTestResult, EngineCallbacks, TranslationEngine } from './types';

export type FetchLike = typeof fetch;

export class OpenAICompatibleEngine implements TranslationEngine {
  private settings: LingoDubSettings;
  private readonly callbacks: EngineCallbacks;
  private readonly fetchFn: FetchLike;
  private readonly vad: AdaptiveVadSegmenter;

  private running = false;
  private contextHistory: TranslationTurn[] = [];
  private segmentQueue: SpeechSegment[] = [];
  private processing = false;
  private segmentSeq = 0;
  private abortController: AbortController | null = null;

  constructor(
    settings: LingoDubSettings,
    callbacks: EngineCallbacks,
    fetchFn: FetchLike = globalThis.fetch.bind(globalThis)
  ) {
    this.settings = { ...settings };
    this.callbacks = callbacks;
    this.fetchFn = fetchFn;
    this.vad = new AdaptiveVadSegmenter({
      sampleRate: 16000,
      threshold: settings.vadThreshold,
      silenceMs: settings.vadSilenceMs,
      maxSegmentMs: settings.vadMaxSegmentMs,
      minSpeechMs: settings.vadMinSpeechMs
    });
  }

  public async start(): Promise<void> {
    if (!this.settings.apiKey.trim()) {
      const err = '请先在设置页填写 API Key（例如 ZenMux API Key）';
      this.callbacks.onStatus('error', err);
      throw new Error(err);
    }
    if (!this.settings.apiBaseUrl.trim()) {
      const err = '请先在设置页填写 API Base URL（例如 https://zenmux.ai/api/v1）';
      this.callbacks.onStatus('error', err);
      throw new Error(err);
    }
    this.running = true;
    this.abortController = new AbortController();
    this.contextHistory = [];
    this.segmentQueue = [];
    this.vad.reset();
    this.callbacks.onStatus('running', null, null);
  }

  public updateSettings(settings: LingoDubSettings): void {
    this.settings = { ...settings };
    this.vad.updateOptions({
      threshold: settings.vadThreshold,
      silenceMs: settings.vadSilenceMs,
      maxSegmentMs: settings.vadMaxSegmentMs,
      minSpeechMs: settings.vadMinSpeechMs
    });
  }

  public pushAudioFrame(frame16k: Float32Array): void {
    if (!this.running) return;
    const segments = this.vad.push(frame16k);
    for (const seg of segments) {
      this.enqueueSegment(seg);
    }
  }

  public async stop(): Promise<void> {
    this.running = false;
    this.vad.reset();
    this.segmentQueue = [];
    this.abortController?.abort();
    this.abortController = null;
    this.callbacks.onStatus('idle', null, null);
  }

  /** Exposed for deterministic tests to wait until pending segments finish */
  public async waitUntilIdle(): Promise<void> {
    while (this.processing || this.segmentQueue.length > 0) {
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  private enqueueSegment(segment: SpeechSegment): void {
    // Prevent unbounded backlog if API slows down; keep newest 3 pending clips
    if (this.segmentQueue.length >= 3) {
      this.segmentQueue.shift();
    }
    this.segmentQueue.push(segment);
    if (!this.processing) {
      void this.drainSegments();
    }
  }

  private async drainSegments(): Promise<void> {
    if (this.processing) return;
    this.processing = true;

    while (this.running && this.segmentQueue.length > 0) {
      const seg = this.segmentQueue.shift()!;
      await this.processSegment(seg);
    }

    this.processing = false;
  }

  private async processSegment(segment: SpeechSegment): Promise<void> {
    const id = `seg-${++this.segmentSeq}-${Date.now()}`;
    const startedAt = Date.now();
    const signal = this.abortController?.signal;

    try {
      const wavBytes = encodePcm16ToWav(segment.pcm16, segment.sampleRate);

      const translated =
        this.settings.pipelineMode === 'asr-then-llm'
          ? await this.runAsrThenLlm(wavBytes, signal)
          : await this.runDirectAudioTranslation(wavBytes, signal);

      if (!this.running || !translated) {
        return;
      }

      const latencyMs = Date.now() - startedAt;
      this.contextHistory.push({
        source: translated.source,
        translation: translated.translation
      });
      if (this.contextHistory.length > 6) {
        this.contextHistory.shift();
      }

      this.callbacks.onSubtitle({
        id,
        source: translated.source,
        translation: translated.translation,
        isFinal: true,
        timestamp: Date.now(),
        latencyMs
      });
      this.callbacks.onStatus('running', null, latencyMs);

      if (this.settings.dubbingEnabled && this.settings.ttsProvider !== 'off') {
        void this.synthesizeDub(translated.translation, id, signal);
      }
    } catch (error) {
      if (!this.running || (error instanceof Error && error.name === 'AbortError')) {
        return;
      }
      // Keep status 'running' for transient per-segment API failures so subtitles & stop controls stay alive
      const message = error instanceof Error ? error.message : String(error);
      this.callbacks.onStatus('running', message);
    }
  }

  private async runDirectAudioTranslation(
    wavBytes: Uint8Array,
    signal?: AbortSignal
  ): Promise<TranslationTurn | null> {
    const baseUrl = normalizeBaseUrl(this.settings.apiBaseUrl);
    const model = this.settings.directAudioModel.trim();
    const base64Audio = uint8ToBase64(wavBytes);
    const systemPrompt = buildDirectAudioSystemPrompt(this.settings, this.contextHistory);

    const preferDataUri = shouldUseAudioDataUri(model);
    let response = await this.postDirectAudioRequest(
      baseUrl,
      model,
      systemPrompt,
      preferDataUri ? `data:audio/wav;base64,${base64Audio}` : base64Audio,
      signal
    );

    // Auto-fallback between raw base64 and data URI if a third-party gateway expects the other format
    if (!response.ok && response.status === 400) {
      const errDetail = await safeReadErrorText(response);
      const needsFlip = /url|inline_data|base64|data:/i.test(errDetail);
      if (needsFlip) {
        response = await this.postDirectAudioRequest(
          baseUrl,
          model,
          systemPrompt,
          preferDataUri ? base64Audio : `data:audio/wav;base64,${base64Audio}`,
          signal
        );
      } else {
        throw new Error(`直译接口报错 (${response.status}): ${errDetail}`);
      }
    }

    if (!response.ok) {
      const detail = await safeReadErrorText(response);
      throw new Error(`直译接口报错 (${response.status}): ${detail}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content ?? '';
    return parseTranslationResponse(rawContent);
  }

  private async postDirectAudioRequest(
    baseUrl: string,
    model: string,
    systemPrompt: string,
    audioDataField: string,
    signal?: AbortSignal
  ): Promise<Response> {
    return this.fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${this.settings.apiKey.trim()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Listen carefully and return ONLY the JSON object {"source":"...","translation":"..."}.'
              },
              {
                type: 'input_audio',
                input_audio: {
                  data: audioDataField,
                  format: 'wav'
                }
              }
            ]
          }
        ]
      })
    });
  }

  private async runAsrThenLlm(
    wavBytes: Uint8Array,
    signal?: AbortSignal
  ): Promise<TranslationTurn | null> {
    const baseUrl = normalizeBaseUrl(this.settings.apiBaseUrl);

    // Step 1: ASR transcription via /audio/transcriptions
    const formData = new FormData();
    const wavSlice = wavBytes.buffer.slice(
      wavBytes.byteOffset,
      wavBytes.byteOffset + wavBytes.byteLength
    ) as ArrayBuffer;
    const audioBlob = new Blob([wavSlice], { type: 'audio/wav' });
    formData.append('file', audioBlob, 'segment.wav');
    formData.append('model', this.settings.asrModel.trim());
    if (this.settings.sourceLanguage && this.settings.sourceLanguage !== 'auto') {
      formData.append('language', this.settings.sourceLanguage);
    }

    const asrRes = await this.fetchFn(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${this.settings.apiKey.trim()}`
      },
      body: formData
    });

    if (!asrRes.ok) {
      const detail = await safeReadErrorText(asrRes);
      throw new Error(`ASR 识别报错 (${asrRes.status}): ${detail}`);
    }

    const asrData = (await asrRes.json()) as { text?: string };
    const sourceText = (asrData.text ?? '').trim();
    if (!sourceText) return null;

    // Step 2: Contextual translation via /chat/completions
    const systemPrompt = buildTextTranslationSystemPrompt(this.settings, this.contextHistory);
    const llmRes = await this.fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${this.settings.apiKey.trim()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.settings.llmModel.trim(),
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: sourceText }
        ]
      })
    });

    if (!llmRes.ok) {
      const detail = await safeReadErrorText(llmRes);
      throw new Error(`LLM 翻译报错 (${llmRes.status}): ${detail}`);
    }

    const llmData = (await llmRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const translation = (llmData.choices?.[0]?.message?.content ?? '').trim();
    if (!translation) return null;

    return { source: sourceText, translation };
  }

  private async synthesizeDub(text: string, id: string, signal?: AbortSignal): Promise<void> {
    if (!text.trim() || !this.running) return;

    if (this.settings.ttsProvider === 'browser-speech') {
      this.callbacks.onBrowserSpeechDub(text, this.settings.targetLanguage, id);
      return;
    }

    const baseUrl = normalizeBaseUrl(this.settings.ttsBaseUrl || this.settings.apiBaseUrl);
    const apiKey = (this.settings.ttsApiKey || this.settings.apiKey).trim();
    const ttsModel = this.settings.ttsModel.trim();
    const isGeminiTts = /gemini.*tts/i.test(ttsModel);

    try {
      const bodyPayload: Record<string, unknown> = {
        model: ttsModel,
        input: text,
        voice: this.settings.ttsVoice.trim() || (isGeminiTts ? 'Aoede' : 'alloy'),
        response_format: isGeminiTts ? 'pcm' : 'mp3'
      };
      if (!isGeminiTts) {
        bodyPayload.speed = this.settings.ttsSpeed;
      }

      const res = await this.fetchFn(`${baseUrl}/audio/speech`, {
        method: 'POST',
        signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(bodyPayload)
      });

      if (!res.ok) {
        const detail = await safeReadErrorText(res);
        throw new Error(`TTS 配音报错 (${res.status}): ${detail}`);
      }

      const audioBuffer = await extractAudioArrayBuffer(res);
      if (this.running && audioBuffer.byteLength > 0) {
        this.callbacks.onEncodedDubAudio(audioBuffer, id);
      }
    } catch (error) {
      if (!this.running || (error instanceof Error && error.name === 'AbortError')) {
        return;
      }
      // Surface TTS failure as a non-fatal warning while keeping active subtitle session running
      const message = error instanceof Error ? error.message : String(error);
      this.callbacks.onStatus('running', message);
    }
  }
}

export async function testOpenAICompatibleConnection(
  settings: Pick<LingoDubSettings, 'apiBaseUrl' | 'apiKey'>,
  fetchFn: FetchLike = globalThis.fetch.bind(globalThis)
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  const baseUrl = normalizeBaseUrl(settings.apiBaseUrl);
  if (!baseUrl) {
    return { ok: false, message: '请填写 API Base URL', latencyMs: 0 };
  }
  if (!settings.apiKey.trim()) {
    return { ok: false, message: '请填写 API Key', latencyMs: 0 };
  }

  try {
    const res = await fetchFn(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${settings.apiKey.trim()}`
      }
    });
    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      const detail = await safeReadErrorText(res);
      return {
        ok: false,
        message: `连接失败 (${res.status}): ${detail}`,
        latencyMs
      };
    }
    const json = (await res.json()) as { data?: unknown[] };
    const count = Array.isArray(json.data) ? json.data.length : undefined;
    return {
      ok: true,
      message: count !== undefined ? `连接成功，发现 ${count} 个可用模型` : '连接成功',
      latencyMs,
      modelsCount: count
    };
  } catch (err) {
    return {
      ok: false,
      message: `网络错误: ${err instanceof Error ? err.message : String(err)}`,
      latencyMs: Date.now() - startedAt
    };
  }
}

async function safeReadErrorText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 220) || response.statusText;
  } catch {
    return response.statusText || 'Unknown error';
  }
}

export function shouldUseAudioDataUri(model: string): boolean {
  return /^(qwen|xiaomi)\//i.test(model.trim());
}

/**
 * Supports both standard OpenAI binary audio responses (`audio/mpeg`, `audio/wav`)
 * and JSON-wrapped base64 WAV/audio responses (used by ZenMux Gemini TTS endpoints).
 */
export async function extractAudioArrayBuffer(response: Response): Promise<ArrayBuffer> {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = (await response.json()) as { audio?: string; data?: string };
    const b64Raw = (json.audio ?? json.data ?? '').trim();
    if (!b64Raw) return new ArrayBuffer(0);
    const b64 = b64Raw.replace(/^data:[^;]+;base64,/, '');
    const bytes = base64ToUint8(b64);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  return response.arrayBuffer();
}

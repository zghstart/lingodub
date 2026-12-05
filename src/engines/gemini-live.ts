import { buildGeminiLiveSystemInstruction } from '../core/translation-prompt';
import {
  base64ToUint8,
  float32ToInt16,
  pcm16BytesToInt16,
  uint8ToBase64
} from '../core/wav';
import type { LingoDubSettings } from '../shared/types';
import type { EngineCallbacks, TranslationEngine } from './types';

export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

const WS_OPEN = 1;
const GEMINI_WS_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

/**
 * Direct WebSocket engine for Google Gemini Live API.
 * Supports both dedicated `gemini-3.5-live-translate-preview` (native translationConfig)
 * and general `gemini-3.8-live` (simultaneous interpreter systemInstruction).
 */
export class GeminiLiveEngine implements TranslationEngine {
  private settings: LingoDubSettings;
  private readonly callbacks: EngineCallbacks;
  private readonly createWs: WebSocketFactory;

  private ws: WebSocketLike | null = null;
  private running = false;
  private setupComplete = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  // Buffer ~100ms chunks of 16kHz audio (1600 samples) before pushing to Live API
  private pcmBuffer: number[] = [];
  private readonly chunkSampleCount = 1600;

  private currentTurnId = 0;
  private activeSourceText = '';
  private activeTargetText = '';
  private lastChunkSentAt = 0;

  constructor(
    settings: LingoDubSettings,
    callbacks: EngineCallbacks,
    createWs: WebSocketFactory = (url) => new WebSocket(url) as unknown as WebSocketLike
  ) {
    this.settings = { ...settings };
    this.callbacks = callbacks;
    this.createWs = createWs;
  }

  public async start(): Promise<void> {
    if (!this.settings.geminiApiKey.trim()) {
      const err = '请先在设置页填写 Google AI Studio 的 Gemini API Key';
      this.callbacks.onStatus('error', err);
      throw new Error(err);
    }

    this.running = true;
    this.reconnectAttempts = 0;
    this.pcmBuffer = [];
    this.activeSourceText = '';
    this.activeTargetText = '';
    this.connect();
  }

  public updateSettings(settings: LingoDubSettings): void {
    const modelChanged = settings.geminiLiveModel !== this.settings.geminiLiveModel;
    const langChanged = settings.targetLanguage !== this.settings.targetLanguage;
    this.settings = { ...settings };
    if (this.running && (modelChanged || langChanged)) {
      this.closeSocketOnly();
      this.connect();
    }
  }

  public pushAudioFrame(frame16k: Float32Array): void {
    if (!this.running || !this.setupComplete || !this.ws || this.ws.readyState !== WS_OPEN) {
      return;
    }

    const int16 = float32ToInt16(frame16k);
    for (let i = 0; i < int16.length; i++) {
      this.pcmBuffer.push(int16[i]);
    }

    while (this.pcmBuffer.length >= this.chunkSampleCount) {
      const slice = new Int16Array(this.pcmBuffer.splice(0, this.chunkSampleCount));
      const bytes = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength);
      const b64 = uint8ToBase64(bytes);
      this.lastChunkSentAt = Date.now();
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data: b64,
              mimeType: 'audio/pcm;rate=16000'
            }
          }
        })
      );
    }
  }

  public async stop(): Promise<void> {
    this.running = false;
    this.setupComplete = false;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSocketOnly();
    this.pcmBuffer = [];
    this.callbacks.onStatus('idle', null, null);
  }

  public buildSetupMessage(): Record<string, unknown> {
    const modelName = this.settings.geminiLiveModel.trim() || 'gemini-3.5-live-translate-preview';
    const fullModel = modelName.startsWith('models/') ? modelName : `models/${modelName}`;
    const isNativeTranslateModel = modelName.includes('translate');

    const generationConfig: Record<string, unknown> = {
      responseModalities: ['AUDIO']
    };

    if (isNativeTranslateModel) {
      generationConfig.translationConfig = {
        targetLanguageCode: this.settings.targetLanguage || 'zh-CN',
        echoTargetLanguage: false
      };
    }

    const setup: Record<string, unknown> = {
      model: fullModel,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      generationConfig
    };

    const instruction = buildGeminiLiveSystemInstruction(this.settings);
    if (!isNativeTranslateModel || this.settings.glossary.trim() || this.settings.customPrompt.trim()) {
      setup.systemInstruction = {
        parts: [{ text: instruction }]
      };
    }

    return { setup };
  }

  private connect(): void {
    this.setupComplete = false;
    this.callbacks.onStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting', null, null);

    const url = `${GEMINI_WS_ENDPOINT}?key=${encodeURIComponent(this.settings.geminiApiKey.trim())}`;
    const ws = this.createWs(url);
    this.ws = ws;

    ws.onopen = () => {
      if (!this.running) {
        ws.close();
        return;
      }
      ws.send(JSON.stringify(this.buildSetupMessage()));
    };

    ws.onmessage = (event) => {
      void this.handleMessageData(event.data);
    };

    ws.onerror = () => {
      if (!this.running) return;
      this.callbacks.onStatus('error', 'Gemini Live WebSocket 连接异常');
    };

    ws.onclose = (ev) => {
      if (this.ws === ws) {
        this.ws = null;
      }
      this.setupComplete = false;
      if (!this.running) return;
      this.scheduleReconnect(ev.reason || `连接断开 (${ev.code ?? 0})`);
    };
  }

  private async handleMessageData(rawData: unknown): Promise<void> {
    if (!this.running) return;

    let text: string;
    if (typeof rawData === 'string') {
      text = rawData;
    } else if (typeof Blob !== 'undefined' && rawData instanceof Blob) {
      text = await rawData.text();
    } else if (rawData instanceof ArrayBuffer) {
      text = new TextDecoder().decode(rawData);
    } else {
      return;
    }

    let msg: GeminiServerMessage;
    try {
      msg = JSON.parse(text) as GeminiServerMessage;
    } catch {
      return;
    }

    if (msg.setupComplete !== undefined) {
      this.setupComplete = true;
      this.reconnectAttempts = 0;
      this.callbacks.onStatus('running', null, null);
      return;
    }

    if (msg.goAway) {
      // Server asks us to recycle session gracefully before timeout
      this.closeSocketOnly();
      this.connect();
      return;
    }

    const sc = msg.serverContent;
    if (!sc) return;

    const latencyMs = this.lastChunkSentAt > 0 ? Math.min(15000, Date.now() - this.lastChunkSentAt) : undefined;
    let subtitleUpdated = false;

    if (sc.inputTranscription?.text) {
      this.activeSourceText += sc.inputTranscription.text;
      subtitleUpdated = true;
    }

    if (sc.outputTranscription?.text) {
      this.activeTargetText += sc.outputTranscription.text;
      subtitleUpdated = true;
    }

    const parts = sc.modelTurn?.parts ?? [];
    for (const part of parts) {
      if (part.text) {
        this.activeTargetText += part.text;
        subtitleUpdated = true;
      }
      if (part.inlineData?.data && this.settings.dubbingEnabled) {
        const bytes = base64ToUint8(part.inlineData.data);
        const pcm16 = pcm16BytesToInt16(bytes);
        if (pcm16.length > 0) {
          this.callbacks.onPcm24kDubAudio(pcm16, `live-${this.currentTurnId}-${Date.now()}`);
        }
      }
    }

    const isFinal = Boolean(sc.turnComplete);
    if (subtitleUpdated || (isFinal && (this.activeTargetText.trim() || this.activeSourceText.trim()))) {
      const turnId = `live-turn-${this.currentTurnId}`;
      this.callbacks.onSubtitle({
        id: turnId,
        source: this.activeSourceText.trim(),
        translation: this.activeTargetText.trim(),
        isFinal,
        timestamp: Date.now(),
        latencyMs
      });
      if (latencyMs !== undefined) {
        this.callbacks.onStatus('running', null, latencyMs);
      }
    }

    if (isFinal) {
      this.currentTurnId++;
      this.activeSourceText = '';
      this.activeTargetText = '';
    }
  }

  private scheduleReconnect(reason: string): void {
    if (this.reconnectAttempts >= 5) {
      this.callbacks.onStatus('error', `Gemini Live 重连失败: ${reason}`);
      this.running = false;
      return;
    }
    this.reconnectAttempts++;
    const delayMs = Math.min(8000, 1000 * Math.pow(1.8, this.reconnectAttempts - 1));
    this.callbacks.onStatus('reconnecting', `连接中断，${Math.round(delayMs / 1000)}秒后重连...`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.running) this.connect();
    }, delayMs);
  }

  private closeSocketOnly(): void {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      old.onopen = null;
      old.onmessage = null;
      old.onerror = null;
      old.onclose = null;
      try {
        old.close(1000, 'client_stop');
      } catch {
        // Ignore close errors
      }
    }
  }
}

interface GeminiServerMessage {
  setupComplete?: Record<string, unknown>;
  goAway?: { timeLeft?: string };
  serverContent?: {
    turnComplete?: boolean;
    interrupted?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
      }>;
    };
  };
}

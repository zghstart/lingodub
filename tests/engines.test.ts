import { describe, expect, it } from 'vitest';
import { GeminiLiveEngine, type WebSocketLike } from '../src/engines/gemini-live';
import {
  extractAudioArrayBuffer,
  OpenAICompatibleEngine,
  shouldUseAudioDataUri,
  testOpenAICompatibleConnection
} from '../src/engines/openai-compatible';
import type { EngineCallbacks } from '../src/engines/types';
import { DEFAULT_SETTINGS } from '../src/shared/presets';
import type { LingoDubSettings, SubtitlePayload } from '../src/shared/types';
import { uint8ToBase64 } from '../src/core/wav';

function makeAudioChunk(samples: number, amp: number): Float32Array {
  const arr = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    arr[i] = Math.sin((i / 16000) * 2 * Math.PI * 300) * amp;
  }
  return arr;
}

function createCollectorCallbacks() {
  const subtitles: SubtitlePayload[] = [];
  const encodedDubs: ArrayBuffer[] = [];
  const pcm24kDubs: Int16Array[] = [];
  const browserDubs: string[] = [];
  const statuses: Array<{ status: string; error?: string | null }> = [];

  const callbacks: EngineCallbacks = {
    onSubtitle: (p) => subtitles.push(p),
    onEncodedDubAudio: (buf) => encodedDubs.push(buf),
    onPcm24kDubAudio: (pcm) => pcm24kDubs.push(pcm),
    onBrowserSpeechDub: (txt) => browserDubs.push(txt),
    onStatus: (status, error) => statuses.push({ status, error })
  };

  return { callbacks, subtitles, encodedDubs, pcm24kDubs, browserDubs, statuses };
}

describe('OpenAICompatibleEngine (ZenMux / generic gateway)', () => {
  it('runs direct-audio translation and TTS dubbing against ZenMux-compatible endpoints', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/chat/completions')) {
        const parsed = JSON.parse(String(init?.body));
        calls.push({ url, body: parsed });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    source: 'Welcome back to the channel!',
                    translation: '欢迎回到本频道！'
                  })
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/audio/speech')) {
        const parsed = JSON.parse(String(init?.body));
        calls.push({ url, body: parsed });
        // Simulate ZenMux Gemini TTS returning JSON-wrapped base64 WAV
        const fakeWav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00]);
        return new Response(
          JSON.stringify({ audio: uint8ToBase64(fakeWav), mime_type: 'audio/wav' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const settings: LingoDubSettings = {
      ...DEFAULT_SETTINGS,
      apiBaseUrl: 'https://zenmux.ai/api/v1/',
      apiKey: 'sk-test-zenmux',
      pipelineMode: 'direct-audio',
      directAudioModel: 'qwen/qwen3.8-omni-flash',
      dubbingEnabled: true,
      ttsProvider: 'openai-compatible',
      ttsModel: 'google/gemini-3.8-flash-lite-tts',
      ttsVoice: 'Aoede',
      vadSilenceMs: 300,
      vadMinSpeechMs: 300,
      vadThreshold: 0.02
    };

    const col = createCollectorCallbacks();
    const engine = new OpenAICompatibleEngine(settings, col.callbacks, mockFetch);
    await engine.start();

    // Feed 500ms speech + 400ms silence -> triggers 1 segment
    for (let i = 0; i < 5; i++) engine.pushAudioFrame(makeAudioChunk(1600, 0.3));
    for (let i = 0; i < 4; i++) engine.pushAudioFrame(makeAudioChunk(1600, 0.0));

    await engine.waitUntilIdle();
    await new Promise((r) => setTimeout(r, 30));

    expect(col.subtitles).toHaveLength(1);
    expect(col.subtitles[0].source).toBe('Welcome back to the channel!');
    expect(col.subtitles[0].translation).toBe('欢迎回到本频道！');

    const chatCall = calls.find((c) => c.url === 'https://zenmux.ai/api/v1/chat/completions');
    expect(chatCall).toBeDefined();
    const userContent = (chatCall!.body as { messages: Array<{ content: Array<{ type: string; input_audio?: { format: string; data: string } }> }> }).messages[1].content;
    expect(userContent[1].type).toBe('input_audio');
    expect(userContent[1].input_audio?.format).toBe('wav');
    // qwen/* models require data URI format on ZenMux
    expect(userContent[1].input_audio?.data.startsWith('data:audio/wav;base64,')).toBe(true);

    const ttsCall = calls.find((c) => c.url === 'https://zenmux.ai/api/v1/audio/speech');
    expect(ttsCall).toBeDefined();
    expect((ttsCall!.body as { model: string; response_format: string }).model).toBe('google/gemini-3.8-flash-lite-tts');
    expect((ttsCall!.body as { response_format: string }).response_format).toBe('pcm');
    expect(col.encodedDubs).toHaveLength(1);
    expect(col.encodedDubs[0].byteLength).toBe(8);

    expect(shouldUseAudioDataUri('qwen/qwen3.8-omni-flash')).toBe(true);
    expect(shouldUseAudioDataUri('google/gemini-3.5-flash-lite')).toBe(false);

    const binaryRes = new Response(new Uint8Array([1, 2, 3, 4]), {
      headers: { 'Content-Type': 'audio/mpeg' }
    });
    expect((await extractAudioArrayBuffer(binaryRes)).byteLength).toBe(4);

    await engine.stop();
  });

  it('runs asr-then-llm two-stage pipeline and browser-speech fallback', async () => {
    const hitUrls: string[] = [];
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      hitUrls.push(url);
      if (url.endsWith('/audio/transcriptions')) {
        return new Response(JSON.stringify({ text: 'ありがとうございます' }), { status: 200 });
      }
      if (url.endsWith('/chat/completions')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '非常感谢' } }] }),
          { status: 200 }
        );
      }
      return new Response('err', { status: 500 });
    }) as typeof fetch;

    const settings: LingoDubSettings = {
      ...DEFAULT_SETTINGS,
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      apiKey: 'sk-test',
      pipelineMode: 'asr-then-llm',
      asrModel: 'bytedance/doubao-seed-asr-2.0',
      llmModel: 'qwen/qwen3.8-flash',
      dubbingEnabled: true,
      ttsProvider: 'browser-speech',
      vadSilenceMs: 300,
      vadMinSpeechMs: 300,
      vadThreshold: 0.02
    };

    const col = createCollectorCallbacks();
    const engine = new OpenAICompatibleEngine(settings, col.callbacks, mockFetch);
    await engine.start();

    for (let i = 0; i < 5; i++) engine.pushAudioFrame(makeAudioChunk(1600, 0.3));
    for (let i = 0; i < 4; i++) engine.pushAudioFrame(makeAudioChunk(1600, 0.0));

    await engine.waitUntilIdle();
    await new Promise((r) => setTimeout(r, 20));

    expect(hitUrls).toEqual([
      'https://zenmux.ai/api/v1/audio/transcriptions',
      'https://zenmux.ai/api/v1/chat/completions'
    ]);
    expect(col.subtitles[0].source).toBe('ありがとうございます');
    expect(col.subtitles[0].translation).toBe('非常感谢');
    expect(col.browserDubs).toEqual(['非常感谢']);
    await engine.stop();
  });

  it('tests OpenAI-compatible gateway connection accurately', async () => {
    const okFetch = (async () =>
      new Response(JSON.stringify({ data: [{ id: 'a' }, { id: 'b' }] }), { status: 200 })) as typeof fetch;
    const resOk = await testOpenAICompatibleConnection(
      { apiBaseUrl: 'https://zenmux.ai/api/v1', apiKey: 'sk-123' },
      okFetch
    );
    expect(resOk.ok).toBe(true);
    expect(resOk.modelsCount).toBe(2);

    const failFetch = (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch;
    const resFail = await testOpenAICompatibleConnection(
      { apiBaseUrl: 'https://zenmux.ai/api/v1', apiKey: 'bad' },
      failFetch
    );
    expect(resFail.ok).toBe(false);
    expect(resFail.message).toContain('401');
  });

  it('keeps status running on transient TTS failure without killing active subtitles', async () => {
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/chat/completions')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"source":"Hi","translation":"你好"}' } }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/audio/speech')) {
        return new Response('TTS temporary 502', { status: 502 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const settings: LingoDubSettings = {
      ...DEFAULT_SETTINGS,
      apiBaseUrl: 'https://zenmux.ai/api/v1',
      apiKey: 'sk-test',
      dubbingEnabled: true,
      ttsProvider: 'openai-compatible',
      vadSilenceMs: 300,
      vadMinSpeechMs: 300,
      vadThreshold: 0.02
    };

    const col = createCollectorCallbacks();
    const engine = new OpenAICompatibleEngine(settings, col.callbacks, mockFetch);
    await engine.start();

    for (let i = 0; i < 5; i++) engine.pushAudioFrame(makeAudioChunk(1600, 0.3));
    for (let i = 0; i < 4; i++) engine.pushAudioFrame(makeAudioChunk(1600, 0.0));

    await engine.waitUntilIdle();
    await new Promise((r) => setTimeout(r, 30));

    expect(col.subtitles).toHaveLength(1);
    expect(col.subtitles[0].translation).toBe('你好');
    const ttsWarn = col.statuses.find((s) => s.error?.includes('TTS 配音报错 (502)'));
    expect(ttsWarn).toBeDefined();
    expect(ttsWarn?.status).toBe('running');

    await engine.stop();
  });
});

describe('GeminiLiveEngine (WebSocket)', () => {
  class FakeWebSocket implements WebSocketLike {
    readyState = 1;
    sent: string[] = [];
    onopen: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
    closed = false;

    send(data: string): void {
      this.sent.push(data);
    }
    close(): void {
      this.closed = true;
      this.readyState = 3;
    }
  }

  it('sends native translationConfig setup, streams 16kHz PCM, and emits subtitles + 24kHz dub audio', async () => {
    let ws!: FakeWebSocket;
    const settings: LingoDubSettings = {
      ...DEFAULT_SETTINGS,
      engine: 'gemini-live',
      geminiApiKey: 'AIza-test-key',
      geminiLiveModel: 'gemini-3.5-live-translate-preview',
      targetLanguage: 'zh-CN',
      dubbingEnabled: true
    };

    const col = createCollectorCallbacks();
    const engine = new GeminiLiveEngine(settings, col.callbacks, (url) => {
      expect(url).toContain('BidiGenerateContent?key=AIza-test-key');
      ws = new FakeWebSocket();
      return ws;
    });

    await engine.start();
    ws.onopen?.({});

    expect(ws.sent).toHaveLength(1);
    const setupMsg = JSON.parse(ws.sent[0]) as {
      setup: {
        model: string;
        generationConfig: { translationConfig?: { targetLanguageCode: string; echoTargetLanguage: boolean } };
      };
    };
    expect(setupMsg.setup.model).toBe('models/gemini-3.5-live-translate-preview');
    expect(setupMsg.setup.generationConfig.translationConfig).toEqual({
      targetLanguageCode: 'zh-CN',
      echoTargetLanguage: false
    });

    // Server confirms setup
    ws.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });

    // Push 100ms (1600 samples) -> should send 1 realtimeInput.audio chunk
    engine.pushAudioFrame(makeAudioChunk(1600, 0.2));
    expect(ws.sent).toHaveLength(2);
    const audioMsg = JSON.parse(ws.sent[1]) as { realtimeInput: { audio: { mimeType: string; data: string } } };
    expect(audioMsg.realtimeInput.audio.mimeType).toBe('audio/pcm;rate=16000');

    // Simulate incoming transcriptions + 24kHz PCM audio + turnComplete
    const fakePcmOut = new Int16Array([100, -200, 300, -400]);
    const b64Out = uint8ToBase64(new Uint8Array(fakePcmOut.buffer));

    ws.onmessage?.({
      data: JSON.stringify({
        serverContent: {
          inputTranscription: { text: 'Good morning' },
          outputTranscription: { text: '早上好' },
          modelTurn: {
            parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: b64Out } }]
          },
          turnComplete: true
        }
      })
    });

    await new Promise((r) => setTimeout(r, 10));

    expect(col.subtitles).toHaveLength(1);
    expect(col.subtitles[0].source).toBe('Good morning');
    expect(col.subtitles[0].translation).toBe('早上好');
    expect(col.subtitles[0].isFinal).toBe(true);
    expect(col.pcm24kDubs).toHaveLength(1);
    expect(Array.from(col.pcm24kDubs[0])).toEqual([100, -200, 300, -400]);

    await engine.stop();
    expect(ws.closed).toBe(true);
  });
});

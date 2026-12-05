import { DubAudioQueue } from '../core/dub-queue';
import { downsampleBuffer, int16ToFloat32 } from '../core/wav';
import { GeminiLiveEngine } from '../engines/gemini-live';
import { OpenAICompatibleEngine } from '../engines/openai-compatible';
import type { EngineCallbacks, TranslationEngine } from '../engines/types';
import type { RuntimeMessage } from '../shared/messages';
import type { LingoDubSettings } from '../shared/types';

let mediaStream: MediaStream | null = null;
let audioContext: AudioContext | null = null;
let passthroughGain: GainNode | null = null;
let dubGain: GainNode | null = null;
let workletNode: AudioWorkletNode | null = null;
let activeEngine: TranslationEngine | null = null;
let currentSettings: LingoDubSettings | null = null;

// Dedicated queue for TTS / Live dubbing audio with adaptive speed catch-up & ducking
const dubQueue = new DubAudioQueue({
  onDuckChange: (ducked) => {
    applyDucking(ducked);
  }
});

// Smooth continuous PCM24k streaming scheduler for Gemini Live audio chunks
let livePcmNextPlayTime = 0;
let livePcmDuckTimer: ReturnType<typeof setTimeout> | null = null;

function applyDucking(ducked: boolean): void {
  if (!passthroughGain || !audioContext || !currentSettings) return;
  const targetGain = ducked && currentSettings.dubbingEnabled
    ? Math.max(0, Math.min(1, currentSettings.duckingVolume))
    : 1.0;
  const now = audioContext.currentTime;
  passthroughGain.gain.cancelScheduledValues(now);
  passthroughGain.gain.setTargetAtTime(targetGain, now, ducked ? 0.04 : 0.14);
}

function sendToBackground(msg: RuntimeMessage): void {
  chrome.runtime.sendMessage(msg).catch(() => {
    // Service worker may momentarily be restarting
  });
}

function createEngineCallbacks(): EngineCallbacks {
  return {
    onSubtitle: (payload) => {
      sendToBackground({ type: 'OFFSCREEN_SUBTITLE', payload });
    },
    onEncodedDubAudio: (audioData, id) => {
      if (!currentSettings?.dubbingEnabled || !audioContext || !dubGain) return;
      dubQueue.enqueue({
        id,
        enqueuedAt: Date.now(),
        play: (rate) => playEncodedAudio(audioData, rate)
      });
    },
    onPcm24kDubAudio: (pcm16) => {
      if (!currentSettings?.dubbingEnabled || !audioContext || !dubGain) return;
      scheduleLivePcm24kChunk(pcm16);
    },
    onBrowserSpeechDub: (text, lang, id) => {
      if (!currentSettings?.dubbingEnabled) return;
      dubQueue.enqueue({
        id,
        enqueuedAt: Date.now(),
        play: (rate) => speakViaBrowserSynthesis(text, lang, rate),
        cancel: () => {
          if (typeof speechSynthesis !== 'undefined') {
            speechSynthesis.cancel();
          }
        }
      });
    },
    onStatus: (status, errorMessage = null, latencyMs = null) => {
      sendToBackground({ type: 'OFFSCREEN_STATUS', status, errorMessage, latencyMs });
    }
  };
}

async function playEncodedAudio(rawBuffer: ArrayBuffer, playbackRate: number): Promise<void> {
  if (!audioContext || !dubGain) return;
  if (audioContext.state === 'suspended') {
    await audioContext.resume();
  }
  const cloned = rawBuffer.slice(0);
  const decoded = await audioContext.decodeAudioData(cloned);

  return new Promise<void>((resolve) => {
    if (!audioContext || !dubGain) {
      resolve();
      return;
    }
    const source = audioContext.createBufferSource();
    source.buffer = decoded;
    source.playbackRate.value = playbackRate;
    source.connect(dubGain);
    source.onended = () => {
      source.disconnect();
      resolve();
    };
    source.start();
  });
}

function scheduleLivePcm24kChunk(pcm16: Int16Array): void {
  if (!audioContext || !dubGain) return;
  if (audioContext.state === 'suspended') {
    void audioContext.resume();
  }

  const float32 = int16ToFloat32(pcm16);
  const audioBuffer = audioContext.createBuffer(1, float32.length, 24000);
  audioBuffer.copyToChannel(new Float32Array(float32), 0);

  const source = audioContext.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(dubGain);

  const now = audioContext.currentTime;
  if (livePcmNextPlayTime < now) {
    livePcmNextPlayTime = now + 0.02;
  }
  source.start(livePcmNextPlayTime);
  livePcmNextPlayTime += audioBuffer.duration;

  applyDucking(true);
  if (livePcmDuckTimer !== null) {
    clearTimeout(livePcmDuckTimer);
  }
  const remainingMs = Math.max(250, Math.round((livePcmNextPlayTime - now) * 1000) + 220);
  livePcmDuckTimer = setTimeout(() => {
    livePcmDuckTimer = null;
    applyDucking(false);
  }, remainingMs);
}

function speakViaBrowserSynthesis(text: string, lang: string, rate: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined') {
      resolve();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang || 'zh-CN';
    utterance.rate = Math.max(0.7, Math.min(2.0, rate));
    utterance.volume = Math.max(0, Math.min(1, currentSettings?.dubVolume ?? 1.0));
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    speechSynthesis.speak(utterance);
  });
}

async function startCapture(streamId: string, settings: LingoDubSettings): Promise<void> {
  await stopCapture(false);
  currentSettings = { ...settings };

  dubQueue.updateOptions({
    baseRate: settings.ttsSpeed,
    adaptiveCatchUp: settings.adaptiveCatchUp
  });

  try {
    // Capture the active tab's audio stream using the tabCapture mediaStreamId
    const constraints = {
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId
        }
      },
      video: false
    } as unknown as MediaStreamConstraints;

    mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    audioContext = new AudioContext();
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }

    const sourceNode = audioContext.createMediaStreamSource(mediaStream);

    // 1. Pass-through branch so the user continues hearing the original video (with smooth ducking)
    passthroughGain = audioContext.createGain();
    passthroughGain.gain.value = 1.0;
    sourceNode.connect(passthroughGain);
    passthroughGain.connect(audioContext.destination);

    // 2. Dubbing output bus
    dubGain = audioContext.createGain();
    dubGain.gain.value = Math.max(0, Math.min(1.5, settings.dubVolume));
    dubGain.connect(audioContext.destination);

    // 3. Instantiate selected engine
    const callbacks = createEngineCallbacks();
    activeEngine =
      settings.engine === 'gemini-live'
        ? new GeminiLiveEngine(settings, callbacks)
        : new OpenAICompatibleEngine(settings, callbacks);

    await activeEngine.start();

    // 4. AudioWorklet capture branch -> 16kHz mono frames -> active engine
    const processorUrl = chrome.runtime.getURL('pcm-processor.js');
    await audioContext.audioWorklet.addModule(processorUrl);
    workletNode = new AudioWorkletNode(audioContext, 'lingodub-pcm-processor');

    const inputRate = audioContext.sampleRate;
    workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (!activeEngine) return;
      const mono = event.data;
      const frame16k = downsampleBuffer(mono, inputRate, 16000);
      activeEngine.pushAudioFrame(frame16k);
    };

    // Connect through a zero-gain sink so AudioWorklet stays pulled without doubling audio
    const silentSink = audioContext.createGain();
    silentSink.gain.value = 0;
    sourceNode.connect(workletNode);
    workletNode.connect(silentSink);
    silentSink.connect(audioContext.destination);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendToBackground({ type: 'OFFSCREEN_STATUS', status: 'error', errorMessage: message });
    await stopCapture(false);
  }
}

async function stopCapture(emitIdle = true): Promise<void> {
  if (livePcmDuckTimer !== null) {
    clearTimeout(livePcmDuckTimer);
    livePcmDuckTimer = null;
  }
  livePcmNextPlayTime = 0;
  dubQueue.clear();

  if (activeEngine) {
    const engine = activeEngine;
    activeEngine = null;
    try {
      await engine.stop();
    } catch {
      // Ignore engine stop errors
    }
  }

  if (workletNode) {
    workletNode.port.onmessage = null;
    workletNode.disconnect();
    workletNode = null;
  }

  if (passthroughGain) {
    passthroughGain.disconnect();
    passthroughGain = null;
  }

  if (dubGain) {
    dubGain.disconnect();
    dubGain = null;
  }

  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = null;
  }

  if (audioContext) {
    try {
      await audioContext.close();
    } catch {
      // Ignore close errors
    }
    audioContext = null;
  }

  if (emitIdle) {
    sendToBackground({ type: 'OFFSCREEN_STATUS', status: 'idle', errorMessage: null, latencyMs: null });
  }
}

function handleSettingsUpdate(nextSettings: LingoDubSettings): void {
  const prevDubbing = currentSettings?.dubbingEnabled ?? false;
  currentSettings = { ...nextSettings };

  if (dubGain && audioContext) {
    dubGain.gain.setTargetAtTime(
      Math.max(0, Math.min(1.5, nextSettings.dubVolume)),
      audioContext.currentTime,
      0.03
    );
  }

  dubQueue.updateOptions({
    baseRate: nextSettings.ttsSpeed,
    adaptiveCatchUp: nextSettings.adaptiveCatchUp
  });

  if (prevDubbing && !nextSettings.dubbingEnabled) {
    dubQueue.clear();
    applyDucking(false);
  }

  activeEngine?.updateSettings(nextSettings);
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
  if (message.type === 'OFFSCREEN_START') {
    void startCapture(message.streamId, message.settings);
  } else if (message.type === 'OFFSCREEN_STOP') {
    void stopCapture(true);
  } else if (message.type === 'OFFSCREEN_UPDATE_SETTINGS') {
    handleSettingsUpdate(message.settings);
  }
});

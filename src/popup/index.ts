import type { RuntimeMessage } from '../shared/messages';
import { PRESETS } from '../shared/presets';
import { saveSettings } from '../shared/storage';
import type { LingoDubSettings, SessionState } from '../shared/types';

const statusBadge = document.getElementById('statusBadge') as HTMLSpanElement;
const openOptionsBtn = document.getElementById('openOptionsBtn') as HTMLButtonElement;
const quickConfigBtn = document.getElementById('quickConfigBtn') as HTMLButtonElement;
const apiWarning = document.getElementById('apiWarning') as HTMLDivElement;
const apiWarningText = document.getElementById('apiWarningText') as HTMLSpanElement;
const errorBanner = document.getElementById('errorBanner') as HTMLDivElement;
const toggleCaptureBtn = document.getElementById('toggleCaptureBtn') as HTMLButtonElement;
const toggleCaptureLabel = document.getElementById('toggleCaptureLabel') as HTMLSpanElement;
const dubbingToggle = document.getElementById('dubbingToggle') as HTMLInputElement;
const modeBilingualBtn = document.getElementById('modeBilingualBtn') as HTMLButtonElement;
const modeTargetBtn = document.getElementById('modeTargetBtn') as HTMLButtonElement;
const duckingRange = document.getElementById('duckingRange') as HTMLInputElement;
const duckingVal = document.getElementById('duckingVal') as HTMLSpanElement;
const presetSelect = document.getElementById('presetSelect') as HTMLSelectElement;
const engineValue = document.getElementById('engineValue') as HTMLSpanElement;
const latencyValue = document.getElementById('latencyValue') as HTMLSpanElement;
const segmentsValue = document.getElementById('segmentsValue') as HTMLSpanElement;

let currentState: SessionState | null = null;
let currentSettings: LingoDubSettings | null = null;

function initPresetOptions(): void {
  presetSelect.replaceChildren();
  for (const preset of PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = `[${preset.badge}] ${preset.name}`;
    presetSelect.appendChild(opt);
  }
}

function render(): void {
  if (!currentState || !currentSettings) return;

  const isRunning =
    (currentState.status !== 'idle' && currentState.status !== 'error') ||
    currentState.tabId !== null;
  const statusMap: Record<SessionState['status'], string> = {
    idle: '就绪',
    connecting: '连接中',
    running: '翻译中',
    reconnecting: '重连中',
    error: '错误'
  };

  statusBadge.textContent = statusMap[currentState.status];
  statusBadge.className = `badge ${currentState.status}`;

  toggleCaptureBtn.classList.toggle('active', isRunning);
  toggleCaptureLabel.textContent = isRunning ? '停止实时翻译' : '开始实时翻译当前视频';

  const missingOpenAiKey =
    currentSettings.engine === 'openai-compatible' && !currentSettings.apiKey.trim();
  const missingGeminiKey =
    currentSettings.engine === 'gemini-live' && !currentSettings.geminiApiKey.trim();

  apiWarning.classList.toggle('hidden', !missingOpenAiKey && !missingGeminiKey);
  if (missingOpenAiKey) {
    apiWarningText.textContent = '请先填写 ZenMux / OpenAI 兼容 API Key';
  } else if (missingGeminiKey) {
    apiWarningText.textContent = '请先填写 Google AI Studio Gemini API Key';
  }

  if (currentState.errorMessage) {
    errorBanner.textContent = currentState.errorMessage;
    errorBanner.classList.remove('hidden');
  } else {
    errorBanner.classList.add('hidden');
  }

  dubbingToggle.checked = currentSettings.dubbingEnabled;
  modeBilingualBtn.classList.toggle('active', currentSettings.subtitleMode === 'bilingual');
  modeTargetBtn.classList.toggle('active', currentSettings.subtitleMode === 'target-only');

  const duckPct = Math.round(currentSettings.duckingVolume * 100);
  duckingRange.value = String(duckPct);
  duckingVal.textContent = `${duckPct}%`;

  if (PRESETS.some((p) => p.id === currentSettings?.presetId)) {
    presetSelect.value = currentSettings.presetId;
  }

  engineValue.textContent =
    currentSettings.engine === 'gemini-live'
      ? 'Gemini Live'
      : currentSettings.pipelineMode === 'direct-audio'
        ? '音频直译'
        : 'ASR + LLM';
  latencyValue.textContent =
    currentState.latencyMs !== null ? `${(currentState.latencyMs / 1000).toFixed(1)}s` : '-';
  segmentsValue.textContent = `${currentState.segmentsProcessed} 句`;
}

async function refresh(): Promise<void> {
  const res = (await chrome.runtime.sendMessage({ type: 'GET_STATE' } satisfies RuntimeMessage)) as {
    state: SessionState;
    settings: LingoDubSettings;
  };
  currentState = res.state;
  currentSettings = res.settings;
  render();
}

openOptionsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
quickConfigBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());

toggleCaptureBtn.addEventListener('click', async () => {
  if (!currentState) return;
  const isRunning =
    (currentState.status !== 'idle' && currentState.status !== 'error') ||
    currentState.tabId !== null;
  if (isRunning) {
    const res = (await chrome.runtime.sendMessage({ type: 'STOP_CAPTURE' } satisfies RuntimeMessage)) as {
      state: SessionState;
    };
    currentState = res.state;
  } else {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const res = (await chrome.runtime.sendMessage({
      type: 'START_CAPTURE',
      tabId: activeTab?.id
    } satisfies RuntimeMessage)) as { state: SessionState };
    currentState = res.state;
  }
  render();
});

dubbingToggle.addEventListener('change', async () => {
  const res = (await chrome.runtime.sendMessage({
    type: 'UPDATE_LIVE_CONTROLS',
    patch: { dubbingEnabled: dubbingToggle.checked }
  } satisfies RuntimeMessage)) as { state: SessionState; settings: LingoDubSettings };
  currentState = res.state;
  currentSettings = res.settings;
  render();
});

modeBilingualBtn.addEventListener('click', async () => {
  const res = (await chrome.runtime.sendMessage({
    type: 'UPDATE_LIVE_CONTROLS',
    patch: { subtitleMode: 'bilingual' }
  } satisfies RuntimeMessage)) as { state: SessionState; settings: LingoDubSettings };
  currentState = res.state;
  currentSettings = res.settings;
  render();
});

modeTargetBtn.addEventListener('click', async () => {
  const res = (await chrome.runtime.sendMessage({
    type: 'UPDATE_LIVE_CONTROLS',
    patch: { subtitleMode: 'target-only' }
  } satisfies RuntimeMessage)) as { state: SessionState; settings: LingoDubSettings };
  currentState = res.state;
  currentSettings = res.settings;
  render();
});

duckingRange.addEventListener('input', () => {
  duckingVal.textContent = `${duckingRange.value}%`;
});

duckingRange.addEventListener('change', async () => {
  const res = (await chrome.runtime.sendMessage({
    type: 'UPDATE_LIVE_CONTROLS',
    patch: { duckingVolume: Number(duckingRange.value) / 100 }
  } satisfies RuntimeMessage)) as { state: SessionState; settings: LingoDubSettings };
  currentState = res.state;
  currentSettings = res.settings;
  render();
});

presetSelect.addEventListener('change', async () => {
  const preset = PRESETS.find((p) => p.id === presetSelect.value);
  if (!preset) return;
  const nextSettings = await saveSettings(preset.patch);
  currentSettings = nextSettings;
  await chrome.runtime.sendMessage({
    type: 'SETTINGS_UPDATED',
    settings: nextSettings
  } satisfies RuntimeMessage);
  render();
});

chrome.runtime.onMessage.addListener((msg: RuntimeMessage) => {
  if (msg.type === 'STATE_CHANGED') {
    currentState = msg.state;
    render();
  }
});

initPresetOptions();
void refresh();

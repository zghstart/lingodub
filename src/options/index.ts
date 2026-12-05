import { testOpenAICompatibleConnection } from '../engines/openai-compatible';
import type { RuntimeMessage } from '../shared/messages';
import { DEFAULT_SETTINGS, PRESETS, SOURCE_LANGUAGES, TARGET_LANGUAGES } from '../shared/presets';
import { loadSettings, saveSettings } from '../shared/storage';
import type {
  EngineType,
  LingoDubSettings,
  OpenAIPipelineMode,
  SubtitleDisplayMode,
  TtsProviderMode
} from '../shared/types';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const presetGrid = $<HTMLDivElement>('presetGrid');
const toast = $<HTMLDivElement>('toast');
const saveBtn = $<HTMLButtonElement>('saveBtn');
const resetBtn = $<HTMLButtonElement>('resetBtn');
const testConnBtn = $<HTMLButtonElement>('testConnBtn');
const testConnResult = $<HTMLSpanElement>('testConnResult');

const engineSelect = $<HTMLSelectElement>('engineSelect');
const pipelineModeSelect = $<HTMLSelectElement>('pipelineModeSelect');
const openaiSection = $<HTMLDivElement>('openaiSection');
const geminiSection = $<HTMLDivElement>('geminiSection');
const directAudioFields = $<HTMLDivElement>('directAudioFields');
const asrLlmFields = $<HTMLDivElement>('asrLlmFields');

const apiBaseUrl = $<HTMLInputElement>('apiBaseUrl');
const apiKey = $<HTMLInputElement>('apiKey');
const directAudioModel = $<HTMLInputElement>('directAudioModel');
const asrModel = $<HTMLInputElement>('asrModel');
const llmModel = $<HTMLInputElement>('llmModel');

const geminiApiKey = $<HTMLInputElement>('geminiApiKey');
const geminiLiveModel = $<HTMLInputElement>('geminiLiveModel');

const dubbingEnabled = $<HTMLSelectElement>('dubbingEnabled');
const ttsProvider = $<HTMLSelectElement>('ttsProvider');
const ttsApiFields = $<HTMLDivElement>('ttsApiFields');
const adaptiveCatchUp = $<HTMLSelectElement>('adaptiveCatchUp');
const ttsModel = $<HTMLInputElement>('ttsModel');
const ttsVoice = $<HTMLInputElement>('ttsVoice');
const ttsSpeed = $<HTMLInputElement>('ttsSpeed');
const ttsSpeedVal = $<HTMLSpanElement>('ttsSpeedVal');
const ttsBaseUrl = $<HTMLInputElement>('ttsBaseUrl');
const ttsApiKey = $<HTMLInputElement>('ttsApiKey');

const duckingVolume = $<HTMLInputElement>('duckingVolume');
const duckingVolumeVal = $<HTMLSpanElement>('duckingVolumeVal');
const dubVolume = $<HTMLInputElement>('dubVolume');
const dubVolumeVal = $<HTMLSpanElement>('dubVolumeVal');

const sourceLanguage = $<HTMLSelectElement>('sourceLanguage');
const targetLanguage = $<HTMLSelectElement>('targetLanguage');
const glossary = $<HTMLTextAreaElement>('glossary');
const customPrompt = $<HTMLTextAreaElement>('customPrompt');

const vadSilenceMs = $<HTMLInputElement>('vadSilenceMs');
const vadSilenceVal = $<HTMLSpanElement>('vadSilenceVal');
const vadMaxSegmentMs = $<HTMLInputElement>('vadMaxSegmentMs');
const vadMaxSegmentVal = $<HTMLSpanElement>('vadMaxSegmentVal');
const vadThreshold = $<HTMLInputElement>('vadThreshold');
const vadThresholdVal = $<HTMLSpanElement>('vadThresholdVal');

const subtitleMode = $<HTMLSelectElement>('subtitleMode');
const subtitleFontSize = $<HTMLInputElement>('subtitleFontSize');
const subtitleFontSizeVal = $<HTMLSpanElement>('subtitleFontSizeVal');
const subtitleOpacity = $<HTMLInputElement>('subtitleOpacity');
const subtitleOpacityVal = $<HTMLSpanElement>('subtitleOpacityVal');

const subtitlePreview = $<HTMLDivElement>('subtitlePreview');
const previewSource = $<HTMLDivElement>('previewSource');
const previewTranslation = $<HTMLDivElement>('previewTranslation');

let selectedPresetId = DEFAULT_SETTINGS.presetId;

function initLanguageSelects(): void {
  for (const item of SOURCE_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = item.code;
    opt.textContent = item.label;
    sourceLanguage.appendChild(opt);
  }
  for (const item of TARGET_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = item.code;
    opt.textContent = item.label;
    targetLanguage.appendChild(opt);
  }
}

function renderPresets(): void {
  presetGrid.replaceChildren();
  for (const preset of PRESETS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `preset-card${preset.id === selectedPresetId ? ' selected' : ''}`;

    const top = document.createElement('div');
    top.className = 'preset-top';

    const name = document.createElement('span');
    name.className = 'preset-name';
    name.textContent = preset.name;

    const badge = document.createElement('span');
    badge.className = 'preset-badge';
    badge.textContent = preset.badge;

    const desc = document.createElement('div');
    desc.className = 'preset-desc';
    desc.textContent = preset.description;

    top.append(name, badge);
    card.append(top, desc);

    card.addEventListener('click', () => {
      selectedPresetId = preset.id;
      const merged: LingoDubSettings = {
        ...readForm(),
        ...preset.patch
      };
      fillForm(merged);
      showToast(`已应用预设：${preset.name}`);
    });

    presetGrid.appendChild(card);
  }
}

function updateVisibility(): void {
  const isGemini = engineSelect.value === 'gemini-live';
  openaiSection.classList.toggle('hidden', isGemini);
  geminiSection.classList.toggle('hidden', !isGemini);
  pipelineModeSelect.disabled = isGemini;

  const isDirect = pipelineModeSelect.value === 'direct-audio';
  directAudioFields.classList.toggle('hidden', !isDirect);
  asrLlmFields.classList.toggle('hidden', isDirect);

  const showTtsApi = !isGemini && ttsProvider.value === 'openai-compatible';
  ttsApiFields.classList.toggle('hidden', !showTtsApi);
}

function updatePreview(): void {
  const fontSize = Number(subtitleFontSize.value);
  const opacity = Number(subtitleOpacity.value) / 100;
  subtitleFontSizeVal.textContent = `${fontSize} px`;
  subtitleOpacityVal.textContent = `${subtitleOpacity.value}%`;

  subtitlePreview.style.background = `rgba(10, 15, 28, ${opacity})`;
  previewSource.style.fontSize = `${Math.round(fontSize * 0.72)}px`;
  previewTranslation.style.fontSize = `${fontSize}px`;
  previewSource.classList.toggle('hidden', subtitleMode.value !== 'bilingual');
}

function updateRangeLabels(): void {
  ttsSpeedVal.textContent = `${Number(ttsSpeed.value).toFixed(2)}x`;
  duckingVolumeVal.textContent = `${duckingVolume.value}%`;
  dubVolumeVal.textContent = `${dubVolume.value}%`;
  vadSilenceVal.textContent = `${vadSilenceMs.value} ms`;
  vadMaxSegmentVal.textContent = `${(Number(vadMaxSegmentMs.value) / 1000).toFixed(1)} s`;
  vadThresholdVal.textContent = Number(vadThreshold.value).toFixed(3);
  updatePreview();
}

function fillForm(s: LingoDubSettings): void {
  selectedPresetId = s.presetId;
  engineSelect.value = s.engine;
  pipelineModeSelect.value = s.pipelineMode;

  apiBaseUrl.value = s.apiBaseUrl;
  apiKey.value = s.apiKey;
  directAudioModel.value = s.directAudioModel;
  asrModel.value = s.asrModel;
  llmModel.value = s.llmModel;

  geminiApiKey.value = s.geminiApiKey;
  geminiLiveModel.value = s.geminiLiveModel;

  dubbingEnabled.value = String(s.dubbingEnabled);
  ttsProvider.value = s.ttsProvider;
  adaptiveCatchUp.value = String(s.adaptiveCatchUp);
  ttsModel.value = s.ttsModel;
  ttsVoice.value = s.ttsVoice;
  ttsSpeed.value = String(s.ttsSpeed);
  ttsBaseUrl.value = s.ttsBaseUrl;
  ttsApiKey.value = s.ttsApiKey;

  duckingVolume.value = String(Math.round(s.duckingVolume * 100));
  dubVolume.value = String(Math.round(s.dubVolume * 100));

  sourceLanguage.value = s.sourceLanguage;
  targetLanguage.value = s.targetLanguage;
  glossary.value = s.glossary;
  customPrompt.value = s.customPrompt;

  vadSilenceMs.value = String(s.vadSilenceMs);
  vadMaxSegmentMs.value = String(s.vadMaxSegmentMs);
  vadThreshold.value = String(s.vadThreshold);

  subtitleMode.value = s.subtitleMode;
  subtitleFontSize.value = String(s.subtitleFontSize);
  subtitleOpacity.value = String(Math.round(s.subtitleOpacity * 100));

  renderPresets();
  updateVisibility();
  updateRangeLabels();
}

function readForm(): LingoDubSettings {
  return {
    ...DEFAULT_SETTINGS,
    presetId: selectedPresetId,
    engine: engineSelect.value as EngineType,
    pipelineMode: pipelineModeSelect.value as OpenAIPipelineMode,

    apiBaseUrl: apiBaseUrl.value.trim(),
    apiKey: apiKey.value.trim(),
    directAudioModel: directAudioModel.value.trim(),
    asrModel: asrModel.value.trim(),
    llmModel: llmModel.value.trim(),

    geminiApiKey: geminiApiKey.value.trim(),
    geminiLiveModel: geminiLiveModel.value.trim(),

    dubbingEnabled: dubbingEnabled.value === 'true',
    ttsProvider: ttsProvider.value as TtsProviderMode,
    adaptiveCatchUp: adaptiveCatchUp.value === 'true',
    ttsModel: ttsModel.value.trim(),
    ttsVoice: ttsVoice.value.trim(),
    ttsSpeed: Number(ttsSpeed.value),
    ttsBaseUrl: ttsBaseUrl.value.trim(),
    ttsApiKey: ttsApiKey.value.trim(),

    duckingVolume: Number(duckingVolume.value) / 100,
    dubVolume: Number(dubVolume.value) / 100,

    sourceLanguage: sourceLanguage.value,
    targetLanguage: targetLanguage.value,
    glossary: glossary.value,
    customPrompt: customPrompt.value,

    vadSilenceMs: Number(vadSilenceMs.value),
    vadMaxSegmentMs: Number(vadMaxSegmentMs.value),
    vadThreshold: Number(vadThreshold.value),

    subtitleMode: subtitleMode.value as SubtitleDisplayMode,
    subtitleFontSize: Number(subtitleFontSize.value),
    subtitleOpacity: Number(subtitleOpacity.value) / 100
  };
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string): void {
  toast.textContent = msg;
  toast.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 2400);
}

engineSelect.addEventListener('change', updateVisibility);
pipelineModeSelect.addEventListener('change', updateVisibility);
ttsProvider.addEventListener('change', updateVisibility);
subtitleMode.addEventListener('change', updatePreview);

for (const el of [
  ttsSpeed,
  duckingVolume,
  dubVolume,
  vadSilenceMs,
  vadMaxSegmentMs,
  vadThreshold,
  subtitleFontSize,
  subtitleOpacity
]) {
  el.addEventListener('input', updateRangeLabels);
}

saveBtn.addEventListener('click', async () => {
  const next = await saveSettings(readForm());
  chrome.runtime
    .sendMessage({ type: 'SETTINGS_UPDATED', settings: next } satisfies RuntimeMessage)
    .catch(() => {});
  showToast('配置已保存并生效');
});

resetBtn.addEventListener('click', async () => {
  const current = await loadSettings();
  const reset = await saveSettings({
    ...DEFAULT_SETTINGS,
    // Keep user API keys when resetting tuning options
    apiKey: current.apiKey,
    geminiApiKey: current.geminiApiKey
  });
  fillForm(reset);
  chrome.runtime
    .sendMessage({ type: 'SETTINGS_UPDATED', settings: reset } satisfies RuntimeMessage)
    .catch(() => {});
  showToast('已恢复默认配置（保留 API Key）');
});

testConnBtn.addEventListener('click', async () => {
  testConnResult.textContent = '正在测试连接...';
  testConnResult.className = 'test-result';
  const result = await testOpenAICompatibleConnection({
    apiBaseUrl: apiBaseUrl.value,
    apiKey: apiKey.value
  });
  testConnResult.textContent = `${result.message} (${result.latencyMs}ms)`;
  testConnResult.className = `test-result ${result.ok ? 'ok' : 'fail'}`;
});

initLanguageSelects();
void loadSettings().then(fillForm);

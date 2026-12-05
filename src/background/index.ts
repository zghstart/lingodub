import type { RuntimeMessage } from '../shared/messages';
import { DEFAULT_SETTINGS } from '../shared/presets';
import { loadSettings, saveSettings } from '../shared/storage';
import type { LingoDubSettings, SessionState } from '../shared/types';

const OFFSCREEN_PATH = 'offscreen/index.html';
let isStarting = false;

let sessionState: SessionState = {
  status: 'idle',
  tabId: null,
  engine: DEFAULT_SETTINGS.engine,
  dubbingEnabled: DEFAULT_SETTINGS.dubbingEnabled,
  subtitleMode: DEFAULT_SETTINGS.subtitleMode,
  latencyMs: null,
  segmentsProcessed: 0,
  errorMessage: null
};

async function ensureOffscreenDocument(): Promise<void> {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl]
  });

  if (existingContexts.length > 0) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.AUDIO_PLAYBACK],
    justification: 'Capture active tab audio for real-time AI translation subtitles and voice dubbing.'
  });
}

async function ensureContentScriptInjected(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js']
    });
  } catch (err) {
    // Restricted pages (chrome://, Chrome Web Store) cannot be scripted; surface a clear hint
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`无法在当前页面注入字幕层（请切换到普通视频网页再启动）: ${msg}`);
  }
}

async function sendToTab(tabId: number, msg: RuntimeMessage): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    // Tab might be reloading or closed
  }
}

function broadcastState(settings?: LingoDubSettings): void {
  chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state: { ...sessionState } } satisfies RuntimeMessage).catch(() => {
    // Popup may be closed
  });
  if (sessionState.tabId !== null && settings) {
    void sendToTab(sessionState.tabId, {
      type: 'CONTENT_STATE',
      state: { ...sessionState },
      settings
    });
  }
  updateActionBadge();
}

function updateActionBadge(): void {
  if (sessionState.status === 'running') {
    void chrome.action.setBadgeText({ text: sessionState.dubbingEnabled ? 'DUB' : 'SUB' });
    void chrome.action.setBadgeBackgroundColor({ color: sessionState.dubbingEnabled ? '#06b6d4' : '#2563eb' });
  } else if (sessionState.status === 'connecting' || sessionState.status === 'reconnecting') {
    void chrome.action.setBadgeText({ text: '...' });
    void chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
  } else if (sessionState.status === 'error') {
    void chrome.action.setBadgeText({ text: '!' });
    void chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
  } else {
    void chrome.action.setBadgeText({ text: '' });
  }
}

async function startCaptureForTab(requestedTabId?: number): Promise<SessionState> {
  if (isStarting) {
    return sessionState;
  }
  isStarting = true;
  try {
    return await startCaptureForTabInternal(requestedTabId);
  } finally {
    isStarting = false;
  }
}

async function startCaptureForTabInternal(requestedTabId?: number): Promise<SessionState> {
  const settings = await loadSettings();

  if (settings.engine === 'openai-compatible' && !settings.apiKey.trim()) {
    sessionState = {
      ...sessionState,
      status: 'error',
      errorMessage: '请先在设置中填写 API Key（支持 ZenMux 等 OpenAI 兼容平台）'
    };
    broadcastState(settings);
    return sessionState;
  }

  if (settings.engine === 'gemini-live' && !settings.geminiApiKey.trim()) {
    sessionState = {
      ...sessionState,
      status: 'error',
      errorMessage: '请先在设置中填写 Google AI Studio 的 Gemini API Key'
    };
    broadcastState(settings);
    return sessionState;
  }

  let targetTabId = requestedTabId;
  if (targetTabId === undefined) {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    targetTabId = activeTab?.id;
  }

  if (targetTabId === undefined) {
    sessionState = {
      ...sessionState,
      status: 'error',
      errorMessage: '未找到当前活跃标签页'
    };
    broadcastState(settings);
    return sessionState;
  }

  // Stop any existing capture session cleanly before starting a new one
  if (sessionState.tabId !== null) {
    await stopCaptureSession();
  }

  try {
    sessionState = {
      status: 'connecting',
      tabId: targetTabId,
      engine: settings.engine,
      dubbingEnabled: settings.dubbingEnabled,
      subtitleMode: settings.subtitleMode,
      latencyMs: null,
      segmentsProcessed: 0,
      errorMessage: null
    };
    broadcastState(settings);

    await ensureContentScriptInjected(targetTabId);
    await ensureOffscreenDocument();

    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId }, (id) => {
        if (chrome.runtime.lastError || !id) {
          reject(new Error(chrome.runtime.lastError?.message || '获取标签页音频权限失败'));
          return;
        }
        resolve(id);
      });
    });

    await chrome.runtime.sendMessage({
      type: 'OFFSCREEN_START',
      streamId,
      tabId: targetTabId,
      settings
    } satisfies RuntimeMessage);

    await sendToTab(targetTabId, {
      type: 'CONTENT_STATE',
      state: { ...sessionState },
      settings
    });

    return sessionState;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    sessionState = {
      ...sessionState,
      status: 'error',
      tabId: null,
      errorMessage: msg
    };
    await sendToTab(targetTabId, {
      type: 'CONTENT_STATE',
      state: { ...sessionState },
      settings
    });
    broadcastState(settings);
    return sessionState;
  }
}

async function stopCaptureSession(): Promise<SessionState> {
  const prevTabId = sessionState.tabId;
  const settings = await loadSettings();

  try {
    await chrome.runtime.sendMessage({ type: 'OFFSCREEN_STOP' } satisfies RuntimeMessage);
  } catch {
    // Offscreen document may not exist
  }

  sessionState = {
    status: 'idle',
    tabId: null,
    engine: settings.engine,
    dubbingEnabled: settings.dubbingEnabled,
    subtitleMode: settings.subtitleMode,
    latencyMs: null,
    segmentsProcessed: 0,
    errorMessage: null
  };

  if (prevTabId !== null) {
    await sendToTab(prevTabId, { type: 'CONTENT_CLEAR' });
    await sendToTab(prevTabId, {
      type: 'CONTENT_STATE',
      state: { ...sessionState },
      settings
    });
  }

  broadcastState(settings);
  return sessionState;
}

async function applySettingsChange(nextSettings: LingoDubSettings): Promise<void> {
  sessionState = {
    ...sessionState,
    engine: nextSettings.engine,
    dubbingEnabled: nextSettings.dubbingEnabled,
    subtitleMode: nextSettings.subtitleMode
  };

  if (sessionState.status !== 'idle') {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_UPDATE_SETTINGS',
      settings: nextSettings
    } satisfies RuntimeMessage).catch(() => {});
  }

  broadcastState(nextSettings);
}

chrome.tabs.onRemoved.addListener((closedTabId) => {
  if (sessionState.tabId === closedTabId) {
    void stopCaptureSession();
  }
});

// Re-inject subtitle overlay when the captured video tab reloads or navigates to a new video page
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (
    tabId === sessionState.tabId &&
    changeInfo.status === 'complete' &&
    sessionState.status !== 'idle'
  ) {
    void (async () => {
      try {
        await ensureContentScriptInjected(tabId);
        const settings = await loadSettings();
        await sendToTab(tabId, {
          type: 'CONTENT_STATE',
          state: { ...sessionState },
          settings
        });
      } catch {
        // Tab may have navigated to a restricted chrome:// URL
      }
    })();
  }
});

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  switch (message.type) {
    case 'GET_STATE': {
      void loadSettings().then((settings) => {
        if (sessionState.status === 'idle') {
          sessionState.engine = settings.engine;
          sessionState.dubbingEnabled = settings.dubbingEnabled;
          sessionState.subtitleMode = settings.subtitleMode;
        }
        sendResponse({ state: { ...sessionState }, settings });
      });
      return true;
    }

    case 'START_CAPTURE': {
      const tabId = message.tabId ?? sender.tab?.id;
      void startCaptureForTab(tabId).then((state) => sendResponse({ state }));
      return true;
    }

    case 'STOP_CAPTURE': {
      void stopCaptureSession().then((state) => sendResponse({ state }));
      return true;
    }

    case 'UPDATE_LIVE_CONTROLS': {
      void saveSettings(message.patch).then(async (nextSettings) => {
        await applySettingsChange(nextSettings);
        sendResponse({ state: { ...sessionState }, settings: nextSettings });
      });
      return true;
    }

    case 'SETTINGS_UPDATED': {
      void applySettingsChange(message.settings).then(() => sendResponse({ ok: true }));
      return true;
    }

    case 'OFFSCREEN_SUBTITLE': {
      sessionState.segmentsProcessed++;
      if (message.payload.latencyMs !== undefined) {
        sessionState.latencyMs = message.payload.latencyMs;
      }
      if (sessionState.tabId !== null) {
        void sendToTab(sessionState.tabId, {
          type: 'CONTENT_SUBTITLE',
          payload: message.payload
        });
      }
      broadcastState();
      return false;
    }

    case 'OFFSCREEN_STATUS': {
      sessionState.status = message.status;
      if (message.errorMessage !== undefined) {
        sessionState.errorMessage = message.errorMessage;
      }
      if (message.latencyMs !== undefined) {
        sessionState.latencyMs = message.latencyMs;
      }
      if (message.status === 'idle') {
        sessionState.tabId = null;
      }
      void loadSettings().then((settings) => broadcastState(settings));
      return false;
    }

    default:
      return false;
  }
});

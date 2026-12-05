import type { RuntimeMessage } from '../shared/messages';
import { SubtitleOverlayController } from './overlay';

declare global {
  interface Window {
    __LINGODUB_MOUNTED__?: boolean;
  }
}

if (!window.__LINGODUB_MOUNTED__) {
  window.__LINGODUB_MOUNTED__ = true;

  const controller = new SubtitleOverlayController(document, {
    onToggleDubbing: (nextEnabled) => {
      chrome.runtime
        .sendMessage({
          type: 'UPDATE_LIVE_CONTROLS',
          patch: { dubbingEnabled: nextEnabled }
        } satisfies RuntimeMessage)
        .catch(() => {});
    },
    onToggleSubtitleMode: (nextMode) => {
      chrome.runtime
        .sendMessage({
          type: 'UPDATE_LIVE_CONTROLS',
          patch: { subtitleMode: nextMode }
        } satisfies RuntimeMessage)
        .catch(() => {});
    },
    onStop: () => {
      chrome.runtime
        .sendMessage({ type: 'STOP_CAPTURE' } satisfies RuntimeMessage)
        .catch(() => {});
    }
  });

  controller.mount();

  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    if (message.type === 'CONTENT_SUBTITLE') {
      controller.pushSubtitle(message.payload);
    } else if (message.type === 'CONTENT_STATE') {
      controller.updateState(message.state, message.settings);
    } else if (message.type === 'CONTENT_CLEAR') {
      controller.clear();
    }
  });
}

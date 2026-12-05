// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { SubtitleOverlayController } from '../src/content/overlay';
import { DEFAULT_SETTINGS } from '../src/shared/presets';

describe('SubtitleOverlayController', () => {
  it('mounts Shadow DOM overlay, renders bilingual subtitles safely (XSS-proof), and switches modes', () => {
    const onToggleDubbing = vi.fn();
    const onToggleSubtitleMode = vi.fn();
    const onStop = vi.fn();

    const overlay = new SubtitleOverlayController(document, {
      onToggleDubbing,
      onToggleSubtitleMode,
      onStop
    });

    overlay.updateState(
      {
        status: 'running',
        tabId: 1,
        engine: 'openai-compatible',
        dubbingEnabled: false,
        subtitleMode: 'bilingual',
        latencyMs: 1200,
        segmentsProcessed: 1,
        errorMessage: null
      },
      { ...DEFAULT_SETTINGS, subtitleMode: 'bilingual' }
    );

    overlay.pushSubtitle({
      id: 'sub-1',
      source: 'Hello <img src=x onerror=alert(1)>',
      translation: '你好世界',
      isFinal: true,
      timestamp: Date.now(),
      latencyMs: 1200
    });

    const host = overlay.getHostElement();
    expect(host).not.toBeNull();
    const shadow = host!.shadowRoot!;
    expect(shadow.querySelector('img')).toBeNull();
    expect(shadow.querySelector('.ld-source')?.textContent).toBe('Hello <img src=x onerror=alert(1)>');
    expect(shadow.querySelector('.ld-translation')?.textContent).toBe('你好世界');

    // Switch to target-only mode
    overlay.updateState(
      {
        status: 'running',
        tabId: 1,
        engine: 'openai-compatible',
        dubbingEnabled: true,
        subtitleMode: 'target-only',
        latencyMs: 1200,
        segmentsProcessed: 1,
        errorMessage: null
      },
      { ...DEFAULT_SETTINGS, subtitleMode: 'target-only', dubbingEnabled: true }
    );

    expect(shadow.querySelector('.ld-source')).toBeNull();
    expect(shadow.querySelector('.ld-translation')?.textContent).toBe('你好世界');

    // Non-fatal warning while running keeps visible subtitles and renders warning pill
    overlay.updateState(
      {
        status: 'running',
        tabId: 1,
        engine: 'openai-compatible',
        dubbingEnabled: true,
        subtitleMode: 'target-only',
        latencyMs: 1200,
        segmentsProcessed: 1,
        errorMessage: 'TTS 配音报错 (502)'
      },
      { ...DEFAULT_SETTINGS, subtitleMode: 'target-only', dubbingEnabled: true }
    );
    expect(shadow.querySelector('.ld-translation')?.textContent).toBe('你好世界');
    expect(shadow.querySelector('.ld-warning-pill')?.textContent).toBe('TTS 配音报错 (502)');

    overlay.destroy();
  });

  it('reparents subtitle overlay into fullscreenElement on fullscreenchange', () => {
    const overlay = new SubtitleOverlayController(document, {
      onToggleDubbing: () => {},
      onToggleSubtitleMode: () => {},
      onStop: () => {}
    });
    overlay.mount();

    const player = document.createElement('div');
    player.id = 'video-player';
    document.body.appendChild(player);

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => player
    });

    document.dispatchEvent(new Event('fullscreenchange'));
    expect(overlay.getHostElement()?.parentNode).toBe(player);

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null
    });
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(overlay.getHostElement()?.parentNode).toBe(document.documentElement);

    overlay.destroy();
    player.remove();
  });
});

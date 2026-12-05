import { DEFAULT_SETTINGS } from '../shared/presets';
import type { LingoDubSettings, SessionState, SubtitlePayload } from '../shared/types';

export interface OverlayActions {
  onToggleDubbing: (nextEnabled: boolean) => void;
  onToggleSubtitleMode: (nextMode: LingoDubSettings['subtitleMode']) => void;
  onStop: () => void;
}

const HOST_ID = 'lingodub-subtitle-host';

const OVERLAY_CSS = `
  :host {
    all: initial;
    position: fixed;
    left: 50%;
    bottom: 56px;
    transform: translateX(-50%);
    z-index: 2147483647;
    pointer-events: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    user-select: none;
    max-width: min(86vw, 960px);
    width: max-content;
  }

  .ld-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    transition: opacity 0.2s ease;
  }

  .ld-wrap.ld-hidden {
    display: none;
  }

  .ld-toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.88);
    border: 1px solid rgba(148, 163, 184, 0.28);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: #e2e8f0;
    font-size: 12px;
    opacity: 0;
    transform: translateY(4px);
    transition: opacity 0.18s ease, transform 0.18s ease;
    pointer-events: auto;
    cursor: grab;
  }

  .ld-wrap:hover .ld-toolbar,
  .ld-toolbar.ld-visible {
    opacity: 1;
    transform: translateY(0);
  }

  .ld-toolbar:active {
    cursor: grabbing;
  }

  .ld-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #38bdf8;
    box-shadow: 0 0 8px rgba(56, 189, 248, 0.8);
    flex-shrink: 0;
  }

  .ld-dot.connecting, .ld-dot.reconnecting {
    background: #f59e0b;
    box-shadow: 0 0 8px rgba(245, 158, 11, 0.8);
  }

  .ld-dot.error {
    background: #ef4444;
    box-shadow: 0 0 8px rgba(239, 68, 68, 0.8);
  }

  .ld-brand {
    font-weight: 600;
    letter-spacing: 0.2px;
    color: #f8fafc;
  }

  .ld-latency {
    color: #94a3b8;
    font-variant-numeric: tabular-nums;
  }

  .ld-btn {
    appearance: none;
    border: 1px solid rgba(148, 163, 184, 0.28);
    background: rgba(30, 41, 59, 0.85);
    color: #e2e8f0;
    font-size: 11px;
    line-height: 1;
    padding: 4px 8px;
    border-radius: 999px;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  }

  .ld-btn:hover {
    background: rgba(51, 65, 85, 0.95);
    border-color: rgba(148, 163, 184, 0.55);
  }

  .ld-btn.active {
    background: rgba(6, 182, 212, 0.25);
    border-color: rgba(34, 211, 238, 0.7);
    color: #67e8f9;
  }

  .ld-btn.danger:hover {
    background: rgba(239, 68, 68, 0.3);
    border-color: rgba(248, 113, 113, 0.7);
    color: #fecaca;
  }

  .ld-card {
    pointer-events: auto;
    padding: 10px 18px;
    border-radius: 14px;
    background: rgba(10, 15, 28, var(--ld-opacity, 0.82));
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    box-shadow: 0 10px 32px rgba(0, 0, 0, 0.45);
    text-align: center;
    max-width: min(86vw, 940px);
    cursor: grab;
  }

  .ld-card:active {
    cursor: grabbing;
  }

  .ld-lines {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ld-line {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .ld-source {
    color: rgba(203, 213, 225, 0.88);
    font-size: calc(var(--ld-font-size, 20px) * 0.72);
    line-height: 1.35;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
    word-break: break-word;
  }

  .ld-translation {
    color: #ffffff;
    font-size: var(--ld-font-size, 20px);
    font-weight: 600;
    line-height: 1.4;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
    word-break: break-word;
  }

  .ld-translation.draft {
    color: #bae6fd;
  }

  .ld-status-hint {
    color: #cbd5e1;
    font-size: 14px;
    font-weight: 500;
  }

  .ld-status-hint.error {
    color: #fca5a5;
  }

  .ld-warning-pill {
    margin-top: 4px;
    padding: 3px 10px;
    border-radius: 999px;
    background: rgba(245, 158, 11, 0.2);
    border: 1px solid rgba(251, 191, 36, 0.45);
    color: #fde68a;
    font-size: 11px;
    line-height: 1.3;
  }
`;

export class SubtitleOverlayController {
  private readonly doc: Document;
  private readonly actions: OverlayActions;

  private host: HTMLDivElement | null = null;
  private wrapEl: HTMLDivElement | null = null;
  private toolbarEl: HTMLDivElement | null = null;
  private dotEl: HTMLSpanElement | null = null;
  private latencyEl: HTMLSpanElement | null = null;
  private dubBtnEl: HTMLButtonElement | null = null;
  private modeBtnEl: HTMLButtonElement | null = null;
  private linesEl: HTMLDivElement | null = null;

  private settings: LingoDubSettings = { ...DEFAULT_SETTINGS };
  private state: SessionState = {
    status: 'idle',
    tabId: null,
    engine: DEFAULT_SETTINGS.engine,
    dubbingEnabled: DEFAULT_SETTINGS.dubbingEnabled,
    subtitleMode: DEFAULT_SETTINGS.subtitleMode,
    latencyMs: null,
    segmentsProcessed: 0,
    errorMessage: null
  };

  private lines: SubtitlePayload[] = [];
  private customPosition: { leftPx: number; bottomPx: number } | null = null;
  private readonly onFullscreenChangeBound: () => void;

  constructor(doc: Document, actions: OverlayActions) {
    this.doc = doc;
    this.actions = actions;
    this.onFullscreenChangeBound = () => this.reattachForFullscreen();
  }

  public mount(): void {
    if (this.host) {
      this.reattachForFullscreen();
      return;
    }

    const existing = this.doc.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }

    const host = this.doc.createElement('div');
    host.id = HOST_ID;
    this.host = host;

    const shadow = host.attachShadow({ mode: 'open' });

    const style = this.doc.createElement('style');
    style.textContent = OVERLAY_CSS;
    shadow.appendChild(style);

    const wrap = this.doc.createElement('div');
    wrap.className = 'ld-wrap ld-hidden';
    this.wrapEl = wrap;

    const toolbar = this.doc.createElement('div');
    toolbar.className = 'ld-toolbar';
    this.toolbarEl = toolbar;

    const dot = this.doc.createElement('span');
    dot.className = 'ld-dot';
    this.dotEl = dot;

    const brand = this.doc.createElement('span');
    brand.className = 'ld-brand';
    brand.textContent = 'LingoDub';

    const latency = this.doc.createElement('span');
    latency.className = 'ld-latency';
    this.latencyEl = latency;

    const dubBtn = this.doc.createElement('button');
    dubBtn.type = 'button';
    dubBtn.className = 'ld-btn';
    dubBtn.textContent = '同传: 关';
    dubBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.onToggleDubbing(!this.settings.dubbingEnabled);
    });
    this.dubBtnEl = dubBtn;

    const modeBtn = this.doc.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'ld-btn';
    modeBtn.textContent = '双语';
    modeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = this.settings.subtitleMode === 'bilingual' ? 'target-only' : 'bilingual';
      this.actions.onToggleSubtitleMode(next);
    });
    this.modeBtnEl = modeBtn;

    const stopBtn = this.doc.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'ld-btn danger';
    stopBtn.textContent = '停止';
    stopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.onStop();
    });

    toolbar.append(dot, brand, latency, dubBtn, modeBtn, stopBtn);

    const card = this.doc.createElement('div');
    card.className = 'ld-card';

    const linesEl = this.doc.createElement('div');
    linesEl.className = 'ld-lines';
    this.linesEl = linesEl;

    card.appendChild(linesEl);
    wrap.append(toolbar, card);
    shadow.appendChild(wrap);

    this.enableDragging(card);
    this.enableDragging(toolbar);

    this.reattachForFullscreen();
    this.doc.addEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.doc.addEventListener('webkitfullscreenchange', this.onFullscreenChangeBound);
    this.applyAppearance();
  }

  public destroy(): void {
    this.doc.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.doc.removeEventListener('webkitfullscreenchange', this.onFullscreenChangeBound);
    this.host?.remove();
    this.host = null;
  }

  public getHostElement(): HTMLDivElement | null {
    return this.host;
  }

  public updateState(state: SessionState, settings?: LingoDubSettings): void {
    this.state = { ...state };
    if (settings) {
      this.settings = { ...settings };
      this.applyAppearance();
    }
    this.mount();
    this.render();
  }

  public pushSubtitle(payload: SubtitlePayload): void {
    this.mount();
    const existingIdx = this.lines.findIndex((item) => item.id === payload.id);
    if (existingIdx >= 0) {
      this.lines[existingIdx] = payload;
    } else {
      this.lines.push(payload);
    }

    const maxLines = Math.max(1, Math.min(4, this.settings.subtitleMaxLines || 2));
    while (this.lines.length > maxLines) {
      this.lines.shift();
    }

    if (payload.latencyMs !== undefined) {
      this.state.latencyMs = payload.latencyMs;
    }
    this.render();
  }

  public clear(): void {
    this.lines = [];
    this.render();
  }

  public reattachForFullscreen(): void {
    if (!this.host) return;
    const fsElement =
      this.doc.fullscreenElement ||
      (this.doc as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
    const container: Node = fsElement || this.doc.documentElement || this.doc.body;
    if (container && this.host.parentNode !== container) {
      container.appendChild(this.host);
    }
  }

  private applyAppearance(): void {
    if (!this.host) return;
    this.host.style.setProperty('--ld-font-size', `${this.settings.subtitleFontSize}px`);
    this.host.style.setProperty('--ld-opacity', String(this.settings.subtitleOpacity));
    if (this.customPosition) {
      this.host.style.left = `${this.customPosition.leftPx}px`;
      this.host.style.bottom = `${this.customPosition.bottomPx}px`;
      this.host.style.transform = 'translateX(-50%)';
    } else {
      this.host.style.left = '50%';
      this.host.style.bottom = `${this.settings.subtitleBottomOffset}px`;
      this.host.style.transform = 'translateX(-50%)';
    }
  }

  private render(): void {
    if (!this.wrapEl || !this.linesEl || !this.dotEl || !this.latencyEl || !this.dubBtnEl || !this.modeBtnEl) {
      return;
    }

    const shouldShow = this.state.status !== 'idle' || this.lines.length > 0;
    this.wrapEl.classList.toggle('ld-hidden', !shouldShow);
    if (!shouldShow) return;

    this.dotEl.className = `ld-dot ${this.state.status}`;
    this.latencyEl.textContent =
      this.state.latencyMs !== null ? `${(this.state.latencyMs / 1000).toFixed(1)}s` : '';

    this.dubBtnEl.textContent = this.settings.dubbingEnabled ? '同传: 开' : '同传: 关';
    this.dubBtnEl.classList.toggle('active', this.settings.dubbingEnabled);

    this.modeBtnEl.textContent = this.settings.subtitleMode === 'bilingual' ? '双语' : '仅译文';
    this.modeBtnEl.classList.toggle('active', this.settings.subtitleMode === 'bilingual');

    this.toolbarEl?.classList.toggle('ld-visible', this.lines.length === 0);

    // Rebuild subtitle lines safely via textContent (prevents any XSS from model output)
    this.linesEl.replaceChildren();

    if (this.state.status === 'error' && this.state.errorMessage) {
      const errEl = this.doc.createElement('div');
      errEl.className = 'ld-status-hint error';
      errEl.textContent = this.state.errorMessage;
      this.linesEl.appendChild(errEl);
      return;
    }

    if (this.lines.length === 0) {
      const hint = this.doc.createElement('div');
      hint.className = 'ld-status-hint';
      if (this.state.status === 'connecting') {
        hint.textContent = '正在连接实时翻译引擎...';
      } else if (this.state.status === 'reconnecting') {
        hint.textContent = this.state.errorMessage || '连接中断，正在自动重连...';
      } else {
        hint.textContent = '正在监听当前网页视频声音，等待人声出现...';
      }
      this.linesEl.appendChild(hint);
      return;
    }

    for (const item of this.lines) {
      const lineDiv = this.doc.createElement('div');
      lineDiv.className = 'ld-line';

      if (this.settings.subtitleMode === 'bilingual' && item.source) {
        const srcEl = this.doc.createElement('div');
        srcEl.className = 'ld-source';
        srcEl.textContent = item.source;
        lineDiv.appendChild(srcEl);
      }

      if (item.translation) {
        const transEl = this.doc.createElement('div');
        transEl.className = `ld-translation${item.isFinal ? '' : ' draft'}`;
        transEl.textContent = item.translation;
        lineDiv.appendChild(transEl);
      }

      this.linesEl.appendChild(lineDiv);
    }

    // Surface non-fatal warning (e.g. transient TTS/network glitch) without hiding live subtitles
    if (this.state.status === 'running' && this.state.errorMessage) {
      const warnEl = this.doc.createElement('div');
      warnEl.className = 'ld-warning-pill';
      warnEl.textContent = this.state.errorMessage;
      this.linesEl.appendChild(warnEl);
    }
  }

  private enableDragging(handle: HTMLElement): void {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startBottom = 0;

    handle.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement | null)?.closest('button')) return;
      if (!this.host) return;
      dragging = true;
      const rect = this.host.getBoundingClientRect();
      startX = ev.clientX;
      startY = ev.clientY;
      startLeft = rect.left + rect.width / 2;
      startBottom = window.innerHeight - rect.bottom;
      handle.setPointerCapture?.(ev.pointerId);
    });

    handle.addEventListener('pointermove', (ev) => {
      if (!dragging || !this.host) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const nextLeft = Math.max(80, Math.min(window.innerWidth - 80, startLeft + dx));
      const nextBottom = Math.max(12, Math.min(window.innerHeight - 80, startBottom - dy));
      this.customPosition = { leftPx: nextLeft, bottomPx: nextBottom };
      this.applyAppearance();
    });

    const endDrag = () => {
      dragging = false;
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  }
}

import type { LingoDubSettings, SessionState, SubtitlePayload } from './types';

export type RuntimeMessage =
  // Popup / Content -> Background
  | { type: 'START_CAPTURE'; tabId?: number }
  | { type: 'STOP_CAPTURE' }
  | { type: 'GET_STATE' }
  | { type: 'UPDATE_LIVE_CONTROLS'; patch: Partial<Pick<LingoDubSettings, 'dubbingEnabled' | 'subtitleMode' | 'duckingVolume' | 'dubVolume'>> }
  | { type: 'SETTINGS_UPDATED'; settings: LingoDubSettings }
  // Background -> Offscreen
  | { type: 'OFFSCREEN_START'; streamId: string; tabId: number; settings: LingoDubSettings }
  | { type: 'OFFSCREEN_STOP' }
  | { type: 'OFFSCREEN_UPDATE_SETTINGS'; settings: LingoDubSettings }
  // Offscreen -> Background
  | { type: 'OFFSCREEN_SUBTITLE'; payload: SubtitlePayload }
  | { type: 'OFFSCREEN_STATUS'; status: SessionState['status']; errorMessage?: string | null; latencyMs?: number | null }
  // Background -> Content Script
  | { type: 'CONTENT_SUBTITLE'; payload: SubtitlePayload }
  | { type: 'CONTENT_STATE'; state: SessionState; settings: LingoDubSettings }
  | { type: 'CONTENT_CLEAR' }
  // Background -> Popup broadcast
  | { type: 'STATE_CHANGED'; state: SessionState };

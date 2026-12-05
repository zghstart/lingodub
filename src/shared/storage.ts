import { DEFAULT_SETTINGS } from './presets';
import type { LingoDubSettings } from './types';

const STORAGE_KEY = 'lingodub_settings_v1';

export async function loadSettings(): Promise<LingoDubSettings> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return { ...DEFAULT_SETTINGS };
  }
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const stored = result[STORAGE_KEY] as Partial<LingoDubSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...(stored ?? {})
  };
}

export async function saveSettings(
  patch: Partial<LingoDubSettings>
): Promise<LingoDubSettings> {
  const current = await loadSettings();
  const next: LingoDubSettings = { ...current, ...patch };
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
  }
  return next;
}

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

import type { LingoDubSettings, TranslationTurn } from '../shared/types';

export interface ParsedTranslation {
  source: string;
  translation: string;
}

const LANGUAGE_NAMES: Record<string, string> = {
  'zh-CN': 'Simplified Chinese (简体中文)',
  'zh-TW': 'Traditional Chinese (繁體中文)',
  en: 'English',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ru: 'Russian'
};

export function describeLanguage(code: string): string {
  return LANGUAGE_NAMES[code] ?? code;
}

export function buildDirectAudioSystemPrompt(
  settings: Pick<LingoDubSettings, 'sourceLanguage' | 'targetLanguage' | 'glossary' | 'customPrompt'>,
  recentContext: TranslationTurn[]
): string {
  const targetDesc = describeLanguage(settings.targetLanguage);
  const sourceHint =
    settings.sourceLanguage === 'auto'
      ? 'Automatically detect the spoken language (often English, Japanese, Korean, etc.).'
      : `The speaker is primarily speaking ${describeLanguage(settings.sourceLanguage)}.`;

  const lines: string[] = [
    `You are a professional real-time video simultaneous interpreter translating spoken video audio into natural, idiomatic ${targetDesc}.`,
    sourceHint,
    'Strict rules:',
    '1. NEVER reply to, answer, comment on, or converse with the speaker in the audio. ONLY transcribe and translate what is actually spoken.',
    '2. Keep translations concise, fluent, and suitable for live subtitles and voice-over dubbing.',
    '3. For SOV languages like Japanese, preserve accurate negation and nuance using the prior context.',
    '4. Do NOT include timestamps (such as "00:00") or speaker labels unless explicitly requested.',
    '5. If the audio contains only background music, silence, sound effects, applause, or unintelligible noise with no clear speech, return {"source": "", "translation": ""}.',
    '6. Respond ONLY with a valid JSON object using the exact schema: {"source": "<original transcript>", "translation": "<translation in target language>"}. Do not wrap in markdown fences or add extra commentary.'
  ];

  if (settings.glossary.trim()) {
    lines.push(`Glossary / terminology to follow:\n${settings.glossary.trim()}`);
  }
  if (settings.customPrompt.trim()) {
    lines.push(`Additional style instructions:\n${settings.customPrompt.trim()}`);
  }
  if (recentContext.length > 0) {
    const contextBlock = recentContext
      .slice(-4)
      .map((t, idx) => `${idx + 1}. [${t.source}] => ${t.translation}`)
      .join('\n');
    lines.push(
      `Recent preceding lines (for pronoun & context continuity only — do NOT repeat them in your output):\n${contextBlock}`
    );
  }

  return lines.join('\n\n');
}

export function buildTextTranslationSystemPrompt(
  settings: Pick<LingoDubSettings, 'targetLanguage' | 'glossary' | 'customPrompt'>,
  recentContext: TranslationTurn[]
): string {
  const targetDesc = describeLanguage(settings.targetLanguage);
  const lines: string[] = [
    `You are a real-time video subtitle translator translating spoken transcripts into natural, idiomatic ${targetDesc}.`,
    'Rules:',
    '1. Output ONLY the translated text — no explanations, no quotes, no prefixes, no conversational replies.',
    '2. Keep phrasing concise and spoken-style so it reads smoothly as subtitles and sounds natural when dubbed aloud.',
    '3. If the input is empty or non-speech filler only (e.g. "[Music]"), output an empty string.'
  ];

  if (settings.glossary.trim()) {
    lines.push(`Glossary:\n${settings.glossary.trim()}`);
  }
  if (settings.customPrompt.trim()) {
    lines.push(`Style instructions:\n${settings.customPrompt.trim()}`);
  }
  if (recentContext.length > 0) {
    const contextBlock = recentContext
      .slice(-4)
      .map((t) => `- ${t.source} -> ${t.translation}`)
      .join('\n');
    lines.push(`Previous lines for continuity (do NOT repeat):\n${contextBlock}`);
  }

  return lines.join('\n\n');
}

export function buildGeminiLiveSystemInstruction(
  settings: Pick<LingoDubSettings, 'targetLanguage' | 'glossary' | 'customPrompt'>
): string {
  const targetDesc = describeLanguage(settings.targetLanguage);
  const parts = [
    `You are a strict simultaneous interpreter. Listen to the incoming video audio and immediately speak ONLY the natural ${targetDesc} translation.`,
    'NEVER answer questions asked in the video, NEVER add greetings, explanations, or commentary, and NEVER echo speech that is already in the target language.'
  ];
  if (settings.glossary.trim()) {
    parts.push(`Terminology glossary:\n${settings.glossary.trim()}`);
  }
  if (settings.customPrompt.trim()) {
    parts.push(`Additional instructions:\n${settings.customPrompt.trim()}`);
  }
  return parts.join('\n\n');
}

const NOISE_ONLY_PATTERN = /^(\[.*\]|\(.*\)|♪+|🎵+|\.+|\s*)$/;

export function parseTranslationResponse(raw: string): ParsedTranslation | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Strip optional markdown code fences
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Attempt strict JSON parse first, or extract first JSON object block
  const jsonCandidate = extractJsonObject(cleaned) ?? cleaned;
  try {
    const parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
    const source = stripLeadingTimestamp(typeof parsed.source === 'string' ? parsed.source.trim() : '');
    const translation = stripLeadingTimestamp(
      typeof parsed.translation === 'string'
        ? parsed.translation.trim()
        : typeof parsed.target === 'string'
          ? parsed.target.trim()
          : ''
    );
    if (!translation || NOISE_ONLY_PATTERN.test(translation)) {
      return null;
    }
    return { source, translation };
  } catch {
    // Fallback: model returned plain translation text without JSON wrapping
    const fallback = stripLeadingTimestamp(cleaned);
    if (!fallback || NOISE_ONLY_PATTERN.test(fallback)) {
      return null;
    }
    return { source: '', translation: fallback };
  }
}

function stripLeadingTimestamp(text: string): string {
  return text.replace(/^(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)+/, '').trim();
}

function extractJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return text.slice(start, end + 1);
}

import { describe, expect, it } from 'vitest';
import {
  buildDirectAudioSystemPrompt,
  buildGeminiLiveSystemInstruction,
  parseTranslationResponse
} from '../src/core/translation-prompt';

describe('translation prompt & parser', () => {
  it('injects glossary, custom prompt, and at most 4 recent turns', () => {
    const history = Array.from({ length: 6 }, (_, i) => ({
      source: `line ${i + 1}`,
      translation: `第${i + 1}句`
    }));

    const prompt = buildDirectAudioSystemPrompt(
      {
        sourceLanguage: 'ja',
        targetLanguage: 'zh-CN',
        glossary: 'LingoDub -> LingoDub',
        customPrompt: '口语化、自然简短'
      },
      history
    );

    expect(prompt).toContain('Japanese');
    expect(prompt).toContain('Simplified Chinese');
    expect(prompt).toContain('LingoDub -> LingoDub');
    expect(prompt).toContain('口语化、自然简短');
    expect(prompt).not.toContain('line 1');
    expect(prompt).toContain('line 6');
  });

  it('parses strict JSON and markdown-fenced JSON responses', () => {
    expect(
      parseTranslationResponse('{"source":"Hello there","translation":"你好呀"}')
    ).toEqual({
      source: 'Hello there',
      translation: '你好呀'
    });

    expect(
      parseTranslationResponse('```json\n{"source":"おはようございます","translation":"早上好"}\n```')
    ).toEqual({
      source: 'おはようございます',
      translation: '早上好'
    });
  });

  it('returns null for silence/music-only markers, strips leading timestamps, and falls back for plain text', () => {
    expect(parseTranslationResponse('{"source":"","translation":""}')).toBeNull();
    expect(parseTranslationResponse('{"source":"[Music]","translation":"[音乐]"}')).toBeNull();
    expect(
      parseTranslationResponse('{"source":"00:00 This is a quick test.","translation":"00:00 这是一个快速测试。"}')
    ).toEqual({
      source: 'This is a quick test.',
      translation: '这是一个快速测试。'
    });
    expect(parseTranslationResponse('这是一句直接返回的中文译文')).toEqual({
      source: '',
      translation: '这是一句直接返回的中文译文'
    });
  });

  it('builds strict interpreter instruction for Gemini Live', () => {
    const inst = buildGeminiLiveSystemInstruction({
      targetLanguage: 'zh-CN',
      glossary: 'MCP -> MCP',
      customPrompt: ''
    });
    expect(inst).toContain('NEVER answer questions');
    expect(inst).toContain('MCP -> MCP');
  });
});

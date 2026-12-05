# Changelog

All notable changes to **LingoDub** are documented in this file.

## [0.1.1] - 2026-12-06

### Fixed
- Immediately silence active/scheduled TTS & Gemini Live `AudioBufferSourceNode` playback when toggling dubbing OFF or stopping capture (#1).
- Keep active session in `running` state with a non-blocking warning pill during transient per-segment or TTS API errors so subtitles and the Popup Stop button stay intact (#2).
- Hot-swap translation engine seamlessly in the Offscreen Document when switching between OpenAI-compatible and Gemini Live while capturing (#3).
- Auto-reinject the Shadow DOM subtitle overlay via `chrome.tabs.onUpdated` when the captured tab reloads or navigates to another video page (#4).
- Align ZenMux `input_audio` data-URI vs raw base64 handling, JSON-wrapped base64 WAV decoding for Gemini TTS, and leading timestamp cleanup.

## [0.1.0] - 2026-12-06

### Added
- Initial open-source release of **LingoDub** (Chrome Extension Manifest V3).
- Real-time active tab audio capture via `chrome.tabCapture` + Offscreen `AudioWorklet`.
- **OpenAI-Compatible Gateway Engine** with built-in **ZenMux** presets (`qwen/qwen3.8-omni-flash`, `google/gemini-3.8-flash`, `bytedance/doubao-seed-asr-2.0`, `bytedance/doubao-seed-tts-3.0`, `google/gemini-3.8-flash-lite-tts`), supporting both direct `input_audio` translation and two-stage ASR + LLM translation.
- **Google Gemini Live WebSocket Engine** supporting native `gemini-3.5-live-translate-preview` and `gemini-3.8-live` with automatic session reconnection.
- Adaptive VAD segmenter with 300ms pre-roll and lowest-energy boundary splitting.
- Serialized simultaneous dubbing queue (`DubAudioQueue`) with adaptive playback-rate catch-up and smooth Web Audio ducking.
- Fullscreen-compatible Shadow DOM subtitle overlay with drag-to-reposition, hover quick controls, bilingual/target-only toggle, and XSS-safe rendering.
- Popup quick controls, full Options page with presets, live subtitle preview, custom glossary editor, and gateway connection tester.
- Automated Vitest test suite, Manifest V3 asset verification script, and GitHub Actions CI.

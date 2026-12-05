# Contributing to LingoDub

Thank you for your interest in contributing to **LingoDub**!

## Development Workflow

1. Fork the repository and clone it locally.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the verification suite before and after your changes:
   ```bash
   npm run verify
   ```
4. For iterative extension testing, run `npm run build` and click **Reload** on the unpacked `dist/` extension in `chrome://extensions/`.

## Project Structure

- `src/core/` — Pure, framework-agnostic audio DSP (`wav.ts`), adaptive VAD (`vad.ts`), prompt & response parser (`translation-prompt.ts`), and dubbing playback queue (`dub-queue.ts`).
- `src/engines/` — Translation/dubbing engine adapters (`openai-compatible.ts`, `gemini-live.ts`).
- `src/background/` — Chrome Manifest V3 service worker orchestrator.
- `src/offscreen/` — Offscreen audio capture, ducking mixer, and `AudioWorklet` PCM processor.
- `src/content/` — Fullscreen-aware Shadow DOM subtitle overlay.
- `src/popup/` & `src/options/` — Extension UI pages.
- `tests/` — Vitest unit and integration tests.

## Pull Request Guidelines

- Keep changes focused and well-typed (`tsc --noEmit` must pass with zero warnings/errors).
- Add or update Vitest tests in `tests/` for new logic or bug fixes.
- Never commit API keys or personal secrets.

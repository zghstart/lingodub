# LingoDub

**Real-Time AI Bilingual Subtitles & Simultaneous Voice Dubbing for Any Web Video (Chrome Extension, Manifest V3)**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-06b6d4.svg)](public/manifest.json)
[![CI](https://github.com/zghstart/lingodub/actions/workflows/ci.yml/badge.svg)](https://github.com/zghstart/lingodub/actions/workflows/ci.yml)

**English** | [简体中文](README.zh-CN.md)

Watch foreign-language videos (Japanese, English, Korean, etc.) on **any website** — even videos without captions or live streams — with **real-time bilingual subtitles** and optional **AI simultaneous voice dubbing** right inside Chrome, Edge, Arc, or Brave.

---

## Screenshots

![LingoDub Live Bilingual Subtitle Overlay](docs/screenshots/subtitle-overlay.png)

<table>
  <tr>
    <td width="34%" align="center" valign="top">
      <img src="docs/screenshots/popup.png" alt="LingoDub Popup Controls" width="280" />
      <br /><sub><b>Popup Quick Controls</b></sub>
    </td>
    <td width="66%" align="center" valign="top">
      <img src="docs/screenshots/options.png" alt="LingoDub Settings & One-Click Presets" />
      <br /><sub><b>Settings Page & One-Click Presets (ZenMux / Gemini Live)</b></sub>
    </td>
  </tr>
</table>

---

## Key Features

- **Works on Any Video Site**: Uses Chrome's native `tabCapture` API to capture active tab audio directly — works on YouTube, Twitch, Bilibili, Coursera, anime sites, podcasts, and uncaptioned streams with zero local backend required.
- **Dual-Engine Architecture (BYOK)**:
  - **OpenAI-Compatible Gateway Engine** (Built-in presets for **[ZenMux](https://zenmux.ai)**, plus OpenRouter, SiliconFlow, One-API, or any custom proxy):
    - **Direct Audio-to-Text Mode**: Sends VAD-segmented WAV audio directly via `input_audio` (`qwen/qwen3.8-omni-flash`, `google/gemini-3.8-flash`, etc.) to transcribe and translate in a single low-latency call with rolling context.
    - **Two-Stage ASR + LLM Mode**: Transcribes via `/audio/transcriptions` (`bytedance/doubao-seed-asr-2.0`, `openai/gpt-transcribe`, etc.) and translates with any chat LLM.
    - **Simultaneous Dubbing**: Synthesizes translated speech via `/audio/speech` (`bytedance/doubao-seed-tts-3.0`, `google/gemini-3.8-flash-lite-tts`, `qwen/qwen-audio-3.1-tts-next`) or free browser `SpeechSynthesis`.
  - **Google Gemini Live Direct Engine**: Full-duplex WebSocket streaming to `gemini-3.5-live-translate-preview` (native `translationConfig`) or `gemini-3.8-live` for ultra-low-latency speech-to-speech interpretation.
- **Smooth Audio Ducking**: Automatically lowers the original video volume (e.g., to 18%) while AI dubbing is speaking and smoothly restores it afterward so background music and ambiance stay natural.
- **Adaptive Catch-Up Dubbing Queue**: Automatically accelerates queued dubbing clips (`1.12x`–`1.35x`) and sheds stale buffers during network spikes so dubbing never drifts behind the video.
- **Fullscreen-Ready Shadow DOM Subtitles**: Isolated frosted-glass subtitle overlay that automatically re-mounts inside `document.fullscreenElement` when you enter video fullscreen mode, supports drag-to-reposition, bilingual/target-only toggle, and custom glossaries.
- **100% Client-Side & Private**: No relay servers, no telemetry, no accounts. Your API keys remain strictly inside local `chrome.storage.local`.

---

## Architecture

```mermaid
flowchart LR
  Tab["Active Browser Tab Audio (chrome.tabCapture)"] --> Offscreen["MV3 Offscreen Audio Engine"]
  Offscreen -->|"Web Audio GainNode (Audio Ducking)"| Speaker["User Speakers"]
  Offscreen -->|"16kHz Mono PCM (AudioWorklet)"| Router{"Engine Router"}

  Router -->|"Engine A: OpenAI-Compatible (ZenMux / Custom)"| VAD["Adaptive VAD Segmenter"]
  VAD -->|"Direct Audio or ASR + LLM"| API["REST API (/chat/completions, /audio/transcriptions)"]
  API --> Sub["Shadow DOM Fullscreen Subtitle Overlay"]
  API -->|"Optional Dubbing"| TTS["TTS (/audio/speech or Browser Speech)"]
  TTS --> Queue["DubAudioQueue (Adaptive Speed + Ducking)"]
  Queue --> Speaker

  Router -->|"Engine B: Gemini Live"| WS["Gemini Live WebSocket (16kHz in / 24kHz out)"]
  WS --> Sub
  WS -->|"24kHz PCM Dub"| Speaker
```

---

## Recommended Presets (ZenMux & Google AI Studio)

| Preset | Engine | Translation Model | Dubbing TTS Model | Best For |
| :--- | :--- | :--- | :--- | :--- |
| **ZenMux · Gemini 3.5 Flash-Lite + Gemini TTS** | OpenAI-Compatible | `google/gemini-3.5-flash-lite` | `google/gemini-3.8-flash-lite-tts` | **Live-verified default (~2.2–2.9s)**: fast EN/JA translation + natural Chinese dubbing |
| **ZenMux · Gemini 3.8 Flash + Gemini TTS** | OpenAI-Compatible | `google/gemini-3.8-flash` | `google/gemini-3.8-flash-tts` | Idioms, movies, interviews & nuanced Japanese/English |
| **ZenMux · Qwen3.8 Omni + Browser Speech** | OpenAI-Compatible | `qwen/qwen3.8-omni-flash` | Free Browser SpeechSynthesis | Lowest-cost subtitles & zero-cost local TTS |
| **Google AI Studio · Gemini Live** | Gemini Live WS | `gemini-3.5-live-translate-preview` | Native Live 24kHz audio | Lowest latency (1–2s) live streams & talks |

---

## Quick Start

### Option A: Download Pre-Built Extension (Fastest — No Node.js Required)

1. Download the latest `lingodub-v*-chrome.zip` from **[GitHub Releases](https://github.com/zghstart/lingodub/releases/latest)** and unzip it.
2. Open `chrome://extensions/` in Chrome, Edge, Brave, or Arc and enable **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

### Option B: Build from Source

Requirements: **Node.js 20+** and **npm**.

```bash
git clone https://github.com/zghstart/lingodub.git
cd lingodub
npm install
npm run build
```

This generates the unpacked extension inside `dist/`.

### 2. Load into Chrome / Edge / Brave / Arc

1. Open `chrome://extensions/` in your browser.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `dist/` directory.
4. Pin **LingoDub** to your toolbar.

### 3. Configure Your API Key

1. Click the **LingoDub** icon → click the gear button (**⚙**) to open Settings.
2. Pick a one-click preset (for example, **ZenMux · Qwen3.8 Omni + Doubao 3.0**).
3. Paste your API Key (e.g., from [ZenMux](https://zenmux.ai/platform/overview) or [Google AI Studio](https://aistudio.google.com/)).
4. Click **Test Connection** and **Save**.
5. Open any foreign video page, play the video, and click **Start Live Translation**!

---

## Development & Testing

```bash
npm run typecheck   # TypeScript strict type check
npm run test        # Run Vitest unit & integration test suite
npm run build       # Build extension bundles into dist/
npm run verify      # Run typecheck + tests + build + Manifest V3 asset validation
```

---

## Privacy & Security

- LingoDub runs entirely inside your browser.
- Audio segments are sent directly from your browser to the API endpoint you explicitly configure (`zenmux.ai`, `generativelanguage.googleapis.com`, or your own self-hosted gateway).
- All subtitle text is rendered using DOM `textContent` inside an isolated Shadow DOM (XSS-safe).

## License

Released under the [MIT License](LICENSE).

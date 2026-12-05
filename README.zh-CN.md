# LingoDub

**面向任意网页视频的 AI 实时双语字幕与同声传译 Chrome 扩展（Manifest V3）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-06b6d4.svg)](public/manifest.json)
[![CI](https://github.com/zghstart/lingodub/actions/workflows/ci.yml/badge.svg)](https://github.com/zghstart/lingodub/actions/workflows/ci.yml)

[English](README.md) | **简体中文**

在浏览器里看日语、英美剧、公开课或无字幕直播听不懂？**LingoDub** 直接捕获当前网页标签页的声音，实时生成**中英/中日双语悬浮字幕**，并支持一键开启 **AI 中文同声传译配音**，全屏看视频也能正常显示，无需安装任何本地 Python 后端。

---

## 效果预览

![LingoDub 实时双语字幕与同声传译悬浮窗](docs/screenshots/subtitle-overlay.png)

<table>
  <tr>
    <td width="34%" align="center" valign="top">
      <img src="docs/screenshots/popup.png" alt="LingoDub 快捷控制面板" width="280" />
      <br /><sub><b>快捷控制面板（实时开关同传 / 双语 / 原声压低）</b></sub>
    </td>
    <td width="66%" align="center" valign="top">
      <img src="docs/screenshots/options.png" alt="LingoDub 一键预设与设置页" />
      <br /><sub><b>设置页与一键预设（ZenMux / Gemini Live / 自定义网关）</b></sub>
    </td>
  </tr>
</table>

---

## 核心特性

- **不挑网站，任意网页视频通吃**：基于 Chrome 原生 `tabCapture` 捕获标签页音频，支持 YouTube、Twitch、B站、Coursera、小众生肉视频站及直播。
- **双引擎自由切换（自带 Key，无中间商）**：
  - **OpenAI 兼容网关引擎**（内置 **[ZenMux](https://zenmux.ai)** 推荐预设，同时兼容 OpenRouter、硅基流动、One-API 或自建代理）：
    - **音频直译模式（推荐）**：浏览器本地自适应 VAD 在停顿处智能断句，通过 `input_audio` 一次请求直接把音频转写并翻译为中文（如 `qwen/qwen3.8-omni-flash`、`google/gemini-3.8-flash`），携带前 4 句上下文，显著提升日语 SOV 语序与英语俚语准确度。
    - **两段式 ASR + LLM 模式**：先走 `/audio/transcriptions`（如 `bytedance/doubao-seed-asr-2.0`、`openai/gpt-transcribe`），再交由任意大模型上下文精翻。
    - **AI 中文同传配音**：支持调用 `/audio/speech`（如 `bytedance/doubao-seed-tts-3.0`、`google/gemini-3.8-flash-lite-tts`、`qwen/qwen-audio-3.1-tts-next`）或免费使用浏览器内置语音合成。
  - **Google Gemini Live 直连引擎**：WebSocket 全双工直连 `gemini-3.5-live-translate-preview`（原生 `translationConfig`）或 `gemini-3.8-live`，实现 1~2 秒超低延迟端到端语音同传。
- **自动原声压低（Audio Ducking）**：AI 播报中文配音时，平滑将网页原声压低到设定比例（默认 18%），播完后自动恢复，保留原视频氛围与 BGM，绝不吵架。
- **动态追赶队列，防止音画漂移**：配音队列积压时自动以 `1.12x`–`1.35x` 加速追赶，网络波动时自动丢弃超时旧片段，不越拖越慢。
- **全屏兼容的 Shadow DOM 悬浮字幕**：毛玻璃质感字幕条，监听 `fullscreenchange` 自动挂载到全屏播放器内部；支持拖拽定位、悬停快捷栏一键开关同传/双语/停止、以及自定义专有名词词表（Glossary）。
- **纯本地运行与隐私安全**：无任何中转服务器或数据收集，API Key 仅保存在本地 `chrome.storage.local`。

---

## 系统架构

```mermaid
flowchart LR
  Tab["当前网页标签页音频 (chrome.tabCapture)"] --> Offscreen["MV3 Offscreen 音频引擎"]
  Offscreen -->|"Web Audio GainNode (自动压低原声)"| Speaker["扬声器输出"]
  Offscreen -->|"16kHz 单声道 PCM (AudioWorklet)"| Router{"双引擎路由"}

  Router -->|"引擎 A：OpenAI 兼容网关 (ZenMux / 自定义)"| VAD["自适应 VAD 智能断句"]
  VAD -->|"音频直译 或 ASR+LLM"| API["REST 接口 (/chat/completions, /audio/transcriptions)"]
  API --> Sub["Shadow DOM 全屏悬浮字幕"]
  API -->|"开启同传配音"| TTS["TTS (/audio/speech 或浏览器语音)"]
  TTS --> Queue["DubAudioQueue (自动加速追赶 + 触发压低原声)"]
  Queue --> Speaker

  Router -->|"引擎 B：Gemini Live 直连"| WS["Gemini Live WebSocket (16kHz 进 / 24kHz 出)"]
  WS --> Sub
  WS -->|"24kHz PCM 语音同传"| Speaker
```

---

## 推荐预设（ZenMux & Google AI Studio）

| 预设方案 | 引擎 | 听译模型 | 配音 TTS 模型 | 适用场景 |
| :--- | :--- | :--- | :--- | :--- |
| **ZenMux · Gemini 3.5 Flash-Lite + Gemini TTS** | OpenAI 兼容 | `google/gemini-3.5-flash-lite` | `google/gemini-3.8-flash-lite-tts` | **实测综合首选（~2.2–2.9s 响应）**：英/日语极速直译 + 自然中文同传 |
| **ZenMux · Gemini 3.8 Flash + Gemini TTS** | OpenAI 兼容 | `google/gemini-3.8-flash` | `google/gemini-3.8-flash-tts` | 影视剧、访谈、日语/英美俚语深度理解 |
| **ZenMux · Qwen3.8 Omni + 本地免费同传** | OpenAI 兼容 | `qwen/qwen3.8-omni-flash` | 浏览器内置语音合成 | 极致省钱方案，零额外 TTS 费用 |
| **Google AI Studio · Gemini Live** | Gemini Live WS | `gemini-3.5-live-translate-preview` | 原生 Live 24kHz 语音 | 追求 1~2 秒极限低延迟，可用 AI Studio 免费/Pro 额度 |

---

## 快速上手

### 方式一：直接下载预构建安装包（最省事，无需安装 Node.js）

1. 前往 **[GitHub Releases](https://github.com/zghstart/lingodub/releases/latest)** 下载最新的 `lingodub-v*-chrome.zip` 并解压。
2. 在 Chrome / Edge / Brave / Arc 地址栏打开 `chrome://extensions/`，开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择刚才解压出来的文件夹即可。

### 方式二：从源码本地构建

环境要求：**Node.js 20+** 与 **npm**。

```bash
git clone https://github.com/zghstart/lingodub.git
cd lingodub
npm install
npm run build
```

构建完成后，扩展产物会生成在 `dist/` 目录中。

### 2. 加载到 Chrome / Edge / Brave / Arc

1. 在浏览器地址栏打开 `chrome://extensions/`。
2. 打开右上角的 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择本项目中的 `dist/` 文件夹。
4. 建议将 **LingoDub** 固定到浏览器工具栏。

### 3. 填入 API Key 立即使用

1. 点击工具栏 **LingoDub** 图标 → 点击右上角 **⚙ 设置**。
2. 在「一键方案预设」中选择你想要的方案（例如 **ZenMux · Qwen3.8 Omni 直译 + 豆包 3.0 同传**）。
3. 填入你的 API Key（如 [ZenMux](https://zenmux.ai/platform/overview) 或 [Google AI Studio](https://aistudio.google.com/) 的 Key）。
4. 点击 **测试网关连接** 确认无误后点击 **保存配置**。
5. 打开任意外语视频页面并播放，点击插件的 **开始实时翻译当前视频** 即可！

---

## 开发与自动化测试

```bash
npm run typecheck   # TypeScript 严格类型检查
npm run test        # 运行 Vitest 单元与集成测试（DSP/VAD/引擎/字幕层）
npm run build       # 构建生产扩展包到 dist/
npm run verify      # 一键执行 类型检查 + 全部测试 + 构建 + Manifest V3 产物校验
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎提 Issue 和 PR！

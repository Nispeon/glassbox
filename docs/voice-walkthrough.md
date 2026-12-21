# Voice Walkthroughs (Optional & Opt-In)

> **Optional & Opt-In (Off by Default):** Voice Walkthroughs are completely disabled by default. Glassbox ships with **zero extra npm dependencies**, **zero bundled voice models**, and **zero background audio, microphone, or speech-synthesis usage** unless you explicitly turn Voice Walkthroughs on.

Glassbox can narrate Live Browser Walkthrough steps and Code Walkthrough stops aloud, advance automatically from step to step, read agent chat replies, and let you ask follow-up questions hands-free via Push-to-Talk.

---

## Quick Start (Enabling Voice)

1. Open any walkthrough session in Glassbox (Live Walkthrough or Code Walkthrough).
2. In the **Transport Bar** (or the **Code Walkthrough** top toolbar), click the compact **Voice** button (headset icon).
3. Flip **Enable Voice Walkthroughs** on at the top of the **Voice Settings** modal.
4. Pick a voice provider (see [Choosing & Installing a Provider](#choosing--installing-a-provider) below) and click **Test Voice** to verify audio playback.

Once enabled, the full compact voice control cluster appears in the toolbar (`Auto-Play`, `Speak`, `Talk`, and `Settings`).

---

## Using Voice Walkthroughs

- **Auto-Play (`Auto-Play` / `Pause`):** Narrates the current Live step or Code Walkthrough stop, waits a short natural beat (~600ms), and automatically advances to the next step or stop until the end of the walkthrough.
- **On-Demand Narration (`Speak` / `Stop`):** Reads the current step or stop aloud once without advancing. Clicking **Stop** immediately cancels playback.
- **Playback Speed, Mute & Replies:** Inside **Voice Settings**, adjust playback speed (`0.8x`–`2.0x`), toggle **Mute voice output**, or toggle **Read agent chat replies aloud** (enabled by default once Voice is on).
- **Push-to-Talk (`Talk` or `Alt+V`):** Click **Talk** (or press `Alt+V` outside text inputs) to record a voice question. Click again (or press `Alt+V`) to stop recording—Glassbox transcribes your question and sends it directly to **Agent Chat** (automatically opening the **Diagram & Chat** drawer in Code Walkthrough mode).
- **Instant Barge-In / Interruption:** Clicking any step pill, **Run next step**, **Replay from Step 1**, **Return to Live**, selecting a Code Walkthrough stop or diff line, typing a chat message, switching views, or triggering Push-to-Talk immediately interrupts active speech and pauses Auto-Play.

---

## Choosing & Installing a Provider

Glassbox supports three voice providers—choose whichever fits your privacy, offline, and quality needs:

### 1. Local Neural (Recommended for Desktop — Offline & Private)

Runs completely on your machine with no cloud API calls:

- **1-Click Piper ONNX Voices (EN / FR / ES):** Open **Voice Settings** → **Local Neural**, and click **Install Piper voice (EN)**, **(FR)**, or **(ES)**. Glassbox downloads the curated Piper ONNX voice model (`.onnx` + `.onnx.json`) on demand into `~/.cache/glassbox/voice/` (and on Linux x64/arm64, automatically caches the Piper binary alongside it if `piper` is not already on your `PATH`).
- **Offline Push-to-Talk STT (`whisper-cli` / `whisper`):** Install [`whisper.cpp`](https://github.com/ggerganov/whisper.cpp) (`whisper-cli`) or OpenAI Whisper CLI (`whisper`) on your `PATH` (optional `.bin` model files placed in `~/.cache/glassbox/voice/models/` or `whisper/` are picked up automatically by `whisper-cli`).
- **Local OpenAI-Compatible Speech Server:** Connect a local server such as **Kokoro-FastAPI** (`http://127.0.0.1:8880/v1`) or **Speaches** (`http://127.0.0.1:8000/v1`) by entering its base URL plus optional TTS/STT model names in **Voice Settings**.
  - **SSRF Protection:** Local endpoint URLs are strictly validated to allow only `http:` / `https:` on loopback hosts (`127.0.0.1`, `localhost`, `[::1]`).

### 2. Cloud BYOK (OpenAI / ElevenLabs)

Bring your own API key on Desktop:

- **OpenAI:** Uses `gpt-4o-mini-tts` for speech synthesis and `whisper-1` for Push-to-Talk transcription (`alloy`, `nova`, `shimmer`, `echo`, `onyx`, `fable`).
- **ElevenLabs:** Uses `eleven_multilingual_v2` for speech synthesis (`Rachel`, `Adam`, `Bella`, `Antoni`, or any configured voice ID). If an OpenAI key is also saved, Push-to-Talk uses OpenAI `whisper-1` for transcription.
- **Local Key Storage:** API keys are stored strictly locally in `~/.config/glassbox/voice.json` with `0600` file permissions (inside a `0700` directory) and are never exposed to the renderer process. Click **Clear** next to any saved key in **Voice Settings** to remove it immediately.

### 3. Browser Web Speech (Zero-Install Fallback)

- Uses the browser's built-in `SpeechSynthesis` and `SpeechRecognition` APIs.
- Requires zero downloads or API keys and works out of the box on both Desktop and the [Interactive Browser Demo](https://nispeon.github.io/glassbox/).

---

## Disabling & Uninstalling

- **Disable in 1 click:** Open **Voice Settings** and uncheck **Enable Voice Walkthroughs**. Playback stops immediately, `Alt+V` is unregistered, and the toolbar returns to the single compact **Voice** button.
- **Remove downloaded local voice files in 1 click:** In **Voice Settings** → **Local Neural**, click **Remove local voice files** (shown whenever models or cached binaries exist inside `~/.cache/glassbox/voice/`). This deletes `~/.cache/glassbox/voice/models` and `~/.cache/glassbox/voice/bin` without touching system-installed binaries on your `PATH`.
- **Manual full cleanup:** To remove all cached voice files and saved voice settings/keys completely:

```bash
rm -rf ~/.cache/glassbox/voice ~/.config/glassbox/voice.json
```

---

## Guide for AI Coding Agents

Coding agents can attach an optional `narration` string to:

- Live steps in `walkthrough_create` and `walkthrough_edit_plan` (`steps[].narration`)
- Code stops in `code_walkthrough_create` and `code_walkthrough_edit` (`stops[].narration`)
- Chat replies in `walkthrough_reply` (`narration`)

### Best Practices

- **Harmless when off:** If the reviewer keeps Voice Walkthroughs turned off, `narration` is silently ignored and never blocks or alters the UI.
- **Write for the ear, not the eye:** Keep `narration` to 1–2 short, natural spoken sentences—as if you are walking a teammate through a live screen-share.
- **Avoid raw syntax in `narration`:** Omit raw file paths, JSON payloads, URLs, backticks, or symbol punctuation from `narration` (keep those in `headline`, `summary`, `explanation`, `observations`, and `text`).
- **Automatic fallback:** When `narration` is omitted, Glassbox automatically strips Markdown from `headline`, `summary`, or `text` so every step and reply remains speakable.

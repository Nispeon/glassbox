import {
  base64ToBytes,
  bytesToBase64,
  clampVoiceRate,
  encodeWavPcm16,
  type VoiceLocale,
  type VoiceOption,
  type VoiceRuntimeStatus,
  type VoiceSttProvider,
  type VoiceTtsProvider,
} from '../../core/voice.js';
import type { GlassboxApi } from '../ipc-types.js';

interface BrowserSpeechRecognitionAlternative {
  transcript?: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal?: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative | undefined;
}

interface BrowserSpeechRecognitionEvent {
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult | undefined;
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error?: string;
  message?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const DEFAULT_BCP47_BY_LOCALE: Record<VoiceLocale, string> = {
  en: 'en-US',
  fr: 'fr-FR',
  es: 'es-ES',
};

function createAbortError(): Error {
  const err = new Error('Voice operation aborted.');
  err.name = 'AbortError';
  return err;
}

function normalizeLocalePrefix(lang: string): string {
  return lang.trim().toLowerCase().replace(/_/g, '-').split('-')[0] ?? '';
}

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function pickSpeechSynthesisVoice(
  voices: SpeechSynthesisVoice[],
  locale: VoiceLocale,
  voiceId?: string,
): SpeechSynthesisVoice | undefined {
  const requested = voiceId?.trim();
  if (requested) {
    const exact = voices.find((v) => v.voiceURI === requested || v.name === requested);
    if (exact) return exact;
  }

  const matching = voices.filter((v) => normalizeLocalePrefix(v.lang) === locale);
  if (matching.length === 0) return undefined;

  const preferredTag = DEFAULT_BCP47_BY_LOCALE[locale].toLowerCase();
  return (
    matching.find((v) => v.lang.toLowerCase().replace(/_/g, '-') === preferredTag) ??
    matching.find((v) => v.default) ??
    matching[0]
  );
}

/**
 * Downsamples or resamples collected mono float chunks to 16 kHz mono PCM samples.
 */
export function resampleTo16kMono(chunks: Float32Array[], sourceSampleRate: number): Float32Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  if (totalLength === 0) {
    return new Float32Array(0);
  }

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  const targetSampleRate = 16_000;
  if (
    !Number.isFinite(sourceSampleRate) ||
    sourceSampleRate <= 0 ||
    Math.round(sourceSampleRate) === targetSampleRate
  ) {
    return merged;
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const targetLength = Math.max(1, Math.round(totalLength / ratio));
  const resampled = new Float32Array(targetLength);

  for (let i = 0; i < targetLength; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.min(totalLength - 1, Math.floor(srcPos));
    const idx1 = Math.min(totalLength - 1, idx0 + 1);
    const frac = srcPos - idx0;
    resampled[i] = merged[idx0]! * (1 - frac) + merged[idx1]! * frac;
  }

  return resampled;
}

export interface BrowserVoiceAdapters {
  tts: VoiceTtsProvider;
  stt: VoiceSttProvider;
  listBrowserVoices(locale: VoiceLocale): VoiceOption[];
}

export interface CreateBrowserVoiceAdaptersOptions {
  api?: GlassboxApi | undefined;
  getStatus: () => VoiceRuntimeStatus | null;
}

/**
 * Creates browser + Electron IPC TTS/STT adapters implementing `VoiceTtsProvider` and `VoiceSttProvider`.
 */
export function createBrowserVoiceAdapters({
  api,
  getStatus,
}: CreateBrowserVoiceAdaptersOptions): BrowserVoiceAdapters {
  let activeAudio: HTMLAudioElement | null = null;
  let activeSpeechCancel: (() => void) | null = null;
  let activeStopListening: (() => void) | null = null;

  function useWebSpeech(status: VoiceRuntimeStatus | null): boolean {
    return !status || !status.isDesktop || status.config.provider === 'web-speech';
  }

  function listBrowserVoices(locale: VoiceLocale): VoiceOption[] {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof window.speechSynthesis?.getVoices !== 'function'
    ) {
      return [];
    }

    const seen = new Set<string>();
    const options: VoiceOption[] = [];
    for (const voice of window.speechSynthesis.getVoices()) {
      if (normalizeLocalePrefix(voice.lang) !== locale) continue;
      const id = (voice.voiceURI || voice.name).trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      options.push({
        id,
        label: voice.lang ? `${voice.name} (${voice.lang})` : voice.name,
        locale,
        provider: 'web-speech',
      });
    }
    return options;
  }

  async function speakWithWebSpeech(req: {
    text: string;
    locale: VoiceLocale;
    rate: number;
    voiceId?: string;
    signal: AbortSignal;
  }): Promise<void> {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      throw new Error('Browser Web Speech synthesis is not available in this environment.');
    }

    if (req.signal.aborted) {
      throw createAbortError();
    }

    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(req.text);
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const matched = pickSpeechSynthesisVoice(voices, req.locale, req.voiceId);
    if (matched) {
      utterance.voice = matched;
      utterance.lang = matched.lang || DEFAULT_BCP47_BY_LOCALE[req.locale];
    } else {
      utterance.lang = DEFAULT_BCP47_BY_LOCALE[req.locale];
    }
    utterance.rate = clampVoiceRate(req.rate);

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        req.signal.removeEventListener('abort', onAbort);
        utterance.onend = null;
        utterance.onerror = null;
        activeSpeechCancel = null;
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        synth.cancel();
        reject(createAbortError());
      };

      activeSpeechCancel = () => {
        synth.cancel();
      };

      req.signal.addEventListener('abort', onAbort, { once: true });

      utterance.onend = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      utterance.onerror = (event) => {
        if (settled) return;
        const errorCode = (event as { error?: unknown }).error;
        settled = true;
        cleanup();
        if (
          req.signal.aborted ||
          errorCode === 'interrupted' ||
          errorCode === 'canceled'
        ) {
          reject(createAbortError());
          return;
        }
        reject(
          new Error(
            typeof errorCode === 'string' && errorCode.trim()
              ? `Speech synthesis error: ${errorCode}`
              : 'Speech synthesis failed.',
          ),
        );
      };

      synth.speak(utterance);
    });
  }

  async function speakWithDesktopIpc(
    status: VoiceRuntimeStatus,
    req: {
      text: string;
      locale: VoiceLocale;
      rate: number;
      voiceId?: string;
      signal: AbortSignal;
    },
  ): Promise<void> {
    if (!api?.synthesizeSpeech) {
      throw new Error('Desktop speech synthesis API is unavailable.');
    }

    if (req.signal.aborted) {
      throw createAbortError();
    }

    const res = await api.synthesizeSpeech({
      text: req.text,
      locale: req.locale,
      ...(req.voiceId ? { voiceId: req.voiceId } : {}),
      rate: clampVoiceRate(req.rate),
      provider: status.config.provider,
    });

    if (req.signal.aborted) {
      throw createAbortError();
    }

    const rawBytes = base64ToBytes(res.audioBase64);
    const bufferCopy = new Uint8Array(rawBytes.byteLength);
    bufferCopy.set(rawBytes);
    const blob = new Blob([bufferCopy], { type: res.mimeType });
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
    audio.playbackRate = clampVoiceRate(req.rate);
    activeAudio = audio;

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;

        const cleanup = () => {
          req.signal.removeEventListener('abort', onAbort);
          audio.removeEventListener('ended', onEnded);
          audio.removeEventListener('error', onError);
        };

        const onAbort = () => {
          if (settled) return;
          settled = true;
          cleanup();
          audio.pause();
          audio.currentTime = 0;
          reject(createAbortError());
        };

        const onEnded = () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve();
        };

        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          if (req.signal.aborted) {
            reject(createAbortError());
            return;
          }
          reject(new Error('Failed to play synthesized audio.'));
        };

        req.signal.addEventListener('abort', onAbort, { once: true });
        audio.addEventListener('ended', onEnded);
        audio.addEventListener('error', onError);

        const playResult = audio.play();
        if (playResult && typeof playResult.catch === 'function') {
          playResult.catch((err) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (req.signal.aborted) {
              reject(createAbortError());
              return;
            }
            reject(err instanceof Error ? err : new Error(String(err)));
          });
        }
      });
    } finally {
      if (activeAudio === audio) {
        activeAudio = null;
      }
      audio.pause();
      audio.src = '';
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function listenWithWebSpeech(req: {
    locale: VoiceLocale;
    signal: AbortSignal;
    onListeningStart?: () => void;
  }): Promise<string> {
    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      throw new Error(
        'Browser speech recognition is not supported in this environment. Switch to Local Neural or Cloud BYOK in Voice Settings.',
      );
    }

    if (req.signal.aborted) {
      throw createAbortError();
    }

    const recognition = new RecognitionCtor();
    recognition.lang = DEFAULT_BCP47_BY_LOCALE[req.locale];
    recognition.continuous = true;
    recognition.interimResults = true;

    let finalTranscript = '';
    let interimTranscript = '';

    return new Promise<string>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        req.signal.removeEventListener('abort', onAbort);
        recognition.onstart = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        activeStopListening = null;
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          if (typeof recognition.abort === 'function') {
            recognition.abort();
          } else {
            recognition.stop();
          }
        } catch {
          // Ignore recognition teardown errors.
        }
        reject(createAbortError());
      };

      activeStopListening = () => {
        try {
          recognition.stop();
        } catch {
          // Ignore stop errors if recognition already stopped.
        }
      };

      req.signal.addEventListener('abort', onAbort, { once: true });

      recognition.onstart = () => {
        req.onListeningStart?.();
      };

      recognition.onresult = (event) => {
        const finals: string[] = [];
        const interims: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (!result) continue;
          const text = result[0]?.transcript?.trim() ?? '';
          if (!text) continue;
          if (result.isFinal) {
            finals.push(text);
          } else {
            interims.push(text);
          }
        }
        finalTranscript = finals.join(' ').trim();
        interimTranscript = interims.join(' ').trim();
      };

      recognition.onerror = (event) => {
        if (settled) return;
        const code = event.error;
        if (req.signal.aborted || code === 'aborted') {
          settled = true;
          cleanup();
          reject(createAbortError());
          return;
        }
        if (code === 'no-speech') {
          settled = true;
          cleanup();
          resolve(finalTranscript || interimTranscript);
          return;
        }
        settled = true;
        cleanup();
        reject(
          new Error(
            code ? `Speech recognition error: ${code}` : 'Speech recognition failed.',
          ),
        );
      };

      recognition.onend = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (req.signal.aborted) {
          reject(createAbortError());
          return;
        }
        resolve((finalTranscript || interimTranscript).trim());
      };

      recognition.start();
    });
  }

  async function listenWithDesktopMic(
    status: VoiceRuntimeStatus,
    req: {
      locale: VoiceLocale;
      signal: AbortSignal;
      onListeningStart?: () => void;
      onTranscribingStart?: () => void;
    },
  ): Promise<string> {
    if (!api?.transcribeSpeech) {
      throw new Error('Desktop speech transcription API is unavailable.');
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new Error('Microphone capture (getUserMedia) is unavailable in this environment.');
    }

    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) {
      throw new Error('Web Audio API (AudioContext) is unavailable in this environment.');
    }

    if (req.signal.aborted) {
      throw createAbortError();
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
      },
    });

    const stopTracks = () => {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors.
        }
      }
    };

    if (req.signal.aborted) {
      stopTracks();
      throw createAbortError();
    }

    const audioCtx = new AudioCtx();
    const sourceSampleRate = audioCtx.sampleRate || 48_000;
    const chunks: Float32Array[] = [];
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let processorNode: ScriptProcessorNode | null = null;
    let silenceGain: GainNode | null = null;

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;

        const cleanupCapture = () => {
          req.signal.removeEventListener('abort', onAbort);
          activeStopListening = null;
          if (processorNode) {
            processorNode.onaudioprocess = null;
          }
          try {
            sourceNode?.disconnect();
            processorNode?.disconnect();
            silenceGain?.disconnect();
          } catch {
            // Ignore disconnect errors.
          }
          stopTracks();
        };

        const onAbort = () => {
          if (settled) return;
          settled = true;
          cleanupCapture();
          reject(createAbortError());
        };

        activeStopListening = () => {
          if (settled) return;
          settled = true;
          cleanupCapture();
          resolve();
        };

        req.signal.addEventListener('abort', onAbort, { once: true });

        sourceNode = audioCtx.createMediaStreamSource(stream);
        processorNode = audioCtx.createScriptProcessor(4096, 1, 1);
        silenceGain = audioCtx.createGain();
        silenceGain.gain.value = 0;

        processorNode.onaudioprocess = (event) => {
          const input = event.inputBuffer.getChannelData(0);
          if (input && input.length > 0) {
            chunks.push(new Float32Array(input));
          }
        };

        sourceNode.connect(processorNode);
        processorNode.connect(silenceGain);
        silenceGain.connect(audioCtx.destination);
        req.onListeningStart?.();
      });
    } finally {
      activeStopListening = null;
      stopTracks();
      if (typeof audioCtx.close === 'function') {
        void audioCtx.close().catch(() => undefined);
      }
    }

    if (req.signal.aborted) {
      throw createAbortError();
    }

    const mono16k = resampleTo16kMono(chunks, sourceSampleRate);
    if (mono16k.length === 0) {
      return '';
    }

    const wavBytes = encodeWavPcm16(mono16k, 16_000);
    const audioBase64 = bytesToBase64(wavBytes);
    req.onTranscribingStart?.();

    const result = await api.transcribeSpeech({
      audioBase64,
      mimeType: 'audio/wav',
      locale: req.locale,
      provider: status.config.provider,
    });

    if (req.signal.aborted) {
      throw createAbortError();
    }

    return result.text;
  }

  const tts: VoiceTtsProvider = {
    async speak(req) {
      const status = getStatus();
      if (useWebSpeech(status)) {
        await speakWithWebSpeech(req);
        return;
      }
      await speakWithDesktopIpc(status!, req);
    },
    stop() {
      activeSpeechCancel?.();
      if (activeAudio) {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      }
    },
  };

  const stt: VoiceSttProvider = {
    async listenAndTranscribe(req) {
      const status = getStatus();
      if (useWebSpeech(status)) {
        return listenWithWebSpeech(req);
      }
      return listenWithDesktopMic(status!, req);
    },
    stopListening() {
      activeStopListening?.();
    },
  };

  return {
    tts,
    stt,
    listBrowserVoices,
  };
}

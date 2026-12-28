import { z } from 'zod';

export const VOICE_LOCALES = ['en', 'fr', 'es'] as const;
export const VoiceLocaleSchema = z.enum(VOICE_LOCALES);
export type VoiceLocale = z.infer<typeof VoiceLocaleSchema>;

export const VOICE_PROVIDER_IDS = ['local-neural', 'cloud-byok', 'web-speech'] as const;
export const VoiceProviderIdSchema = z.enum(VOICE_PROVIDER_IDS);
export type VoiceProviderId = z.infer<typeof VoiceProviderIdSchema>;

export const VOICE_CLOUD_VENDORS = ['openai', 'elevenlabs'] as const;
export const VoiceCloudVendorSchema = z.enum(VOICE_CLOUD_VENDORS);
export type VoiceCloudVendor = z.infer<typeof VoiceCloudVendorSchema>;

export const VOICE_PLAYBACK_STATES = [
  'idle',
  'speaking',
  'listening',
  'transcribing',
  'waiting_agent',
  'paused',
  'error',
] as const;
export const VoicePlaybackStateSchema = z.enum(VOICE_PLAYBACK_STATES);
export type VoicePlaybackState = z.infer<typeof VoicePlaybackStateSchema>;

export const VOICE_RATE_MIN = 0.8;
export const VOICE_RATE_MAX = 2.0;
export const DEFAULT_AUTO_PLAY_BEAT_MS = 600;

export function clampVoiceRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.min(VOICE_RATE_MAX, Math.max(VOICE_RATE_MIN, rate));
}

export const VoiceByLocaleSchema = z.object({
  en: z.string(),
  fr: z.string(),
  es: z.string(),
});

export const VoiceConfigSchema = z.object({
  enabled: z.boolean().default(false),
  provider: VoiceProviderIdSchema.default('local-neural'),
  cloudVendor: VoiceCloudVendorSchema.default('openai'),
  openAiApiKey: z.string().trim().min(1).optional(),
  elevenLabsApiKey: z.string().trim().min(1).optional(),
  localEndpointUrl: z.string().trim().default(''),
  localTtsModel: z.string().trim().default(''),
  localSttModel: z.string().trim().default(''),
  voiceByLocale: VoiceByLocaleSchema.default({ en: '', fr: '', es: '' }),
  rate: z.number().finite().transform(clampVoiceRate).default(1),
  muted: z.boolean().default(false),
  autoPlay: z.boolean().default(false),
  readRepliesAloud: z.boolean().default(true),
  autoPlayBeatMs: z.number().int().min(0).max(10_000).default(DEFAULT_AUTO_PLAY_BEAT_MS),
});
export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;

export const DEFAULT_VOICE_CONFIG: VoiceConfig = VoiceConfigSchema.parse({});

export const VoicePublicConfigSchema = z.object({
  enabled: z.boolean(),
  provider: VoiceProviderIdSchema,
  cloudVendor: VoiceCloudVendorSchema,
  hasOpenAiKey: z.boolean(),
  hasElevenLabsKey: z.boolean(),
  localEndpointUrl: z.string(),
  localTtsModel: z.string(),
  localSttModel: z.string(),
  voiceByLocale: VoiceByLocaleSchema,
  rate: z.number().min(VOICE_RATE_MIN).max(VOICE_RATE_MAX),
  muted: z.boolean(),
  autoPlay: z.boolean(),
  readRepliesAloud: z.boolean(),
  autoPlayBeatMs: z.number().int().min(0).max(10_000),
});
export type VoicePublicConfig = z.infer<typeof VoicePublicConfigSchema>;

export const VoiceUpdateConfigInputSchema = z.object({
  enabled: z.boolean().optional(),
  provider: VoiceProviderIdSchema.optional(),
  cloudVendor: VoiceCloudVendorSchema.optional(),
  openAiApiKey: z.string().nullable().optional(),
  elevenLabsApiKey: z.string().nullable().optional(),
  localEndpointUrl: z.string().trim().optional(),
  localTtsModel: z.string().trim().optional(),
  localSttModel: z.string().trim().optional(),
  voiceByLocale: z
    .object({
      en: z.string().optional(),
      fr: z.string().optional(),
      es: z.string().optional(),
    })
    .optional(),
  rate: z.number().finite().transform(clampVoiceRate).optional(),
  muted: z.boolean().optional(),
  autoPlay: z.boolean().optional(),
  readRepliesAloud: z.boolean().optional(),
  autoPlayBeatMs: z.number().int().min(0).max(10_000).optional(),
});
export type VoiceUpdateConfigInput = z.infer<typeof VoiceUpdateConfigInputSchema>;

export const VoiceOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  locale: VoiceLocaleSchema,
  provider: VoiceProviderIdSchema,
  installed: z.boolean().optional(),
});
export type VoiceOption = z.infer<typeof VoiceOptionSchema>;

export const VoiceProviderHealthSchema = z.object({
  available: z.boolean(),
  reason: z.string().optional(),
  installedLocales: z.array(VoiceLocaleSchema).optional(),
  hasPiperBinary: z.boolean().optional(),
  hasWhisperBinary: z.boolean().optional(),
  hasLocalEndpoint: z.boolean().optional(),
  hasCachedLocalFiles: z.boolean().optional(),
});
export type VoiceProviderHealth = z.infer<typeof VoiceProviderHealthSchema>;

export const VoiceRuntimeStatusSchema = z.object({
  config: VoicePublicConfigSchema,
  providers: z.object({
    'local-neural': VoiceProviderHealthSchema,
    'cloud-byok': VoiceProviderHealthSchema,
    'web-speech': VoiceProviderHealthSchema,
  }),
  voices: z.array(VoiceOptionSchema),
  isDesktop: z.boolean(),
});
export type VoiceRuntimeStatus = z.infer<typeof VoiceRuntimeStatusSchema>;

export const VoiceSynthesisRequestSchema = z.object({
  text: z.string().trim().min(1),
  locale: VoiceLocaleSchema,
  voiceId: z.string().min(1).optional(),
  rate: z.number().finite().transform(clampVoiceRate).optional(),
  provider: VoiceProviderIdSchema.optional(),
});
export type VoiceSynthesisRequest = z.infer<typeof VoiceSynthesisRequestSchema>;

export const VoiceSynthesisResultSchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().min(1),
  provider: VoiceProviderIdSchema,
});
export type VoiceSynthesisResult = z.infer<typeof VoiceSynthesisResultSchema>;

export const VoiceTranscriptionRequestSchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().min(1),
  locale: VoiceLocaleSchema,
  provider: VoiceProviderIdSchema.optional(),
});
export type VoiceTranscriptionRequest = z.infer<typeof VoiceTranscriptionRequestSchema>;

export const VoiceTranscriptionResultSchema = z.object({
  text: z.string(),
  provider: VoiceProviderIdSchema,
});
export type VoiceTranscriptionResult = z.infer<typeof VoiceTranscriptionResultSchema>;

/**
 * Converts persisted voice configuration (with optional API keys) into a secret-free public view.
 */
export function toVoicePublicConfig(config: VoiceConfig): VoicePublicConfig {
  return {
    enabled: config.enabled,
    provider: config.provider,
    cloudVendor: config.cloudVendor,
    hasOpenAiKey: Boolean(config.openAiApiKey?.trim()),
    hasElevenLabsKey: Boolean(config.elevenLabsApiKey?.trim()),
    localEndpointUrl: config.localEndpointUrl,
    localTtsModel: config.localTtsModel,
    localSttModel: config.localSttModel,
    voiceByLocale: { ...config.voiceByLocale },
    rate: clampVoiceRate(config.rate),
    muted: config.muted,
    autoPlay: config.autoPlay,
    readRepliesAloud: config.readRepliesAloud,
    autoPlayBeatMs: config.autoPlayBeatMs,
  };
}

function resolveUpdatedSecret(
  current: string | undefined,
  incoming: string | null | undefined,
): string | undefined {
  if (incoming === undefined) return current;
  if (incoming === null) return undefined;
  const trimmed = incoming.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Applies a partial configuration update, clearing stored keys when `null` or `""` is supplied.
 */
export function applyVoiceConfigUpdate(
  current: VoiceConfig,
  rawInput: VoiceUpdateConfigInput,
): VoiceConfig {
  const input = VoiceUpdateConfigInputSchema.parse(rawInput);
  const nextOpenAi = resolveUpdatedSecret(current.openAiApiKey, input.openAiApiKey);
  const nextElevenLabs = resolveUpdatedSecret(current.elevenLabsApiKey, input.elevenLabsApiKey);

  return VoiceConfigSchema.parse({
    enabled: input.enabled ?? current.enabled,
    provider: input.provider ?? current.provider,
    cloudVendor: input.cloudVendor ?? current.cloudVendor,
    ...(nextOpenAi !== undefined ? { openAiApiKey: nextOpenAi } : {}),
    ...(nextElevenLabs !== undefined ? { elevenLabsApiKey: nextElevenLabs } : {}),
    localEndpointUrl: input.localEndpointUrl ?? current.localEndpointUrl,
    localTtsModel: input.localTtsModel ?? current.localTtsModel,
    localSttModel: input.localSttModel ?? current.localSttModel,
    voiceByLocale: {
      en: input.voiceByLocale?.en ?? current.voiceByLocale.en,
      fr: input.voiceByLocale?.fr ?? current.voiceByLocale.fr,
      es: input.voiceByLocale?.es ?? current.voiceByLocale.es,
    },
    rate: input.rate ?? current.rate,
    muted: input.muted ?? current.muted,
    autoPlay: input.autoPlay ?? current.autoPlay,
    readRepliesAloud: input.readRepliesAloud ?? current.readRepliesAloud,
    autoPlayBeatMs: input.autoPlayBeatMs ?? current.autoPlayBeatMs,
  });
}

/**
 * Strips Markdown formatting into clean spoken prose suitable for TTS narration.
 */
export function stripMarkdownForSpeech(markdown: string): string {
  if (!markdown) return '';

  let text = markdown.replace(/\r\n/g, '\n');

  // Remove fenced code blocks (```...``` or ~~~...~~~) with a clean pause space.
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/~~~[\s\S]*?~~~/g, ' ');
  text = text.replace(/```[\s\S]*$/g, ' ');
  text = text.replace(/~~~[\s\S]*$/g, ' ');

  // Unwrap Markdown images and links to their visible label.
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1');

  // Remove inline code backticks while keeping their text.
  text = text.replace(/`+([^`]+)`+/g, '$1');

  const lines = text.split('\n').map((rawLine) => {
    let line = rawLine;
    if (/^\s*\|?[\s:-]+\|[\s|:-]*$/.test(line)) {
      return '';
    }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      return '';
    }
    line = line.replace(/^\s{0,3}#{1,6}\s+/, '');
    line = line.replace(/^\s*(?:>\s*)+/, '');
    line = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '');
    line = line.replace(/\|/g, ' ');
    return line;
  });

  text = lines.join(' ');

  // Strip emphasis and strikethrough markers without touching snake_case identifiers.
  text = text.replace(/~~([^~]+)~~/g, '$1');
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '$1');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/(^|[^\w])___([^_]+?)___(?=[^\w]|$)/g, '$1$2');
  text = text.replace(/(^|[^\w])__([^_]+?)__(?=[^\w]|$)/g, '$1$2');
  text = text.replace(/(^|[^\w])_([^_]+?)_(?=[^\w]|$)/g, '$1$2');

  return text.replace(/\s+/g, ' ').trim();
}

export function resolveStepNarration(step: { narration?: string; headline: string }): string {
  const explicit = step.narration?.trim();
  if (explicit) return explicit;
  return stripMarkdownForSpeech(step.headline);
}

export function resolveCodeStopNarration(stop: { narration?: string; summary: string }): string {
  const explicit = stop.narration?.trim();
  if (explicit) return explicit;
  return stripMarkdownForSpeech(stop.summary);
}

export function resolveChatReplyNarration(message: { narration?: string; text: string }): string {
  const explicit = message.narration?.trim();
  if (explicit) return explicit;
  return stripMarkdownForSpeech(message.text);
}

/**
 * Encodes mono float audio samples (`[-1, 1]`) as a 44-byte RIFF/WAVE PCM16 buffer.
 */
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error(`Invalid WAV sample rate: ${sampleRate}`);
  }
  const normalizedSampleRate = Math.round(sampleRate);
  const dataByteLength = samples.length * 2;
  const totalByteLength = 44 + dataByteLength;
  const buffer = new ArrayBuffer(totalByteLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // RIFF chunk descriptor
  bytes[0] = 0x52; // R
  bytes[1] = 0x49; // I
  bytes[2] = 0x46; // F
  bytes[3] = 0x46; // F
  view.setUint32(4, 36 + dataByteLength, true);
  bytes[8] = 0x57; // W
  bytes[9] = 0x41; // A
  bytes[10] = 0x56; // V
  bytes[11] = 0x45; // E

  // fmt sub-chunk
  bytes[12] = 0x66; // f
  bytes[13] = 0x6d; // m
  bytes[14] = 0x74; // t
  bytes[15] = 0x20; // ' '
  view.setUint32(16, 16, true); // PCM sub-chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (mono)
  view.setUint32(24, normalizedSampleRate, true);
  view.setUint32(28, normalizedSampleRate * 2, true); // ByteRate = sampleRate * 1 * 16/8
  view.setUint16(32, 2, true); // BlockAlign = 1 * 16/8
  view.setUint16(34, 16, true); // BitsPerSample = 16

  // data sub-chunk
  bytes[36] = 0x64; // d
  bytes[37] = 0x61; // a
  bytes[38] = 0x74; // t
  bytes[39] = 0x61; // a
  view.setUint32(40, dataByteLength, true);

  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i] ?? 0;
    const clamped = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    const intSample = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(44 + i * 2, Math.max(-32_768, Math.min(32_767, intSample)), true);
  }

  return bytes;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i++) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

/**
 * Pure JS base64 encoder safe in both Node and browser environments.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;

    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triple >> 18) & 0x3f]!;
    out += BASE64_ALPHABET[(triple >> 12) & 0x3f]!;
    out += hasB1 ? BASE64_ALPHABET[(triple >> 6) & 0x3f]! : '=';
    out += hasB2 ? BASE64_ALPHABET[triple & 0x3f]! : '=';
  }
  return out;
}

/**
 * Pure JS base64 decoder safe in both Node and browser environments.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (clean.length === 0) return new Uint8Array(0);
  if (clean.length % 4 !== 0) {
    throw new Error('Invalid base64 string length');
  }

  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const outLength = (clean.length / 4) * 3 - padding;
  const bytes = new Uint8Array(outLength);

  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);

    const v0 = c0 < 256 ? BASE64_LOOKUP[c0]! : -1;
    const v1 = c1 < 256 ? BASE64_LOOKUP[c1]! : -1;
    const v2 = c2 === 61 ? 0 : c2 < 256 ? BASE64_LOOKUP[c2]! : -1;
    const v3 = c3 === 61 ? 0 : c3 < 256 ? BASE64_LOOKUP[c3]! : -1;

    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new Error('Invalid base64 character');
    }
    if ((c2 === 61 && c3 !== 61) || ((c2 === 61 || c3 === 61) && i + 4 < clean.length)) {
      throw new Error('Invalid base64 padding');
    }

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outIdx < outLength) bytes[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLength) bytes[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLength) bytes[outIdx++] = triple & 0xff;
  }

  return bytes;
}

export interface VoiceTtsProvider {
  speak(request: {
    text: string;
    locale: VoiceLocale;
    rate: number;
    voiceId?: string;
    signal: AbortSignal;
  }): Promise<void>;
  stop?(): void;
}

export interface VoiceSttProvider {
  listenAndTranscribe(request: {
    locale: VoiceLocale;
    signal: AbortSignal;
    onListeningStart?: () => void;
    onTranscribingStart?: () => void;
  }): Promise<string>;
  stopListening?(): void;
}

export interface VoiceClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

const defaultVoiceClock: VoiceClock = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
};

export interface VoiceControllerSnapshot {
  state: VoicePlaybackState;
  autoPlayActive: boolean;
  muted: boolean;
  rate: number;
  readRepliesAloud: boolean;
  currentText: string | null;
  error: string | null;
}

export interface VoiceControllerOptions {
  tts?: VoiceTtsProvider;
  stt?: VoiceSttProvider;
  clock?: VoiceClock;
  initialMuted?: boolean;
  initialRate?: number;
  initialReadRepliesAloud?: boolean;
  autoPlayBeatMs?: number;
  awaitAgentOnTranscript?: boolean;
  onAdvance?: () => void | Promise<void>;
  onTranscript?: (text: string) => void | Promise<void>;
}

export interface VoiceController {
  subscribe(listener: (snapshot: VoiceControllerSnapshot) => void): () => void;
  getSnapshot(): VoiceControllerSnapshot;
  speak(text: string, locale: VoiceLocale, options?: { voiceId?: string }): Promise<boolean>;
  narrateAndMaybeAdvance(
    text: string,
    locale: VoiceLocale,
    options?: { voiceId?: string; hasNext: boolean },
  ): Promise<void>;
  startAutoPlay(): void;
  pauseAutoPlay(): void;
  toggleAutoPlay(): boolean;
  interrupt(): void;
  startPushToTalk(locale: VoiceLocale): Promise<string | null>;
  stopPushToTalk(): void;
  clearError(): void;
  setMuted(muted: boolean): void;
  setRate(rate: number): void;
  setReadRepliesAloud(enabled: boolean): void;
  setAutoPlayBeatMs(ms: number): void;
  dispose(): void;
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return 'name' in err && (err as { name?: unknown }).name === 'AbortError';
}

function formatVoiceError(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  const text = String(err ?? '').trim();
  return text.length > 0 ? text : 'Voice playback error';
}

/**
 * Pure voice playback, auto-play chaining, push-to-talk, and barge-in state machine.
 */
export function createVoiceController(options: VoiceControllerOptions = {}): VoiceController {
  const clock = options.clock ?? defaultVoiceClock;
  let beatDelayMs = Math.max(0, Math.round(options.autoPlayBeatMs ?? DEFAULT_AUTO_PLAY_BEAT_MS));

  let snapshot: VoiceControllerSnapshot = {
    state: 'idle',
    autoPlayActive: false,
    muted: options.initialMuted ?? false,
    rate: clampVoiceRate(options.initialRate ?? 1),
    readRepliesAloud: options.initialReadRepliesAloud ?? true,
    currentText: null,
    error: null,
  };

  const listeners = new Set<(next: VoiceControllerSnapshot) => void>();
  let disposed = false;
  let activeOpId = 0;
  let activeKind: 'tts' | 'stt' | null = null;
  let activeAbort: AbortController | null = null;
  let pendingBeatTimer: unknown = null;
  let resolvePendingBeat: ((completed: boolean) => void) | null = null;

  function emit(): void {
    const copy: VoiceControllerSnapshot = { ...snapshot };
    for (const listener of listeners) {
      listener(copy);
    }
  }

  function updateSnapshot(patch: Partial<VoiceControllerSnapshot>): void {
    snapshot = { ...snapshot, ...patch };
    emit();
  }

  function clearPendingBeat(): void {
    if (pendingBeatTimer !== null) {
      clock.clearTimeout(pendingBeatTimer);
      pendingBeatTimer = null;
    }
    if (resolvePendingBeat) {
      const resolve = resolvePendingBeat;
      resolvePendingBeat = null;
      resolve(false);
    }
  }

  function cancelActiveOperation(): void {
    activeOpId += 1;
    clearPendingBeat();

    const kind = activeKind;
    const ac = activeAbort;
    activeKind = null;
    activeAbort = null;

    if (ac && !ac.signal.aborted) {
      ac.abort();
    }
    if (kind === 'tts') {
      options.tts?.stop?.();
    } else if (kind === 'stt') {
      options.stt?.stopListening?.();
    }
  }

  function waitAutoPlayBeat(): Promise<boolean> {
    clearPendingBeat();
    return new Promise<boolean>((resolve) => {
      resolvePendingBeat = resolve;
      pendingBeatTimer = clock.setTimeout(() => {
        pendingBeatTimer = null;
        if (resolvePendingBeat === resolve) {
          resolvePendingBeat = null;
          resolve(true);
        }
      }, beatDelayMs);
    });
  }

  async function finishAutoPlayStep(hasNext: boolean): Promise<void> {
    if (disposed) return;

    if (snapshot.muted) {
      if (snapshot.autoPlayActive) {
        updateSnapshot({ autoPlayActive: false });
      }
      return;
    }

    if (!snapshot.autoPlayActive) {
      return;
    }

    if (!hasNext) {
      updateSnapshot({ autoPlayActive: false });
      return;
    }

    const beatCompleted = await waitAutoPlayBeat();
    if (disposed || !beatCompleted || !snapshot.autoPlayActive) {
      return;
    }

    if (snapshot.muted) {
      updateSnapshot({ autoPlayActive: false });
      return;
    }

    try {
      await options.onAdvance?.();
    } catch (err) {
      if (!disposed) {
        updateSnapshot({
          state: 'error',
          autoPlayActive: false,
          currentText: null,
          error: formatVoiceError(err),
        });
      }
    }
  }

  const controller: VoiceController = {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getSnapshot() {
      return { ...snapshot };
    },

    async speak(text, locale, speakOptions) {
      if (disposed) return false;
      cancelActiveOperation();

      const trimmed = text.trim();
      if (snapshot.muted || trimmed.length === 0 || !options.tts) {
        if (snapshot.state !== 'idle' || snapshot.currentText !== null) {
          updateSnapshot({ state: 'idle', currentText: null });
        }
        return false;
      }

      const opId = ++activeOpId;
      const ac = new AbortController();
      activeKind = 'tts';
      activeAbort = ac;

      updateSnapshot({
        state: 'speaking',
        currentText: trimmed,
        error: null,
      });

      try {
        await options.tts.speak({
          text: trimmed,
          locale,
          rate: snapshot.rate,
          ...(speakOptions?.voiceId !== undefined ? { voiceId: speakOptions.voiceId } : {}),
          signal: ac.signal,
        });

        if (disposed || opId !== activeOpId || ac.signal.aborted) {
          return false;
        }

        activeKind = null;
        activeAbort = null;
        updateSnapshot({ state: 'idle', currentText: null });
        return true;
      } catch (err) {
        if (disposed || opId !== activeOpId) {
          return false;
        }
        activeKind = null;
        activeAbort = null;

        if (ac.signal.aborted || isAbortError(err)) {
          updateSnapshot({ state: 'idle', currentText: null });
          return false;
        }

        updateSnapshot({
          state: 'error',
          autoPlayActive: false,
          currentText: null,
          error: formatVoiceError(err),
        });
        return false;
      }
    },

    async narrateAndMaybeAdvance(text, locale, navOptions) {
      if (disposed) return;
      if (snapshot.muted) {
        if (snapshot.autoPlayActive) {
          updateSnapshot({ autoPlayActive: false });
        }
        return;
      }

      if (!options.tts) {
        cancelActiveOperation();
        if (
          snapshot.autoPlayActive ||
          snapshot.state !== 'idle' ||
          snapshot.currentText !== null
        ) {
          updateSnapshot({
            autoPlayActive: false,
            state: 'idle',
            currentText: null,
          });
        }
        return;
      }

      const hasNext = navOptions?.hasNext ?? false;
      if (text.trim().length === 0) {
        cancelActiveOperation();
        if (snapshot.state !== 'idle' || snapshot.currentText !== null) {
          updateSnapshot({ state: 'idle', currentText: null });
        }
        await finishAutoPlayStep(hasNext);
        return;
      }

      const completed = await controller.speak(
        text,
        locale,
        navOptions?.voiceId !== undefined ? { voiceId: navOptions.voiceId } : undefined,
      );

      if (!completed) {
        if (disposed) return;
        if (snapshot.muted && snapshot.autoPlayActive) {
          updateSnapshot({ autoPlayActive: false });
        }
        return;
      }

      await finishAutoPlayStep(hasNext);
    },

    startAutoPlay() {
      if (disposed) return;
      if (snapshot.muted) {
        if (snapshot.autoPlayActive) {
          updateSnapshot({ autoPlayActive: false });
        }
        return;
      }
      if (!snapshot.autoPlayActive || snapshot.state === 'error') {
        updateSnapshot({
          autoPlayActive: true,
          ...(snapshot.state === 'error' ? { state: 'idle', error: null } : {}),
        });
      }
    },

    pauseAutoPlay() {
      if (disposed) return;
      clearPendingBeat();
      if (snapshot.autoPlayActive) {
        updateSnapshot({ autoPlayActive: false });
      }
    },

    toggleAutoPlay() {
      if (snapshot.autoPlayActive) {
        controller.pauseAutoPlay();
      } else {
        controller.startAutoPlay();
      }
      return snapshot.autoPlayActive;
    },

    interrupt() {
      if (disposed) return;
      cancelActiveOperation();
      if (
        snapshot.autoPlayActive ||
        snapshot.state !== 'idle' ||
        snapshot.currentText !== null
      ) {
        updateSnapshot({
          autoPlayActive: false,
          state: 'idle',
          currentText: null,
        });
      }
    },

    async startPushToTalk(locale) {
      if (disposed) return null;
      controller.interrupt();

      if (!options.stt) {
        updateSnapshot({
          state: 'error',
          currentText: null,
          error: 'Speech-to-text provider is not available.',
        });
        return null;
      }

      const opId = ++activeOpId;
      const ac = new AbortController();
      activeKind = 'stt';
      activeAbort = ac;

      updateSnapshot({
        state: 'listening',
        currentText: null,
        error: null,
      });

      try {
        const rawTranscript = await options.stt.listenAndTranscribe({
          locale,
          signal: ac.signal,
          onListeningStart: () => {
            if (!disposed && opId === activeOpId && !ac.signal.aborted && snapshot.state !== 'listening') {
              updateSnapshot({ state: 'listening' });
            }
          },
          onTranscribingStart: () => {
            if (!disposed && opId === activeOpId && !ac.signal.aborted && snapshot.state !== 'transcribing') {
              updateSnapshot({ state: 'transcribing' });
            }
          },
        });

        if (disposed || opId !== activeOpId || ac.signal.aborted) {
          return null;
        }

        activeKind = null;
        activeAbort = null;

        const transcript = rawTranscript.trim();
        if (transcript.length === 0) {
          updateSnapshot({ state: 'idle', currentText: null });
          return null;
        }

        if (options.awaitAgentOnTranscript && options.onTranscript) {
          updateSnapshot({ state: 'waiting_agent', currentText: null });
          try {
            await options.onTranscript(transcript);
          } catch (err) {
            if (!disposed && opId === activeOpId) {
              updateSnapshot({
                state: 'error',
                currentText: null,
                error: formatVoiceError(err),
              });
            }
            return transcript;
          }
          if (!disposed && opId === activeOpId) {
            updateSnapshot({ state: 'idle', currentText: null });
          }
          return transcript;
        }

        updateSnapshot({ state: 'idle', currentText: null });
        if (options.onTranscript) {
          void Promise.resolve()
            .then(() => options.onTranscript?.(transcript))
            .catch((err) => {
              if (!disposed && opId === activeOpId) {
                updateSnapshot({ state: 'error', currentText: null, error: formatVoiceError(err) });
              }
            });
        }
        return transcript;
      } catch (err) {
        if (disposed || opId !== activeOpId) {
          return null;
        }
        activeKind = null;
        activeAbort = null;

        if (ac.signal.aborted || isAbortError(err)) {
          updateSnapshot({ state: 'idle', currentText: null });
          return null;
        }

        updateSnapshot({
          state: 'error',
          currentText: null,
          error: formatVoiceError(err),
        });
        return null;
      }
    },

    stopPushToTalk() {
      if (disposed) return;
      if (activeKind === 'stt' && snapshot.state === 'listening') {
        options.stt?.stopListening?.();
      }
    },

    clearError() {
      if (disposed) return;
      if (snapshot.state === 'error' || snapshot.error !== null) {
        updateSnapshot({
          ...(snapshot.state === 'error' ? { state: 'idle' } : {}),
          error: null,
        });
      }
    },

    setMuted(muted) {
      if (disposed) return;
      if (muted && activeKind !== 'stt' && (activeKind === 'tts' || snapshot.autoPlayActive)) {
        cancelActiveOperation();
        updateSnapshot({
          muted: true,
          autoPlayActive: false,
          state: 'idle',
          currentText: null,
        });
        return;
      }
      if (snapshot.muted !== muted || (muted && snapshot.autoPlayActive)) {
        updateSnapshot({
          muted,
          ...(muted && snapshot.autoPlayActive ? { autoPlayActive: false } : {}),
        });
      }
    },

    setRate(rate) {
      if (disposed) return;
      const clamped = clampVoiceRate(rate);
      if (snapshot.rate !== clamped) {
        updateSnapshot({ rate: clamped });
      }
    },

    setReadRepliesAloud(enabled) {
      if (disposed) return;
      if (snapshot.readRepliesAloud !== enabled) {
        updateSnapshot({ readRepliesAloud: enabled });
      }
    },

    setAutoPlayBeatMs(ms) {
      if (disposed || !Number.isFinite(ms)) return;
      beatDelayMs = Math.max(0, Math.round(ms));
    },

    dispose() {
      if (disposed) return;
      controller.interrupt();
      disposed = true;
      listeners.clear();
    },
  };

  return controller;
}

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  base64ToBytes,
  bytesToBase64,
  clampVoiceRate,
  toVoicePublicConfig,
  VOICE_LOCALES,
  VoiceLocaleSchema,
  VoiceSynthesisRequestSchema,
  VoiceTranscriptionRequestSchema,
  type VoiceConfig,
  type VoiceLocale,
  type VoiceOption,
  type VoiceRuntimeStatus,
  type VoiceSynthesisRequest,
  type VoiceSynthesisResult,
  type VoiceTranscriptionRequest,
  type VoiceTranscriptionResult,
  type VoiceUpdateConfigInput,
} from '../core/voice.js';
import { validateLoopbackEndpointUrl, type VoiceConfigStore } from './voice-config.js';

export interface CuratedPiperVoice {
  id: string;
  label: string;
  locale: VoiceLocale;
  onnxUrl: string;
  configUrl: string;
  onnxSha256: string;
  configSha256: string;
}

export const PIPER_VOICES_REVISION = '97f2183611472245675bc257b5849a85ad0e853e';

export const CURATED_PIPER_VOICES: Record<VoiceLocale, CuratedPiperVoice> = {
  en: {
    id: 'en_US-lessac-medium',
    label: 'Lessac (English US — Piper)',
    locale: 'en',
    onnxUrl: `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/en/en_US/lessac/medium/en_US-lessac-medium.onnx`,
    configUrl: `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json`,
    onnxSha256: '5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f',
    configSha256: 'efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0',
  },
  fr: {
    id: 'fr_FR-siwis-medium',
    label: 'Siwis (Français — Piper)',
    locale: 'fr',
    onnxUrl: `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx`,
    configUrl: `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx.json`,
    onnxSha256: 'b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef',
    configSha256: '3b3efdbcdcae930c40d8255527170ec5c87bf05e510b67f53d75fd028df40f43',
  },
  es: {
    id: 'es_ES-davefx-medium',
    label: 'Davefx (Español — Piper)',
    locale: 'es',
    onnxUrl: `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/es/es_ES/davefx/medium/es_ES-davefx-medium.onnx`,
    configUrl: `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/es/es_ES/davefx/medium/es_ES-davefx-medium.onnx.json`,
    onnxSha256: 'd2c9224e122321aac3c33343957fff4d0f465226cb74c66b0f520ca3f8c0dd07',
    configSha256: '7d82d069eccca0f87963bd23c33166fe1ef6d24a6b231543931bfe692397f256',
  },
};

export const PIPER_BINARY_SHA256 = {
  x86_64: 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992',
  aarch64: 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb',
} as const;

export const OPENAI_VOICES = ['alloy', 'nova', 'shimmer', 'echo', 'onyx', 'fable'] as const;

export const ELEVENLABS_VOICES = [
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel' },
  { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam' },
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Bella' },
  { id: 'ErXwobaYiN019PkySvjV', name: 'Antoni' },
] as const;

const WEB_SPEECH_LOCALE_LABELS: Record<VoiceLocale, string> = {
  en: 'System Speech (English)',
  fr: 'System Speech (Français)',
  es: 'System Speech (Español)',
};

const OPENAI_VOICE_SET = new Set<string>(OPENAI_VOICES);
const ELEVENLABS_VOICE_SET = new Set<string>(ELEVENLABS_VOICES.map((v) => v.id));

const PIPER_RELEASE_TAG = '2023.11.14-2';
const DEFAULT_SPAWN_TIMEOUT_MS = 30_000;

export type SpawnImpl = typeof spawn;
export type WhichImpl = (command: string) => string | null;

export interface VoiceServiceOptions {
  configStore: VoiceConfigStore;
  cacheDir?: string;
  fetchImpl?: typeof fetch;
  spawnImpl?: SpawnImpl;
  whichImpl?: WhichImpl;
  platform?: NodeJS.Platform;
  arch?: string;
  piperVoices?: Partial<Record<VoiceLocale, CuratedPiperVoice>>;
  piperBinarySha256?: Partial<Record<'x86_64' | 'aarch64', string>>;
  spawnTimeoutMs?: number;
}

export interface VoiceGetStatusOptions {
  skipBinaryProbe?: boolean;
}

export interface VoiceService {
  readonly cacheDir: string;
  getStatus(options?: VoiceGetStatusOptions): VoiceRuntimeStatus;
  updateConfig(patch: VoiceUpdateConfigInput): VoiceRuntimeStatus;
  installLocalVoice(locale: VoiceLocale): Promise<VoiceRuntimeStatus>;
  uninstallLocalVoices(): Promise<VoiceRuntimeStatus>;
  synthesizeSpeech(req: VoiceSynthesisRequest): Promise<VoiceSynthesisResult>;
  transcribeSpeech(req: VoiceTranscriptionRequest): Promise<VoiceTranscriptionResult>;
}

/**
 * Resolves the local cache directory for downloaded Piper models and binaries.
 */
export function resolveVoiceCacheDir(explicitDir?: string): string {
  const trimmed = explicitDir?.trim();
  if (trimmed) return trimmed;

  const envDir = process.env.GLASSBOX_VOICE_CACHE_DIR?.trim();
  if (envDir) return envDir;

  return path.join(os.homedir(), '.cache', 'glassbox', 'voice');
}

function defaultWhich(command: string): string | null {
  const envPath = process.env.PATH ?? '';
  const dirs = envPath.split(path.delimiter).filter(Boolean);
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean)
      : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${command}${ext}`);
      try {
        const stat = fs.statSync(candidate);
        if (!stat.isFile()) continue;
        if (process.platform !== 'win32') {
          fs.accessSync(candidate, fs.constants.X_OK);
        }
        return candidate;
      } catch {
        // Keep scanning PATH.
      }
    }
  }
  return null;
}

function capitalize(value: string): string {
  return value.length > 0 ? `${value[0]!.toUpperCase()}${value.slice(1)}` : value;
}

function isRegularFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function hasFilesInDirectory(dirPath: string): boolean {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile()) return true;
      if (entry.isDirectory() && hasFilesInDirectory(path.join(dirPath, entry.name))) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function isPathInsideDir(parentDir: string, targetPath: string): boolean {
  const resolvedParent = path.resolve(parentDir);
  const resolvedTarget = path.resolve(targetPath);
  const relative = path.relative(resolvedParent, resolvedTarget);
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function extensionFromMimeType(mimeType: string): string {
  const clean = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  switch (clean) {
    case 'audio/wav':
    case 'audio/x-wav':
    case 'audio/wave':
      return 'wav';
    case 'audio/webm':
      return 'webm';
    case 'audio/ogg':
    case 'application/ogg':
      return 'ogg';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/mp4':
    case 'audio/m4a':
    case 'audio/x-m4a':
      return 'm4a';
    case 'audio/flac':
      return 'flac';
    default:
      return 'wav';
  }
}

function normalizeAudioMimeType(headerValue: string | null, fallback: string): string {
  const base = headerValue?.split(';')[0]?.trim().toLowerCase();
  if (base && base.startsWith('audio/')) {
    return base;
  }
  return fallback;
}

async function readHttpErrorMessage(response: Response): Promise<string> {
  try {
    const raw = (await response.text()).slice(0, 600).trim();
    if (!raw) return response.statusText || `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(raw) as {
        error?: { message?: unknown } | unknown;
        detail?: { message?: unknown } | unknown;
        message?: unknown;
      };
      if (parsed.error && typeof parsed.error === 'object' && 'message' in parsed.error) {
        const msg = (parsed.error as { message?: unknown }).message;
        if (typeof msg === 'string' && msg.trim()) return msg.trim();
      }
      if (parsed.detail && typeof parsed.detail === 'object' && 'message' in parsed.detail) {
        const msg = (parsed.detail as { message?: unknown }).message;
        if (typeof msg === 'string' && msg.trim()) return msg.trim();
      }
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Plain text error body.
    }
    return raw;
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

export async function downloadToFile(
  fetchImpl: typeof fetch,
  url: string,
  destPath: string,
  options?: { sha256?: string },
): Promise<void> {
  const response = await fetchImpl(url);
  if (!response.ok) {
    const detail = await readHttpErrorMessage(response);
    throw new Error(`Failed to download ${url} (HTTP ${response.status}): ${detail}`);
  }

  const buffer = new Uint8Array(await response.arrayBuffer());
  const dirPath = path.dirname(destPath);
  fs.mkdirSync(dirPath, { recursive: true });

  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  try {
    fs.writeFileSync(tmpPath, buffer);
    if (options?.sha256 !== undefined) {
      const expectedSha256 = options.sha256.trim().toLowerCase();
      const actualSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      if (actualSha256 !== expectedSha256) {
        throw new Error(
          `Integrity check failed for ${url}: expected SHA-256 ${expectedSha256}, got ${actualSha256}`,
        );
      }
    }
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore cleanup failure.
    }
    throw err;
  }
}

function runSpawn(
  spawnImpl: SpawnImpl,
  command: string,
  args: string[],
  stdinText?: string,
  timeoutMs: number = DEFAULT_SPAWN_TIMEOUT_MS,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearSpawnTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      timer = null;
      try {
        child.kill?.('SIGKILL');
      } catch {
        // Ignore errors if the child already exited.
      }
      reject(new Error(`${path.basename(command)} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdoutChunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderrChunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearSpawnTimer();
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearSpawnTimer();
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const detail = stderr.trim() || stdout.trim() || `exit code ${String(code)}`;
        reject(new Error(`${path.basename(command)} failed (${detail})`));
      }
    });

    if (child.stdin) {
      child.stdin.on('error', () => {
        // Ignore EPIPE / premature child exit on stdin.
      });
      if (stdinText !== undefined) {
        child.stdin.write(stdinText);
      }
      child.stdin.end();
    }
  });
}

function resolveAllowlistedVoice(
  requestedId: string | undefined,
  configuredId: string,
  allowlist: ReadonlySet<string>,
  fallbackId: string,
): string {
  for (const raw of [requestedId, configuredId]) {
    const candidate = raw?.trim();
    if (candidate && allowlist.has(candidate)) {
      return candidate;
    }
  }
  return fallbackId;
}

function resolveOpenAiVoice(requestedId: string | undefined, configuredId: string): string {
  return resolveAllowlistedVoice(requestedId, configuredId, OPENAI_VOICE_SET, OPENAI_VOICES[0]);
}

function resolveElevenLabsVoice(requestedId: string | undefined, configuredId: string): string {
  return resolveAllowlistedVoice(
    requestedId,
    configuredId,
    ELEVENLABS_VOICE_SET,
    ELEVENLABS_VOICES[0].id,
  );
}

/**
 * Creates the multi-provider desktop voice service (local Piper/Whisper/OpenAI-compatible
 * endpoint + Cloud BYOK OpenAI/ElevenLabs) with clean DI boundaries for tests.
 */
export function createVoiceService(options: VoiceServiceOptions): VoiceService {
  const { configStore } = options;
  const cacheDir = resolveVoiceCacheDir(options.cacheDir);
  const fetchImpl = options.fetchImpl ?? fetch;
  const spawnImpl = options.spawnImpl ?? spawn;
  const whichImpl = options.whichImpl ?? defaultWhich;
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const piperVoices: Record<VoiceLocale, CuratedPiperVoice> = {
    ...CURATED_PIPER_VOICES,
    ...options.piperVoices,
  };
  const piperBinarySha256: Record<'x86_64' | 'aarch64', string> = {
    ...PIPER_BINARY_SHA256,
    ...options.piperBinarySha256,
  };
  const spawnTimeoutMs =
    options.spawnTimeoutMs !== undefined &&
    Number.isFinite(options.spawnTimeoutMs) &&
    options.spawnTimeoutMs > 0
      ? Math.round(options.spawnTimeoutMs)
      : DEFAULT_SPAWN_TIMEOUT_MS;

  const modelsDir = path.join(cacheDir, 'models');
  const binDir = path.join(cacheDir, 'bin');
  const cachedPiperPath = path.join(binDir, 'piper', platform === 'win32' ? 'piper.exe' : 'piper');

  function resolvePiperBinary(): string | null {
    const onPath = whichImpl('piper') ?? whichImpl('piper-tts');
    if (onPath) return onPath;
    if (isRegularFile(cachedPiperPath)) return cachedPiperPath;
    return null;
  }

  function resolveWhisperBinary(): { path: string; kind: 'whisper-cli' | 'whisper' } | null {
    const whisperCli = whichImpl('whisper-cli');
    if (whisperCli) return { path: whisperCli, kind: 'whisper-cli' };
    const whisper = whichImpl('whisper');
    if (whisper) return { path: whisper, kind: 'whisper' };
    return null;
  }

  function findWhisperModelFile(): string | null {
    for (const dir of [modelsDir, path.join(cacheDir, 'whisper')]) {
      try {
        const entries = fs.readdirSync(dir);
        const match = entries.find((name) => name.endsWith('.bin'));
        if (match) return path.join(dir, match);
      } catch {
        // Directory may not exist yet.
      }
    }
    return null;
  }

  function getInstalledLocales(): VoiceLocale[] {
    return VOICE_LOCALES.filter((locale) => {
      const model = piperVoices[locale];
      return (
        isRegularFile(path.join(modelsDir, `${model.id}.onnx`)) &&
        isRegularFile(path.join(modelsDir, `${model.id}.onnx.json`))
      );
    });
  }

  function buildVoiceCatalog(installedLocales: VoiceLocale[]): VoiceOption[] {
    const installedSet = new Set(installedLocales);
    const catalog: VoiceOption[] = [];

    for (const locale of VOICE_LOCALES) {
      const piper = piperVoices[locale];
      catalog.push({
        id: piper.id,
        label: piper.label,
        locale,
        provider: 'local-neural',
        installed: installedSet.has(locale),
      });
    }

    for (const locale of VOICE_LOCALES) {
      for (const voiceId of OPENAI_VOICES) {
        catalog.push({
          id: voiceId,
          label: `OpenAI — ${capitalize(voiceId)}`,
          locale,
          provider: 'cloud-byok',
        });
      }
      for (const elVoice of ELEVENLABS_VOICES) {
        catalog.push({
          id: elVoice.id,
          label: `ElevenLabs — ${elVoice.name}`,
          locale,
          provider: 'cloud-byok',
        });
      }
    }

    for (const locale of VOICE_LOCALES) {
      catalog.push({
        id: `web-speech-${locale}`,
        label: WEB_SPEECH_LOCALE_LABELS[locale],
        locale,
        provider: 'web-speech',
      });
    }

    return catalog;
  }

  function computeStatus(
    config: VoiceConfig,
    statusOptions?: VoiceGetStatusOptions,
  ): VoiceRuntimeStatus {
    const publicConfig = toVoicePublicConfig(config);
    const skipBinaryProbe = statusOptions?.skipBinaryProbe ?? false;
    const piperBin = skipBinaryProbe
      ? isRegularFile(cachedPiperPath)
        ? cachedPiperPath
        : null
      : resolvePiperBinary();
    const whisperBin = skipBinaryProbe ? null : resolveWhisperBinary();
    const installedLocales = getInstalledLocales();
    const hasPiperBinary = Boolean(piperBin);
    const hasWhisperBinary = Boolean(whisperBin);
    const hasLocalEndpoint = Boolean(publicConfig.localEndpointUrl.trim());
    const hasCachedLocalFiles = hasFilesInDirectory(modelsDir) || hasFilesInDirectory(binDir);

    const localAvailable = hasLocalEndpoint || (hasPiperBinary && installedLocales.length > 0);
    let localReason: string | undefined;
    if (!localAvailable) {
      if (!hasPiperBinary && installedLocales.length === 0) {
        localReason =
          'Install a local Piper voice or configure a local OpenAI-compatible endpoint.';
      } else if (!hasPiperBinary) {
        localReason =
          'Piper binary not found on PATH or cache; install a local voice or configure a local endpoint.';
      } else {
        localReason = 'No local Piper voice model installed yet.';
      }
    }

    const cloudAvailable =
      publicConfig.cloudVendor === 'openai'
        ? publicConfig.hasOpenAiKey
        : publicConfig.hasElevenLabsKey;
    const cloudReason = cloudAvailable
      ? undefined
      : publicConfig.cloudVendor === 'openai'
        ? 'Add an OpenAI API key to use Cloud BYOK.'
        : 'Add an ElevenLabs API key to use Cloud BYOK.';

    return {
      isDesktop: true,
      config: publicConfig,
      providers: {
        'local-neural': {
          available: localAvailable,
          ...(localReason ? { reason: localReason } : {}),
          installedLocales,
          hasPiperBinary,
          hasWhisperBinary,
          hasLocalEndpoint,
          hasCachedLocalFiles,
        },
        'cloud-byok': {
          available: cloudAvailable,
          ...(cloudReason ? { reason: cloudReason } : {}),
        },
        'web-speech': {
          available: true,
        },
      },
      voices: buildVoiceCatalog(installedLocales),
    };
  }

  function getStatus(statusOptions?: VoiceGetStatusOptions): VoiceRuntimeStatus {
    return computeStatus(configStore.load(), statusOptions);
  }

  function updateConfig(patch: VoiceUpdateConfigInput): VoiceRuntimeStatus {
    const next = configStore.update(patch);
    return computeStatus(next);
  }

  async function ensurePiperBinaryInstalled(): Promise<void> {
    if (resolvePiperBinary()) return;

    if (platform !== 'linux' || (arch !== 'x64' && arch !== 'arm64')) {
      throw new Error(
        `Automatic Piper binary download is only supported on Linux x64/arm64 (current platform: ${platform}/${arch}). Install "piper" manually onto your PATH or configure a local OpenAI-compatible endpoint URL.`,
      );
    }

    const tarArch = arch === 'x64' ? 'x86_64' : 'aarch64';
    const tarballUrl = `https://github.com/rhasspy/piper/releases/download/${PIPER_RELEASE_TAG}/piper_linux_${tarArch}.tar.gz`;
    const tarballSha256 = piperBinarySha256[tarArch];

    fs.mkdirSync(binDir, { recursive: true });
    const tmpTarPath = path.join(binDir, `piper_linux_${tarArch}.tar.gz.tmp-${process.pid}-${Date.now()}`);

    try {
      await downloadToFile(fetchImpl, tarballUrl, tmpTarPath, { sha256: tarballSha256 });
      await runSpawn(spawnImpl, 'tar', ['-xzf', tmpTarPath, '-C', binDir], undefined, spawnTimeoutMs);
      if (isRegularFile(cachedPiperPath)) {
        fs.chmodSync(cachedPiperPath, 0o755);
      }
    } finally {
      try {
        fs.rmSync(tmpTarPath, { force: true });
      } catch {
        // Ignore cleanup failure.
      }
    }
  }

  async function installLocalVoice(rawLocale: VoiceLocale): Promise<VoiceRuntimeStatus> {
    const locale = VoiceLocaleSchema.parse(rawLocale);
    const model = piperVoices[locale];

    fs.mkdirSync(modelsDir, { recursive: true });
    const onnxDest = path.join(modelsDir, `${model.id}.onnx`);
    const configDest = path.join(modelsDir, `${model.id}.onnx.json`);

    await downloadToFile(fetchImpl, model.onnxUrl, onnxDest, { sha256: model.onnxSha256 });
    await downloadToFile(fetchImpl, model.configUrl, configDest, { sha256: model.configSha256 });
    await ensurePiperBinaryInstalled();

    return getStatus();
  }

  async function uninstallLocalVoices(): Promise<VoiceRuntimeStatus> {
    for (const dir of [modelsDir, binDir]) {
      if (!isPathInsideDir(cacheDir, dir)) {
        throw new Error(`Refusing to delete path outside voice cache directory: ${dir}`);
      }
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') {
          throw err;
        }
      }
    }
    return getStatus();
  }

  async function synthesizeWithLocalEndpoint(
    config: VoiceConfig,
    req: VoiceSynthesisRequest,
    rate: number,
  ): Promise<VoiceSynthesisResult> {
    const endpointUrl = validateLoopbackEndpointUrl(config.localEndpointUrl);
    const voice =
      req.voiceId ?? (config.voiceByLocale[req.locale] || piperVoices[req.locale].id);

    const response = await fetchImpl(`${endpointUrl}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      body: JSON.stringify({
        model: config.localTtsModel || 'kokoro',
        input: req.text,
        voice,
        speed: rate,
        response_format: 'mp3',
      }),
    });

    if (!response.ok) {
      const detail = await readHttpErrorMessage(response);
      throw new Error(`Local TTS endpoint error (HTTP ${response.status}): ${detail}`);
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0) {
      throw new Error('Local TTS endpoint returned an empty audio response.');
    }

    return {
      audioBase64: bytesToBase64(bytes),
      mimeType: normalizeAudioMimeType(response.headers.get('content-type'), 'audio/mpeg'),
      provider: 'local-neural',
    };
  }

  async function synthesizeWithPiper(
    config: VoiceConfig,
    req: VoiceSynthesisRequest,
    rate: number,
  ): Promise<VoiceSynthesisResult> {
    const piperBin = resolvePiperBinary();
    if (!piperBin) {
      throw new Error(
        'Piper binary was not found on PATH or in cache. Install a local voice or configure a local OpenAI-compatible endpoint URL.',
      );
    }

    const curatedId = piperVoices[req.locale].id;
    const requestedCandidate = (req.voiceId ?? config.voiceByLocale[req.locale]).trim();
    const safeCandidate =
      requestedCandidate && path.basename(requestedCandidate) === requestedCandidate
        ? requestedCandidate
        : '';
    const candidatePath = safeCandidate ? path.join(modelsDir, `${safeCandidate}.onnx`) : '';
    const onnxPath =
      candidatePath && isRegularFile(candidatePath)
        ? candidatePath
        : path.join(modelsDir, `${curatedId}.onnx`);

    if (!isRegularFile(onnxPath)) {
      throw new Error(
        `Local Piper voice model "${curatedId}" is not installed for locale "${req.locale}". Install it from Voice settings first.`,
      );
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassbox-piper-'));
    const tmpWav = path.join(tmpDir, 'speech.wav');
    const lengthScale = (1 / rate).toFixed(4);

    try {
      await runSpawn(
        spawnImpl,
        piperBin,
        ['--model', onnxPath, '--output_file', tmpWav, '--length_scale', lengthScale],
        req.text,
        spawnTimeoutMs,
      );

      const wavBytes = new Uint8Array(fs.readFileSync(tmpWav));
      if (wavBytes.byteLength === 0) {
        throw new Error('Piper produced an empty WAV file.');
      }

      return {
        audioBase64: bytesToBase64(wavBytes),
        mimeType: 'audio/wav',
        provider: 'local-neural',
      };
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore temp cleanup failure.
      }
    }
  }

  async function synthesizeWithCloudByok(
    config: VoiceConfig,
    req: VoiceSynthesisRequest,
    rate: number,
  ): Promise<VoiceSynthesisResult> {
    if (config.cloudVendor === 'openai') {
      const apiKey = config.openAiApiKey?.trim();
      if (!apiKey) {
        throw new Error('OpenAI API key is not configured for Cloud BYOK synthesis.');
      }

      const voice = resolveOpenAiVoice(req.voiceId, config.voiceByLocale[req.locale]);
      const response = await fetchImpl('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini-tts',
          input: req.text,
          voice,
          speed: rate,
          response_format: 'mp3',
        }),
      });

      if (!response.ok) {
        const detail = await readHttpErrorMessage(response);
        throw new Error(`OpenAI TTS error (HTTP ${response.status}): ${detail}`);
      }

      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0) {
        throw new Error('OpenAI TTS returned an empty audio response.');
      }

      return {
        audioBase64: bytesToBase64(bytes),
        mimeType: normalizeAudioMimeType(response.headers.get('content-type'), 'audio/mpeg'),
        provider: 'cloud-byok',
      };
    }

    const apiKey = config.elevenLabsApiKey?.trim();
    if (!apiKey) {
      throw new Error('ElevenLabs API key is not configured for Cloud BYOK synthesis.');
    }

    const voiceId = resolveElevenLabsVoice(req.voiceId, config.voiceByLocale[req.locale]);
    const response = await fetchImpl(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: req.text,
          model_id: 'eleven_multilingual_v2',
        }),
      },
    );

    if (!response.ok) {
      const detail = await readHttpErrorMessage(response);
      throw new Error(`ElevenLabs TTS error (HTTP ${response.status}): ${detail}`);
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0) {
      throw new Error('ElevenLabs TTS returned an empty audio response.');
    }

    return {
      audioBase64: bytesToBase64(bytes),
      mimeType: normalizeAudioMimeType(response.headers.get('content-type'), 'audio/mpeg'),
      provider: 'cloud-byok',
    };
  }

  async function synthesizeSpeech(rawReq: VoiceSynthesisRequest): Promise<VoiceSynthesisResult> {
    const req = VoiceSynthesisRequestSchema.parse(rawReq);
    const config = configStore.load();
    const provider = req.provider ?? config.provider;
    const rate = clampVoiceRate(req.rate ?? config.rate);

    if (provider === 'web-speech') {
      throw new Error('Web Speech synthesis runs in the renderer.');
    }

    if (provider === 'local-neural') {
      if (config.localEndpointUrl.trim().length > 0) {
        validateLoopbackEndpointUrl(config.localEndpointUrl);
        return synthesizeWithLocalEndpoint(config, req, rate);
      }
      return synthesizeWithPiper(config, req, rate);
    }

    return synthesizeWithCloudByok(config, req, rate);
  }

  async function transcribeWithEndpoint(
    url: string,
    model: string,
    req: VoiceTranscriptionRequest,
    audioBytes: Uint8Array,
    headers?: Record<string, string>,
    redirect?: RequestRedirect,
  ): Promise<string> {
    const ext = extensionFromMimeType(req.mimeType);
    const form = new FormData();
    const copy = new Uint8Array(audioBytes.byteLength);
    copy.set(audioBytes);
    form.append('file', new Blob([copy], { type: req.mimeType }), `audio.${ext}`);
    form.append('model', model);
    form.append('language', req.locale);

    const response = await fetchImpl(url, {
      method: 'POST',
      ...(headers ? { headers } : {}),
      ...(redirect ? { redirect } : {}),
      body: form,
    });

    if (!response.ok) {
      const detail = await readHttpErrorMessage(response);
      throw new Error(`Speech transcription error (HTTP ${response.status}): ${detail}`);
    }

    const payload = (await response.json()) as { text?: unknown };
    return typeof payload.text === 'string' ? payload.text.trim() : '';
  }

  async function transcribeWithWhisperCli(
    whisperBin: { path: string; kind: 'whisper-cli' | 'whisper' },
    req: VoiceTranscriptionRequest,
    audioBytes: Uint8Array,
  ): Promise<string> {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassbox-whisper-'));
    const ext = extensionFromMimeType(req.mimeType);
    const tmpAudio = path.join(tmpDir, `input.${ext}`);

    try {
      fs.writeFileSync(tmpAudio, audioBytes);

      const args =
        whisperBin.kind === 'whisper-cli'
          ? (() => {
              const modelFile = findWhisperModelFile();
              const baseArgs = ['-f', tmpAudio, '-l', req.locale, '-otxt', '-of', path.join(tmpDir, 'input')];
              return modelFile ? ['-m', modelFile, ...baseArgs] : baseArgs;
            })()
          : [tmpAudio, '--language', req.locale, '--output_format', 'txt', '--output_dir', tmpDir];

      const { stdout } = await runSpawn(spawnImpl, whisperBin.path, args, undefined, spawnTimeoutMs);

      const txtCandidates = fs.readdirSync(tmpDir).filter((name) => name.endsWith('.txt'));
      if (txtCandidates[0]) {
        return fs.readFileSync(path.join(tmpDir, txtCandidates[0]), 'utf8').trim();
      }
      return stdout.trim();
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore temp cleanup failure.
      }
    }
  }

  async function transcribeSpeech(
    rawReq: VoiceTranscriptionRequest,
  ): Promise<VoiceTranscriptionResult> {
    const req = VoiceTranscriptionRequestSchema.parse(rawReq);
    const config = configStore.load();
    const provider = req.provider ?? config.provider;

    if (provider === 'web-speech') {
      throw new Error('Web Speech transcription runs in the renderer.');
    }

    const audioBytes = base64ToBytes(req.audioBase64);

    if (provider === 'local-neural') {
      if (config.localEndpointUrl.trim().length > 0) {
        const endpointUrl = validateLoopbackEndpointUrl(config.localEndpointUrl);
        const text = await transcribeWithEndpoint(
          `${endpointUrl}/audio/transcriptions`,
          config.localSttModel || 'whisper-1',
          req,
          audioBytes,
          undefined,
          'error',
        );
        return { text, provider: 'local-neural' };
      }

      const whisperBin = resolveWhisperBinary();
      if (!whisperBin) {
        throw new Error(
          'No local STT engine found. Configure a local OpenAI-compatible STT endpoint URL or install "whisper-cli" / "whisper" on your PATH.',
        );
      }

      const text = await transcribeWithWhisperCli(whisperBin, req, audioBytes);
      return { text, provider: 'local-neural' };
    }

    const openAiKey = config.openAiApiKey?.trim();
    if (!openAiKey) {
      throw new Error(
        'OpenAI API key is required for Cloud BYOK speech-to-text transcription.',
      );
    }

    const text = await transcribeWithEndpoint(
      'https://api.openai.com/v1/audio/transcriptions',
      'whisper-1',
      req,
      audioBytes,
      { Authorization: `Bearer ${openAiKey}` },
    );
    return { text, provider: 'cloud-byok' };
  }

  return {
    cacheDir,
    getStatus,
    updateConfig,
    installLocalVoice,
    uninstallLocalVoices,
    synthesizeSpeech,
    transcribeSpeech,
  };
}

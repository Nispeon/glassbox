import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyVoiceConfigUpdate,
  DEFAULT_VOICE_CONFIG,
  toVoicePublicConfig,
  VoiceConfigSchema,
  type VoiceConfig,
  type VoicePublicConfig,
  type VoiceUpdateConfigInput,
} from '../core/voice.js';

export interface VoiceConfigStoreOptions {
  configPath?: string;
}

export interface VoiceConfigStore {
  readonly configPath: string;
  load(): VoiceConfig;
  save(config: VoiceConfig): void;
  update(patch: VoiceUpdateConfigInput): VoiceConfig;
  getPublicConfig(): VoicePublicConfig;
}

const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/**
 * Resolves the filesystem path for persisted voice configuration.
 */
export function resolveVoiceConfigPath(explicitPath?: string): string {
  const trimmedExplicit = explicitPath?.trim();
  if (trimmedExplicit) return trimmedExplicit;

  const envPath = process.env.GLASSBOX_VOICE_CONFIG_PATH?.trim();
  if (envPath) return envPath;

  return path.join(os.homedir(), '.config', 'glassbox', 'voice.json');
}

/**
 * Validates that a non-empty local endpoint URL uses `http:` or `https:` and targets
 * a loopback host (`127.0.0.1`, `localhost`, or `[::1]`) to prevent SSRF.
 */
export function validateLoopbackEndpointUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid local endpoint URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported local endpoint protocol "${parsed.protocol}": only http: and https: are allowed.`,
    );
  }

  const normalizedHost = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOOPBACK_HOSTS.has(normalizedHost)) {
    throw new Error(
      `Local endpoint host "${parsed.hostname}" is not allowed: only loopback hosts (127.0.0.1, localhost, [::1]) are permitted.`,
    );
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(
      'Local endpoint URL must not include credentials, query parameters, or fragments.',
    );
  }

  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

function cloneDefaultConfig(): VoiceConfig {
  return {
    ...DEFAULT_VOICE_CONFIG,
    voiceByLocale: { ...DEFAULT_VOICE_CONFIG.voiceByLocale },
  };
}

/**
 * Creates a `0600`-protected JSON store for Glassbox voice configuration and BYOK API keys.
 */
export function createVoiceConfigStore(options: VoiceConfigStoreOptions = {}): VoiceConfigStore {
  const configPath = resolveVoiceConfigPath(options.configPath);

  function load(): VoiceConfig {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      const result = VoiceConfigSchema.safeParse(parsed);
      return result.success ? result.data : cloneDefaultConfig();
    } catch {
      return cloneDefaultConfig();
    }
  }

  function save(config: VoiceConfig): void {
    const validated = VoiceConfigSchema.parse(config);
    const dirPath = path.dirname(configPath);
    const dirExisted = fs.existsSync(dirPath);

    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
    if (!dirExisted && process.platform !== 'win32') {
      fs.chmodSync(dirPath, 0o700);
    }

    const tmpPath = `${configPath}.tmp-${process.pid}-${Date.now()}`;
    const payload = `${JSON.stringify(validated, null, 2)}\n`;
    try {
      fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
      if (process.platform !== 'win32') {
        fs.chmodSync(tmpPath, 0o600);
      }
      fs.renameSync(tmpPath, configPath);
      if (process.platform !== 'win32') {
        fs.chmodSync(configPath, 0o600);
      }
    } catch (err) {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        // Ignore temp file cleanup error.
      }
      throw err;
    }
  }

  function update(patch: VoiceUpdateConfigInput): VoiceConfig {
    const normalizedPatch: VoiceUpdateConfigInput =
      patch.localEndpointUrl !== undefined
        ? {
            ...patch,
            localEndpointUrl: validateLoopbackEndpointUrl(patch.localEndpointUrl),
          }
        : patch;

    const current = load();
    const next = applyVoiceConfigUpdate(current, normalizedPatch);
    save(next);
    return next;
  }

  function getPublicConfig(): VoicePublicConfig {
    return toVoicePublicConfig(load());
  }

  return {
    configPath,
    load,
    save,
    update,
    getPublicConfig,
  };
}

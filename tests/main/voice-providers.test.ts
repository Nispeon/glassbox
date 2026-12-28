import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { base64ToBytes, bytesToBase64, DEFAULT_VOICE_CONFIG } from '../../src/core/voice.js';
import { createVoiceConfigStore } from '../../src/main/voice-config.js';
import {
  createVoiceService,
  CURATED_PIPER_VOICES,
  downloadToFile,
  ELEVENLABS_VOICES,
  OPENAI_VOICES,
  PIPER_BINARY_SHA256,
  PIPER_VOICES_REVISION,
  type SpawnImpl,
} from '../../src/main/voice-providers.js';

interface FakeSpawnCall {
  command: string;
  args: string[];
  stdin: string;
}

function createFakeSpawn(
  handler: (call: FakeSpawnCall) => { code?: number; stdout?: string; stderr?: string } | void,
): { spawnImpl: SpawnImpl; calls: FakeSpawnCall[] } {
  const calls: FakeSpawnCall[] = [];

  const spawnImpl = ((command: string, args: readonly string[] = []) => {
    const child = new EventEmitter() as EventEmitter & {
      stdin: PassThrough;
      stdout: PassThrough;
      stderr: PassThrough;
    };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();

    const stdinChunks: Buffer[] = [];
    child.stdin.on('data', (chunk: Buffer | string) => {
      stdinChunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });

    const finalize = () => {
      const call: FakeSpawnCall = {
        command,
        args: [...args],
        stdin: Buffer.concat(stdinChunks).toString('utf8'),
      };
      calls.push(call);

      const outcome = handler(call) ?? {};
      if (outcome.stdout) {
        child.stdout.write(outcome.stdout);
      }
      if (outcome.stderr) {
        child.stderr.write(outcome.stderr);
      }
      child.stdout.end();
      child.stderr.end();
      child.emit('close', outcome.code ?? 0);
    };

    let finalized = false;
    const triggerFinalize = () => {
      if (finalized) return;
      finalized = true;
      queueMicrotask(finalize);
    };

    child.stdin.on('finish', triggerFinalize);
    // Commands that don't receive stdin (e.g. tar, whisper) still need to complete.
    setTimeout(triggerFinalize, 0);

    return child;
  }) as unknown as SpawnImpl;

  return { spawnImpl, calls };
}

describe('voice-config store', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    delete process.env.GLASSBOX_VOICE_CONFIG_PATH;
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassbox-voice-cfg-'));
    tempDirs.push(dir);
    return dir;
  }

  it('persists config with 0600 file permissions, 0700 dir permissions, and redacts API keys in public view', () => {
    const dir = makeTempDir();
    const configPath = path.join(dir, 'nested', 'voice.json');
    const store = createVoiceConfigStore({ configPath });

    // Missing file falls back cleanly to defaults.
    expect(store.load()).toEqual(DEFAULT_VOICE_CONFIG);

    const updated = store.update({
      provider: 'cloud-byok',
      cloudVendor: 'openai',
      openAiApiKey: '  sk-test-openai-12345  ',
      elevenLabsApiKey: 'el-test-key-67890',
      rate: 1.25,
      autoPlay: true,
    });

    expect(updated.openAiApiKey).toBe('sk-test-openai-12345');
    expect(updated.elevenLabsApiKey).toBe('el-test-key-67890');
    expect(fs.existsSync(configPath)).toBe(true);

    if (process.platform !== 'win32') {
      const fileMode = fs.statSync(configPath).mode & 0o777;
      const dirMode = fs.statSync(path.dirname(configPath)).mode & 0o777;
      expect(fileMode).toBe(0o600);
      expect(dirMode).toBe(0o700);
    }

    const publicCfg = store.getPublicConfig();
    expect(publicCfg.hasOpenAiKey).toBe(true);
    expect(publicCfg.hasElevenLabsKey).toBe(true);
    expect(JSON.stringify(publicCfg)).not.toContain('sk-test-openai-12345');
    expect(JSON.stringify(publicCfg)).not.toContain('el-test-key-67890');

    // Clearing keys via null and empty string removes them cleanly.
    store.update({ openAiApiKey: null, elevenLabsApiKey: '' });
    const afterClear = store.getPublicConfig();
    expect(afterClear.hasOpenAiKey).toBe(false);
    expect(afterClear.hasElevenLabsKey).toBe(false);
    expect(store.load().openAiApiKey).toBeUndefined();
    expect(store.load().elevenLabsApiKey).toBeUndefined();
  });

  it('falls back safely when config JSON is corrupted and honors GLASSBOX_VOICE_CONFIG_PATH', () => {
    const dir = makeTempDir();
    const envPath = path.join(dir, 'env-voice.json');
    process.env.GLASSBOX_VOICE_CONFIG_PATH = envPath;
    fs.writeFileSync(envPath, '{not valid json', 'utf8');

    const store = createVoiceConfigStore();
    expect(store.configPath).toBe(envPath);
    expect(store.load()).toEqual(DEFAULT_VOICE_CONFIG);
  });

  it('enforces loopback-only SSRF validation on localEndpointUrl', () => {
    const dir = makeTempDir();
    const store = createVoiceConfigStore({ configPath: path.join(dir, 'voice.json') });

    // Allowed loopback hosts and trailing slash normalization
    expect(store.update({ localEndpointUrl: 'http://127.0.0.1:8880/v1/' }).localEndpointUrl).toBe(
      'http://127.0.0.1:8880/v1',
    );
    expect(store.update({ localEndpointUrl: 'https://localhost:8080/v1' }).localEndpointUrl).toBe(
      'https://localhost:8080/v1',
    );
    expect(store.update({ localEndpointUrl: 'http://[::1]:8000/v1' }).localEndpointUrl).toBe(
      'http://[::1]:8000/v1',
    );
    // Clearing to empty string is allowed
    expect(store.update({ localEndpointUrl: '' }).localEndpointUrl).toBe('');

    // Disallowed non-loopback or non-http(s) URLs
    expect(() => store.update({ localEndpointUrl: 'http://192.168.1.25:8080/v1' })).toThrow(
      /loopback/i,
    );
    expect(() => store.update({ localEndpointUrl: 'https://example.com/v1' })).toThrow(
      /loopback/i,
    );
    expect(() => store.update({ localEndpointUrl: 'http://169.254.169.254/latest' })).toThrow(
      /loopback/i,
    );
    expect(() => store.update({ localEndpointUrl: 'file:///etc/passwd' })).toThrow(
      /http: and https:/i,
    );
    expect(() => store.update({ localEndpointUrl: 'not a url' })).toThrow(/invalid local endpoint/i);

    // Reject embedded credentials, query parameters, and fragments
    expect(() => store.update({ localEndpointUrl: 'http://user:pass@127.0.0.1:8880/v1' })).toThrow(
      /credentials, query parameters, or fragments/i,
    );
    expect(() => store.update({ localEndpointUrl: 'http://user@localhost:8880/v1' })).toThrow(
      /credentials, query parameters, or fragments/i,
    );
    expect(() => store.update({ localEndpointUrl: 'http://127.0.0.1:8880/v1?token=abc' })).toThrow(
      /credentials, query parameters, or fragments/i,
    );
    expect(() => store.update({ localEndpointUrl: 'http://127.0.0.1:8880/v1#section' })).toThrow(
      /credentials, query parameters, or fragments/i,
    );
  });

  it('preserves original permissions of a pre-existing parent directory when saving voice.json', () => {
    const dir = makeTempDir();
    const existingDir = path.join(dir, 'pre-existing');
    fs.mkdirSync(existingDir, { mode: 0o755 });
    if (process.platform !== 'win32') {
      fs.chmodSync(existingDir, 0o755);
    }

    const configPath = path.join(existingDir, 'voice.json');
    const store = createVoiceConfigStore({ configPath });
    store.update({ enabled: true });

    if (process.platform !== 'win32') {
      expect(fs.statSync(existingDir).mode & 0o777).toBe(0o755);
      expect(fs.statSync(configPath).mode & 0o777).toBe(0o600);
    }
  });
});

describe('voice-providers service', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function setupTestEnv() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassbox-voice-svc-'));
    tempDirs.push(dir);
    const configStore = createVoiceConfigStore({
      configPath: path.join(dir, 'config', 'voice.json'),
    });
    const cacheDir = path.join(dir, 'cache');
    return { dir, configStore, cacheDir };
  }

  it('supports OpenAI Cloud BYOK TTS & STT and surfaces HTTP errors', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    configStore.update({
      provider: 'cloud-byok',
      cloudVendor: 'openai',
      openAiApiKey: 'sk-live-test',
      rate: 1.5,
      voiceByLocale: { en: 'nova' },
    });

    const audioOut = new Uint8Array([0x49, 0x44, 0x33, 0x04]);
    const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, ...(init ? { init } : {}) });

      if (url === 'https://api.openai.com/v1/audio/speech') {
        return new Response(audioOut, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        });
      }
      if (url === 'https://api.openai.com/v1/audio/transcriptions') {
        return new Response(JSON.stringify({ text: '  Show me the checkout diff  ' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const service = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl,
      whichImpl: () => null,
    });

    const status = service.getStatus();
    expect(status.isDesktop).toBe(true);
    expect(status.providers['cloud-byok']).toEqual({ available: true });
    expect(status.providers['web-speech']).toEqual({ available: true });

    const tts = await service.synthesizeSpeech({
      text: 'Welcome to step one.',
      locale: 'en',
    });
    expect(tts).toEqual({
      audioBase64: bytesToBase64(audioOut),
      mimeType: 'audio/mpeg',
      provider: 'cloud-byok',
    });

    const ttsCall = fetchCalls[0]!;
    expect(ttsCall.url).toBe('https://api.openai.com/v1/audio/speech');
    expect((ttsCall.init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer sk-live-test',
    );
    expect(JSON.parse(ttsCall.init?.body as string)).toEqual({
      model: 'gpt-4o-mini-tts',
      input: 'Welcome to step one.',
      voice: 'nova',
      speed: 1.5,
      response_format: 'mp3',
    });

    const inputAudio = bytesToBase64(new Uint8Array([1, 2, 3, 4]));
    const stt = await service.transcribeSpeech({
      audioBase64: inputAudio,
      mimeType: 'audio/webm',
      locale: 'en',
    });
    expect(stt).toEqual({
      text: 'Show me the checkout diff',
      provider: 'cloud-byok',
    });

    const sttCall = fetchCalls[1]!;
    expect(sttCall.url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect((sttCall.init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer sk-live-test',
    );
    const form = sttCall.init?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('language')).toBe('en');
    expect(form.get('file')).toBeInstanceOf(Blob);

    // HTTP error surfaces cleanly
    const failingService = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
          status: 401,
        }),
      whichImpl: () => null,
    });
    await expect(
      failingService.synthesizeSpeech({ text: 'Hello', locale: 'en' }),
    ).rejects.toThrow(/OpenAI TTS error \(HTTP 401\): Invalid API key/);
  });

  it('supports ElevenLabs TTS with xi-api-key header and OpenAI Whisper fallback for STT', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    configStore.update({
      provider: 'cloud-byok',
      cloudVendor: 'elevenlabs',
      elevenLabsApiKey: 'el-secret-key',
      openAiApiKey: 'sk-stt-key',
    });

    const audioOut = new Uint8Array([0xff, 0xfb, 0x90, 0x64]);
    const requests: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];

    const service = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const headers = (init?.headers ?? {}) as Record<string, string>;
        requests.push({
          url,
          headers,
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
        });
        if (url.includes('elevenlabs.io')) {
          return new Response(audioOut, {
            status: 200,
            headers: { 'Content-Type': 'audio/mpeg' },
          });
        }
        return new Response(JSON.stringify({ text: 'Bonjour tout le monde' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      whichImpl: () => null,
    });

    const tts = await service.synthesizeSpeech({
      text: 'Bonjour',
      locale: 'fr',
      voiceId: 'pNInz6obpgDQGcFmaJgB',
    });
    expect(tts).toEqual({
      audioBase64: bytesToBase64(audioOut),
      mimeType: 'audio/mpeg',
      provider: 'cloud-byok',
    });
    expect(requests[0]!.url).toBe(
      'https://api.elevenlabs.io/v1/text-to-speech/pNInz6obpgDQGcFmaJgB',
    );
    expect(requests[0]!.headers['xi-api-key']).toBe('el-secret-key');
    expect(requests[0]!.body).toEqual({
      text: 'Bonjour',
      model_id: 'eleven_multilingual_v2',
    });

    const stt = await service.transcribeSpeech({
      audioBase64: bytesToBase64(new Uint8Array([5, 6, 7, 8])),
      mimeType: 'audio/wav',
      locale: 'fr',
    });
    expect(stt).toEqual({ text: 'Bonjour tout le monde', provider: 'cloud-byok' });
    expect(requests[1]!.url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(requests[1]!.headers.Authorization).toBe('Bearer sk-stt-key');
  });

  it('supports local OpenAI-compatible endpoint for TTS and STT', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    configStore.update({
      provider: 'local-neural',
      localEndpointUrl: 'http://127.0.0.1:8880/v1',
      localTtsModel: 'kokoro-v1',
      localSttModel: 'faster-whisper-small',
    });

    const audioOut = new Uint8Array([0x11, 0x22, 0x33]);
    const calls: Array<{ url: string; body: unknown }> = [];

    const service = createVoiceService({
      configStore,
      cacheDir,
      whichImpl: () => null,
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        calls.push({
          url,
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
        });
        if (url.endsWith('/audio/speech')) {
          return new Response(audioOut, {
            status: 200,
            headers: { 'Content-Type': 'audio/mpeg' },
          });
        }
        return new Response(JSON.stringify({ text: 'Hola mundo' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    expect(service.getStatus().providers['local-neural']).toMatchObject({
      available: true,
      hasLocalEndpoint: true,
    });

    const tts = await service.synthesizeSpeech({
      text: 'Hola',
      locale: 'es',
      rate: 1.2,
    });
    expect(tts).toEqual({
      audioBase64: bytesToBase64(audioOut),
      mimeType: 'audio/mpeg',
      provider: 'local-neural',
    });
    expect(calls[0]!.url).toBe('http://127.0.0.1:8880/v1/audio/speech');
    expect(calls[0]!.body).toEqual({
      model: 'kokoro-v1',
      input: 'Hola',
      voice: CURATED_PIPER_VOICES.es.id,
      speed: 1.2,
      response_format: 'mp3',
    });

    const stt = await service.transcribeSpeech({
      audioBase64: bytesToBase64(new Uint8Array([9, 8, 7])),
      mimeType: 'audio/wav',
      locale: 'es',
    });
    expect(stt).toEqual({ text: 'Hola mundo', provider: 'local-neural' });
    expect(calls[1]!.url).toBe('http://127.0.0.1:8880/v1/audio/transcriptions');
    const form = calls[1]!.body as FormData;
    expect(form.get('model')).toBe('faster-whisper-small');
    expect(form.get('language')).toBe('es');
  });

  it('synthesizes via Piper CLI and transcribes via Whisper CLI using injected spawnImpl', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    const modelsDir = path.join(cacheDir, 'models');
    fs.mkdirSync(modelsDir, { recursive: true });
    const enModelPath = path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx`);
    fs.writeFileSync(enModelPath, 'fake-onnx-bytes');
    fs.writeFileSync(`${enModelPath}.json`, '{}');

    const fakeWav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02]);
    let observedTempWavDir = '';
    let observedWhisperTmpDir = '';

    const { spawnImpl, calls } = createFakeSpawn((call) => {
      if (call.command === '/usr/local/bin/piper') {
        const outIdx = call.args.indexOf('--output_file');
        const outFile = call.args[outIdx + 1]!;
        observedTempWavDir = path.dirname(outFile);
        fs.writeFileSync(outFile, fakeWav);
        return { code: 0 };
      }
      if (call.command === '/usr/local/bin/whisper') {
        const outDirIdx = call.args.indexOf('--output_dir');
        const outDir = call.args[outDirIdx + 1]!;
        observedWhisperTmpDir = outDir;
        fs.writeFileSync(path.join(outDir, 'input.txt'), '  Inspect checkout order route \n');
        return { code: 0 };
      }
      return { code: 1, stderr: 'unknown command' };
    });

    const service = createVoiceService({
      configStore,
      cacheDir,
      spawnImpl,
      whichImpl: (cmd) => {
        if (cmd === 'piper') return '/usr/local/bin/piper';
        if (cmd === 'whisper') return '/usr/local/bin/whisper';
        return null;
      },
    });

    const status = service.getStatus();
    expect(status.providers['local-neural']).toMatchObject({
      available: true,
      hasPiperBinary: true,
      hasWhisperBinary: true,
      installedLocales: ['en'],
    });

    const tts = await service.synthesizeSpeech({
      text: 'Checking the checkout route.',
      locale: 'en',
      rate: 1.25,
    });
    expect(tts.provider).toBe('local-neural');
    expect(tts.mimeType).toBe('audio/wav');
    expect(base64ToBytes(tts.audioBase64)).toEqual(fakeWav);
    expect(calls[0]!.stdin).toBe('Checking the checkout route.');
    expect(calls[0]!.args).toContain(enModelPath);
    expect(calls[0]!.args).toContain('0.8000');
    expect(fs.existsSync(observedTempWavDir)).toBe(false);

    const stt = await service.transcribeSpeech({
      audioBase64: bytesToBase64(fakeWav),
      mimeType: 'audio/wav',
      locale: 'en',
    });
    expect(stt).toEqual({
      text: 'Inspect checkout order route',
      provider: 'local-neural',
    });
    expect(calls[1]!.args).toContain('--language');
    expect(calls[1]!.args).toContain('en');
    expect(fs.existsSync(observedWhisperTmpDir)).toBe(false);

    // Clear error when neither local endpoint nor whisper CLI exists
    const noSttService = createVoiceService({
      configStore,
      cacheDir,
      whichImpl: () => null,
    });
    await expect(
      noSttService.transcribeSpeech({
        audioBase64: bytesToBase64(fakeWav),
        mimeType: 'audio/wav',
        locale: 'en',
      }),
    ).rejects.toThrow(/whisper-cli/i);

    // Web speech throws cleanly on main process
    await expect(
      service.synthesizeSpeech({
        text: 'Hello',
        locale: 'en',
        provider: 'web-speech',
      }),
    ).rejects.toThrow(/renderer/i);
  });

  it('installLocalVoice downloads .onnx + .onnx.json and updates installedLocales, or downloads Linux piper tarball when missing', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    const downloadedUrls: string[] = [];

    const mockOnnxBytes = new Uint8Array([1, 2, 3, 4]);
    const mockConfigBytes = new TextEncoder().encode(JSON.stringify({ audio: { sample_rate: 22050 } }));
    const mockTarBytes = new Uint8Array([0x1f, 0x8b, 0x08]);
    const mockOnnxSha = crypto.createHash('sha256').update(mockOnnxBytes).digest('hex');
    const mockConfigSha = crypto.createHash('sha256').update(mockConfigBytes).digest('hex');
    const mockTarSha = crypto.createHash('sha256').update(mockTarBytes).digest('hex');

    const testVoices = {
      en: { ...CURATED_PIPER_VOICES.en, onnxSha256: mockOnnxSha, configSha256: mockConfigSha },
      fr: { ...CURATED_PIPER_VOICES.fr, onnxSha256: mockOnnxSha, configSha256: mockConfigSha },
      es: { ...CURATED_PIPER_VOICES.es, onnxSha256: mockOnnxSha, configSha256: mockConfigSha },
    };

    const fetchImpl: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      downloadedUrls.push(url);
      if (url.endsWith('.onnx.json')) {
        return new Response(mockConfigBytes, { status: 200 });
      }
      if (url.endsWith('.onnx')) {
        return new Response(mockOnnxBytes, { status: 200 });
      }
      if (url.endsWith('.tar.gz')) {
        return new Response(mockTarBytes, { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    // Case 1: Piper already on PATH -> only downloads .onnx and .onnx.json
    const svcWithPathPiper = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl,
      whichImpl: (cmd) => (cmd === 'piper' ? '/usr/bin/piper' : null),
      piperVoices: testVoices,
    });

    expect(svcWithPathPiper.getStatus().providers['local-neural'].available).toBe(false);
    const afterFrInstall = await svcWithPathPiper.installLocalVoice('fr');

    expect(downloadedUrls).toEqual([
      CURATED_PIPER_VOICES.fr.onnxUrl,
      CURATED_PIPER_VOICES.fr.configUrl,
    ]);
    expect(afterFrInstall.providers['local-neural']).toMatchObject({
      available: true,
      installedLocales: ['fr'],
      hasPiperBinary: true,
    });
    const frVoice = afterFrInstall.voices.find((v) => v.id === CURATED_PIPER_VOICES.fr.id);
    expect(frVoice?.installed).toBe(true);
    expect(
      fs.existsSync(path.join(cacheDir, 'models', `${CURATED_PIPER_VOICES.fr.id}.onnx`)),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(cacheDir, 'models', `${CURATED_PIPER_VOICES.fr.id}.onnx.json`)),
    ).toBe(true);

    // Case 2: Piper missing on Linux x64 -> downloads tarball and extracts via tar -xzf
    downloadedUrls.length = 0;
    const { spawnImpl, calls } = createFakeSpawn((call) => {
      if (call.command === 'tar') {
        const destDir = call.args[call.args.indexOf('-C') + 1]!;
        const piperDir = path.join(destDir, 'piper');
        fs.mkdirSync(piperDir, { recursive: true });
        fs.writeFileSync(path.join(piperDir, 'piper'), '#!/bin/sh\necho ok\n', { mode: 0o644 });
        return { code: 0 };
      }
      return { code: 1 };
    });

    const svcLinuxNoPiper = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl,
      spawnImpl,
      whichImpl: () => null,
      platform: 'linux',
      arch: 'x64',
      piperVoices: testVoices,
      piperBinarySha256: { x86_64: mockTarSha },
    });

    const afterEnInstall = await svcLinuxNoPiper.installLocalVoice('en');
    expect(downloadedUrls).toEqual([
      CURATED_PIPER_VOICES.en.onnxUrl,
      CURATED_PIPER_VOICES.en.configUrl,
      'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz',
    ]);
    expect(calls[0]!.command).toBe('tar');
    expect(calls[0]!.args[0]).toBe('-xzf');
    expect(afterEnInstall.providers['local-neural']).toMatchObject({
      available: true,
      hasPiperBinary: true,
      installedLocales: ['en', 'fr'],
    });
    const cachedBin = path.join(cacheDir, 'bin', 'piper', 'piper');
    expect(fs.existsSync(cachedBin)).toBe(true);
    if (process.platform !== 'win32') {
      expect(fs.statSync(cachedBin).mode & 0o111).toBeGreaterThan(0);
    }

    // Case 3: Unsupported platform gives clear guidance
    const freshDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassbox-voice-darwin-'));
    tempDirs.push(freshDir);
    const darwinSvc = createVoiceService({
      configStore: createVoiceConfigStore({ configPath: path.join(freshDir, 'voice.json') }),
      cacheDir: path.join(freshDir, 'cache'),
      fetchImpl: vi.fn(fetchImpl),
      whichImpl: () => null,
      platform: 'darwin',
      arch: 'arm64',
      piperVoices: testVoices,
    });
    await expect(darwinSvc.installLocalVoice('en')).rejects.toThrow(
      /only supported on Linux x64\/arm64/i,
    );
  });

  it('pins all default CURATED_PIPER_VOICES to immutable revision + SHA-256 digests and rejects binary tarball checksum mismatch before extraction', async () => {
    const pinnedPrefix = `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/`;
    const sha256HexRe = /^[0-9a-f]{64}$/;

    for (const voice of Object.values(CURATED_PIPER_VOICES)) {
      expect(voice.onnxUrl.startsWith(pinnedPrefix)).toBe(true);
      expect(voice.configUrl.startsWith(pinnedPrefix)).toBe(true);
      expect(voice.onnxSha256).toMatch(sha256HexRe);
      expect(voice.configSha256).toMatch(sha256HexRe);
    }
    expect(PIPER_BINARY_SHA256.x86_64).toMatch(sha256HexRe);
    expect(PIPER_BINARY_SHA256.aarch64).toMatch(sha256HexRe);

    const { configStore, cacheDir } = setupTestEnv();
    const mockOnnxBytes = new Uint8Array([1, 2, 3, 4]);
    const mockConfigBytes = new TextEncoder().encode('{}');
    const badTarBytes = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]);
    const mockOnnxSha = crypto.createHash('sha256').update(mockOnnxBytes).digest('hex');
    const mockConfigSha = crypto.createHash('sha256').update(mockConfigBytes).digest('hex');

    const fetchImpl: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('.onnx.json')) return new Response(mockConfigBytes, { status: 200 });
      if (url.endsWith('.onnx')) return new Response(mockOnnxBytes, { status: 200 });
      if (url.endsWith('.tar.gz')) return new Response(badTarBytes, { status: 200 });
      return new Response('Not Found', { status: 404 });
    };

    const { spawnImpl, calls } = createFakeSpawn(() => ({ code: 0 }));

    // Use real default piperBinarySha256 (mismatching badTarBytes) so tarball verification rejects before tar runs
    const service = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl,
      spawnImpl,
      whichImpl: () => null,
      platform: 'linux',
      arch: 'x64',
      piperVoices: {
        en: { ...CURATED_PIPER_VOICES.en, onnxSha256: mockOnnxSha, configSha256: mockConfigSha },
      },
    });

    await expect(service.installLocalVoice('en')).rejects.toThrow(/integrity check failed/i);
    expect(calls).toHaveLength(0);
    expect(fs.existsSync(path.join(cacheDir, 'bin', 'piper', 'piper'))).toBe(false);
    expect(fs.readdirSync(path.join(cacheDir, 'bin'))).toEqual([]);

    // Default curated voice digests also reject mismatched model payloads immediately
    const defaultService = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl,
      spawnImpl,
      whichImpl: () => null,
      platform: 'linux',
      arch: 'x64',
    });
    await expect(defaultService.installLocalVoice('fr')).rejects.toThrow(/integrity check failed/i);
    expect(fs.existsSync(path.join(cacheDir, 'models', `${CURATED_PIPER_VOICES.fr.id}.onnx`))).toBe(false);
  });

  it('tracks hasCachedLocalFiles accurately, skips PATH probing when skipBinaryProbe is true, and uninstallLocalVoices removes only cacheDir models/bin', async () => {
    const { dir, configStore, cacheDir } = setupTestEnv();
    const outsideSentinel = path.join(dir, 'keep-me.txt');
    fs.writeFileSync(outsideSentinel, 'important user file', 'utf8');
    configStore.update({ enabled: true });

    const whichMock = vi.fn((cmd: string) => (cmd === 'piper' ? '/usr/bin/piper' : null));
    const service = createVoiceService({
      configStore,
      cacheDir,
      whichImpl: whichMock,
    });

    // Skip binary probe avoids calling whichImpl
    const skippedStatus = service.getStatus({ skipBinaryProbe: true });
    expect(whichMock).not.toHaveBeenCalled();
    expect(skippedStatus.providers['local-neural'].hasPiperBinary).toBe(false);
    expect(skippedStatus.providers['local-neural'].hasCachedLocalFiles).toBe(false);

    // System PATH piper alone does NOT mark hasCachedLocalFiles as true
    const pathOnlyStatus = service.getStatus();
    expect(whichMock).toHaveBeenCalled();
    expect(pathOnlyStatus.providers['local-neural']).toMatchObject({
      hasPiperBinary: true,
      hasCachedLocalFiles: false,
      installedLocales: [],
    });

    // Uninstall when nothing is cached ignores ENOENT cleanly
    const emptyUninstall = await service.uninstallLocalVoices();
    expect(emptyUninstall.providers['local-neural'].hasCachedLocalFiles).toBe(false);

    // Populate cached model and cached binary inside cacheDir
    const modelsDir = path.join(cacheDir, 'models');
    const binPiperDir = path.join(cacheDir, 'bin', 'piper');
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.mkdirSync(binPiperDir, { recursive: true });
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx`), 'onnx');
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx.json`), '{}');
    fs.writeFileSync(path.join(binPiperDir, 'piper'), 'bin');

    const populatedStatus = service.getStatus();
    expect(populatedStatus.providers['local-neural']).toMatchObject({
      hasCachedLocalFiles: true,
      installedLocales: ['en'],
    });

    // Uninstall removes models and bin inside cacheDir, leaves config & outside files untouched
    const afterUninstall = await service.uninstallLocalVoices();
    expect(afterUninstall.providers['local-neural']).toMatchObject({
      hasCachedLocalFiles: false,
      installedLocales: [],
    });
    expect(fs.existsSync(modelsDir)).toBe(false);
    expect(fs.existsSync(path.join(cacheDir, 'bin'))).toBe(false);
    expect(fs.existsSync(outsideSentinel)).toBe(true);
    expect(fs.readFileSync(outsideSentinel, 'utf8')).toBe('important user file');
    expect(fs.existsSync(configStore.configPath)).toBe(true);
    expect(configStore.load().enabled).toBe(true);
  });

  it('requires both .onnx and .onnx.json to mark a Piper voice as installed', () => {
    const { configStore, cacheDir } = setupTestEnv();
    const modelsDir = path.join(cacheDir, 'models');
    fs.mkdirSync(modelsDir, { recursive: true });

    // Only .onnx without .onnx.json -> NOT installed
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx`), 'onnx-only');

    const service = createVoiceService({
      configStore,
      cacheDir,
      whichImpl: (cmd) => (cmd === 'piper' ? '/usr/bin/piper' : null),
    });

    const partialStatus = service.getStatus();
    expect(partialStatus.providers['local-neural']).toMatchObject({
      available: false,
      installedLocales: [],
      hasCachedLocalFiles: true,
    });
    expect(
      partialStatus.voices.find((v) => v.id === CURATED_PIPER_VOICES.en.id)?.installed,
    ).toBe(false);

    // Adding matching .onnx.json marks the voice as installed
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx.json`), '{}');
    const fullStatus = service.getStatus();
    expect(fullStatus.providers['local-neural']).toMatchObject({
      available: true,
      installedLocales: ['en'],
    });
    expect(fullStatus.voices.find((v) => v.id === CURATED_PIPER_VOICES.en.id)?.installed).toBe(
      true,
    );
  });

  it('attaches stdin error handler to survive EPIPE and always calls stdin.end() even when stdinText is omitted', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    const modelsDir = path.join(cacheDir, 'models');
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx`), 'onnx');
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx.json`), '{}');

    const stdinEndCounts: Array<{ command: string; ended: boolean }> = [];

    const spawnImpl = ((command: string, args: readonly string[] = []) => {
      const child = new EventEmitter() as EventEmitter & {
        stdin: PassThrough;
        stdout: PassThrough;
        stderr: PassThrough;
      };
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();

      let ended = false;
      const origEnd = child.stdin.end.bind(child.stdin);
      child.stdin.end = ((...endArgs: unknown[]) => {
        ended = true;
        stdinEndCounts.push({ command, ended: true });
        return origEnd(...(endArgs as []));
      }) as typeof child.stdin.end;

      if (command === '/usr/local/bin/piper') {
        // Simulate child exiting immediately and emitting EPIPE on stdin write.
        queueMicrotask(() => {
          const epipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
          child.stdin.emit('error', epipe);
          child.stderr.write('piper exited early');
          child.stdout.end();
          child.stderr.end();
          child.emit('close', 1);
        });
      } else if (command === '/usr/local/bin/whisper') {
        const outDir = args[args.indexOf('--output_dir') + 1]!;
        child.stdin.on('finish', () => {
          expect(ended).toBe(true);
          fs.writeFileSync(path.join(outDir, 'input.txt'), 'ok from whisper');
          child.stdout.end();
          child.stderr.end();
          child.emit('close', 0);
        });
      }

      return child;
    }) as unknown as SpawnImpl;

    const service = createVoiceService({
      configStore,
      cacheDir,
      spawnImpl,
      whichImpl: (cmd) => {
        if (cmd === 'piper') return '/usr/local/bin/piper';
        if (cmd === 'whisper') return '/usr/local/bin/whisper';
        return null;
      },
    });

    // EPIPE on child.stdin must be handled without throwing an uncaught stream error
    await expect(
      service.synthesizeSpeech({ text: 'Trigger epipe', locale: 'en' }),
    ).rejects.toThrow(/piper failed \(piper exited early\)/);

    // Whisper omits stdinText, yet child.stdin.end() must still be called
    const stt = await service.transcribeSpeech({
      audioBase64: bytesToBase64(new Uint8Array([1, 2, 3, 4])),
      mimeType: 'audio/wav',
      locale: 'en',
    });
    expect(stt.text).toBe('ok from whisper');
    expect(stdinEndCounts).toEqual([
      { command: '/usr/local/bin/piper', ended: true },
      { command: '/usr/local/bin/whisper', ended: true },
    ]);
  });

  it('hardens localEndpointUrl against SSRF redirects and tampered voice.json on disk', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    configStore.update({
      provider: 'local-neural',
      localEndpointUrl: 'http://127.0.0.1:8880/v1',
    });

    const seenInits: Array<{ url: string; redirect?: RequestRedirect }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      seenInits.push({ url, ...(init?.redirect ? { redirect: init.redirect } : {}) });
      if (url.endsWith('/audio/speech')) {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        });
      }
      return new Response(JSON.stringify({ text: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const service = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl,
      whichImpl: () => null,
    });

    await service.synthesizeSpeech({ text: 'Hello', locale: 'en' });
    await service.transcribeSpeech({
      audioBase64: bytesToBase64(new Uint8Array([1, 2])),
      mimeType: 'audio/wav',
      locale: 'en',
    });

    expect(seenInits).toEqual([
      { url: 'http://127.0.0.1:8880/v1/audio/speech', redirect: 'error' },
      { url: 'http://127.0.0.1:8880/v1/audio/transcriptions', redirect: 'error' },
    ]);

    // Simulate manual tampering of voice.json on disk bypassing configStore.update()
    const tampered = {
      ...configStore.load(),
      localEndpointUrl: 'http://169.254.169.254/latest',
    };
    fs.writeFileSync(configStore.configPath, JSON.stringify(tampered), 'utf8');

    const fetchSpy = vi.fn(fetchImpl);
    const tamperedService = createVoiceService({
      configStore,
      cacheDir,
      fetchImpl: fetchSpy,
      whichImpl: () => null,
    });

    await expect(
      tamperedService.synthesizeSpeech({ text: 'Hello', locale: 'en' }),
    ).rejects.toThrow(/loopback/i);
    await expect(
      tamperedService.transcribeSpeech({
        audioBase64: bytesToBase64(new Uint8Array([1, 2])),
        mimeType: 'audio/wav',
        locale: 'en',
      }),
    ).rejects.toThrow(/loopback/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('verifies optional sha256 integrity in downloadToFile before atomic rename', async () => {
    const { dir } = setupTestEnv();
    const payload = new Uint8Array([10, 20, 30, 40, 50]);
    const validSha256 = crypto.createHash('sha256').update(payload).digest('hex');

    const fetchImpl: typeof fetch = async () =>
      new Response(payload, { status: 200 });

    const validDest = path.join(dir, 'downloads', 'good.bin');
    await downloadToFile(fetchImpl, 'https://example.test/good.bin', validDest, {
      sha256: validSha256.toUpperCase(),
    });
    expect(new Uint8Array(fs.readFileSync(validDest))).toEqual(payload);

    const badDest = path.join(dir, 'downloads', 'bad.bin');
    await expect(
      downloadToFile(fetchImpl, 'https://example.test/bad.bin', badDest, {
        sha256: '0'.repeat(64),
      }),
    ).rejects.toThrow(/integrity check failed/i);
    expect(fs.existsSync(badDest)).toBe(false);
    expect(fs.readdirSync(path.join(dir, 'downloads'))).toEqual(['good.bin']);
  });

  it('kills hanging child processes and rejects after spawnTimeoutMs', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    const modelsDir = path.join(cacheDir, 'models');
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx`), 'onnx');
    fs.writeFileSync(path.join(modelsDir, `${CURATED_PIPER_VOICES.en.id}.onnx.json`), '{}');

    const killCalls: Array<string | number | undefined> = [];
    const hangingSpawn = (() => {
      const child = new EventEmitter() as EventEmitter & {
        stdin: PassThrough;
        stdout: PassThrough;
        stderr: PassThrough;
        kill: (signal?: NodeJS.Signals | number) => boolean;
      };
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.kill = (signal?: NodeJS.Signals | number) => {
        killCalls.push(signal);
        return true;
      };
      return child;
    }) as unknown as SpawnImpl;

    const service = createVoiceService({
      configStore,
      cacheDir,
      spawnImpl: hangingSpawn,
      whichImpl: (cmd) => (cmd === 'piper' ? '/usr/local/bin/piper' : null),
      spawnTimeoutMs: 25,
    });

    await expect(
      service.synthesizeSpeech({ text: 'Hang forever', locale: 'en' }),
    ).rejects.toThrow(/timed out after 25ms/i);
    expect(killCalls).toEqual(['SIGKILL']);
  });

  it('rejects cross-provider voice IDs (Piper, Web Speech, OpenAI/ElevenLabs mismatch) in Cloud BYOK and falls back cleanly', async () => {
    const { configStore, cacheDir } = setupTestEnv();
    configStore.update({
      provider: 'cloud-byok',
      cloudVendor: 'openai',
      openAiApiKey: 'sk-test-openai',
      elevenLabsApiKey: 'el-test-key',
    });

    const openAiVoicesSent: string[] = [];
    const elevenLabsUrls: string[] = [];
    const audioOut = new Uint8Array([0x49, 0x44, 0x33, 0x04]);

    const service = createVoiceService({
      configStore,
      cacheDir,
      whichImpl: () => null,
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === 'https://api.openai.com/v1/audio/speech') {
          const body = JSON.parse(init?.body as string) as { voice: string };
          openAiVoicesSent.push(body.voice);
        } else if (url.startsWith('https://api.elevenlabs.io/v1/text-to-speech/')) {
          elevenLabsUrls.push(url);
        }
        return new Response(audioOut, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        });
      },
    });

    // Piper, Web Speech, and ElevenLabs voices stored in voiceByLocale must NOT leak to OpenAI
    for (const foreignVoice of [
      CURATED_PIPER_VOICES.en.id,
      'web-speech-en',
      ELEVENLABS_VOICES[1].id,
    ]) {
      configStore.update({ cloudVendor: 'openai', voiceByLocale: { en: foreignVoice } });
      await service.synthesizeSpeech({ text: 'OpenAI fallback check', locale: 'en' });
    }
    expect(openAiVoicesSent).toEqual([OPENAI_VOICES[0], OPENAI_VOICES[0], OPENAI_VOICES[0]]);

    // Explicit valid OpenAI voiceId overrides invalid stored voice; invalid explicit voiceId falls back to valid stored voice
    configStore.update({ cloudVendor: 'openai', voiceByLocale: { en: CURATED_PIPER_VOICES.en.id } });
    await service.synthesizeSpeech({ text: 'Valid explicit', locale: 'en', voiceId: 'shimmer' });
    configStore.update({ cloudVendor: 'openai', voiceByLocale: { en: 'nova' } });
    await service.synthesizeSpeech({
      text: 'Invalid explicit falls back to stored',
      locale: 'en',
      voiceId: 'web-speech-en',
    });
    expect(openAiVoicesSent.slice(3)).toEqual(['shimmer', 'nova']);

    // Piper, Web Speech, and OpenAI voices stored in voiceByLocale must NOT leak to ElevenLabs
    for (const foreignVoice of [
      CURATED_PIPER_VOICES.en.id,
      'web-speech-en',
      'nova',
    ]) {
      configStore.update({ cloudVendor: 'elevenlabs', voiceByLocale: { en: foreignVoice } });
      await service.synthesizeSpeech({ text: 'ElevenLabs fallback check', locale: 'en' });
    }
    expect(elevenLabsUrls).toEqual([
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICES[0].id}`,
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICES[0].id}`,
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICES[0].id}`,
    ]);

    // Switching from an OpenAI voice to ElevenLabs and back isolates defaults cleanly
    configStore.update({ cloudVendor: 'elevenlabs', voiceByLocale: { fr: 'nova' } });
    await service.synthesizeSpeech({ text: 'Switch to ElevenLabs', locale: 'fr' });
    configStore.update({ cloudVendor: 'openai', voiceByLocale: { fr: ELEVENLABS_VOICES[2].id } });
    await service.synthesizeSpeech({ text: 'Switch back to OpenAI', locale: 'fr' });

    expect(elevenLabsUrls[3]).toBe(
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICES[0].id}`,
    );
    expect(openAiVoicesSent[5]).toBe(OPENAI_VOICES[0]);
  });
});

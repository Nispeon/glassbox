import { describe, expect, it, vi } from 'vitest';
import {
  ChatMessageSchema,
  CodeWalkthroughStopSpecSchema,
  DEFAULT_AUTO_PLAY_BEAT_MS,
  DEFAULT_VOICE_CONFIG,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  VoiceConfigSchema,
  WalkthroughStepSpecSchema,
  applyVoiceConfigUpdate,
  base64ToBytes,
  bytesToBase64,
  clampVoiceRate,
  createVoiceController,
  encodeWavPcm16,
  resolveChatReplyNarration,
  resolveCodeStopNarration,
  resolveStepNarration,
  stripMarkdownForSpeech,
  toVoicePublicConfig,
  type VoiceClock,
  type VoiceSttProvider,
  type VoiceTtsProvider,
} from '../../src/core/index.js';

function createFakeClock() {
  let nextId = 1;
  const timers = new Map<number, { delay: number; fn: () => void }>();

  const clock: VoiceClock = {
    setTimeout(fn, ms) {
      const id = nextId++;
      timers.set(id, { delay: ms, fn });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id as number);
    },
  };

  function flushAll(): void {
    const entries = Array.from(timers.entries());
    for (const [id, entry] of entries) {
      if (!timers.has(id)) continue;
      timers.delete(id);
      entry.fn();
    }
  }

  function pendingCount(): number {
    return timers.size;
  }

  function lastDelay(): number | undefined {
    const vals = Array.from(timers.values());
    return vals.at(-1)?.delay;
  }

  return { clock, flushAll, pendingCount, lastDelay };
}

function createControllableTts() {
  const requests: Array<{
    text: string;
    locale: string;
    rate: number;
    voiceId?: string;
    signal: AbortSignal;
    resolve: () => void;
    reject: (err: unknown) => void;
  }> = [];
  let stopCalls = 0;

  const provider: VoiceTtsProvider = {
    speak(req) {
      return new Promise<void>((resolve, reject) => {
        const entry = {
          text: req.text,
          locale: req.locale,
          rate: req.rate,
          ...(req.voiceId !== undefined ? { voiceId: req.voiceId } : {}),
          signal: req.signal,
          resolve,
          reject,
        };
        requests.push(entry);
        req.signal.addEventListener(
          'abort',
          () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          },
          { once: true },
        );
      });
    },
    stop() {
      stopCalls += 1;
    },
  };

  return {
    provider,
    requests,
    get stopCalls() {
      return stopCalls;
    },
  };
}

function createControllableStt() {
  let stopListeningCalls = 0;
  let current: {
    locale: string;
    signal: AbortSignal;
    onListeningStart?: () => void;
    onTranscribingStart?: () => void;
    resolve: (text: string) => void;
    reject: (err: unknown) => void;
  } | null = null;

  const provider: VoiceSttProvider = {
    listenAndTranscribe(req) {
      return new Promise<string>((resolve, reject) => {
        current = {
          locale: req.locale,
          signal: req.signal,
          ...(req.onListeningStart ? { onListeningStart: req.onListeningStart } : {}),
          ...(req.onTranscribingStart ? { onTranscribingStart: req.onTranscribingStart } : {}),
          resolve,
          reject,
        };
        req.signal.addEventListener(
          'abort',
          () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          },
          { once: true },
        );
      });
    },
    stopListening() {
      stopListeningCalls += 1;
      current?.onTranscribingStart?.();
    },
  };

  return {
    provider,
    get current() {
      return current;
    },
    get stopListeningCalls() {
      return stopListeningCalls;
    },
  };
}

describe('voice schemas and config helpers', () => {
  it('validates optional narration fields on step, code stop, and chat message schemas', () => {
    const step = WalkthroughStepSpecSchema.parse({
      id: 's1',
      title: 'Open page',
      headline: 'Loads home',
      narration: '  Let us open the home page.  ',
      action: { type: 'goto', url: '/' },
    });
    expect(step.narration).toBe('Let us open the home page.');

    expect(() =>
      WalkthroughStepSpecSchema.parse({
        id: 's2',
        title: 'Blank narration',
        headline: 'Loads',
        narration: '   ',
        action: { type: 'goto', url: '/' },
      }),
    ).toThrow();

    const stop = CodeWalkthroughStopSpecSchema.parse({
      id: 'cw1',
      title: 'Stop 1',
      summary: 'Adds validation',
      narration: 'Here we validate input.',
      hunks: [{ file: 'src/a.ts' }],
    });
    expect(stop.narration).toBe('Here we validate input.');

    const chat = ChatMessageSchema.parse({
      id: 'm1',
      sender: 'agent',
      text: '**Done**',
      narration: 'All done.',
      timestamp: 123,
    });
    expect(chat.narration).toBe('All done.');
  });

  it('builds default config with enabled: false, masks secrets in public config, and updates/clears keys', () => {
    expect(DEFAULT_VOICE_CONFIG.enabled).toBe(false);
    expect(DEFAULT_VOICE_CONFIG.provider).toBe('local-neural');
    expect(DEFAULT_VOICE_CONFIG.rate).toBe(1);
    expect(DEFAULT_VOICE_CONFIG.autoPlayBeatMs).toBe(DEFAULT_AUTO_PLAY_BEAT_MS);
    expect(clampVoiceRate(0.2)).toBe(VOICE_RATE_MIN);
    expect(clampVoiceRate(4.5)).toBe(VOICE_RATE_MAX);

    const parsed = VoiceConfigSchema.parse({
      openAiApiKey: 'sk-test-123',
      rate: 9,
    });
    expect(parsed.enabled).toBe(false);
    expect(parsed.rate).toBe(VOICE_RATE_MAX);

    const pub = toVoicePublicConfig(parsed);
    expect(pub.enabled).toBe(false);
    expect(pub.hasOpenAiKey).toBe(true);
    expect(pub.hasElevenLabsKey).toBe(false);
    expect('openAiApiKey' in pub).toBe(false);
    expect('elevenLabsApiKey' in pub).toBe(false);

    const updated = applyVoiceConfigUpdate(parsed, {
      enabled: true,
      provider: 'cloud-byok',
      cloudVendor: 'elevenlabs',
      openAiApiKey: '',
      elevenLabsApiKey: 'el-key-999',
      voiceByLocale: { fr: 'fr_FR-siwis-medium' },
      rate: 0.4,
    });
    expect(updated.enabled).toBe(true);
    expect(toVoicePublicConfig(updated).enabled).toBe(true);
    expect(updated.provider).toBe('cloud-byok');
    expect(updated.cloudVendor).toBe('elevenlabs');
    expect(updated.openAiApiKey).toBeUndefined();
    expect(updated.elevenLabsApiKey).toBe('el-key-999');
    expect(updated.voiceByLocale).toEqual({ en: '', fr: 'fr_FR-siwis-medium', es: '' });
    expect(updated.rate).toBe(VOICE_RATE_MIN);

    const disabled = applyVoiceConfigUpdate(updated, { enabled: false });
    expect(disabled.enabled).toBe(false);
    expect(toVoicePublicConfig(disabled).enabled).toBe(false);

    const cleared = applyVoiceConfigUpdate(updated, { elevenLabsApiKey: null });
    expect(cleared.elevenLabsApiKey).toBeUndefined();
    expect(toVoicePublicConfig(cleared).hasElevenLabsKey).toBe(false);
  });
});

describe('narration helpers and Markdown stripping', () => {
  it('strips markdown formatting cleanly without mangling snake_case identifiers', () => {
    const md = [
      '### Checkout Summary',
      '- Hit **POST** [API Docs](https://example.com/docs) with `SAVE20`',
      '> Note: keeps `gb_demo_session` intact and _highlighted_.',
      '',
      '```json',
      '{ "valid": true }',
      '```',
      '',
      '| Step | Result |',
      '| --- | --- |',
      '| Promo | Applied |',
    ].join('\n');

    expect(stripMarkdownForSpeech(md)).toBe(
      'Checkout Summary Hit POST API Docs with SAVE20 Note: keeps gb_demo_session intact and highlighted. Step Result Promo Applied',
    );
  });

  it('prefers explicit narration and falls back to stripped markdown for steps, stops, and replies', () => {
    expect(
      resolveStepNarration({
        narration: '  Spoken step script.  ',
        headline: '**Bold** `headline`',
      }),
    ).toBe('Spoken step script.');
    expect(
      resolveStepNarration({
        headline: 'Clicks **Apply promo** via [endpoint](https://local.test)',
      }),
    ).toBe('Clicks Apply promo via endpoint');

    expect(
      resolveCodeStopNarration({
        narration: 'Spoken code stop.',
        summary: 'Updates `server.mjs`',
      }),
    ).toBe('Spoken code stop.');
    expect(
      resolveCodeStopNarration({
        summary: 'Normalizes `promoCode` with **trim**',
      }),
    ).toBe('Normalizes promoCode with trim');

    expect(
      resolveChatReplyNarration({
        narration: 'Yes, it applies twenty percent off.',
        text: 'POST `/api/promo` returns `200 OK`.\n```json\n{"discount":20}\n```',
      }),
    ).toBe('Yes, it applies twenty percent off.');
    expect(
      resolveChatReplyNarration({
        text: 'POST `/api/promo` returns `200 OK`.\n```json\n{"discount":20}\n```',
      }),
    ).toBe('POST /api/promo returns 200 OK.');
  });
});

describe('encodeWavPcm16 and pure JS base64 helpers', () => {
  it('encodes valid 44-byte RIFF/WAVE PCM16 mono headers and clamps samples', () => {
    const samples = new Float32Array([0, 1, -1, 2.5, -2.5, Number.NaN]);
    const wav = encodeWavPcm16(samples, 16_000);

    expect(wav.byteLength).toBe(44 + samples.length * 2);

    const ascii = (start: number, len: number) =>
      String.fromCharCode(...wav.slice(start, start + len));
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

    expect(ascii(0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + samples.length * 2);
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples.length * 2);

    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
    expect(view.getInt16(50, true)).toBe(32767);
    expect(view.getInt16(52, true)).toBe(-32768);
    expect(view.getInt16(54, true)).toBe(0);
  });

  it('round-trips arbitrary byte arrays via bytesToBase64 and base64ToBytes', () => {
    for (const length of [0, 1, 2, 3, 4, 37, 4097]) {
      const input = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        input[i] = (i * 73 + 19) & 0xff;
      }
      const b64 = bytesToBase64(input);
      expect(base64ToBytes(b64)).toEqual(input);
    }

    expect(() => base64ToBytes('abc')).toThrow();
    expect(() => base64ToBytes('ab$d')).toThrow();
  });
});

describe('createVoiceController state machine', () => {
  it('speaks, cancels prior active playback, clamps rate, and skips when muted or empty', async () => {
    const tts = createControllableTts();
    const controller = createVoiceController({ tts: tts.provider, initialRate: 1.4 });
    const seenStates: string[] = [];
    controller.subscribe((snap) => seenStates.push(snap.state));

    const firstPromise = controller.speak('First step', 'en', { voiceId: 'en-amy' });
    expect(controller.getSnapshot()).toMatchObject({
      state: 'speaking',
      currentText: 'First step',
      rate: 1.4,
    });
    expect(tts.requests[0]).toMatchObject({
      text: 'First step',
      locale: 'en',
      rate: 1.4,
      voiceId: 'en-amy',
    });

    // Starting a second speak immediately aborts the first
    const secondPromise = controller.speak('Second step', 'fr');
    expect(tts.requests[0]?.signal.aborted).toBe(true);
    expect(tts.stopCalls).toBe(1);
    expect(await firstPromise).toBe(false);

    tts.requests[1]!.resolve();
    expect(await secondPromise).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({
      state: 'idle',
      currentText: null,
      error: null,
    });

    // Rate clamping
    controller.setRate(3.0);
    expect(controller.getSnapshot().rate).toBe(VOICE_RATE_MAX);
    controller.setRate(0.1);
    expect(controller.getSnapshot().rate).toBe(VOICE_RATE_MIN);

    // Muted & empty text return false immediately
    expect(await controller.speak('   ', 'en')).toBe(false);
    controller.setMuted(true);
    expect(await controller.speak('Should not speak', 'en')).toBe(false);
    expect(tts.requests).toHaveLength(2);
    expect(seenStates).toContain('speaking');
    expect(seenStates.at(-1)).toBe('idle');
  });

  it('chains Auto-Play narrations across steps with beat delay and stops cleanly on last step', async () => {
    const tts = createControllableTts();
    const fakeClock = createFakeClock();
    const onAdvance = vi.fn();

    const controller = createVoiceController({
      tts: tts.provider,
      clock: fakeClock.clock,
      autoPlayBeatMs: 600,
      onAdvance,
    });

    controller.startAutoPlay();
    expect(controller.getSnapshot().autoPlayActive).toBe(true);

    const step1 = controller.narrateAndMaybeAdvance('Step one', 'en', { hasNext: true });
    tts.requests[0]!.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(onAdvance).not.toHaveBeenCalled();
    expect(fakeClock.pendingCount()).toBe(1);
    expect(fakeClock.lastDelay()).toBe(600);

    fakeClock.flushAll();
    await step1;
    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().autoPlayActive).toBe(true);

    // Last step turns autoPlayActive off cleanly without advancing
    const lastStep = controller.narrateAndMaybeAdvance('Final step', 'en', { hasNext: false });
    tts.requests[1]!.resolve();
    await lastStep;

    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().autoPlayActive).toBe(false);
  });

  it('cancels active speech and pending auto-play beat timer immediately on interrupt or pauseAutoPlay', async () => {
    const tts = createControllableTts();
    const fakeClock = createFakeClock();
    const onAdvance = vi.fn();

    const controller = createVoiceController({
      tts: tts.provider,
      clock: fakeClock.clock,
      autoPlayBeatMs: 500,
      onAdvance,
    });

    // Interrupt while waiting in beat delay
    controller.startAutoPlay();
    const pendingNav = controller.narrateAndMaybeAdvance('Step one', 'en', { hasNext: true });
    tts.requests[0]!.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(fakeClock.pendingCount()).toBe(1);
    controller.pauseAutoPlay();
    await pendingNav;
    expect(fakeClock.pendingCount()).toBe(0);
    expect(onAdvance).not.toHaveBeenCalled();
    expect(controller.getSnapshot().autoPlayActive).toBe(false);

    // Interrupt mid-speech
    controller.startAutoPlay();
    const midSpeech = controller.narrateAndMaybeAdvance('Step two', 'en', { hasNext: true });
    controller.interrupt();
    await midSpeech;
    expect(tts.requests[1]?.signal.aborted).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({
      state: 'idle',
      autoPlayActive: false,
      currentText: null,
    });
    expect(onAdvance).not.toHaveBeenCalled();
  });

  it('handles Push-to-Talk lifecycle, interrupts active TTS, dispatches transcript, and recovers from errors', async () => {
    const tts = createControllableTts();
    const stt = createControllableStt();
    const transcripts: string[] = [];

    const controller = createVoiceController({
      tts: tts.provider,
      stt: stt.provider,
      awaitAgentOnTranscript: true,
      onTranscript: async (text) => {
        transcripts.push(text);
      },
    });

    // Start speaking, then trigger PTT (barge-in)
    controller.startAutoPlay();
    const speakPromise = controller.speak('Narration in progress', 'en');
    const pttPromise = controller.startPushToTalk('fr');
    expect(tts.requests[0]?.signal.aborted).toBe(true);
    expect(await speakPromise).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      state: 'listening',
      autoPlayActive: false,
    });
    expect(stt.current?.locale).toBe('fr');

    // Stop listening -> transcribing -> waiting_agent -> idle
    controller.stopPushToTalk();
    expect(stt.stopListeningCalls).toBe(1);
    expect(controller.getSnapshot().state).toBe('transcribing');

    stt.current!.resolve('  Explain the promo check  ');
    const result = await pttPromise;
    expect(result).toBe('Explain the promo check');
    expect(transcripts).toEqual(['Explain the promo check']);
    expect(controller.getSnapshot().state).toBe('idle');

    // STT failure sets error state and clearError resets back to idle
    const errPromise = controller.startPushToTalk('es');
    stt.current!.reject(new Error('Microphone permission denied'));
    expect(await errPromise).toBeNull();
    expect(controller.getSnapshot()).toMatchObject({
      state: 'error',
      error: 'Microphone permission denied',
    });

    controller.clearError();
    expect(controller.getSnapshot()).toMatchObject({
      state: 'idle',
      error: null,
    });

    // Non-abort TTS failure sets error state and clears autoPlayActive so toggleAutoPlay restarts cleanly
    controller.startAutoPlay();
    const badSpeak = controller.speak('Boom', 'en');
    tts.requests[1]!.reject(new Error('Synthesizer crashed'));
    expect(await badSpeak).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      state: 'error',
      autoPlayActive: false,
      error: 'Synthesizer crashed',
    });
    expect(controller.toggleAutoPlay()).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({
      state: 'idle',
      autoPlayActive: true,
      error: null,
    });
    controller.pauseAutoPlay();
  });

  it('does not let an aborted last-step narration clear autoPlayActive and cancels inter-step beat on mute without aborting STT', async () => {
    const tts = createControllableTts();
    const stt = createControllableStt();
    const fakeClock = createFakeClock();
    const onAdvance = vi.fn();

    const controller = createVoiceController({
      tts: tts.provider,
      stt: stt.provider,
      clock: fakeClock.clock,
      autoPlayBeatMs: 600,
      onAdvance,
    });

    // Overlapping narration: aborted hasNext: false must return before touching autoPlayActive
    controller.startAutoPlay();
    const abortedLast = controller.narrateAndMaybeAdvance('Old last step', 'en', {
      hasNext: false,
    });
    const nextStep = controller.narrateAndMaybeAdvance('New step 1', 'en', {
      hasNext: true,
    });
    await abortedLast;
    expect(controller.getSnapshot().autoPlayActive).toBe(true);

    // Resolve New step 1 -> enters 600ms inter-step beat; muting cancels the beat & autoAdvance
    tts.requests[1]!.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(fakeClock.pendingCount()).toBe(1);

    controller.setMuted(true);
    await nextStep;
    expect(fakeClock.pendingCount()).toBe(0);
    expect(onAdvance).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({
      muted: true,
      autoPlayActive: false,
      state: 'idle',
    });

    // Muting during active STT must NOT cancel push-to-talk
    controller.setMuted(false);
    const pttPromise = controller.startPushToTalk('en');
    expect(controller.getSnapshot().state).toBe('listening');
    controller.setMuted(true);
    expect(stt.current?.signal.aborted).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      muted: true,
      state: 'listening',
    });
    stt.current!.resolve('still listening');
    expect(await pttPromise).toBe('still listening');
  });

  it('catches async onTranscript and onAdvance rejections and prevents muted Auto-Play from getting stuck', async () => {
    const tts = createControllableTts();
    const stt = createControllableStt();
    const fakeClock = createFakeClock();

    // 1. Async onTranscript rejection when awaitAgentOnTranscript is falsy
    const fireAndForgetController = createVoiceController({
      tts: tts.provider,
      stt: stt.provider,
      awaitAgentOnTranscript: false,
      onTranscript: async () => {
        throw new Error('Failed to post transcript');
      },
    });

    const pttPromise = fireAndForgetController.startPushToTalk('en');
    stt.current!.resolve('Send this question');
    expect(await pttPromise).toBe('Send this question');

    // Wait for microtask rejection handler to run
    await vi.waitFor(() => {
      expect(fireAndForgetController.getSnapshot()).toMatchObject({
        state: 'error',
        currentText: null,
        error: 'Failed to post transcript',
      });
    });

    // 2. Async onAdvance rejection inside narrateAndMaybeAdvance
    const advanceErrorController = createVoiceController({
      tts: tts.provider,
      clock: fakeClock.clock,
      autoPlayBeatMs: 100,
      onAdvance: async () => {
        throw new Error('Advance IPC failed');
      },
    });

    advanceErrorController.startAutoPlay();
    const navPromise = advanceErrorController.narrateAndMaybeAdvance('Step one', 'en', {
      hasNext: true,
    });
    tts.requests[0]!.resolve();
    await Promise.resolve();
    await Promise.resolve();
    fakeClock.flushAll();
    await navPromise;

    expect(advanceErrorController.getSnapshot()).toMatchObject({
      state: 'error',
      autoPlayActive: false,
      currentText: null,
      error: 'Advance IPC failed',
    });

    // 3. Muted Auto-Play cannot activate or get stuck true
    const onAdvanceSpy = vi.fn();
    const mutedController = createVoiceController({
      tts: tts.provider,
      initialMuted: true,
      onAdvance: onAdvanceSpy,
    });

    mutedController.startAutoPlay();
    expect(mutedController.getSnapshot().autoPlayActive).toBe(false);
    expect(mutedController.toggleAutoPlay()).toBe(false);
    expect(mutedController.getSnapshot().autoPlayActive).toBe(false);

    await mutedController.narrateAndMaybeAdvance('Should remain silent', 'en', { hasNext: true });
    expect(mutedController.getSnapshot().autoPlayActive).toBe(false);
    expect(onAdvanceSpy).not.toHaveBeenCalled();
    expect(tts.requests).toHaveLength(1);
  });

  it('prevents Auto-Play stall when tts is absent or narration text is empty after markdown stripping', async () => {
    const fakeClock = createFakeClock();

    // 1. Auto-Play enabled without options.tts resets autoPlayActive to false
    const noTtsAdvance = vi.fn();
    const noTtsController = createVoiceController({
      clock: fakeClock.clock,
      onAdvance: noTtsAdvance,
    });
    noTtsController.startAutoPlay();
    expect(noTtsController.getSnapshot().autoPlayActive).toBe(true);

    await noTtsController.narrateAndMaybeAdvance('Step one', 'en', { hasNext: true });
    expect(noTtsController.getSnapshot()).toMatchObject({
      state: 'idle',
      currentText: null,
      autoPlayActive: false,
    });
    expect(noTtsAdvance).not.toHaveBeenCalled();
    expect(fakeClock.pendingCount()).toBe(0);

    // 2. Auto-Play enabled with empty text (e.g. fenced-code-only content) and hasNext: true waits beat & advances
    const tts = createControllableTts();
    const emptyTextAdvance = vi.fn();
    const emptyController = createVoiceController({
      tts: tts.provider,
      clock: fakeClock.clock,
      autoPlayBeatMs: 400,
      onAdvance: emptyTextAdvance,
    });

    const codeOnlySpeech = stripMarkdownForSpeech('```ts\nconst x = 1;\n```');
    expect(codeOnlySpeech).toBe('');

    emptyController.startAutoPlay();
    const advanceNav = emptyController.narrateAndMaybeAdvance(codeOnlySpeech, 'en', {
      hasNext: true,
    });
    expect(tts.requests).toHaveLength(0);
    expect(fakeClock.pendingCount()).toBe(1);
    expect(fakeClock.lastDelay()).toBe(400);
    expect(emptyTextAdvance).not.toHaveBeenCalled();

    fakeClock.flushAll();
    await advanceNav;
    expect(emptyTextAdvance).toHaveBeenCalledTimes(1);
    expect(emptyController.getSnapshot().autoPlayActive).toBe(true);

    // 3. Auto-Play enabled with empty text and hasNext: false resets autoPlayActive to false
    await emptyController.narrateAndMaybeAdvance('   ', 'en', { hasNext: false });
    expect(emptyController.getSnapshot()).toMatchObject({
      state: 'idle',
      currentText: null,
      autoPlayActive: false,
    });
    expect(emptyTextAdvance).toHaveBeenCalledTimes(1);
    expect(fakeClock.pendingCount()).toBe(0);
  });
});

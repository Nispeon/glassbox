// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WalkthroughPlan, WalkthroughSessionState } from '../../src/core/types.js';
import type {
  VoiceClock,
  VoiceRuntimeStatus,
  VoiceSttProvider,
  VoiceTtsProvider,
} from '../../src/core/voice.js';
import { App } from '../../src/renderer/App.js';
import { en } from '../../src/renderer/i18n/locales/en.js';
import { es } from '../../src/renderer/i18n/locales/es.js';
import { fr } from '../../src/renderer/i18n/locales/fr.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';
import { createBrowserVoiceAdapters } from '../../src/renderer/voice/browser-voice.js';

function makePlan(): WalkthroughPlan {
  return {
    title: 'Voice Walkthrough Test Plan',
    summary: 'Exercises voice controls in Live and Code modes.',
    baseUrl: 'http://localhost:3000',
    diagram: {
      title: 'Architecture',
      nodes: [
        { id: 'ui', label: 'Checkout UI', layer: 'browser' },
        { id: 'api', label: 'POST /api/promo', layer: 'api' },
      ],
      edges: [{ id: 'e1', from: 'ui', to: 'api', label: 'POST /api/promo' }],
    },
    steps: [
      {
        id: 'step-1',
        title: 'Open checkout',
        headline: 'Opens checkout page.',
        narration: 'Step one opens the checkout page and loads cart totals.',
        action: { type: 'goto', url: '/checkout' },
        activePath: { activeNodes: ['ui'], activeEdges: [] },
      },
      {
        id: 'step-2',
        title: 'Apply promo',
        headline: 'Applies SAVE20 promo code.',
        narration: 'Step two applies the SAVE20 promo code.',
        action: {
          type: 'fill',
          locator: { by: 'label', label: 'Promo code' },
          value: 'SAVE20',
        },
        activePath: { activeNodes: ['ui', 'api'], activeEdges: ['e1'] },
      },
    ],
  };
}

function makeSession(overrides: Partial<WalkthroughSessionState> = {}): WalkthroughSessionState {
  const plan = makePlan();
  return {
    sessionId: 'sess-voice-1',
    plan,
    steps: plan.steps.map((spec) => ({ spec, status: 'pending' })),
    currentStepIndex: -1,
    viewingSnapshotIndex: null,
    agentState: 'waiting',
    chat: [
      {
        id: 'msg-hist-1',
        sender: 'agent',
        text: 'Historical agent greeting that must not auto-play on mount.',
        timestamp: 1_700_000_000_000,
      },
    ],
    liveUrl: plan.baseUrl,
    codeWalkthrough: {
      plan: {
        title: 'Checkout Diff',
        stops: [
          {
            id: 'stop-1',
            title: 'Validate promo code',
            summary: 'Normalizes promo codes before lookup.',
            narration: 'Stop one normalizes promo codes before database lookup.',
            hunks: [{ file: 'src/promo.ts', startLine: 1, endLine: 4 }],
          },
          {
            id: 'stop-2',
            title: 'Update order total',
            summary: 'Subtracts discount from subtotal.',
            narration: 'Stop two subtracts the discount from the order subtotal.',
            hunks: [{ file: 'src/order.ts', startLine: 10, endLine: 14 }],
          },
        ],
      },
      stops: [
        {
          id: 'stop-1',
          title: 'Validate promo code',
          tag: 'key-change',
          summary: 'Normalizes promo codes before lookup.',
          narration: 'Stop one normalizes promo codes before database lookup.',
          hunks: [
            {
              file: 'src/promo.ts',
              status: 'modified',
              source: 'git-diff',
              hunks: [
                {
                  header: '@@ -1,2 +1,3 @@',
                  oldStart: 1,
                  oldLines: 2,
                  newStart: 1,
                  newLines: 3,
                  lines: [
                    { type: 'context', content: 'export function clean(code: string) {', oldLine: 1, newLine: 1 },
                    { type: 'add', content: '  return code.trim().toUpperCase();', newLine: 2 },
                    { type: 'context', content: '}', oldLine: 2, newLine: 3 },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'stop-2',
          title: 'Update order total',
          tag: 'context',
          summary: 'Subtracts discount from subtotal.',
          narration: 'Stop two subtracts the discount from the order subtotal.',
          hunks: [
            {
              file: 'src/order.ts',
              status: 'modified',
              source: 'git-diff',
              hunks: [
                {
                  header: '@@ -10,2 +10,3 @@',
                  oldStart: 10,
                  oldLines: 2,
                  newStart: 10,
                  newLines: 3,
                  lines: [
                    { type: 'context', content: 'function total(sub: number, off: number) {', oldLine: 10, newLine: 10 },
                    { type: 'add', content: '  return Math.max(0, sub - off);', newLine: 11 },
                    { type: 'context', content: '}', oldLine: 11, newLine: 12 },
                  ],
                },
              ],
            },
          ],
        },
      ],
      selectedStopIndex: 0,
      reviewedStopIds: [],
      uncoveredFiles: [],
      coverage: { totalFiles: 2, coveredFiles: 2 },
    },
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeDesktopVoiceStatus(overrides: Partial<VoiceRuntimeStatus> = {}): VoiceRuntimeStatus {
  return {
    isDesktop: true,
    config: {
      enabled: false,
      provider: 'local-neural',
      cloudVendor: 'openai',
      hasOpenAiKey: false,
      hasElevenLabsKey: false,
      localEndpointUrl: '',
      localTtsModel: '',
      localSttModel: '',
      voiceByLocale: { en: '', fr: '', es: '' },
      rate: 1,
      muted: false,
      autoPlay: false,
      readRepliesAloud: true,
      autoPlayBeatMs: 50,
    },
    providers: {
      'local-neural': {
        available: false,
        reason: 'No local Piper voice model installed yet.',
        installedLocales: [],
        hasPiperBinary: true,
        hasWhisperBinary: false,
        hasLocalEndpoint: false,
        hasCachedLocalFiles: false,
      },
      'cloud-byok': {
        available: false,
        reason: 'Add an OpenAI API key to use Cloud BYOK.',
      },
      'web-speech': {
        available: true,
      },
    },
    voices: [
      {
        id: 'en_US-lessac-medium',
        label: 'Lessac (English US — Piper)',
        locale: 'en',
        provider: 'local-neural',
        installed: false,
      },
      {
        id: 'alloy',
        label: 'OpenAI — Alloy',
        locale: 'en',
        provider: 'cloud-byok',
      },
      {
        id: 'web-speech-en',
        label: 'System Speech (English)',
        locale: 'en',
        provider: 'web-speech',
      },
    ],
    ...overrides,
  };
}

function makeEnabledVoiceStatus(overrides: Partial<VoiceRuntimeStatus> = {}): VoiceRuntimeStatus {
  const base = makeDesktopVoiceStatus(overrides);
  return {
    ...base,
    config: {
      ...base.config,
      enabled: true,
      ...(overrides.config ?? {}),
    },
  };
}

function createFakeTts() {
  const calls: Array<{
    text: string;
    locale: string;
    rate: number;
    voiceId?: string;
    aborted: boolean;
    resolve: () => void;
    reject: (err: unknown) => void;
  }> = [];
  let stopCount = 0;

  const tts: VoiceTtsProvider = {
    speak(req) {
      return new Promise<void>((resolve, reject) => {
        const entry = {
          text: req.text,
          locale: req.locale,
          rate: req.rate,
          ...(req.voiceId !== undefined ? { voiceId: req.voiceId } : {}),
          aborted: false,
          resolve,
          reject,
        };
        calls.push(entry);
        req.signal.addEventListener(
          'abort',
          () => {
            entry.aborted = true;
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          },
          { once: true },
        );
      });
    },
    stop() {
      stopCount += 1;
    },
  };

  return {
    tts,
    calls,
    getStopCount: () => stopCount,
  };
}

function createFakeStt() {
  const calls: Array<{
    locale: string;
    stopped: boolean;
    aborted: boolean;
    finishWith: (text: string) => void;
    failWith: (err: unknown) => void;
  }> = [];

  const stt: VoiceSttProvider = {
    listenAndTranscribe(req) {
      return new Promise<string>((resolve, reject) => {
        const entry = {
          locale: req.locale,
          stopped: false,
          aborted: false,
          finishWith: (text: string) => {
            req.onTranscribingStart?.();
            resolve(text);
          },
          failWith: (err: unknown) => reject(err),
        };
        calls.push(entry);
        req.onListeningStart?.();
        req.signal.addEventListener(
          'abort',
          () => {
            entry.aborted = true;
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          },
          { once: true },
        );
      });
    },
    stopListening() {
      const latest = calls.at(-1);
      if (latest) {
        latest.stopped = true;
      }
    },
  };

  return { stt, calls };
}

function createFakeClock() {
  let nextId = 1;
  const timers = new Map<number, () => void>();
  const clock: VoiceClock = {
    setTimeout(fn) {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id as number);
    },
  };

  function flushAll() {
    for (const [id, fn] of Array.from(timers.entries())) {
      timers.delete(id);
      fn();
    }
  }

  return { clock, flushAll, pendingCount: () => timers.size };
}

function createFakeApi(
  initialSession: WalkthroughSessionState,
  initialVoiceStatus: VoiceRuntimeStatus = makeEnabledVoiceStatus(),
) {
  let sessionState = structuredClone(initialSession);
  let voiceStatus = structuredClone(initialVoiceStatus);
  let sessionListener: ((s: WalkthroughSessionState) => void) | null = null;

  const api: GlassboxApi = {
    getActiveSession: vi.fn(async () => structuredClone(sessionState)),
    onSessionUpdate: vi.fn((cb) => {
      sessionListener = cb;
      return () => {
        if (sessionListener === cb) sessionListener = null;
      };
    }),
    runNextStep: vi.fn(async () => {
      const nextIdx = Math.min(sessionState.currentStepIndex + 1, sessionState.steps.length - 1);
      sessionState = {
        ...sessionState,
        currentStepIndex: nextIdx,
        steps: sessionState.steps.map((s, idx) =>
          idx === nextIdx ? { ...s, status: 'paused' } : s,
        ),
      };
      return structuredClone(sessionState);
    }),
    runStep: vi.fn(async (_sid, index) => {
      sessionState = {
        ...sessionState,
        currentStepIndex: index,
        steps: sessionState.steps.map((s, idx) =>
          idx === index ? { ...s, status: 'paused' } : s,
        ),
      };
      return structuredClone(sessionState);
    }),
    replayFromStart: vi.fn(async () => {
      sessionState = {
        ...sessionState,
        currentStepIndex: 0,
      };
      return structuredClone(sessionState);
    }),
    selectSnapshot: vi.fn(async (_sid, stepIndex) => {
      sessionState = { ...sessionState, viewingSnapshotIndex: stepIndex };
      return structuredClone(sessionState);
    }),
    returnToLive: vi.fn(async () => {
      sessionState = { ...sessionState, viewingSnapshotIndex: null };
      return structuredClone(sessionState);
    }),
    selectCodeStop: vi.fn(async (_sid, index) => {
      sessionState = {
        ...sessionState,
        codeWalkthrough: { ...sessionState.codeWalkthrough!, selectedStopIndex: index },
      };
      return structuredClone(sessionState);
    }),
    toggleCodeStopReviewed: vi.fn(async () => structuredClone(sessionState)),
    exportCodeWalkthrough: vi.fn(async () => ({ filename: 'out.md', content: '' })),
    postUserMessage: vi.fn(async (_sid, text) => {
      const msg = {
        id: `msg-user-${Date.now()}-${Math.random()}`,
        sender: 'user' as const,
        text,
        timestamp: 1_700_000_001_000,
      };
      sessionState = {
        ...sessionState,
        chat: [...sessionState.chat, msg],
      };
      return msg;
    }),
    sendStepErrorToAgent: vi.fn(async () => ({
      id: 'msg-err',
      sender: 'user' as const,
      text: 'Err',
      timestamp: 1_700_000_001_000,
    })),
    clearStepError: vi.fn(async () => structuredClone(sessionState)),
    endSession: vi.fn(async () => {
      sessionState = { ...sessionState, agentState: 'ended' };
      return structuredClone(sessionState);
    }),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
    getVoiceStatus: vi.fn(async (_opts?: { probeProviders?: boolean }) =>
      structuredClone(voiceStatus),
    ),
    updateVoiceConfig: vi.fn(async (patch) => {
      const nextOpenAi =
        patch.openAiApiKey === null
          ? false
          : typeof patch.openAiApiKey === 'string' && patch.openAiApiKey.trim().length > 0
            ? true
            : voiceStatus.config.hasOpenAiKey;
      const nextEleven =
        patch.elevenLabsApiKey === null
          ? false
          : typeof patch.elevenLabsApiKey === 'string' &&
              patch.elevenLabsApiKey.trim().length > 0
            ? true
            : voiceStatus.config.hasElevenLabsKey;

      voiceStatus = {
        ...voiceStatus,
        config: {
          ...voiceStatus.config,
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
          ...(patch.cloudVendor !== undefined ? { cloudVendor: patch.cloudVendor } : {}),
          hasOpenAiKey: nextOpenAi,
          hasElevenLabsKey: nextEleven,
          ...(patch.localEndpointUrl !== undefined
            ? { localEndpointUrl: patch.localEndpointUrl }
            : {}),
          ...(patch.localTtsModel !== undefined ? { localTtsModel: patch.localTtsModel } : {}),
          ...(patch.localSttModel !== undefined ? { localSttModel: patch.localSttModel } : {}),
          voiceByLocale: {
            ...voiceStatus.config.voiceByLocale,
            ...(patch.voiceByLocale ?? {}),
          },
          ...(patch.rate !== undefined ? { rate: patch.rate } : {}),
          ...(patch.muted !== undefined ? { muted: patch.muted } : {}),
          ...(patch.readRepliesAloud !== undefined
            ? { readRepliesAloud: patch.readRepliesAloud }
            : {}),
        },
      };
      voiceStatus.providers['cloud-byok'].available = nextOpenAi;
      return structuredClone(voiceStatus);
    }),
    installLocalVoice: vi.fn(async (locale) => {
      const installed = Array.from(
        new Set([...(voiceStatus.providers['local-neural'].installedLocales ?? []), locale]),
      );
      voiceStatus = {
        ...voiceStatus,
        providers: {
          ...voiceStatus.providers,
          'local-neural': {
            ...voiceStatus.providers['local-neural'],
            available: true,
            installedLocales: installed,
            hasCachedLocalFiles: true,
          },
        },
      };
      return structuredClone(voiceStatus);
    }),
    uninstallLocalVoices: vi.fn(async () => {
      voiceStatus = {
        ...voiceStatus,
        providers: {
          ...voiceStatus.providers,
          'local-neural': {
            ...voiceStatus.providers['local-neural'],
            available: false,
            installedLocales: [],
            hasCachedLocalFiles: false,
          },
        },
      };
      return structuredClone(voiceStatus);
    }),
  };

  return {
    api,
    emitSessionUpdate(next: WalkthroughSessionState) {
      sessionState = structuredClone(next);
      sessionListener?.(structuredClone(next));
    },
  };
}

describe('Glassbox Voice UI & Browser Adapters', () => {
  beforeEach(() => {
    window.localStorage?.clear?.();
    localStorage?.clear?.();
    document.documentElement.lang = 'en';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is strictly opt-in by default (enabled: false): renders single Voice button, ignores Alt+V & chat replies, and toggles cleanly ON/OFF', async () => {
    const user = userEvent.setup();
    const initial = makeSession({ currentStepIndex: 0 });
    const { api, emitSessionUpdate } = createFakeApi(initial, makeDesktopVoiceStatus());
    const fakeTts = createFakeTts();
    const fakeStt = createFakeStt();
    const getVoicesSpy = vi.fn(() => []);
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak: vi.fn(),
        cancel: vi.fn(),
        getVoices: getVoicesSpy,
      },
    });

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts, stt: fakeStt.stt }} />);

    // Only the single compact Voice opt-in button renders
    const settingsBtn = await screen.findByTestId('voice-settings-btn');
    expect(settingsBtn).toHaveTextContent(en.voice.optInButton);
    expect(screen.queryByTestId('voice-autoplay-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-speak-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-ptt-btn')).not.toBeInTheDocument();

    // Alt+V does nothing when disabled
    fireEvent.keyDown(document.body, { key: 'v', code: 'KeyV', altKey: true });
    expect(fakeStt.calls).toHaveLength(0);

    // Incoming agent reply does not auto-narrate when disabled
    act(() => {
      emitSessionUpdate({
        ...initial,
        chat: [
          ...initial.chat,
          {
            id: 'msg-agent-ignored',
            sender: 'agent',
            text: 'Silent reply while voice is off.',
            timestamp: 1_700_000_002_000,
          },
        ],
      });
    });
    expect(fakeTts.calls).toHaveLength(0);
    expect(getVoicesSpy).not.toHaveBeenCalled();

    // Open Voice Settings -> Test Voice is disabled until Master Toggle is flipped ON
    await user.click(settingsBtn);
    const dialog = await screen.findByRole('dialog', { name: en.voice.settingsDialogAriaLabel });
    const masterToggle = within(dialog).getByTestId('voice-master-toggle') as HTMLInputElement;
    expect(masterToggle.checked).toBe(false);
    expect(within(dialog).getByRole('button', { name: en.voice.testVoiceButton })).toBeDisabled();

    // hasCachedLocalFiles is false (even though hasPiperBinary is true) -> no uninstall button
    expect(within(dialog).queryByTestId('voice-uninstall-local-btn')).not.toBeInTheDocument();

    // Toggle Master Switch ON -> full controls appear and Alt+V becomes active
    await user.click(masterToggle);
    expect(api.updateVoiceConfig).toHaveBeenCalledWith({ enabled: true });
    await waitFor(() => {
      expect(masterToggle.checked).toBe(true);
      expect(within(dialog).getByRole('button', { name: en.voice.testVoiceButton })).toBeEnabled();
    });

    await user.click(within(dialog).getByRole('button', { name: en.voice.closeButton }));
    expect(screen.getByTestId('voice-autoplay-btn')).toBeInTheDocument();
    expect(screen.getByTestId('voice-speak-btn')).toBeInTheDocument();
    expect(screen.getByTestId('voice-ptt-btn')).toBeInTheDocument();

    // Start speaking, then turn Voice OFF -> immediately interrupts speech and hides full controls
    await user.click(screen.getByTestId('voice-speak-btn'));
    expect(fakeTts.calls).toHaveLength(1);
    expect(fakeTts.calls[0]?.aborted).toBe(false);

    await user.click(screen.getByTestId('voice-settings-btn'));
    const reopened = await screen.findByRole('dialog', { name: en.voice.settingsDialogAriaLabel });
    await user.click(within(reopened).getByTestId('voice-master-toggle'));
    expect(api.updateVoiceConfig).toHaveBeenCalledWith({ enabled: false });
    expect(fakeTts.calls[0]?.aborted).toBe(true);

    await user.click(within(reopened).getByRole('button', { name: en.voice.closeButton }));
    expect(screen.queryByTestId('voice-autoplay-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-speak-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-ptt-btn')).not.toBeInTheDocument();

    // Alt+V is inactive again
    fireEvent.keyDown(document.body, { key: 'v', code: 'KeyV', altKey: true });
    expect(fakeStt.calls).toHaveLength(0);
  });

  it('shows Remove local voice files only when hasCachedLocalFiles is true and calls uninstallLocalVoices', async () => {
    const user = userEvent.setup();
    const statusWithCachedFiles = makeEnabledVoiceStatus({
      providers: {
        'local-neural': {
          available: true,
          installedLocales: ['en'],
          hasPiperBinary: true,
          hasWhisperBinary: false,
          hasLocalEndpoint: false,
          hasCachedLocalFiles: true,
        },
        'cloud-byok': { available: false },
        'web-speech': { available: true },
      },
    });
    const { api } = createFakeApi(makeSession({ currentStepIndex: 0 }), statusWithCachedFiles);

    render(<App api={api} />);

    await user.click(await screen.findByTestId('voice-settings-btn'));
    const dialog = await screen.findByRole('dialog', { name: en.voice.settingsDialogAriaLabel });
    expect(within(dialog).getByText(/~\/\.cache\/glassbox\/voice\//)).toBeInTheDocument();

    const uninstallBtn = within(dialog).getByTestId('voice-uninstall-local-btn');
    await user.click(uninstallBtn);
    expect(api.uninstallLocalVoices).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(within(dialog).queryByTestId('voice-uninstall-local-btn')).not.toBeInTheDocument();
    });
  });

  it('renders VoiceControls in both Live Walkthrough TransportBar and CodeWalkthroughView header, and speaks current narration', async () => {
    const user = userEvent.setup();
    const { api } = createFakeApi(makeSession({ currentStepIndex: 0 }));
    const fakeTts = createFakeTts();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts }} />);

    // Live Walkthrough TransportBar voice controls
    const transportBar = await screen.findByRole('list', { name: /walkthrough steps/i });
    expect(transportBar).toBeInTheDocument();
    const voiceControls = screen.getByTestId('voice-controls');
    expect(voiceControls).toBeInTheDocument();

    // Historical chat message did not auto-play on mount
    expect(fakeTts.calls).toHaveLength(0);

    // Clicking Speak narrates step 1
    await user.click(screen.getByTestId('voice-speak-btn'));
    expect(fakeTts.calls).toHaveLength(1);
    expect(fakeTts.calls[0]?.text).toBe(
      'Step one opens the checkout page and loads cart totals.',
    );
    expect(screen.getByTestId('voice-speak-btn')).toHaveTextContent(en.voice.stopSpeakingButton);

    // Clicking Stop interrupts speech
    await user.click(screen.getByTestId('voice-speak-btn'));
    expect(fakeTts.calls[0]?.aborted).toBe(true);
    expect(fakeTts.getStopCount()).toBeGreaterThanOrEqual(1);

    // Switch to Code Walkthrough and verify VoiceControls in header
    await user.click(screen.getByRole('tab', { name: en.topBar.codeWalkthroughTab }));
    expect(await screen.findByTestId('code-stops-rail')).toBeInTheDocument();

    await user.click(screen.getByTestId('voice-speak-btn'));
    expect(fakeTts.calls).toHaveLength(2);
    expect(fakeTts.calls[1]?.text).toBe(
      'Stop one normalizes promo codes before database lookup.',
    );

    await act(async () => {
      fakeTts.calls[1]!.resolve();
    });
  });

  it('Code Walkthrough Auto-Play advances stops via selectCodeStop and diff selection interrupts playback', async () => {
    const user = userEvent.setup();
    const { api } = createFakeApi(makeSession({ currentStepIndex: 0 }));
    const fakeTts = createFakeTts();
    const fakeClock = createFakeClock();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts, clock: fakeClock.clock }} />);

    await user.click(await screen.findByRole('tab', { name: en.topBar.codeWalkthroughTab }));
    expect(await screen.findByTestId('code-stops-rail')).toBeInTheDocument();

    await user.click(screen.getByTestId('voice-autoplay-btn'));
    await waitFor(() => {
      expect(fakeTts.calls).toHaveLength(1);
    });
    expect(fakeTts.calls[0]?.text).toBe(
      'Stop one normalizes promo codes before database lookup.',
    );

    await act(async () => {
      fakeTts.calls[0]!.resolve();
    });
    await waitFor(() => {
      expect(fakeClock.pendingCount()).toBe(1);
    });
    await act(async () => {
      fakeClock.flushAll();
    });

    await waitFor(() => {
      expect(api.selectCodeStop).toHaveBeenCalledWith('sess-voice-1', 1);
      expect(fakeTts.calls).toHaveLength(2);
    });
    expect(fakeTts.calls[1]?.text).toBe(
      'Stop two subtracts the discount from the order subtotal.',
    );

    // Selecting a diff line interrupts active speech
    await user.click(screen.getByRole('button', { name: en.diffCard.selectNewLineAriaLabel(11) }));
    expect(fakeTts.calls[1]?.aborted).toBe(true);
  });

  it('Auto-Play narrates steps and auto-advances via fake TTS & timers, and manual navigation interrupts playback', async () => {
    const user = userEvent.setup();
    const { api } = createFakeApi(makeSession({ currentStepIndex: -1 }));
    const fakeTts = createFakeTts();
    const fakeClock = createFakeClock();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts, clock: fakeClock.clock }} />);

    const autoPlayBtn = await screen.findByTestId('voice-autoplay-btn');
    await user.click(autoPlayBtn);

    // Starts from -1 -> runs step 1 -> narrates step 1
    await waitFor(() => {
      expect(api.runNextStep).toHaveBeenCalledTimes(1);
      expect(fakeTts.calls).toHaveLength(1);
    });
    expect(fakeTts.calls[0]?.text).toBe(
      'Step one opens the checkout page and loads cart totals.',
    );

    // Finish step 1 narration -> schedules beat timer -> flush advances to step 2
    await act(async () => {
      fakeTts.calls[0]!.resolve();
    });
    await waitFor(() => {
      expect(fakeClock.pendingCount()).toBe(1);
    });

    await act(async () => {
      fakeClock.flushAll();
    });

    await waitFor(() => {
      expect(api.runNextStep).toHaveBeenCalledTimes(2);
      expect(fakeTts.calls).toHaveLength(2);
    });
    expect(fakeTts.calls[1]?.text).toBe('Step two applies the SAVE20 promo code.');

    // Manual Replay from Step 1 interrupts active playback immediately
    await user.click(screen.getByRole('button', { name: en.transport.replayFromStartButton }));
    expect(fakeTts.calls[1]?.aborted).toBe(true);
    expect(screen.getByTestId('voice-autoplay-btn')).toHaveAttribute('aria-pressed', 'false');
  });

  it('Push-to-Talk button and Alt+V capture transcript, send to postUserMessage, and ignore Alt+V inside inputs', async () => {
    const user = userEvent.setup();
    const { api } = createFakeApi(makeSession({ currentStepIndex: 0 }));
    const fakeStt = createFakeStt();
    const fakeTts = createFakeTts();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts, stt: fakeStt.stt }} />);

    const pttBtn = await screen.findByTestId('voice-ptt-btn');
    await user.click(pttBtn);

    expect(fakeStt.calls).toHaveLength(1);
    expect(pttBtn).toHaveTextContent(en.voice.listeningButton);

    // Click again to stop & transcribe
    await user.click(pttBtn);
    expect(fakeStt.calls[0]?.stopped).toBe(true);

    await act(async () => {
      fakeStt.calls[0]!.finishWith('Why is SAVE20 validated server-side?');
    });

    await waitFor(() => {
      expect(api.postUserMessage).toHaveBeenCalledWith(
        'sess-voice-1',
        'Why is SAVE20 validated server-side?',
      );
    });
    expect(
      await screen.findByText('Why is SAVE20 validated server-side?'),
    ).toBeInTheDocument();

    // Alt+V inside chat input is ignored
    const chatInput = screen.getByRole('textbox', { name: en.chat.inputAriaLabel });
    chatInput.focus();
    fireEvent.keyDown(chatInput, { key: 'v', code: 'KeyV', altKey: true });
    expect(fakeStt.calls).toHaveLength(1);

    // Global Alt+V outside editable targets toggles Push-to-Talk
    fireEvent.keyDown(document.body, { key: 'v', code: 'KeyV', altKey: true });
    await waitFor(() => {
      expect(fakeStt.calls).toHaveLength(2);
    });
    expect(pttBtn).toHaveTextContent(en.voice.listeningButton);

    fireEvent.keyDown(document.body, { key: 'v', code: 'KeyV', altKey: true });
    expect(fakeStt.calls[1]?.stopped).toBe(true);

    await act(async () => {
      fakeStt.calls[1]!.finishWith('');
    });
  });

  it('opens Code Walkthrough Diagram & Chat drawer on Push-to-Talk transcript and narrates new agent replies aloud', async () => {
    const user = userEvent.setup();
    const initial = makeSession({ currentStepIndex: 0 });
    const { api, emitSessionUpdate } = createFakeApi(initial);
    const fakeTts = createFakeTts();
    const fakeStt = createFakeStt();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts, stt: fakeStt.stt }} />);

    await user.click(await screen.findByRole('tab', { name: en.topBar.codeWalkthroughTab }));
    expect(screen.queryByRole('complementary', { name: en.codeWalkthrough.drawerAriaLabel })).not.toBeInTheDocument();

    await user.click(screen.getByTestId('voice-ptt-btn'));
    await user.click(screen.getByTestId('voice-ptt-btn'));
    await act(async () => {
      fakeStt.calls[0]!.finishWith('Explain clean() normalization');
    });

    // Drawer opens automatically so user sees their transcript
    expect(
      await screen.findByRole('complementary', { name: en.codeWalkthrough.drawerAriaLabel }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Explain clean() normalization')).toBeInTheDocument();

    // New agent reply arrives via onSessionUpdate -> spoken aloud automatically
    act(() => {
      emitSessionUpdate({
        ...initial,
        chat: [
          ...initial.chat,
          {
            id: 'msg-user-spoken',
            sender: 'user',
            text: 'Explain clean() normalization',
            timestamp: 1_700_000_001_000,
          },
          {
            id: 'msg-agent-new',
            sender: 'agent',
            text: 'It trims **whitespace** and uppercases the coupon.',
            timestamp: 1_700_000_002_000,
          },
        ],
      });
    });

    await waitFor(() => {
      expect(fakeTts.calls).toHaveLength(1);
    });
    expect(fakeTts.calls[0]?.text).toBe('It trims whitespace and uppercases the coupon.');
  });

  it('opens VoiceSettingsModal (hiding browser view), shows provider statuses, installs Piper voice, updates Cloud BYOK & config, and closes on Escape', async () => {
    const user = userEvent.setup();
    const { api } = createFakeApi(makeSession({ currentStepIndex: 0 }));
    const fakeTts = createFakeTts();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts }} />);

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });

    await user.click(await screen.findByTestId('voice-settings-btn'));

    const dialog = await screen.findByRole('dialog', { name: en.voice.settingsDialogAriaLabel });
    expect(dialog).toBeInTheDocument();

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    // Shows Local Neural setup status and installs EN Piper voice
    expect(within(dialog).getByText(en.voice.providers['local-neural'].title)).toBeInTheDocument();
    expect(within(dialog).getAllByText(en.voice.statusSetupRequired).length).toBeGreaterThanOrEqual(1);

    const installEnBtn = within(dialog).getByRole('button', {
      name: en.voice.installVoiceButton('en'),
    });
    await user.click(installEnBtn);
    expect(api.installLocalVoice).toHaveBeenCalledWith('en');

    await waitFor(() => {
      expect(within(dialog).getAllByText(en.voice.statusReady).length).toBeGreaterThanOrEqual(1);
    });

    // Switch to Cloud BYOK and save + clear OpenAI API key
    await user.click(within(dialog).getByRole('radio', { name: /Cloud BYOK/i }));
    expect(api.updateVoiceConfig).toHaveBeenCalledWith({ provider: 'cloud-byok' });

    const openAiInput = within(dialog).getByLabelText(en.voice.openAiKeyLabel);
    await user.type(openAiInput, 'sk-test-12345');
    const saveBtns = within(dialog).getAllByRole('button', { name: en.voice.saveKeyButton });
    await user.click(saveBtns[0]!);

    expect(api.updateVoiceConfig).toHaveBeenCalledWith({ openAiApiKey: 'sk-test-12345' });
    expect(await within(dialog).findByText(en.voice.keySavedBadge)).toBeInTheDocument();
    expect((openAiInput as HTMLInputElement).value).toBe('');

    await user.click(within(dialog).getByRole('button', { name: en.voice.clearKeyButton }));
    expect(api.updateVoiceConfig).toHaveBeenCalledWith({ openAiApiKey: null });

    // Test Voice button speaks localized sample sentence
    await user.click(within(dialog).getByRole('button', { name: en.voice.testVoiceButton }));
    expect(fakeTts.calls.at(-1)?.text).toBe(en.voice.testSampleSentence);

    // Escape closes modal and restores browser view
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: en.voice.settingsDialogAriaLabel })).not.toBeInTheDocument();
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
  });

  it('renders localized VoiceControls and VoiceSettingsModal copy across EN, FR, and ES', async () => {
    const user = userEvent.setup();
    const { api } = createFakeApi(makeSession({ currentStepIndex: 0 }));
    const fakeTts = createFakeTts();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts }} />);

    const langSelect = await screen.findByLabelText('Language');

    // Switch to French
    await user.selectOptions(langSelect, 'fr');
    expect(screen.getByTestId('voice-autoplay-btn')).toHaveTextContent(fr.voice.autoPlayStartButton);
    expect(screen.getByTestId('voice-speak-btn')).toHaveTextContent(fr.voice.speakButton);
    expect(screen.getByTestId('voice-ptt-btn')).toHaveTextContent(fr.voice.talkButton);

    await user.click(screen.getByTestId('voice-settings-btn'));
    const frDialog = await screen.findByRole('dialog', { name: fr.voice.settingsDialogAriaLabel });
    expect(within(frDialog).getByText(fr.voice.settingsTitleHeading)).toBeInTheDocument();
    await user.click(within(frDialog).getByRole('button', { name: fr.voice.closeButton }));

    // Switch to Spanish
    await user.selectOptions(langSelect, 'es');
    expect(screen.getByTestId('voice-autoplay-btn')).toHaveTextContent(es.voice.autoPlayStartButton);
    expect(screen.getByTestId('voice-speak-btn')).toHaveTextContent(es.voice.speakButton);
    expect(screen.getByTestId('voice-ptt-btn')).toHaveTextContent(es.voice.talkButton);

    await user.click(screen.getByTestId('voice-settings-btn'));
    const esDialog = await screen.findByRole('dialog', { name: es.voice.settingsDialogAriaLabel });
    expect(within(esDialog).getByText(es.voice.settingsTitleHeading)).toBeInTheDocument();
  });

  it('displays inline error pill when TTS fails and allows dismissing or opening settings', async () => {
    const user = userEvent.setup();
    const { api } = createFakeApi(makeSession({ currentStepIndex: 0 }));
    const fakeTts = createFakeTts();

    render(<App api={api} voiceAdapters={{ tts: fakeTts.tts }} />);

    await user.click(await screen.findByTestId('voice-speak-btn'));
    await act(async () => {
      fakeTts.calls[0]!.reject(new Error('Piper binary missing'));
    });

    const pill = await screen.findByTestId('voice-error-pill');
    expect(pill).toHaveTextContent('Piper binary missing');

    await user.click(within(pill).getByRole('button', { name: en.voice.dismissErrorAriaLabel }));
    expect(screen.queryByTestId('voice-error-pill')).not.toBeInTheDocument();
  });

  it('createBrowserVoiceAdapters supports Web Speech TTS & Desktop IPC TTS/STT cleanly', async () => {
    const speakMock = vi.fn((utterance: SpeechSynthesisUtterance) => {
      setTimeout(() => {
        utterance.onend?.(new Event('end') as SpeechSynthesisEvent);
      }, 0);
    });
    const cancelMock = vi.fn();
    const getVoicesMock = vi.fn(() => [
      {
        name: 'Amélie',
        lang: 'fr-FR',
        voiceURI: 'amelie-fr',
        default: true,
        localService: true,
      } as SpeechSynthesisVoice,
    ]);

    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak: speakMock,
        cancel: cancelMock,
        getVoices: getVoicesMock,
      },
    });
    class FakeUtterance {
      text: string;
      lang = '';
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      onend: ((ev: SpeechSynthesisEvent) => void) | null = null;
      onerror: ((ev: SpeechSynthesisErrorEvent) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);

    let status: VoiceRuntimeStatus = makeDesktopVoiceStatus({
      isDesktop: false,
      config: { ...makeDesktopVoiceStatus().config, provider: 'web-speech' },
    });

    const synthesizeSpeech = vi.fn(async () => ({
      audioBase64: 'AAAA',
      mimeType: 'audio/wav',
      provider: 'local-neural' as const,
    }));
    const transcribeSpeech = vi.fn(async () => ({
      text: 'hello from mic',
      provider: 'local-neural' as const,
    }));

    const adapters = createBrowserVoiceAdapters({
      api: {
        synthesizeSpeech,
        transcribeSpeech,
      } as unknown as GlassboxApi,
      getStatus: () => status,
    });

    expect(adapters.listBrowserVoices('fr')).toEqual([
      {
        id: 'amelie-fr',
        label: 'Amélie (fr-FR)',
        locale: 'fr',
        provider: 'web-speech',
      },
    ]);

    const ac = new AbortController();
    await adapters.tts.speak({
      text: 'Bonjour',
      locale: 'fr',
      rate: 1.2,
      signal: ac.signal,
    });
    expect(speakMock).toHaveBeenCalledTimes(1);
    const spokenUtterance = speakMock.mock.calls[0]![0] as FakeUtterance;
    expect(spokenUtterance.lang).toBe('fr-FR');
    expect(spokenUtterance.rate).toBe(1.2);
    expect(spokenUtterance.voice?.voiceURI).toBe('amelie-fr');

    // Desktop IPC TTS path
    status = makeEnabledVoiceStatus();
    const createObjectURL = vi.fn(() => 'blob:mock-audio');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    class FakeAudio {
      playbackRate = 1;
      currentTime = 0;
      src: string;
      private listeners = new Map<string, Array<() => void>>();
      constructor(src = '') {
        this.src = src;
      }
      addEventListener(evt: string, fn: () => void) {
        const list = this.listeners.get(evt) ?? [];
        list.push(fn);
        this.listeners.set(evt, list);
      }
      removeEventListener(evt: string, fn: () => void) {
        const list = this.listeners.get(evt) ?? [];
        this.listeners.set(
          evt,
          list.filter((item) => item !== fn),
        );
      }
      pause() {}
      play() {
        setTimeout(() => {
          for (const fn of this.listeners.get('ended') ?? []) fn();
        }, 0);
        return Promise.resolve();
      }
    }
    vi.stubGlobal('Audio', FakeAudio);

    await adapters.tts.speak({
      text: 'Desktop narration',
      locale: 'en',
      rate: 1.3,
      signal: new AbortController().signal,
    });
    expect(synthesizeSpeech).toHaveBeenCalledWith({
      text: 'Desktop narration',
      locale: 'en',
      rate: 1.3,
      provider: 'local-neural',
    });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-audio');
  });
});

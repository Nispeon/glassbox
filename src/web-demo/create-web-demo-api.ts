import {
  exportCodeWalkthroughToHtml,
  exportCodeWalkthroughToMarkdown,
} from '../core/code-walkthrough-export.js';
import { createWalkthroughEngine } from '../core/engine.js';
import type {
  ChatMessage,
  UserEventContext,
  WalkthroughSessionState,
} from '../core/types.js';
import {
  applyVoiceConfigUpdate,
  DEFAULT_VOICE_CONFIG,
  toVoicePublicConfig,
  VoiceConfigSchema,
  type VoiceConfig,
  type VoiceLocale,
  type VoiceOption,
  type VoiceRuntimeStatus,
  type VoiceUpdateConfigInput,
} from '../core/voice.js';
import type {
  BrowserNavigationState,
  CodeWalkthroughExportFormat,
  CodeWalkthroughExportResult,
  GlassboxApi,
  LinkPreviewData,
} from '../renderer/ipc-types.js';
import {
  buildWebDemoCodePlan,
  buildWebDemoLivePlan,
  buildWebDemoReply,
  DEMO_BASE_URL,
} from './demo-plans.js';
import { createIframeBrowserDriver } from './iframe-browser-driver.js';

export interface WebDemoApiOptions {
  getIframe: () => HTMLIFrameElement | null;
  baseUrl?: string;
  telegraphMs?: number;
  actionTimeoutMs?: number;
  fulfillmentDelayMs?: number;
  fetchDelayMs?: number;
  captureSettleMs?: number;
  replyDelayMs?: number;
}

export interface WebDemoApi extends GlassboxApi {
  whenReady(): Promise<WalkthroughSessionState>;
  start(): Promise<WalkthroughSessionState>;
}

function buildContextFromState(state: WalkthroughSessionState): UserEventContext {
  const currentStep =
    state.currentStepIndex >= 0 ? state.steps[state.currentStepIndex] : undefined;
  const snapshot = currentStep?.snapshot;
  const cw = state.codeWalkthrough;
  const activeStop = cw ? cw.stops[cw.selectedStopIndex] : undefined;

  return {
    currentStepIndex: state.currentStepIndex,
    ...(currentStep ? { currentStepTitle: currentStep.spec.title } : {}),
    liveUrl: state.liveUrl,
    recentNetwork: snapshot?.network.slice(-20) ?? [],
    recentWebSockets: snapshot?.webSockets.slice(-20) ?? [],
    recentConsole: snapshot?.consoleLogs.slice(-20) ?? [],
    ...(currentStep?.error !== undefined ? { lastError: currentStep.error } : {}),
    ...(cw && activeStop
      ? {
          activeCodeStop: {
            index: cw.selectedStopIndex,
            title: activeStop.title,
            files: activeStop.hunks.map((h) => h.file),
          },
        }
      : {}),
  };
}

function triggerBrowserDownload(filename: string, content: string, mimeType: string): void {
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }

  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore cleanup errors.
      }
    }, 1000);
  }
}

const WEB_DEMO_VOICE_STORAGE_KEY = 'glassbox-web-demo-voice-config-v1';

const WEB_DEMO_VOICES: VoiceOption[] = [
  {
    id: 'web-speech-en',
    label: 'System Speech (English)',
    locale: 'en',
    provider: 'web-speech',
  },
  {
    id: 'web-speech-fr',
    label: 'System Speech (Français)',
    locale: 'fr',
    provider: 'web-speech',
  },
  {
    id: 'web-speech-es',
    label: 'System Speech (Español)',
    locale: 'es',
    provider: 'web-speech',
  },
];

function createWebDemoDefaultVoiceConfig(): VoiceConfig {
  return {
    ...DEFAULT_VOICE_CONFIG,
    provider: 'web-speech',
    voiceByLocale: { ...DEFAULT_VOICE_CONFIG.voiceByLocale },
  };
}

function loadWebDemoVoiceConfig(): VoiceConfig {
  const fallback = createWebDemoDefaultVoiceConfig();
  if (typeof localStorage === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(WEB_DEMO_VOICE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    const result = VoiceConfigSchema.safeParse(parsed);
    if (!result.success) return fallback;
    return {
      ...result.data,
      provider: 'web-speech',
      openAiApiKey: undefined,
      elevenLabsApiKey: undefined,
    };
  } catch {
    return fallback;
  }
}

function saveWebDemoVoiceConfig(config: VoiceConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(WEB_DEMO_VOICE_STORAGE_KEY, JSON.stringify(toVoicePublicConfig(config)));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

function buildWebDemoVoiceStatus(config: VoiceConfig): VoiceRuntimeStatus {
  return {
    isDesktop: false,
    config: toVoicePublicConfig(config),
    providers: {
      'local-neural': {
        available: false,
        reason: 'Local neural voices are only available in the Glassbox desktop app.',
        installedLocales: [],
        hasPiperBinary: false,
        hasWhisperBinary: false,
        hasLocalEndpoint: false,
        hasCachedLocalFiles: false,
      },
      'cloud-byok': {
        available: false,
        reason: 'Cloud BYOK API keys are only available in the Glassbox desktop app.',
      },
      'web-speech': {
        available: true,
      },
    },
    voices: WEB_DEMO_VOICES,
  };
}

/**
 * Creates a full in-browser GlassboxApi backed by the real WalkthroughEngine and
 * IframeBrowserDriver running the Acme Cloud Express Checkout live + code walkthrough.
 */
export function createWebDemoApi(opts: WebDemoApiOptions): WebDemoApi {
  const baseUrl = (opts.baseUrl ?? DEMO_BASE_URL).replace(/\/+$/, '');
  const replyDelayMs = opts.replyDelayMs ?? 280;
  let webDemoVoiceConfig = loadWebDemoVoiceConfig();

  const navListeners = new Set<(state: BrowserNavigationState) => void>();
  let navHistory: string[] = [];
  let navHistoryIndex = -1;
  let navIsLoading = false;
  let suppressHistoryPush = false;

  function getNavState(): BrowserNavigationState {
    return {
      url: navHistoryIndex >= 0 ? (navHistory[navHistoryIndex] ?? baseUrl) : '',
      canGoBack: navHistoryIndex > 0,
      canGoForward: navHistoryIndex >= 0 && navHistoryIndex < navHistory.length - 1,
      isLoading: navIsLoading,
    };
  }

  function emitNavState(): void {
    const snapshot = getNavState();
    for (const listener of navListeners) {
      listener(snapshot);
    }
  }

  const browser = createIframeBrowserDriver({
    getIframe: opts.getIframe,
    baseUrl,
    ...(opts.telegraphMs !== undefined ? { telegraphMs: opts.telegraphMs } : {}),
    ...(opts.actionTimeoutMs !== undefined ? { actionTimeoutMs: opts.actionTimeoutMs } : {}),
    ...(opts.fulfillmentDelayMs !== undefined
      ? { fulfillmentDelayMs: opts.fulfillmentDelayMs }
      : {}),
    ...(opts.fetchDelayMs !== undefined ? { fetchDelayMs: opts.fetchDelayMs } : {}),
    ...(opts.captureSettleMs !== undefined ? { captureSettleMs: opts.captureSettleMs } : {}),
    onUrlChange(nextUrl) {
      if (!suppressHistoryPush) {
        if (navHistoryIndex < 0 || navHistory[navHistoryIndex] !== nextUrl) {
          navHistory = navHistory.slice(0, navHistoryIndex + 1);
          navHistory.push(nextUrl);
          navHistoryIndex = navHistory.length - 1;
        }
      }
      emitNavState();
    },
  });

  const engine = createWalkthroughEngine({ browser });

  const sessionReady: Promise<WalkthroughSessionState> = (async () => {
    const livePlan = buildWebDemoLivePlan(baseUrl);
    const created = engine.createSession(livePlan);
    const paired = await engine.createCodeWalkthrough(buildWebDemoCodePlan(), {
      sessionId: created.sessionId,
    });
    engine.postAgentReply(
      paired.sessionId,
      'Interactive Acme Cloud Express Checkout demo ready! Step through with "Run next step", inspect HTTP & WebSocket payloads in Backend & Network, switch to Code Walkthrough for side-by-side diffs, or ask about "promo", "order", or "test invalid promo".',
    );
    return engine.getState(paired.sessionId);
  })();

  let startPromise: Promise<WalkthroughSessionState> | null = null;
  let pendingReplyTimers = new Set<ReturnType<typeof setTimeout>>();

  function scheduleReply(sessionId: string, userText: string): void {
    const timer = setTimeout(async () => {
      pendingReplyTimers.delete(timer);
      let state: WalkthroughSessionState;
      try {
        state = engine.getState(sessionId);
      } catch {
        return;
      }
      if (state.agentState === 'ended') {
        return;
      }

      const lower = userText.toLowerCase();
      try {
        if (lower.includes('test invalid promo')) {
          await browser.performAction(
            {
              type: 'fill',
              locator: { by: 'label', label: 'Promo code' },
              value: 'EXPIRED99',
            },
            { spotlightLabel: 'Testing invalid promo code' },
          );
          await browser.performAction(
            {
              type: 'click',
              locator: { by: 'role', role: 'button', name: 'Apply promo' },
            },
            { spotlightLabel: 'Expect 400 alert' },
          );
          engine.postAgentReply(
            sessionId,
            'Ran an off-script test in Glassbox: filled "EXPIRED99" and clicked "Apply promo". Check the red alert banner and the 400 POST /api/promo response!',
          );
          return;
        }

        if (lower.includes('test express')) {
          await browser.performAction(
            {
              type: 'select',
              locator: { by: 'label', label: 'Delivery speed' },
              value: 'express',
            },
            { spotlightLabel: 'Switch to Express (+$15.00)' },
          );
          engine.postAgentReply(
            sessionId,
            'Switched Delivery speed to "express" (+$15.00) in the live browser! Notice the Order Summary total recalculated automatically.',
          );
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        engine.postAgentReply(
          sessionId,
          `Could not run live action (${msg}). Try clicking "Replay from Step 1" or "Return to Live" first!`,
        );
        return;
      }

      const latestState = engine.getState(sessionId);
      const reply = buildWebDemoReply(userText, buildContextFromState(latestState));
      engine.postAgentReply(sessionId, reply);
    }, replyDelayMs);

    pendingReplyTimers.add(timer);
  }

  return {
    whenReady() {
      return sessionReady;
    },

    async start(): Promise<WalkthroughSessionState> {
      if (!startPromise) {
        startPromise = (async () => {
          const initial = await sessionReady;
          if (initial.currentStepIndex === -1 && opts.getIframe()) {
            return engine.runStep(initial.sessionId, 0);
          }
          return engine.getState(initial.sessionId);
        })();
      }
      return startPromise;
    },

    async getActiveSession(): Promise<WalkthroughSessionState | null> {
      await sessionReady;
      return engine.getActiveSession();
    },

    onSessionUpdate(cb: (state: WalkthroughSessionState) => void): () => void {
      return engine.subscribe(cb);
    },

    async runNextStep(sessionId: string): Promise<WalkthroughSessionState> {
      return engine.runNextStep(sessionId);
    },

    async runStep(sessionId: string, index: number): Promise<WalkthroughSessionState> {
      return engine.runStep(sessionId, index);
    },

    async replayFromStart(
      sessionId: string,
      replayOpts?: { resetBrowserSession?: boolean },
    ): Promise<WalkthroughSessionState> {
      return engine.replayFromStart(sessionId, {
        resetBrowserSession: replayOpts?.resetBrowserSession ?? true,
      });
    },

    async selectSnapshot(sessionId: string, stepIndex: number): Promise<WalkthroughSessionState> {
      return engine.selectSnapshot(sessionId, stepIndex);
    },

    async returnToLive(sessionId: string): Promise<WalkthroughSessionState> {
      return engine.returnToLive(sessionId);
    },

    async selectCodeStop(sessionId: string, index: number): Promise<WalkthroughSessionState> {
      return engine.selectCodeStop(sessionId, index);
    },

    async toggleCodeStopReviewed(
      sessionId: string,
      stopId: string,
    ): Promise<WalkthroughSessionState> {
      return engine.toggleCodeStopReviewed(sessionId, stopId);
    },

    async exportCodeWalkthrough(
      sessionId: string,
      format: CodeWalkthroughExportFormat,
    ): Promise<CodeWalkthroughExportResult> {
      const state = engine.getState(sessionId);
      const cw = state.codeWalkthrough;
      if (!cw) {
        throw new Error(`No code walkthrough attached to session "${sessionId}"`);
      }

      if (format === 'markdown') {
        const filename = 'acme-cloud-express-checkout-code-walkthrough.md';
        const content = exportCodeWalkthroughToMarkdown(cw);
        triggerBrowserDownload(filename, content, 'text/markdown;charset=utf-8');
        return { filename, content };
      }

      const filename = 'acme-cloud-express-checkout-code-walkthrough.html';
      const content = exportCodeWalkthroughToHtml(cw);
      triggerBrowserDownload(filename, content, 'text/html;charset=utf-8');
      return { filename, content };
    },

    async postUserMessage(sessionId: string, text: string): Promise<ChatMessage> {
      const msg = engine.postUserMessage(sessionId, text);
      scheduleReply(sessionId, text);
      return msg;
    },

    async sendStepErrorToAgent(sessionId: string, stepIndex: number): Promise<ChatMessage> {
      const msg = await engine.sendStepErrorToAgent(sessionId, stepIndex);
      scheduleReply(sessionId, msg.text);
      return msg;
    },

    async clearStepError(sessionId: string, stepIndex?: number): Promise<WalkthroughSessionState> {
      return engine.clearStepError(sessionId, stepIndex);
    },

    async endSession(sessionId: string): Promise<WalkthroughSessionState> {
      for (const timer of pendingReplyTimers) {
        clearTimeout(timer);
      }
      pendingReplyTimers.clear();
      return engine.endSession(sessionId);
    },

    async resetBrowserSession(): Promise<void> {
      navHistory = [];
      navHistoryIndex = -1;
      navIsLoading = true;
      emitNavState();
      try {
        await browser.resetSession();
      } finally {
        navIsLoading = false;
        emitNavState();
      }
    },

    async navigateBrowser(url: string): Promise<void> {
      navIsLoading = true;
      emitNavState();
      try {
        await browser.goto(url);
      } finally {
        navIsLoading = false;
        emitNavState();
      }
    },

    async setBrowserBounds(): Promise<void> {
      // No-op in web demo; the iframe lives inside the React viewport container.
    },

    async fetchLinkPreview(rawUrl: string): Promise<LinkPreviewData> {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(
          `Unsupported URL protocol "${parsed.protocol}": only http: and https: are allowed.`,
        );
      }
      return {
        url: parsed.toString(),
        hostname: parsed.hostname,
        protocol: parsed.protocol,
        title: parsed.hostname,
        fetched: false,
      };
    },

    async openExternalUrl(rawUrl: string): Promise<void> {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(
          `Unsupported external URL protocol "${parsed.protocol}": only http: and https: are allowed.`,
        );
      }
      if (typeof window !== 'undefined') {
        window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
      }
    },

    async getBrowserNavigationState(): Promise<BrowserNavigationState> {
      return getNavState();
    },

    onBrowserNavigationUpdate(listener: (state: BrowserNavigationState) => void): () => void {
      navListeners.add(listener);
      return () => {
        navListeners.delete(listener);
      };
    },

    async browserGoBack(): Promise<void> {
      if (navHistoryIndex <= 0) return;
      navHistoryIndex -= 1;
      const targetUrl = navHistory[navHistoryIndex] ?? `${baseUrl}/`;
      navIsLoading = true;
      suppressHistoryPush = true;
      emitNavState();
      try {
        await browser.goto(targetUrl);
      } finally {
        suppressHistoryPush = false;
        navIsLoading = false;
        emitNavState();
      }
    },

    async browserGoForward(): Promise<void> {
      if (navHistoryIndex < 0 || navHistoryIndex >= navHistory.length - 1) return;
      navHistoryIndex += 1;
      const targetUrl = navHistory[navHistoryIndex] ?? `${baseUrl}/`;
      navIsLoading = true;
      suppressHistoryPush = true;
      emitNavState();
      try {
        await browser.goto(targetUrl);
      } finally {
        suppressHistoryPush = false;
        navIsLoading = false;
        emitNavState();
      }
    },

    async browserReload(): Promise<void> {
      const targetUrl =
        (navHistoryIndex >= 0 ? navHistory[navHistoryIndex] : undefined) ??
        (await browser.getCurrentUrl()) ??
        `${baseUrl}/`;
      navIsLoading = true;
      suppressHistoryPush = true;
      emitNavState();
      try {
        await browser.goto(targetUrl);
      } finally {
        suppressHistoryPush = false;
        navIsLoading = false;
        emitNavState();
      }
    },

    async getVoiceStatus(_opts?: { probeProviders?: boolean }): Promise<VoiceRuntimeStatus> {
      return buildWebDemoVoiceStatus(webDemoVoiceConfig);
    },

    async updateVoiceConfig(patch: VoiceUpdateConfigInput): Promise<VoiceRuntimeStatus> {
      const updated = applyVoiceConfigUpdate(webDemoVoiceConfig, patch);
      webDemoVoiceConfig = {
        ...updated,
        provider: 'web-speech',
        openAiApiKey: undefined,
        elevenLabsApiKey: undefined,
      };
      saveWebDemoVoiceConfig(webDemoVoiceConfig);
      return buildWebDemoVoiceStatus(webDemoVoiceConfig);
    },

    async synthesizeSpeech(): Promise<never> {
      throw new Error(
        'Server-side speech synthesis requires the Glassbox desktop app; the browser demo uses Web Speech.',
      );
    },

    async transcribeSpeech(): Promise<never> {
      throw new Error(
        'Server-side speech transcription requires the Glassbox desktop app.',
      );
    },

    async installLocalVoice(_locale: VoiceLocale): Promise<never> {
      throw new Error(
        'Installing local Piper voice models requires the Glassbox desktop app.',
      );
    },

    async uninstallLocalVoices(): Promise<never> {
      throw new Error(
        'Removing local Piper voice files requires the Glassbox desktop app.',
      );
    },
  };
}

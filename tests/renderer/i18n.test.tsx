// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CodeWalkthroughState,
  WalkthroughPlan,
  WalkthroughSessionState,
} from '../../src/core/types.js';
import { App } from '../../src/renderer/App.js';
import { LOCALE_STORAGE_KEY } from '../../src/renderer/i18n/context.js';
import { en } from '../../src/renderer/i18n/locales/en.js';
import { es } from '../../src/renderer/i18n/locales/es.js';
import { fr } from '../../src/renderer/i18n/locales/fr.js';
import type { GuidedTourStepId } from '../../src/renderer/i18n/types.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';
import { WebDemoApp } from '../../src/web-demo/WebDemoApp.js';

const TOUR_STEP_ORDER: readonly GuidedTourStepId[] = [
  'language',
  'run-next-step',
  'flow-diagram',
  'network-drawer',
  'agent-chat',
  'code-tab',
  'code-diff-stage',
];

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

function makeCodeWalkthrough(): CodeWalkthroughState {
  return {
    plan: {
      title: 'Express Checkout Diff',
      summary: 'Adds session cookie auth and SAVE20 promo validation.',
      stops: [
        {
          id: 'stop-1',
          title: 'Mint HttpOnly session cookie',
          tag: 'key-change',
          summary: 'Issues a random UUID cookie on valid sign-in.',
          hunks: [{ file: 'server.mjs', startLine: 10, endLine: 14 }],
        },
        {
          id: 'stop-2',
          title: 'Validate SAVE20 promo code',
          tag: 'context',
          summary: 'Normalizes promo codes case-insensitively.',
          hunks: [{ file: 'promo.mjs', startLine: 20, endLine: 24 }],
        },
      ],
    },
    stops: [
      {
        id: 'stop-1',
        title: 'Mint HttpOnly session cookie',
        tag: 'key-change',
        summary: 'Issues a random UUID cookie on valid sign-in.',
        hunks: [
          {
            file: 'server.mjs',
            status: 'modified',
            startLine: 10,
            endLine: 14,
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -10,2 +10,3 @@',
                oldStart: 10,
                oldLines: 2,
                newStart: 10,
                newLines: 3,
                lines: [
                  { type: 'context', content: 'function login() {', oldLine: 10, newLine: 10 },
                  { type: 'add', content: '  return setCookie();', newLine: 11 },
                  { type: 'context', content: '}', oldLine: 11, newLine: 12 },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'stop-2',
        title: 'Validate SAVE20 promo code',
        tag: 'context',
        summary: 'Normalizes promo codes case-insensitively.',
        hunks: [
          {
            file: 'promo.mjs',
            status: 'modified',
            startLine: 20,
            endLine: 24,
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -20,2 +20,3 @@',
                oldStart: 20,
                oldLines: 2,
                newStart: 20,
                newLines: 3,
                lines: [
                  { type: 'context', content: 'function promo(code) {', oldLine: 20, newLine: 20 },
                  { type: 'add', content: '  return code.toUpperCase();', newLine: 21 },
                  { type: 'context', content: '}', oldLine: 21, newLine: 22 },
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
    coverage: {
      totalFiles: 2,
      coveredFiles: 2,
    },
  };
}

function makePlan(): WalkthroughPlan {
  return {
    title: 'Express Checkout Walkthrough',
    summary: 'Walks through checkout and fulfillment.',
    baseUrl: 'http://localhost:3000',
    prRef: 'demo/express-checkout',
    diagram: {
      title: 'Checkout Architecture',
      nodes: [
        { id: 'ui', label: 'Checkout UI', layer: 'browser' },
        { id: 'api', label: 'POST /api/orders', layer: 'api' },
      ],
      edges: [{ id: 'e1', from: 'ui', to: 'api', label: 'POST /api/orders' }],
    },
    steps: [
      {
        id: 'step-1',
        title: 'Load checkout',
        headline: 'Opens the checkout page.',
        action: { type: 'goto', url: '/' },
        activePath: { activeNodes: ['ui', 'api'], activeEdges: ['e1'] },
      },
    ],
  };
}

function makeSession(): WalkthroughSessionState {
  const plan = makePlan();
  return {
    sessionId: 'sess-i18n-1',
    plan,
    steps: [
      {
        spec: plan.steps[0]!,
        status: 'paused',
        snapshot: {
          stepId: 'step-1',
          stepIndex: 0,
          url: 'http://localhost:3000/',
          network: [],
          webSockets: [],
          consoleLogs: [],
          capturedAt: 1_700_000_000_000,
        },
      },
    ],
    currentStepIndex: 0,
    viewingSnapshotIndex: null,
    agentState: 'waiting',
    chat: [
      {
        id: 'msg-existing',
        sender: 'agent',
        text: 'Ready to inspect checkout.',
        timestamp: 1_700_000_000_100,
      },
    ],
    liveUrl: plan.baseUrl,
    codeWalkthrough: makeCodeWalkthrough(),
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

function createFakeApi(initialSession: WalkthroughSessionState): GlassboxApi {
  let state = structuredClone(initialSession);
  return {
    getActiveSession: vi.fn(async () => structuredClone(state)),
    onSessionUpdate: vi.fn(() => () => undefined),
    runNextStep: vi.fn(async () => structuredClone(state)),
    runStep: vi.fn(async () => structuredClone(state)),
    replayFromStart: vi.fn(async () => structuredClone(state)),
    selectSnapshot: vi.fn(async () => structuredClone(state)),
    returnToLive: vi.fn(async () => structuredClone(state)),
    selectCodeStop: vi.fn(async (_id, index) => {
      state = {
        ...state,
        codeWalkthrough: { ...state.codeWalkthrough!, selectedStopIndex: index },
      };
      return structuredClone(state);
    }),
    toggleCodeStopReviewed: vi.fn(async () => structuredClone(state)),
    exportCodeWalkthrough: vi.fn(async () => ({
      filename: 'walkthrough.md',
      content: '',
      mimeType: 'text/markdown',
    })),
    postUserMessage: vi.fn(async (_sid, text) => ({
      id: 'msg-new',
      sender: 'user' as const,
      text,
      timestamp: 1_700_000_001_000,
    })),
    sendStepErrorToAgent: vi.fn(async () => ({
      id: 'msg-err',
      sender: 'user' as const,
      text: 'Error',
      timestamp: 1_700_000_001_000,
    })),
    clearStepError: vi.fn(async () => structuredClone(state)),
    endSession: vi.fn(async () => ({ ...state, agentState: 'ended' as const })),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
  };
}

describe('Glassbox i18n language switcher (EN / FR / ES)', () => {
  const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(window, 'localStorage');
  const originalLanguageDesc = Object.getOwnPropertyDescriptor(navigator, 'language');

  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: createMemoryStorage(),
    });
    Object.defineProperty(navigator, 'language', {
      configurable: true,
      value: 'en-US',
    });
    document.documentElement.lang = 'en';
  });

  afterEach(() => {
    if (originalLocalStorageDesc) {
      Object.defineProperty(window, 'localStorage', originalLocalStorageDesc);
    } else {
      Reflect.deleteProperty(window, 'localStorage');
    }
    if (originalLanguageDesc) {
      Object.defineProperty(navigator, 'language', originalLanguageDesc);
    } else {
      Reflect.deleteProperty(navigator, 'language');
    }
  });

  it('live-updates topbar, transport bar, step inspector, chat, Code Walkthrough, and all 8 Guided Tour steps across EN -> FR -> ES without losing session state', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(makeSession());
    render(<App api={api} />);

    // English baseline
    expect(await screen.findByRole('tab', { name: en.topBar.liveWalkthroughTab })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: en.topBar.codeWalkthroughTab })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.transport.runNextStepButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.transport.replayFromStartButton })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(en.stepInspector.animatedFlowDiagramToggle) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(en.networkDrawer.title) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(en.stepInspector.writtenExplanationToggle) }),
    ).toBeInTheDocument();
    expect(screen.getByText(en.chat.header)).toBeInTheDocument();
    expect(screen.getByText('Ready to inspect checkout.')).toBeInTheDocument();

    const langSelect = screen.getByLabelText('Language') as HTMLSelectElement;
    expect(langSelect.value).toBe('en');

    // Switch EN -> FR
    await user.selectOptions(langSelect, 'fr');
    expect(langSelect.value).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');

    // Live view in French (session state preserved)
    expect(screen.getByRole('tab', { name: fr.topBar.liveWalkthroughTab })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: fr.topBar.codeWalkthroughTab })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fr.topBar.guidedTourButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fr.transport.runNextStepButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fr.transport.replayFromStartButton })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(fr.stepInspector.animatedFlowDiagramToggle) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(fr.networkDrawer.title) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(fr.stepInspector.writtenExplanationToggle) }),
    ).toBeInTheDocument();
    expect(screen.getByText(fr.chat.header)).toBeInTheDocument();
    expect(screen.getByText('Ready to inspect checkout.')).toBeInTheDocument();

    // Switch to Code Walkthrough in French + select a line
    await user.click(screen.getByRole('tab', { name: fr.topBar.codeWalkthroughTab }));
    expect(screen.getByText(fr.codeWalkthrough.walkthroughStopsHeading)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fr.codeWalkthrough.sideBySideButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fr.codeWalkthrough.unifiedButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fr.diffCard.askAboutHunkButton })).toBeInTheDocument();

    // Open Code Walkthrough drawer in French and verify localized resize handles
    await user.click(screen.getByRole('button', { name: fr.codeWalkthrough.highlightInDiagramButton }));
    expect(
      screen.getByRole('separator', { name: fr.codeWalkthrough.resizeDrawerAriaLabel }),
    ).toHaveAttribute('title', fr.codeWalkthrough.resizeDrawerTitle);
    expect(
      screen.getByRole('separator', { name: fr.codeWalkthrough.resizeDrawerChatAriaLabel }),
    ).toHaveAttribute('title', fr.codeWalkthrough.resizeDrawerChatTitle);

    await user.click(screen.getByRole('button', { name: fr.diffCard.selectNewLineAriaLabel(11) }));
    expect(
      screen.getByRole('button', { name: fr.diffCard.askAboutRangeButton('L11') }),
    ).toBeInTheDocument();

    // Switch FR -> ES while in Code Walkthrough (preserves Code view & line selection!)
    await user.selectOptions(langSelect, 'es');
    expect(langSelect.value).toBe('es');
    expect(document.documentElement.lang).toBe('es');

    expect(screen.getByText(es.codeWalkthrough.walkthroughStopsHeading)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: es.codeWalkthrough.sideBySideButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: es.codeWalkthrough.unifiedButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: es.diffCard.askAboutHunkButton })).toBeInTheDocument();
    expect(
      screen.getByRole('separator', { name: es.codeWalkthrough.resizeDrawerAriaLabel }),
    ).toHaveAttribute('title', es.codeWalkthrough.resizeDrawerTitle);
    expect(
      screen.getByRole('separator', { name: es.codeWalkthrough.resizeDrawerChatAriaLabel }),
    ).toHaveAttribute('title', es.codeWalkthrough.resizeDrawerChatTitle);
    expect(en.codeWalkthrough.unverifiedInlineCoverage).not.toBe(
      fr.codeWalkthrough.unverifiedInlineCoverage,
    );
    expect(fr.codeWalkthrough.unverifiedInlineCoverage).not.toBe(
      es.codeWalkthrough.unverifiedInlineCoverage,
    );
    expect(
      screen.getByRole('button', { name: es.diffCard.askAboutRangeButton('L11') }),
    ).toBeInTheDocument();

    // Switch back to Live tab in Spanish
    await user.click(screen.getByRole('tab', { name: es.topBar.liveWalkthroughTab }));
    expect(screen.getByRole('button', { name: es.transport.runNextStepButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: es.transport.replayFromStartButton })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(es.stepInspector.animatedFlowDiagramToggle) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(es.networkDrawer.title) }),
    ).toBeInTheDocument();
    expect(screen.getByText(es.chat.header)).toBeInTheDocument();

    // Walk all 7 Guided Tour steps in Spanish, verifying live-switch to FR mid-tour too
    await user.click(screen.getByRole('button', { name: es.topBar.guidedTourButton }));
    let dialog = await screen.findByRole('dialog', { name: es.tour.dialogAriaLabel });
    expect(within(dialog).getByRole('button', { name: es.tour.skipTourButton })).toBeInTheDocument();

    // Live-switch from ES -> FR while tour is open on Step 1 using the inline language pill
    await user.click(within(dialog).getByRole('button', { name: fr.localeNames.fr }));
    dialog = await screen.findByRole('dialog', { name: fr.tour.dialogAriaLabel });
    expect(within(dialog).getByRole('button', { name: fr.tour.skipTourButton })).toBeInTheDocument();

    for (let i = 0; i < TOUR_STEP_ORDER.length; i += 1) {
      const stepId = TOUR_STEP_ORDER[i]!;
      expect(within(dialog).getByText(fr.tour.stepKicker(i + 1, 7))).toBeInTheDocument();
      expect(within(dialog).getByText(fr.tour.tryItBadge)).toBeInTheDocument();
      expect(within(dialog).getByText(fr.tour.steps[stepId].title)).toBeInTheDocument();
      expect(within(dialog).getByText(fr.tour.steps[stepId].description)).toBeInTheDocument();
      if (stepId === 'agent-chat') {
        expect(
          within(dialog).getByRole('button', { name: fr.tour.quickActionTestInvalidPromo }),
        ).toBeInTheDocument();
      }

      if (i < TOUR_STEP_ORDER.length - 1) {
        await user.click(within(dialog).getByRole('button', { name: fr.tour.nextButton }));
      } else {
        await user.click(within(dialog).getByRole('button', { name: fr.tour.finishButton }));
      }
    }

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Re-open tour in Spanish and walk all 7 steps
    await user.selectOptions(langSelect, 'es');
    await user.click(screen.getByRole('button', { name: es.topBar.guidedTourButton }));
    dialog = await screen.findByRole('dialog', { name: es.tour.dialogAriaLabel });

    for (let i = 0; i < TOUR_STEP_ORDER.length; i += 1) {
      const stepId = TOUR_STEP_ORDER[i]!;
      expect(within(dialog).getByText(es.tour.stepKicker(i + 1, 7))).toBeInTheDocument();
      expect(within(dialog).getByText(es.tour.tryItBadge)).toBeInTheDocument();
      expect(within(dialog).getByText(es.tour.steps[stepId].title)).toBeInTheDocument();
      expect(within(dialog).getByText(es.tour.steps[stepId].description)).toBeInTheDocument();
      if (stepId === 'agent-chat') {
        expect(
          within(dialog).getByRole('button', { name: es.tour.quickActionTestInvalidPromo }),
        ).toBeInTheDocument();
      }

      if (i < TOUR_STEP_ORDER.length - 1) {
        await user.click(within(dialog).getByRole('button', { name: es.tour.nextButton }));
      } else {
        await user.click(within(dialog).getByRole('button', { name: es.tour.skipTourButton }));
      }
    }

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('persists chosen locale to localStorage (glassbox_locale) and restores it on remount', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(makeSession());
    const { unmount } = render(<App api={api} />);

    const langSelect = (await screen.findByLabelText('Language')) as HTMLSelectElement;
    await user.selectOptions(langSelect, 'fr');

    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('fr');
    expect(screen.getByRole('tab', { name: fr.topBar.liveWalkthroughTab })).toBeInTheDocument();

    unmount();

    // Even if navigator.language is es-MX, stored glassbox_locale='fr' wins on remount
    Object.defineProperty(navigator, 'language', {
      configurable: true,
      value: 'es-MX',
    });

    render(<App api={api} />);
    expect(await screen.findByRole('tab', { name: fr.topBar.liveWalkthroughTab })).toBeInTheDocument();
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
  });

  it('auto-detects fr-FR and es-MX from navigator.language when localStorage is empty and falls back to en for de-DE', async () => {
    const api = createFakeApi(makeSession());

    // fr-FR -> fr
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'fr-FR' });
    const frView = render(<App api={api} />);
    expect(await screen.findByRole('tab', { name: fr.topBar.liveWalkthroughTab })).toBeInTheDocument();
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('fr');
    frView.unmount();

    // es-MX -> es
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'es-MX' });
    const esView = render(<App api={api} />);
    expect(await screen.findByRole('tab', { name: es.topBar.liveWalkthroughTab })).toBeInTheDocument();
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('es');
    esView.unmount();

    // de-DE -> fallback en
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'de-DE' });
    const deView = render(<App api={api} />);
    expect(await screen.findByRole('tab', { name: en.topBar.liveWalkthroughTab })).toBeInTheDocument();
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('en');
    deView.unmount();
  });

  it('updates the WebDemoApp top ribbon live when switching language inside App', async () => {
    const user = userEvent.setup();
    render(
      <WebDemoApp
        demoOptions={{
          telegraphMs: 0,
          fulfillmentDelayMs: 10,
          fetchDelayMs: 5,
          captureSettleMs: 10,
          replyDelayMs: 10,
        }}
        autoStartTour={false}
      />,
    );

    const ribbon = screen.getByText(en.webDemo.ribbonPill).closest('.gb-demo-ribbon') as HTMLElement;
    expect(ribbon).not.toBeNull();
    expect(within(ribbon).getByText(en.webDemo.ribbonPill)).toBeInTheDocument();
    expect(within(ribbon).getByText(en.webDemo.ribbonText)).toBeInTheDocument();
    expect(
      within(ribbon).getByRole('button', { name: en.webDemo.guidedTourButton }),
    ).toBeInTheDocument();

    const iframe = screen.getByTestId('demo-app-iframe') as HTMLIFrameElement;
    await waitFor(() => {
      expect(iframe.contentDocument?.getElementById('ws-label')?.textContent).toContain('Connected');
    });

    const langSelect = await screen.findByLabelText('Language');

    // Switch to French
    await user.selectOptions(langSelect, 'fr');
    expect(within(ribbon).getByText(fr.webDemo.ribbonPill)).toBeInTheDocument();
    expect(within(ribbon).getByText(fr.webDemo.ribbonText)).toBeInTheDocument();
    expect(
      within(ribbon).getByRole('button', { name: fr.webDemo.guidedTourButton }),
    ).toBeInTheDocument();

    // Switch to Spanish
    await user.selectOptions(langSelect, 'es');
    expect(within(ribbon).getByText(es.webDemo.ribbonPill)).toBeInTheDocument();
    expect(within(ribbon).getByText(es.webDemo.ribbonText)).toBeInTheDocument();
    expect(
      within(ribbon).getByRole('button', { name: es.webDemo.guidedTourButton }),
    ).toBeInTheDocument();
  });
});

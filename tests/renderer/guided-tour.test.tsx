// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CodeWalkthroughState,
  WalkthroughPlan,
  WalkthroughSessionState,
} from '../../src/core/types.js';
import { App } from '../../src/renderer/App.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';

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
          linkedStepId: 'step-1',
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
        linkedStepId: 'step-1',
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

function makePlan(prRef?: string): WalkthroughPlan {
  return {
    title: 'Express Checkout Walkthrough',
    summary: 'Walks through checkout and fulfillment.',
    baseUrl: 'http://localhost:3000',
    ...(prRef ? { prRef } : {}),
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
        codePointers: [
          {
            file: 'server.mjs',
            lines: '1-20',
            summary: 'Serves the checkout page',
          },
        ],
        activePath: { activeNodes: ['ui', 'api'], activeEdges: ['e1'] },
      },
      {
        id: 'step-2',
        title: 'Apply promo',
        headline: 'Applies SAVE20 promo code.',
        action: { type: 'click', locator: { by: 'role', role: 'button', name: 'Apply' } },
        activePath: { activeNodes: ['ui', 'api'], activeEdges: ['e1'] },
      },
    ],
  };
}

function makeSession(options: {
  prRef?: string;
  withCodeWalkthrough?: boolean;
  withScreenshot?: boolean;
  currentStepIndex?: number;
} = {}): WalkthroughSessionState {
  const plan = makePlan(options.prRef);
  return {
    sessionId: 'sess-tour-1',
    plan,
    steps: [
      {
        spec: plan.steps[0]!,
        status: 'paused',
        snapshot: {
          stepId: 'step-1',
          stepIndex: 0,
          url: 'http://localhost:3000/',
          ...(options.withScreenshot
            ? { screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' }
            : {}),
          network: [
            {
              id: 'req-1',
              method: 'GET',
              url: 'http://localhost:3000/api/me',
              resourceType: 'fetch',
              status: 200,
              durationMs: 12,
              responseBody: '{"authenticated":false}',
              timestamp: 1_700_000_000_000,
            },
          ],
          webSockets: [],
          consoleLogs: [],
          capturedAt: 1_700_000_000_000,
        },
      },
      {
        spec: plan.steps[1]!,
        status: options.currentStepIndex === 1 ? 'paused' : 'pending',
      },
    ],
    currentStepIndex: options.currentStepIndex ?? 0,
    viewingSnapshotIndex: null,
    agentState: 'waiting',
    chat: [],
    liveUrl: plan.baseUrl,
    ...(options.withCodeWalkthrough ? { codeWalkthrough: makeCodeWalkthrough() } : {}),
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

function createFakeApi(initialSession: WalkthroughSessionState): GlassboxApi {
  let state = structuredClone(initialSession);
  return {
    getActiveSession: vi.fn(async () => structuredClone(state)),
    onSessionUpdate: vi.fn(() => () => undefined),
    runNextStep: vi.fn(async () => {
      const nextIndex = Math.min(state.currentStepIndex + 1, state.steps.length - 1);
      state = {
        ...state,
        currentStepIndex: nextIndex,
        steps: state.steps.map((s, idx) =>
          idx === nextIndex ? { ...s, status: 'paused' as const } : s,
        ),
      };
      return structuredClone(state);
    }),
    runStep: vi.fn(async (_sid, index) => {
      state = {
        ...state,
        currentStepIndex: index,
      };
      return structuredClone(state);
    }),
    replayFromStart: vi.fn(async () => {
      state = {
        ...state,
        currentStepIndex: 0,
        steps: state.steps.map((s, idx) => ({
          ...s,
          status: idx === 0 ? ('paused' as const) : ('pending' as const),
        })),
      };
      return structuredClone(state);
    }),
    selectSnapshot: vi.fn(async (_sid, stepIndex) => {
      state = {
        ...state,
        viewingSnapshotIndex: stepIndex,
      };
      return structuredClone(state);
    }),
    returnToLive: vi.fn(async () => structuredClone(state)),
    selectCodeStop: vi.fn(async () => structuredClone(state)),
    toggleCodeStopReviewed: vi.fn(async () => structuredClone(state)),
    exportCodeWalkthrough: vi.fn(async () => ({
      filename: 'walkthrough.md',
      content: '',
      mimeType: 'text/markdown',
    })),
    postUserMessage: vi.fn(async (_sid, text) => ({
      id: `msg-${Date.now()}`,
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
    endSession: vi.fn(async () => {
      state = { ...state, agentState: 'ended' as const };
      return structuredClone(state);
    }),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
  };
}

describe('Guided Product Tour', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage?.clear?.();
    document.documentElement.lang = 'en';
  });

  it('shows the Guided Tour button only for demo/express-checkout sessions', async () => {
    const regularApi = createFakeApi(makeSession({ prRef: 'feat/checkout' }));
    const { unmount } = render(<App api={regularApi} />);
    expect(await screen.findByText('Express Checkout Walkthrough')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /guided tour/i })).not.toBeInTheDocument();

    unmount();

    const demoApi = createFakeApi(makeSession({ prRef: 'demo/express-checkout' }));
    render(<App api={demoApi} />);
    expect(await screen.findByRole('button', { name: /guided tour/i })).toBeInTheDocument();
  });

  it('walks through all 7 hands-on interactive steps: language pills, left-pane auto-advance, diagram modal pause/resume, dual-cutout chat, Code tab, and line ask auto-finish', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(
      makeSession({
        prRef: 'demo/express-checkout',
        withCodeWalkthrough: true,
        withScreenshot: true,
      }),
    );

    render(<App api={api} tourAutoAdvanceDelayMs={0} />);

    // Initially in Electron Live mode -> native WebContentsView visible
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });

    // Launch Guided Tour from topbar button
    await user.click(screen.getByRole('button', { name: /guided tour/i }));

    let dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 1 OF 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Try it')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose your language')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^back$/i })).toBeDisabled();

    // Language select has data-tour="language-select" & Step 1 renders EN/FR/ES pills
    expect(screen.getByLabelText('Language')).toHaveAttribute('data-tour', 'language-select');
    const enPill = within(dialog).getByRole('button', { name: 'English' });
    const frPill = within(dialog).getByRole('button', { name: 'Français' });
    const esPill = within(dialog).getByRole('button', { name: 'Español' });
    expect(enPill).toHaveClass('gb-tour-lang-pill--active');
    expect(enPill).toHaveAttribute('aria-pressed', 'true');

    // Clicking Français switches the entire UI & tour live, then switch back to English
    await user.click(frPill);
    dialog = await screen.findByRole('dialog', { name: /visite guidée glassbox/i });
    expect(within(dialog).getByText('Choisissez votre langue')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Français' })).toHaveClass(
      'gb-tour-lang-pill--active',
    );
    expect(screen.getByRole('tab', { name: 'Parcours en direct' })).toBeInTheDocument();

    await user.click(esPill);
    dialog = await screen.findByRole('dialog', { name: /visita guiada de glassbox/i });
    expect(within(dialog).getByText('Elige tu idioma')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'English' }));
    dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
    expect(within(dialog).getByText('Choose your language')).toBeInTheDocument();

    // Electron mode hides WebContentsView & renders screenshot preview inside viewport
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });
    expect(screen.getByRole('img', { name: /load checkout preview/i })).toBeInTheDocument();

    // Step 2: Run a live step -> spotlights [data-tour="left-pane"] and keeps WebContentsView LIVE
    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 2 OF 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Run a live step')).toBeInTheDocument();
    expect(document.querySelector('[data-tour="left-pane"]')).not.toBeNull();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
    expect(screen.queryByRole('img', { name: /load checkout preview/i })).not.toBeInTheDocument();

    // Click REAL "Run next step" -> runs step & auto-advances to Step 3 (flow-diagram), hiding WebContentsView again
    await user.click(screen.getByRole('button', { name: /run next step/i }));
    expect(api.runNextStep).toHaveBeenCalledWith('sess-tour-1');
    await waitFor(() => {
      expect(within(dialog).getByText('GUIDED TOUR · STEP 3 OF 7')).toBeInTheDocument();
    });
    expect(within(dialog).getByText('Explore the animated backend flow')).toBeInTheDocument();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    // Step 3: Expand diagram pauses the tour while modal is open; Escape closes ONLY modal & resumes on Step 3!
    await user.click(screen.getByRole('button', { name: /expand diagram/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: /checkout architecture/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /checkout architecture/i })).not.toBeInTheDocument();
    });
    dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 3 OF 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Explore the animated backend flow')).toBeInTheDocument();

    // Step 4: Network drawer (via ArrowRight) -> automatically opens Backend & Network drawer
    const networkBtn = screen.getByRole('button', { name: /backend & network/i });
    expect(networkBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 4 OF 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Inspect captured HTTP & WebSockets')).toBeInTheDocument();
    await waitFor(() => {
      expect(networkBtn).toHaveAttribute('aria-expanded', 'true');
    });

    // Step 5: Agent Chat -> hidden before action, then live WebContentsView BEFORE sending "test invalid promo"
    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 5 OF 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Chat live with the agent')).toBeInTheDocument();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    const boundsCallsBeforeAction = vi.mocked(api.setBrowserBounds).mock.calls.length;
    const quickActionBtn = within(dialog).getByRole('button', {
      name: /try: "test invalid promo"/i,
    });
    await user.click(quickActionBtn);
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
    expect(api.postUserMessage).toHaveBeenCalledWith('sess-tour-1', 'test invalid promo');
    const firstVisibleCallOrder =
      vi.mocked(api.setBrowserBounds).mock.invocationCallOrder[boundsCallsBeforeAction]!;
    const postMsgCallOrder = vi.mocked(api.postUserMessage).mock.invocationCallOrder[0]!;
    expect(firstVisibleCallOrder).toBeLessThan(postMsgCallOrder);
    expect(await screen.findByText('test invalid promo')).toBeInTheDocument();

    const chatInput = screen.getByRole('textbox', { name: /message agent/i });
    chatInput.focus();
    fireEvent.keyDown(chatInput, { key: 'ArrowLeft' });
    fireEvent.keyDown(chatInput, { key: 'ArrowRight' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 5 OF 7')).toBeInTheDocument();
    chatInput.blur();

    // Step 6: Code Walkthrough tab -> still in Live mode, clicking REAL Code Walkthrough tab switches mode & auto-advances to Step 7
    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 6 OF 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Switch to Code Walkthrough')).toBeInTheDocument();
    const liveTab = screen.getByRole('tab', { name: /live walkthrough/i });
    const codeTab = screen.getByRole('tab', { name: /code walkthrough/i });
    expect(liveTab).toHaveAttribute('aria-selected', 'true');

    await user.click(codeTab);
    await waitFor(() => {
      expect(codeTab).toHaveAttribute('aria-selected', 'true');
      expect(within(dialog).getByText('GUIDED TOUR · STEP 7 OF 7')).toBeInTheDocument();
    });
    expect(within(dialog).getByText('Select lines like GitHub')).toBeInTheDocument();

    // Back from Step 7 -> returns to Step 6 in Live mode, ArrowRight advances back to Step 7 without triggering CodeWalkthroughView stop navigation
    await user.click(within(dialog).getByRole('button', { name: /^back$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 6 OF 7')).toBeInTheDocument();
    await waitFor(() => {
      expect(liveTab).toHaveAttribute('aria-selected', 'true');
    });

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 7 OF 7')).toBeInTheDocument();
    expect(api.selectCodeStop).not.toHaveBeenCalled();

    // Step 7: Clicking a real diff line number + Ask agent about L11 opens Diagram & Chat, auto-closes tour, and focuses pre-filled textarea!
    const line11Btn = await screen.findByRole('button', { name: 'Select line 11' });
    await user.click(line11Btn);
    expect(screen.getByRole('region', { name: /selected diff lines/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /ask agent about l11/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
    });

    const cwChatInput = (await screen.findByRole('textbox', {
      name: /message agent/i,
    })) as HTMLTextAreaElement;
    expect(cwChatInput.value).toContain('Regarding server.mjs:L11:');
    expect(document.activeElement).toBe(cwChatInput);
    expect(cwChatInput.selectionStart).toBe(cwChatInput.value.length);

    // Switching back to Live restores WebContentsView
    await user.click(screen.getByRole('tab', { name: /live walkthrough/i }));
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
  });

  it('shows the live executed hint on Step 2 before advancing and supports Replay from Step 1 when already at the last step', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(
      makeSession({
        prRef: 'demo/express-checkout',
        withCodeWalkthrough: true,
        currentStepIndex: 1,
      }),
    );

    render(<App api={api} tourAutoAdvanceDelayMs={180} />);
    await user.click(await screen.findByRole('button', { name: /guided tour/i }));
    const dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });

    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 2 OF 7')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /run next step/i })).toBeDisabled();

    const replayBtn = screen.getByRole('button', { name: /replay from step 1/i });
    expect(replayBtn).toBeEnabled();
    await user.click(replayBtn);

    expect(api.replayFromStart).toHaveBeenCalledWith('sess-tour-1');
    expect(
      await within(dialog).findByText('✓ Step executed — watch the spotlight!'),
    ).toBeInTheDocument();

    await waitFor(
      () => {
        expect(within(dialog).getByText('GUIDED TOUR · STEP 3 OF 7')).toBeInTheDocument();
      },
      { timeout: 1500 },
    );
  });

  it('activates the secondary live-viewport cutout on Step 5 after quick action and positions popover above chat without overlapping viewport', async () => {
    const user = userEvent.setup();
    const prevInnerWidth = window.innerWidth;
    const prevInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 760 });
    try {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const tourId = this.getAttribute('data-tour');
      if (tourId === 'agent-chat') {
        return {
          left: 836,
          top: 510,
          right: 1278,
          bottom: 758,
          width: 442,
          height: 248,
          x: 836,
          y: 510,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (tourId === 'live-viewport') {
        return {
          left: 0,
          top: 84,
          right: 831,
          bottom: 760,
          width: 831,
          height: 676,
          x: 0,
          y: 84,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (tourId === 'language-select') {
        return {
          left: 980,
          top: 8,
          right: 1036,
          bottom: 34,
          width: 56,
          height: 26,
          x: 980,
          y: 8,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    });

    const api = createFakeApi(
      makeSession({
        prRef: 'demo/express-checkout',
        withCodeWalkthrough: true,
      }),
    );

    render(<App api={api} />);
    await user.click(await screen.findByRole('button', { name: /guided tour/i }));
    const dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });

    // Jump straight to Step 5 (agent-chat)
    await user.click(
      within(dialog).getByRole('button', { name: /go to step 5: chat live with the agent/i }),
    );
    expect(within(dialog).getByText('GUIDED TOUR · STEP 5 OF 7')).toBeInTheDocument();

    // Initially 1 cutout around agent-chat, WebContentsView hidden, popover parked to the left
    await waitFor(() => {
      expect(dialog.querySelectorAll('.gb-tour-cutout')).toHaveLength(1);
    });
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });
    const popover = dialog.querySelector('.gb-tour-popover') as HTMLElement;
    expect(popover).toHaveAttribute('data-placement', 'left');

    // Click quick action -> WebContentsView unhides live, dual cutout activates (agent-chat + live-viewport), popover moves to top above chat without overlapping viewport!
    await user.click(within(dialog).getByRole('button', { name: /try: "test invalid promo"/i }));
    await waitFor(() => {
      expect(dialog.querySelectorAll('.gb-tour-cutout')).toHaveLength(2);
    });
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
    expect(popover).toHaveAttribute('data-placement', 'top');
    const popoverLeft = Number.parseFloat(popover.style.left);
    const popoverTop = Number.parseFloat(popover.style.top);
    expect(popoverLeft).toBeGreaterThanOrEqual(831);
    expect(popoverTop).toBeLessThan(510);

    const backdrop = screen.getByTestId('guided-tour-backdrop');
    expect(backdrop).toHaveAttribute('fill-rule', 'evenodd');
    const pathD = backdrop.getAttribute('d') ?? '';
    // Outer subpath + 2 cutout subpaths = 3 Z commands
    expect(pathD.match(/Z/g)).toHaveLength(3);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevInnerWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: prevInnerHeight });
    }
  });

  it('supports all 4 tour dismissal methods (header close ×, Skip tour, Escape, SVG evenodd backdrop click) and restores WebContentsView', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(
      makeSession({
        prRef: 'demo/express-checkout',
        withCodeWalkthrough: true,
      }),
    );

    render(<App api={api} />);
    const openTour = async () => {
      await user.click(await screen.findByRole('button', { name: /guided tour/i }));
      return screen.findByRole('dialog', { name: /glassbox guided tour/i });
    };

    // 1. Header close × button
    let dialog = await openTour();
    const closeBtn = within(dialog).getByRole('button', { name: /close guided tour/i });
    expect(closeBtn).toHaveAttribute('title', 'Close tour (Esc)');
    await user.click(closeBtn);
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });

    // 2. Skip tour button
    dialog = await openTour();
    await user.click(within(dialog).getByRole('button', { name: /skip tour/i }));
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();

    // 3. Escape key
    dialog = await openTour();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();

    // 4. Clicking outside the cutout on the SVG evenodd backdrop path
    dialog = await openTour();
    const backdrop = within(dialog).getByTestId('guided-tour-backdrop');
    expect(backdrop).toHaveAttribute('fill-rule', 'evenodd');
    fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
  });

  it('auto-closes the tour if the session ends or user clicks Jump to Live Step in Code mode', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(
      makeSession({
        prRef: 'demo/express-checkout',
        withCodeWalkthrough: true,
      }),
    );

    render(<App api={api} />);
    await user.click(await screen.findByRole('button', { name: /guided tour/i }));
    let dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });

    // Jump to Step 7 (Code diff stage) and click Jump to Live Step -> closes tour & lands in Live mode
    await user.click(
      within(dialog).getByRole('button', { name: /go to step 7: select lines like github/i }),
    );
    expect(within(dialog).getByText('GUIDED TOUR · STEP 7 OF 7')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /jump to live step/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: /live walkthrough/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Re-open tour and click End walkthrough -> session ends and tour auto-closes
    await user.click(screen.getByRole('button', { name: /guided tour/i }));
    dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
    expect(dialog).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /end walkthrough/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
    });
  });

  it('filters out Code Walkthrough steps when the active session has no codeWalkthrough', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(
      makeSession({
        prRef: 'demo/express-checkout',
        withCodeWalkthrough: false,
      }),
    );

    render(<App api={api} />);
    await user.click(await screen.findByRole('button', { name: /guided tour/i }));

    const dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 1 OF 5')).toBeInTheDocument();

    // Step through to step 5 -> Finish button appears on step 5 and ArrowRight closes
    for (let i = 0; i < 4; i += 1) {
      await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    }
    expect(within(dialog).getByText('GUIDED TOUR · STEP 5 OF 5')).toBeInTheDocument();
    expect(within(dialog).getByText('Chat live with the agent')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^finish$/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
  });
});

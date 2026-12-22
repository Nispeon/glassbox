// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { WalkthroughPlan, WalkthroughSessionState } from '../../src/core/types.js';
import type { BrowserNavigationState, GlassboxApi } from '../../src/renderer/ipc-types.js';
import { App } from '../../src/renderer/App.js';

function makePlan(): WalkthroughPlan {
  return {
    title: 'Add checkout promo validation',
    summary: 'Validates promo codes server-side and updates the order summary.',
    baseUrl: 'http://localhost:3000',
    diagram: {
      title: 'Checkout Flow',
      nodes: [
        {
          id: 'ui',
          label: 'Checkout Form',
          layer: 'browser',
          note: 'Submits promo code via fetch',
          fileRef: 'src/web/CheckoutForm.tsx:42',
        },
        {
          id: 'api',
          label: 'POST /api/promo',
          layer: 'api',
          note: 'Validates coupon format & auth',
          fileRef: 'src/server/routes/promo.ts:18',
        },
        {
          id: 'db',
          label: 'Promo Table',
          layer: 'db',
          note: 'Checks expiration & usage limits',
          fileRef: 'src/server/db/promos.ts:55',
        },
      ],
      edges: [
        { id: 'e1', from: 'ui', to: 'api', label: 'POST /api/promo' },
        { id: 'e2', from: 'api', to: 'db', label: 'SELECT promo' },
      ],
    },
    steps: [
      {
        id: 'step-1',
        title: 'Open checkout page',
        headline: 'Navigates to the checkout page and loads cart totals.',
        action: { type: 'goto', url: '/checkout' },
        explanation:
          'We start on the checkout route so the cart context hydrates before applying any promo code.',
        backendSummary: 'Fetches initial cart pricing from the session endpoint.',
        codePointers: [
          {
            file: 'src/web/CheckoutPage.tsx',
            lines: '12-28',
            summary: 'Hydrates cart state on mount',
            snippet: 'const cart = await fetchCart();',
          },
        ],
        activePath: {
          activeNodes: ['ui', 'api'],
          activeEdges: ['e1'],
        },
      },
      {
        id: 'step-2',
        title: 'Apply promo code',
        headline: 'Submits SAVE20 and updates the discounted total.',
        action: {
          type: 'fill',
          locator: { by: 'label', label: 'Promo code' },
          value: 'SAVE20',
        },
        explanation:
          'The promo endpoint validates expiration dates and atomically reserves a redemption.',
        backendSummary: 'Calls POST /api/promo and queries the Promo Table.',
        codePointers: [
          {
            file: 'src/server/routes/promo.ts',
            lines: '18-44',
            summary: 'Validates promo code and returns discount cents',
            snippet: 'const promo = await db.findPromo(code);',
          },
        ],
        activePath: {
          activeNodes: ['ui', 'api', 'db'],
          activeEdges: ['e1', 'e2'],
        },
      },
    ],
  };
}

function makeSession(overrides: Partial<WalkthroughSessionState> = {}): WalkthroughSessionState {
  const plan = makePlan();
  return {
    sessionId: 'sess-1',
    plan,
    steps: plan.steps.map((spec) => ({
      spec,
      status: 'pending',
    })),
    currentStepIndex: -1,
    viewingSnapshotIndex: null,
    agentState: 'connected',
    chat: [],
    liveUrl: plan.baseUrl,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function createFakeApi(
  initialSession: WalkthroughSessionState | null = null,
  initialNavState: BrowserNavigationState = {
    url: initialSession?.liveUrl ?? '',
    canGoBack: false,
    canGoForward: false,
    isLoading: false,
  },
) {
  let updateListener: ((state: WalkthroughSessionState) => void) | null = null;
  let navListener: ((state: BrowserNavigationState) => void) | null = null;

  const api: GlassboxApi = {
    getActiveSession: vi.fn(async () => initialSession),
    onSessionUpdate: vi.fn((cb) => {
      updateListener = cb;
      return () => {
        if (updateListener === cb) updateListener = null;
      };
    }),
    runNextStep: vi.fn(async () => {
      throw new Error('runNextStep not stubbed');
    }),
    runStep: vi.fn(async () => {
      throw new Error('runStep not stubbed');
    }),
    replayFromStart: vi.fn(async () => {
      throw new Error('replayFromStart not stubbed');
    }),
    selectSnapshot: vi.fn(async () => {
      throw new Error('selectSnapshot not stubbed');
    }),
    returnToLive: vi.fn(async () => {
      throw new Error('returnToLive not stubbed');
    }),
    selectCodeStop: vi.fn(async () => {
      throw new Error('selectCodeStop not stubbed');
    }),
    toggleCodeStopReviewed: vi.fn(async () => {
      throw new Error('toggleCodeStopReviewed not stubbed');
    }),
    exportCodeWalkthrough: vi.fn(async () => {
      throw new Error('exportCodeWalkthrough not stubbed');
    }),
    postUserMessage: vi.fn(async () => {
      throw new Error('postUserMessage not stubbed');
    }),
    sendStepErrorToAgent: vi.fn(async () => {
      throw new Error('sendStepErrorToAgent not stubbed');
    }),
    clearStepError: vi.fn(async () => {
      throw new Error('clearStepError not stubbed');
    }),
    endSession: vi.fn(async () => {
      throw new Error('endSession not stubbed');
    }),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
    getBrowserNavigationState: vi.fn(async () => initialNavState),
    onBrowserNavigationUpdate: vi.fn((cb) => {
      navListener = cb;
      return () => {
        if (navListener === cb) navListener = null;
      };
    }),
    browserGoBack: vi.fn(async () => undefined),
    browserGoForward: vi.fn(async () => undefined),
    browserReload: vi.fn(async () => undefined),
  };

  return {
    api,
    emitSessionUpdate(next: WalkthroughSessionState) {
      updateListener?.(next);
    },
    emitNavUpdate(next: BrowserNavigationState) {
      navListener?.(next);
    },
  };
}

describe('Glassbox Renderer App', () => {
  it('renders an empty state explaining MCP setup and hides the live browser when no walkthrough is active', async () => {
    const { api } = createFakeApi(null);
    render(<App api={api} />);

    expect(await screen.findByText(/no active walkthrough/i)).toBeInTheDocument();
    expect(screen.getByText(/connect your coding agent via mcp/i)).toBeInTheDocument();

    const viewport = screen.getByTestId('browser-viewport');
    expect(viewport).toBeInTheDocument();

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });
  });

  it('displays step headline while keeping Written Explanation collapsed by default, and unfurls on click', async () => {
    const user = userEvent.setup();
    const session = makeSession();
    const { api } = createFakeApi(session);

    render(<App api={api} />);

    expect(
      await screen.findByText('Navigates to the checkout page and loads cart totals.'),
    ).toBeInTheDocument();

    const explanationBtn = screen.getByRole('button', { name: /written explanation/i });
    expect(explanationBtn).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByText(/we start on the checkout route/i),
    ).not.toBeInTheDocument();

    await user.click(explanationBtn);
    expect(explanationBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/we start on the checkout route/i)).toBeInTheDocument();
  });

  it('unfurls Backend & Network drawer, shows captured requests, expands payloads, and shows code pointers', async () => {
    const user = userEvent.setup();
    const base = makeSession();
    base.currentStepIndex = 1;
    base.steps[1] = {
      spec: base.plan.steps[1]!,
      status: 'paused',
      snapshot: {
        stepId: 'step-2',
        stepIndex: 1,
        url: 'http://localhost:3000/checkout',
        network: [
          {
            id: 'req-1',
            method: 'POST',
            url: 'http://localhost:3000/api/promo',
            resourceType: 'fetch',
            status: 200,
            durationMs: 42,
            requestBody: '{"code":"SAVE20"}',
            responseBody: '{"discountCents":2000,"valid":true}',
            timestamp: 1_700_000_000_500,
          },
        ],
        webSockets: [
          {
            id: 'ws-1',
            url: 'ws://localhost:3000/events',
            direction: 'received',
            payload: '{"type":"cart_updated"}',
            timestamp: 1_700_000_000_600,
          },
        ],
        consoleLogs: [
          {
            level: 'info',
            text: 'Applied promo SAVE20',
            timestamp: 1_700_000_000_700,
          },
        ],
        capturedAt: 1_700_000_000_800,
      },
    };

    const { api } = createFakeApi(base);
    render(<App api={api} />);

    const networkBtn = await screen.findByRole('button', { name: /backend & network/i });
    expect(networkBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(networkBtn);
    expect(networkBtn).toHaveAttribute('aria-expanded', 'true');

    expect(
      screen.getByText(/calls post \/api\/promo and queries the promo table/i),
    ).toBeInTheDocument();

    const requestRow = screen.getByRole('button', {
      name: /POST 200 http:\/\/localhost:3000\/api\/promo/i,
    });
    expect(screen.getByText('200')).toBeInTheDocument();
    expect(screen.getByText('42ms')).toBeInTheDocument();

    expect(screen.queryByText(/"discountCents": 2000/)).not.toBeInTheDocument();
    await user.click(requestRow);

    expect(screen.getByText(/"code": "SAVE20"/)).toBeInTheDocument();
    expect(screen.getByText(/"discountCents": 2000/)).toBeInTheDocument();

    expect(screen.getByText(/ws:\/\/localhost:3000\/events/i)).toBeInTheDocument();
    expect(screen.getByText(/applied promo save20/i)).toBeInTheDocument();
    expect(screen.getByText(/src\/server\/routes\/promo\.ts/i)).toBeInTheDocument();
    expect(screen.getByText(/const promo = await db\.findPromo\(code\);/)).toBeInTheDocument();
  });

  it('renders Animated Flow Diagram open by default, shows node details on click, and toggles browser visibility for Expand diagram modal', async () => {
    const user = userEvent.setup();
    const session = makeSession({ currentStepIndex: 0 });
    const { api } = createFakeApi(session);

    render(<App api={api} />);

    const diagramBtn = await screen.findByRole('button', { name: /animated flow diagram/i });
    expect(diagramBtn).toHaveAttribute('aria-expanded', 'true');

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });

    // Active animated edge is present (step-1 activePath has e1 animated)
    const animatedEdges = document.querySelectorAll('[data-animated="true"]');
    expect(animatedEdges.length).toBeGreaterThanOrEqual(1);

    // Clicking a node reveals its note and fileRef
    const uiNode = screen.getByRole('button', { name: /checkout form/i });
    await user.click(uiNode);

    expect(screen.getByText('Submits promo code via fetch')).toBeInTheDocument();
    expect(screen.getByText('src/web/CheckoutForm.tsx:42')).toBeInTheDocument();

    // Expand diagram modal hides native browser and restores on close
    const expandBtn = screen.getByRole('button', { name: /expand diagram/i });
    await user.click(expandBtn);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    const closeBtn = screen.getByRole('button', { name: /close diagram/i });
    await user.click(closeBtn);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
  });

  it('triggers selectSnapshot from step pills, shows snapshot banner & screenshot while hiding live browser, and returns to live', async () => {
    const user = userEvent.setup();
    const initial = makeSession({ currentStepIndex: 1 });
    initial.steps[0] = {
      spec: initial.plan.steps[0]!,
      status: 'paused',
      snapshot: {
        stepId: 'step-1',
        stepIndex: 0,
        url: 'http://localhost:3000/checkout',
        screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        network: [],
        webSockets: [],
        consoleLogs: [],
        capturedAt: 1_700_000_000_200,
      },
    };
    initial.steps[1] = {
      spec: initial.plan.steps[1]!,
      status: 'paused',
      snapshot: {
        stepId: 'step-2',
        stepIndex: 1,
        url: 'http://localhost:3000/checkout?promo=SAVE20',
        network: [],
        webSockets: [],
        consoleLogs: [],
        capturedAt: 1_700_000_000_500,
      },
    };

    const { api } = createFakeApi(initial);
    vi.mocked(api.selectSnapshot).mockImplementation(async (_sid, idx) => ({
      ...initial,
      viewingSnapshotIndex: idx,
    }));
    vi.mocked(api.returnToLive).mockImplementation(async () => ({
      ...initial,
      viewingSnapshotIndex: null,
    }));

    render(<App api={api} />);

    const step1Pill = await screen.findByRole('button', { name: /1.*open checkout page/i });
    await user.click(step1Pill);

    expect(api.selectSnapshot).toHaveBeenCalledWith('sess-1', 0);
    expect(await screen.findByText('Viewing Step 1 snapshot')).toBeInTheDocument();

    const screenshotImg = screen.getByRole('img', { name: /step 1 snapshot/i });
    expect(screenshotImg).toHaveAttribute('src', initial.steps[0]!.snapshot!.screenshotDataUrl);

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    const returnBtn = screen.getByRole('button', { name: /return to live/i });
    await user.click(returnBtn);

    expect(api.returnToLive).toHaveBeenCalledWith('sess-1');
    await waitFor(() => {
      expect(screen.queryByText('Viewing Step 1 snapshot')).not.toBeInTheDocument();
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
  });

  it('displays failed step error alert and calls sendStepErrorToAgent when clicking Send error to agent', async () => {
    const user = userEvent.setup();
    const session = makeSession({ currentStepIndex: 1 });
    session.steps[1] = {
      spec: session.plan.steps[1]!,
      status: 'failed',
      error: 'Timeout waiting for [label="Promo code"]',
    };

    const { api } = createFakeApi(session);
    vi.mocked(api.sendStepErrorToAgent).mockResolvedValue({
      id: 'msg-err-1',
      sender: 'user',
      text: 'Step 2 failed: Timeout waiting for [label="Promo code"]',
      stepIndex: 1,
      timestamp: 1_700_000_001_000,
    });

    render(<App api={api} />);

    expect(
      await screen.findByText('Timeout waiting for [label="Promo code"]'),
    ).toBeInTheDocument();

    const sendErrBtn = screen.getByRole('button', { name: /send error to agent/i });
    await user.click(sendErrBtn);

    expect(api.sendStepErrorToAgent).toHaveBeenCalledWith('sess-1', 1);
  });

  it('calls clearStepError and removes the error banner when clicking Clear error', async () => {
    const user = userEvent.setup();
    const session = makeSession({ currentStepIndex: 1 });
    session.steps[1] = {
      spec: session.plan.steps[1]!,
      status: 'failed',
      error: 'Timeout waiting for [label="Promo code"]',
    };

    const clearedSession = structuredClone(session);
    clearedSession.steps[1] = {
      spec: clearedSession.plan.steps[1]!,
      status: 'pending',
    };

    const { api } = createFakeApi(session);
    vi.mocked(api.clearStepError).mockResolvedValue(clearedSession);

    render(<App api={api} />);

    expect(
      await screen.findByText('Timeout waiting for [label="Promo code"]'),
    ).toBeInTheDocument();

    const clearErrBtn = screen.getByRole('button', { name: /clear error/i });
    await user.click(clearErrBtn);

    expect(api.clearStepError).toHaveBeenCalledWith('sess-1', 1);

    await waitFor(() => {
      expect(
        screen.queryByText('Timeout waiting for [label="Promo code"]'),
      ).not.toBeInTheDocument();
    });
  });

  it('calls boundary API for Run next step, Replay from Step 1, Reset session, End walkthrough, and Go URL', async () => {
    const user = userEvent.setup();
    const session = makeSession({ currentStepIndex: 0, agentState: 'waiting' });
    session.steps[0] = {
      spec: session.plan.steps[0]!,
      status: 'paused',
      snapshot: {
        stepId: 'step-1',
        stepIndex: 0,
        url: 'http://localhost:3000/checkout',
        network: [],
        webSockets: [],
        consoleLogs: [],
        capturedAt: 1_700_000_000_200,
      },
    };

    const { api } = createFakeApi(session);
    vi.mocked(api.runNextStep).mockResolvedValue({ ...session, currentStepIndex: 1 });
    vi.mocked(api.replayFromStart).mockResolvedValue({ ...session, currentStepIndex: 0 });
    vi.mocked(api.endSession).mockResolvedValue({ ...session, agentState: 'ended' });

    render(<App api={api} />);

    expect(await screen.findByText('Listening')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /run next step/i }));
    expect(api.runNextStep).toHaveBeenCalledWith('sess-1');

    await user.click(screen.getByRole('button', { name: /replay from step 1/i }));
    expect(api.replayFromStart).toHaveBeenCalledWith('sess-1');

    await user.click(screen.getByRole('button', { name: /reset session/i }));
    expect(api.resetBrowserSession).toHaveBeenCalledTimes(1);

    const urlInput = screen.getByRole('textbox', { name: /browser url/i });
    await user.clear(urlInput);
    await user.type(urlInput, 'http://localhost:3000/cart');
    await user.click(screen.getByRole('button', { name: /^go$/i }));
    expect(api.navigateBrowser).toHaveBeenCalledWith('http://localhost:3000/cart');

    await user.click(screen.getByRole('button', { name: /end walkthrough/i }));
    expect(api.endSession).toHaveBeenCalledWith('sess-1');
    expect(await screen.findByText('Ended')).toBeInTheDocument();
  });

  it('sends chat messages via postUserMessage and renders incoming agent replies from onSessionUpdate', async () => {
    const user = userEvent.setup();
    const session = makeSession({ currentStepIndex: 0 });
    const { api, emitSessionUpdate } = createFakeApi(session);

    const userMsg = {
      id: 'chat-1',
      sender: 'user' as const,
      text: 'Why did we bypass the cache here?',
      stepIndex: 0,
      timestamp: 1_700_000_002_000,
    };

    vi.mocked(api.postUserMessage).mockResolvedValue(userMsg);

    render(<App api={api} />);

    const chatInput = await screen.findByRole('textbox', { name: /message agent/i });
    await user.type(chatInput, 'Why did we bypass the cache here?{Enter}');

    expect(api.postUserMessage).toHaveBeenCalledWith(
      'sess-1',
      'Why did we bypass the cache here?',
    );
    expect(
      await screen.findByText('Why did we bypass the cache here?'),
    ).toBeInTheDocument();
    expect(chatInput).toHaveValue('');

    // Simulate incoming agent reply pushed via onSessionUpdate
    act(() => {
      emitSessionUpdate({
        ...session,
        chat: [
          userMsg,
          {
            id: 'chat-2',
            sender: 'agent',
            text: 'Because promo redemptions require an atomic DB transaction.',
            stepIndex: 0,
            timestamp: 1_700_000_003_000,
          },
        ],
      });
    });

    expect(
      await screen.findByText('Because promo redemptions require an atomic DB transaction.'),
    ).toBeInTheDocument();
    // Should not duplicate user message when onSessionUpdate echoes it
    expect(screen.getAllByText('Why did we bypass the cache here?')).toHaveLength(1);
  });

  it('returns to live when clicking the current live step pill while reviewing a snapshot', async () => {
    const user = userEvent.setup();
    const session = makeSession({
      currentStepIndex: 1,
      viewingSnapshotIndex: 0,
    });
    session.steps[0] = {
      spec: session.plan.steps[0]!,
      status: 'paused',
      snapshot: {
        stepId: 'step-1',
        stepIndex: 0,
        url: 'http://localhost:3000/checkout',
        network: [],
        webSockets: [],
        consoleLogs: [],
        capturedAt: 1_700_000_000_200,
      },
    };
    session.steps[1] = {
      spec: session.plan.steps[1]!,
      status: 'paused',
      snapshot: {
        stepId: 'step-2',
        stepIndex: 1,
        url: 'http://localhost:3000/checkout?promo=SAVE20',
        network: [],
        webSockets: [],
        consoleLogs: [],
        capturedAt: 1_700_000_000_500,
      },
    };

    const { api } = createFakeApi(session);
    vi.mocked(api.returnToLive).mockResolvedValue({
      ...session,
      viewingSnapshotIndex: null,
    });

    render(<App api={api} />);

    const liveStepPill = await screen.findByRole('button', { name: /2.*apply promo code/i });
    await user.click(liveStepPill);

    expect(api.returnToLive).toHaveBeenCalledWith('sess-1');
  });

  it('supports diagram zoom controls, resizable split divider, and snapshot fallback without screenshot', async () => {
    const user = userEvent.setup();
    const session = makeSession({
      currentStepIndex: 1,
      viewingSnapshotIndex: 0,
    });
    session.steps[0] = {
      spec: session.plan.steps[0]!,
      status: 'paused',
      snapshot: {
        stepId: 'step-1',
        stepIndex: 0,
        url: 'http://localhost:3000/checkout',
        domSummary: 'Cart total: $100',
        network: [],
        webSockets: [],
        consoleLogs: [],
        capturedAt: 1_700_000_000_200,
      },
    };

    const { api } = createFakeApi(session);
    render(<App api={api} />);

    expect(await screen.findByText('Viewing Step 1 snapshot')).toBeInTheDocument();
    expect(screen.getByText('Cart total: $100')).toBeInTheDocument();

    // Zoom controls
    expect(screen.getByText('100%')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /zoom in/i }));
    expect(screen.getByText('120%')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /zoom out/i }));
    expect(screen.getByText('100%')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /zoom in/i }));
    await user.click(screen.getByRole('button', { name: /reset zoom/i }));
    expect(screen.getByText('100%')).toBeInTheDocument();

    // Resizable divider adjusts left pane width
    const divider = screen.getByRole('separator', { name: /resize panes/i });
    const leftPane = screen.getByTestId('browser-viewport').parentElement!;
    expect(leftPane).toHaveStyle({ width: '65%' });

    fireEvent.mouseDown(divider, { clientX: 600 });
    fireEvent.mouseMove(window, { clientX: 720 });
    fireEvent.mouseUp(window);

    expect(leftPane.style.width).not.toBe('65%');
  });

  it('auto-scrolls the chat log to the bottom when new messages appear', async () => {
    const session = makeSession({
      chat: [
        {
          id: 'm1',
          sender: 'agent',
          text: 'Initial walkthrough ready.',
          timestamp: 1_700_000_000_100,
        },
      ],
    });
    const { api, emitSessionUpdate } = createFakeApi(session);

    render(<App api={api} />);

    const chatLog = await screen.findByRole('log');
    Object.defineProperty(chatLog, 'scrollHeight', {
      configurable: true,
      get: () => 840,
    });
    chatLog.scrollTop = 0;

    act(() => {
      emitSessionUpdate({
        ...session,
        chat: [
          ...session.chat,
          {
            id: 'm2',
            sender: 'agent',
            text: 'Here is the explanation of the POST /api/promo handler.',
            timestamp: 1_700_000_001_000,
          },
        ],
      });
    });

    await waitFor(() => {
      expect(chatLog.scrollTop).toBe(840);
    });
  });

  it('pans the flow diagram by click-and-dragging and resets pan on Reset zoom', async () => {
    const user = userEvent.setup();
    const session = makeSession();
    const { api } = createFakeApi(session);

    render(<App api={api} />);

    const canvas = await screen.findByTestId('diagram-canvas-inline');
    const stage = screen.getByTestId('diagram-stage-inline');
    expect(stage).toHaveStyle({ transform: 'translate(0px, 0px)' });

    fireEvent.mouseDown(canvas, { clientX: 200, clientY: 150 });
    fireEvent.mouseMove(window, { clientX: 280, clientY: 190 });
    fireEvent.mouseUp(window);

    expect(stage).toHaveStyle({ transform: 'translate(80px, 40px)' });

    await user.click(screen.getByRole('button', { name: /reset zoom/i }));
    expect(stage).toHaveStyle({ transform: 'translate(0px, 0px)' });
  });

  it('resizes the chat panel vertically when dragging its top separator upward', async () => {
    const session = makeSession();
    const { api } = createFakeApi(session);

    render(<App api={api} />);

    const chatSection = await screen.findByRole('region', { name: /agent chat/i });
    const separator = screen.getByRole('separator', { name: /resize chat panel/i });

    const initialHeight = Number.parseInt(chatSection.style.height || '250', 10);

    fireEvent.mouseDown(separator, { clientY: 500 });
    fireEvent.mouseMove(window, { clientY: 380 });
    fireEvent.mouseUp(window);

    const nextHeight = Number.parseInt(chatSection.style.height || '0', 10);
    expect(nextHeight).toBeGreaterThan(initialHeight);
  });

  it('displays a glanceable action pill describing what the current step interacts with', async () => {
    const session = makeSession({ currentStepIndex: 1 });
    const { api } = createFakeApi(session);

    render(<App api={api} />);

    const pill = await screen.findByTestId('step-action-pill');
    expect(pill).toHaveTextContent(/fill/i);
    expect(pill).toHaveTextContent(/promo code/i);
    expect(pill).toHaveTextContent(/SAVE20/);
  });

  it('auto-scrolls the active step pill into view in the transport bar when the step advances', async () => {
    const initial = makeSession({ currentStepIndex: 0 });
    const { api, emitSessionUpdate } = createFakeApi(initial);

    render(<App api={api} />);

    const step2Pill = await screen.findByRole('button', { name: /2\.\s*apply promo code/i });
    const scrollIntoViewMock = vi.fn();
    step2Pill.scrollIntoView = scrollIntoViewMock;

    act(() => {
      emitSessionUpdate({
        ...initial,
        currentStepIndex: 1,
      });
    });

    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalledWith(
        expect.objectContaining({ inline: 'center', block: 'nearest' }),
      );
    });
  });

  it('renders the Glassbox brand logo in the top bar and empty state with the tagline', async () => {
    const { api, emitSessionUpdate } = createFakeApi(null);
    const { container } = render(<App api={api} />);

    expect(await screen.findByText('See through every PR.')).toBeInTheDocument();

    const topbarLogo = container.querySelector('.gb-brand svg[aria-hidden="true"]');
    expect(topbarLogo).toBeInTheDocument();
    expect(topbarLogo).toHaveAttribute('width', '20');
    expect(topbarLogo).toHaveAttribute('height', '20');
    expect(container.querySelector('.gb-brand-dot')).not.toBeInTheDocument();

    const emptyStateLogo = container.querySelector('.gb-empty-state svg[aria-hidden="true"]');
    expect(emptyStateLogo).toBeInTheDocument();
    expect(emptyStateLogo).toHaveAttribute('width', '40');
    expect(emptyStateLogo).toHaveAttribute('height', '40');

    act(() => {
      emitSessionUpdate(makeSession());
    });

    expect(await screen.findByText('Add checkout promo validation')).toBeInTheDocument();
    expect(container.querySelector('.gb-brand svg[aria-hidden="true"]')).toBeInTheDocument();
    expect(container.querySelector('.gb-empty-state')).not.toBeInTheDocument();
  });

  it('renders Back, Forward, and Reload buttons, syncs URL on nav updates, and invokes navigation APIs', async () => {
    const user = userEvent.setup();
    const session = makeSession();
    const { api, emitNavUpdate } = createFakeApi(session, {
      url: 'http://localhost:3000/checkout',
      canGoBack: false,
      canGoForward: false,
      isLoading: false,
    });

    render(<App api={api} />);

    const backBtn = await screen.findByRole('button', { name: /^back$/i });
    const forwardBtn = screen.getByRole('button', { name: /^forward$/i });
    const reloadBtn = screen.getByRole('button', { name: /^reload$/i });
    const urlInput = screen.getByRole('textbox', { name: /browser url/i }) as HTMLInputElement;

    await waitFor(() => {
      expect(urlInput.value).toBe('http://localhost:3000/checkout');
    });
    expect(backBtn).toBeDisabled();
    expect(forwardBtn).toBeDisabled();
    expect(reloadBtn).toBeEnabled();

    act(() => {
      emitNavUpdate({
        url: 'http://localhost:3000/orders/1',
        canGoBack: true,
        canGoForward: true,
        isLoading: true,
      });
    });

    await waitFor(() => {
      expect(urlInput.value).toBe('http://localhost:3000/orders/1');
      expect(backBtn).toBeEnabled();
      expect(forwardBtn).toBeEnabled();
    });
    expect(screen.getByRole('button', { name: /stop loading/i })).toBeInTheDocument();

    // Clicking Stop loading while isLoading calls browserReload
    await user.click(screen.getByRole('button', { name: /stop loading/i }));
    expect(api.browserReload).toHaveBeenCalledTimes(1);

    // Finish loading -> Reload button returns
    act(() => {
      emitNavUpdate({
        url: 'http://localhost:3000/orders/1',
        canGoBack: true,
        canGoForward: true,
        isLoading: false,
      });
    });

    await user.click(backBtn);
    expect(api.browserGoBack).toHaveBeenCalledTimes(1);

    await user.click(forwardBtn);
    expect(api.browserGoForward).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /^reload$/i }));
    expect(api.browserReload).toHaveBeenCalledTimes(2);

    // Do not clobber URL input while user is actively editing it
    await user.click(urlInput);
    await user.clear(urlInput);
    await user.type(urlInput, 'http://localhost:3000/typing');
    act(() => {
      emitNavUpdate({
        url: 'http://localhost:3000/background-nav',
        canGoBack: true,
        canGoForward: false,
        isLoading: false,
      });
    });
    expect(urlInput.value).toBe('http://localhost:3000/typing');
  });

  it('handles mouse side buttons 3/4 and keyboard shortcuts in live mode without hijacking editable inputs', async () => {
    const user = userEvent.setup();
    const session = makeSession();
    const { api } = createFakeApi(session, {
      url: 'http://localhost:3000/checkout',
      canGoBack: true,
      canGoForward: true,
      isLoading: false,
    });

    render(<App api={api} />);
    await screen.findByRole('button', { name: /^back$/i });

    fireEvent.mouseUp(window, { button: 3 });
    expect(api.browserGoBack).toHaveBeenCalledTimes(1);

    fireEvent.mouseUp(window, { button: 4 });
    expect(api.browserGoForward).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(api.browserGoBack).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(api.browserGoForward).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: 'F5' });
    expect(api.browserReload).toHaveBeenCalledTimes(1);

    // Shortcuts inside editable inputs must NOT navigate away
    const chatInput = screen.getByRole('textbox', { name: /message agent/i });
    await user.click(chatInput);
    fireEvent.keyDown(chatInput, { key: 'ArrowLeft', altKey: true });
    fireEvent.keyDown(chatInput, { key: 'F5' });

    expect(api.browserGoBack).toHaveBeenCalledTimes(2);
    expect(api.browserReload).toHaveBeenCalledTimes(1);
  });

  it('keeps the Guided Tour open on Step 7 when switching from Step 6 to Code Walkthrough even if Diagram & Chat was previously open, and finishes only on Step 7 interaction or Finish', async () => {
    const user = userEvent.setup();
    const baseSession = makeSession({ currentStepIndex: 0 });
    const session: WalkthroughSessionState = {
      ...baseSession,
      plan: {
        ...baseSession.plan,
        prRef: 'demo/express-checkout',
      },
      codeWalkthrough: {
        plan: {
          title: 'Checkout Diff',
          summary: 'Adds promo validation.',
          stops: [
            {
              id: 'stop-1',
              title: 'Validate promo code',
              tag: 'key-change',
              summary: 'Normalizes promo input.',
              hunks: [{ file: 'src/server/routes/promo.ts', startLine: 10, endLine: 13 }],
            },
          ],
        },
        stops: [
          {
            id: 'stop-1',
            title: 'Validate promo code',
            tag: 'key-change',
            summary: 'Normalizes promo input.',
            hunks: [
              {
                file: 'src/server/routes/promo.ts',
                status: 'modified',
                startLine: 10,
                endLine: 13,
                source: 'git-diff',
                hunks: [
                  {
                    header: '@@ -10,2 +10,3 @@',
                    oldStart: 10,
                    oldLines: 2,
                    newStart: 10,
                    newLines: 3,
                    lines: [
                      { type: 'context', content: 'function applyPromo(code) {', oldLine: 10, newLine: 10 },
                      { type: 'add', content: '  return code.trim().toUpperCase();', newLine: 11 },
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
        coverage: { totalFiles: 1, coveredFiles: 1 },
      },
    };

    const { api } = createFakeApi(session);
    vi.mocked(api.postUserMessage).mockImplementation(async (_sid, text) => ({
      id: `msg-${text}`,
      sender: 'user',
      text,
      timestamp: 1_700_000_001_000,
    }));

    render(<App api={api} tourAutoAdvanceDelayMs={0} />);

    // Pre-open Diagram & Chat in Code Walkthrough, then switch back to Live before starting the tour
    await user.click(await screen.findByRole('tab', { name: /code walkthrough/i }));
    const diagramChatBtn = screen.getByRole('button', { name: /diagram & chat/i });
    await user.click(diagramChatBtn);
    expect(diagramChatBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('tab', { name: /live walkthrough/i }));

    // Start Guided Tour, step to Step 5 (agent-chat), trigger off-script chat, then advance to Step 6 (code-tab)
    await user.click(screen.getByRole('button', { name: /guided tour/i }));
    const dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });

    await user.click(within(dialog).getByRole('button', { name: /go to step 5: chat live with the agent/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 5 OF 7')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /try: "test invalid promo"/i }));
    expect(await screen.findByText('test invalid promo')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 6 OF 7')).toBeInTheDocument();

    // Switch to Code Walkthrough in Step 6 -> Step 7 must stay open & visible with the drawer closed
    await user.click(screen.getByRole('tab', { name: /code walkthrough/i }));
    await waitFor(() => {
      expect(within(dialog).getByText('GUIDED TOUR · STEP 7 OF 7')).toBeInTheDocument();
    });
    expect(within(dialog).getByText('Select lines like GitHub')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /diagram & chat/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Interacting with a diff line in Step 7 opens Diagram & Chat with prefilled line reference and finishes the tour
    await user.click(screen.getByRole('button', { name: 'Select line 11' }));
    await user.click(screen.getByRole('button', { name: /ask agent about l11/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
    });
    const cwChatInput = (await screen.findByRole('textbox', {
      name: /message agent/i,
    })) as HTMLTextAreaElement;
    expect(cwChatInput.value).toContain('Regarding src/server/routes/promo.ts:L11:');

    // Re-open the tour after Step 7 left the drawer open: advancing Step 6 -> Step 7 via Next still stays open and closes on Finish
    await user.click(screen.getByRole('button', { name: /guided tour/i }));
    const secondDialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
    await user.click(
      within(secondDialog).getByRole('button', { name: /go to step 6: switch to code walkthrough/i }),
    );
    await user.click(within(secondDialog).getByRole('button', { name: /^next$/i }));
    await waitFor(() => {
      expect(within(secondDialog).getByText('GUIDED TOUR · STEP 7 OF 7')).toBeInTheDocument();
    });
    await user.click(within(secondDialog).getByRole('button', { name: /^finish$/i }));
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
  });

  it('displays a crisp action pill summary for batch steps', async () => {
    const plan = makePlan();
    plan.steps.push({
      id: 'step-3',
      title: 'Fill billing details',
      headline: 'Fills name, email, and submits.',
      action: {
        type: 'batch',
        actions: [
          { type: 'fill', locator: { by: 'label', label: 'Name' }, value: 'Ada' },
          { type: 'fill', locator: { by: 'label', label: 'Email' }, value: 'ada@example.com' },
          { type: 'click', locator: { by: 'role', role: 'button', name: 'Submit' } },
        ],
      },
    });
    const session = makeSession({
      plan,
      steps: plan.steps.map((spec) => ({ spec, status: 'pending' })),
      currentStepIndex: 2,
    });
    const { api } = createFakeApi(session);

    render(<App api={api} />);

    const pill = await screen.findByTestId('step-action-pill');
    expect(pill).toHaveTextContent(/batch/i);
    expect(pill).toHaveTextContent('3 actions (fill → fill → click)');
  });
});

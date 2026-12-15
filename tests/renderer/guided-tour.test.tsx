// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
    ],
  };
}

function makeSession(options: {
  prRef?: string;
  withCodeWalkthrough?: boolean;
  withScreenshot?: boolean;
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
    ],
    currentStepIndex: 0,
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
  return {
    getActiveSession: vi.fn(async () => initialSession),
    onSessionUpdate: vi.fn(() => () => undefined),
    runNextStep: vi.fn(async () => initialSession),
    runStep: vi.fn(async () => initialSession),
    replayFromStart: vi.fn(async () => initialSession),
    selectSnapshot: vi.fn(async () => initialSession),
    returnToLive: vi.fn(async () => initialSession),
    selectCodeStop: vi.fn(async () => initialSession),
    toggleCodeStopReviewed: vi.fn(async () => initialSession),
    exportCodeWalkthrough: vi.fn(async () => ({
      filename: 'walkthrough.md',
      content: '',
      mimeType: 'text/markdown',
    })),
    postUserMessage: vi.fn(async (_sid, text) => ({
      id: 'msg-1',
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
    endSession: vi.fn(async () => ({ ...initialSession, agentState: 'ended' as const })),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
  };
}

describe('Guided Product Tour', () => {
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

  it('walks through all 8 steps with controls & keyboard shortcuts, syncs Live/Code modes, opens Network drawer, and manages Electron WebContentsView bounds', async () => {
    const user = userEvent.setup();
    const api = createFakeApi(
      makeSession({
        prRef: 'demo/express-checkout',
        withCodeWalkthrough: true,
        withScreenshot: true,
      }),
    );

    render(<App api={api} />);

    // Initially in Electron Live mode -> native WebContentsView visible
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });

    // Launch Guided Tour from topbar button
    await user.click(screen.getByRole('button', { name: /guided tour/i }));

    const dialog = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 1 OF 8')).toBeInTheDocument();
    expect(within(dialog).getByText('Live Embedded Browser & Spotlights')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^back$/i })).toBeDisabled();

    // Electron mode hides WebContentsView & renders screenshot preview inside viewport
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });
    expect(screen.getByRole('img', { name: /load checkout preview/i })).toBeInTheDocument();

    // Step 2: Transport bar
    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 2 OF 8')).toBeInTheDocument();
    expect(within(dialog).getByText('Step Transport & Frozen Snapshots')).toBeInTheDocument();

    // Step 3: Flow diagram (via ArrowRight)
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 3 OF 8')).toBeInTheDocument();
    expect(within(dialog).getByText('Animated 5-Layer Flow Diagram')).toBeInTheDocument();

    // Step 4: Backend & Network -> automatically opens Network drawer
    const networkBtn = screen.getByRole('button', { name: /backend & network/i });
    expect(networkBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 4 OF 8')).toBeInTheDocument();
    expect(within(dialog).getByText('Backend, Network & Code Pointers')).toBeInTheDocument();
    await waitFor(() => {
      expect(networkBtn).toHaveAttribute('aria-expanded', 'true');
    });

    // Step 5: Agent Chat
    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 5 OF 8')).toBeInTheDocument();
    expect(within(dialog).getByText('Live Interactive Agent Chat')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /live walkthrough/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Step 6: View Switcher -> auto-switches to Code Walkthrough
    await user.click(within(dialog).getByRole('button', { name: /^next$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 6 OF 8')).toBeInTheDocument();
    expect(within(dialog).getByText('Live ↔ Code Walkthrough Switcher')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /code walkthrough/i })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    // Back from Step 6 -> switches back to Live Walkthrough
    await user.click(within(dialog).getByRole('button', { name: /^back$/i }));
    expect(within(dialog).getByText('GUIDED TOUR · STEP 5 OF 8')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /live walkthrough/i })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    // Advance again through 6 -> 7 -> 8 and ensure CodeWalkthroughView ArrowRight does not fire selectCodeStop
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 6 OF 8')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 7 OF 8')).toBeInTheDocument();
    expect(within(dialog).getByText('Narrative Stops & Diff Coverage')).toBeInTheDocument();
    expect(api.selectCodeStop).not.toHaveBeenCalled();

    // ArrowLeft back to Step 6 also must not trigger CodeWalkthroughView stop navigation
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 6 OF 8')).toBeInTheDocument();
    expect(api.selectCodeStop).not.toHaveBeenCalled();

    // Advance to Step 8 (Finish button)
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('GUIDED TOUR · STEP 8 OF 8')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Side-by-Side Diff & GitHub-Style Line Selection'),
    ).toBeInTheDocument();
    const finishBtn = within(dialog).getByRole('button', { name: /^finish$/i });
    expect(finishBtn).toBeInTheDocument();

    await user.click(finishBtn);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
    });

    // When tour ends on a Code step, view stays in Code mode; switching back to Live restores WebContentsView
    await user.click(screen.getByRole('tab', { name: /live walkthrough/i }));
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
  });

  it('supports all 4 tour dismissal methods (header close ×, Skip tour, Escape, backdrop click) and restores WebContentsView', async () => {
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

    // 4. Clicking outside on the dark backdrop
    dialog = await openTour();
    const backdropSvg = dialog.querySelector('svg.gb-tour-backdrop');
    expect(backdropSvg).not.toBeNull();
    fireEvent.click(backdropSvg!);
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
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
    expect(within(dialog).getByText('Live Interactive Agent Chat')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^finish$/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
  });
});

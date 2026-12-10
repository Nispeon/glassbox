// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  CodeWalkthroughState,
  WalkthroughPlan,
  WalkthroughSessionState,
} from '../../src/core/types.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';
import { App } from '../../src/renderer/App.js';

function makeCodeWalkthroughState(
  overrides: Partial<CodeWalkthroughState> = {},
): CodeWalkthroughState {
  return {
    plan: {
      title: 'Token Verification Refactor',
      summary: 'Moves JWT verification into a dedicated guard with audit logging.',
      diagram: {
        title: 'Auth Flow',
        nodes: [
          { id: 'ui', label: 'Login Form', layer: 'browser' },
          { id: 'api', label: 'Auth Middleware', layer: 'api', fileRef: 'src/auth.ts:10' },
          { id: 'audit', label: 'Audit Logger', layer: 'service', fileRef: 'src/audit.ts:4' },
        ],
        edges: [
          { id: 'e1', from: 'ui', to: 'api', label: 'Bearer JWT' },
          { id: 'e2', from: 'api', to: 'audit', label: 'logFailure()' },
        ],
      },
      stops: [
        {
          id: 'stop-1',
          title: 'Reject missing or guest tokens',
          tag: 'key-change',
          summary: 'Throws an explicit error when the token header is empty.',
          observations: 'Ensure the 401 handler catches AuthError before serializing.',
          linkedStepId: 'step-2',
          activePath: { activeNodes: ['ui', 'api'], activeEdges: ['e1'] },
          hunks: [
            {
              file: 'src/auth.ts',
              startLine: 10,
              endLine: 14,
              note: 'Guard clause runs before JWT decode.',
            },
          ],
        },
        {
          id: 'stop-2',
          title: 'Emit structured audit log',
          tag: 'context',
          summary: 'Records rejected auth attempts for monitoring.',
          activePath: { activeNodes: ['api', 'audit'], activeEdges: ['e2'] },
          hunks: [{ file: 'src/audit.ts', startLine: 4, endLine: 8 }],
        },
      ],
    },
    stops: [
      {
        id: 'stop-1',
        title: 'Reject missing or guest tokens',
        tag: 'key-change',
        summary: 'Throws an explicit error when the token header is empty.',
        observations: 'Ensure the 401 handler catches AuthError before serializing.',
        linkedStepId: 'step-2',
        activePath: { activeNodes: ['ui', 'api'], activeEdges: ['e1'] },
        hunks: [
          {
            file: 'src/auth.ts',
            status: 'modified',
            startLine: 10,
            endLine: 14,
            note: 'Guard clause runs before JWT decode.',
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -10,3 +10,4 @@ export function verifyToken(token: string) {',
                oldStart: 10,
                oldLines: 3,
                newStart: 10,
                newLines: 4,
                lines: [
                  { type: 'context', content: 'if (!token) {', oldLine: 10, newLine: 10 },
                  { type: 'del', content: '  return null;', oldLine: 11 },
                  { type: 'add', content: '  throw new AuthError("Missing");', newLine: 11 },
                  { type: 'add', content: '  // audit logged below', newLine: 12 },
                  { type: 'context', content: '}', oldLine: 12, newLine: 13 },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'stop-2',
        title: 'Emit structured audit log',
        tag: 'context',
        summary: 'Records rejected auth attempts for monitoring.',
        activePath: { activeNodes: ['api', 'audit'], activeEdges: ['e2'] },
        hunks: [
          {
            file: 'src/audit.ts',
            status: 'added',
            startLine: 4,
            endLine: 8,
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -0,0 +1,2 @@',
                oldStart: 0,
                oldLines: 0,
                newStart: 1,
                newLines: 2,
                lines: [
                  { type: 'add', content: 'export function logAuthFailure() {', newLine: 1 },
                  { type: 'add', content: '  return true;', newLine: 2 },
                ],
              },
            ],
          },
        ],
      },
    ],
    selectedStopIndex: 0,
    reviewedStopIds: [],
    uncoveredFiles: [
      {
        file: 'package-lock.json',
        status: 'modified',
        hunks: [
          {
            header: '@@ -1,2 +1,2 @@',
            oldStart: 1,
            oldLines: 2,
            newStart: 1,
            newLines: 2,
            lines: [
              { type: 'del', content: '"version": "1.0.0"', oldLine: 1 },
              { type: 'add', content: '"version": "1.0.1"', newLine: 1 },
            ],
          },
        ],
      },
    ],
    coverage: { coveredFiles: 2, totalFiles: 3 },
    ...overrides,
  };
}

function makeStandaloneCodeSession(): WalkthroughSessionState {
  const cw = makeCodeWalkthroughState();
  return {
    sessionId: 'cw-sess-1',
    plan: {
      title: cw.plan.title,
      summary: cw.plan.summary,
      baseUrl: '',
      diagram: cw.plan.diagram,
      steps: [],
    },
    steps: [],
    currentStepIndex: -1,
    viewingSnapshotIndex: null,
    agentState: 'connected',
    chat: [],
    liveUrl: '',
    codeWalkthrough: cw,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

function makePairedSession(): WalkthroughSessionState {
  const cw = makeCodeWalkthroughState();
  const plan: WalkthroughPlan = {
    title: 'Auth Live + Code Walkthrough',
    baseUrl: 'http://localhost:3000',
    diagram: cw.plan.diagram,
    steps: [
      {
        id: 'step-1',
        title: 'Open login page',
        headline: 'Loads login form.',
        action: { type: 'goto', url: '/login' },
      },
      {
        id: 'step-2',
        title: 'Submit invalid token',
        headline: 'Triggers 401 response.',
        action: { type: 'click', locator: { by: 'role', role: 'button', name: 'Login' } },
      },
    ],
  };

  return {
    sessionId: 'paired-sess-1',
    plan,
    steps: [
      { spec: plan.steps[0]!, status: 'paused' },
      {
        spec: plan.steps[1]!,
        status: 'paused',
        snapshot: {
          stepId: 'step-2',
          stepIndex: 1,
          url: 'http://localhost:3000/login',
          network: [],
          webSockets: [],
          consoleLogs: [],
          capturedAt: 1_700_000_001_000,
        },
      },
    ],
    currentStepIndex: 0,
    viewingSnapshotIndex: null,
    agentState: 'connected',
    chat: [],
    liveUrl: 'http://localhost:3000/login',
    codeWalkthrough: cw,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

function createStatefulFakeApi(initialSession: WalkthroughSessionState) {
  let state = structuredClone(initialSession);
  let updateListener: ((next: WalkthroughSessionState) => void) | null = null;

  const api: GlassboxApi = {
    getActiveSession: vi.fn(async () => structuredClone(state)),
    onSessionUpdate: vi.fn((cb) => {
      updateListener = cb;
      return () => {
        if (updateListener === cb) updateListener = null;
      };
    }),
    runNextStep: vi.fn(async () => structuredClone(state)),
    runStep: vi.fn(async () => structuredClone(state)),
    replayFromStart: vi.fn(async () => structuredClone(state)),
    selectSnapshot: vi.fn(async (_id, stepIndex) => {
      state = { ...state, viewingSnapshotIndex: stepIndex };
      return structuredClone(state);
    }),
    returnToLive: vi.fn(async () => {
      state = { ...state, viewingSnapshotIndex: null };
      return structuredClone(state);
    }),
    selectCodeStop: vi.fn(async (_id, index) => {
      state = {
        ...state,
        codeWalkthrough: { ...state.codeWalkthrough!, selectedStopIndex: index },
      };
      return structuredClone(state);
    }),
    toggleCodeStopReviewed: vi.fn(async (_id, stopId) => {
      const prev = state.codeWalkthrough!.reviewedStopIds;
      const next = prev.includes(stopId)
        ? prev.filter((id) => id !== stopId)
        : [...prev, stopId];
      state = {
        ...state,
        codeWalkthrough: { ...state.codeWalkthrough!, reviewedStopIds: next },
      };
      return structuredClone(state);
    }),
    exportCodeWalkthrough: vi.fn(async (_id, format) => ({
      filename: `walkthrough.${format === 'html' ? 'html' : 'md'}`,
      content: format === 'html' ? '<html></html>' : '# Walkthrough',
    })),
    postUserMessage: vi.fn(async (_id, text) => {
      const msg = {
        id: `msg-${state.chat.length + 1}`,
        sender: 'user' as const,
        text,
        timestamp: 1_700_000_005_000,
      };
      state = { ...state, chat: [...state.chat, msg] };
      return msg;
    }),
    sendStepErrorToAgent: vi.fn(async () => {
      throw new Error('not used');
    }),
    endSession: vi.fn(async () => {
      state = { ...state, agentState: 'ended' };
      return structuredClone(state);
    }),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
  };

  return { api };
}

describe('Code Walkthrough full-window UI', () => {
  it('auto-switches to Code Walkthrough for standalone sessions and keeps native browser hidden', async () => {
    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    render(<App api={api} />);

    expect(
      await screen.findByRole('heading', { name: 'Reject missing or guest tokens' }),
    ).toBeInTheDocument();

    // Native WebContentsView must stay hidden in code mode
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    // Coverage meter & reviewed progress
    expect(screen.getByText(/2\/3 files covered/i)).toBeInTheDocument();
    expect(screen.getByText(/0\/2 reviewed/i)).toBeInTheDocument();
    const rail = screen.getByTestId('code-stops-rail');
    expect(within(rail).getByText('Key change')).toBeInTheDocument();
    expect(within(rail).getByText('Context')).toBeInTheDocument();

    // Observations & hunk note
    expect(
      screen.getByText(/Ensure the 401 handler catches AuthError/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Guard clause runs before JWT decode.')).toBeInTheDocument();

    // Side-by-side table is rendered by default (4 columns per row)
    const diffTable = screen.getByRole('table', { name: /src\/auth\.ts/i });
    expect(diffTable).toBeInTheDocument();
    const firstDataRow = within(diffTable).getAllByRole('row')[0]!;
    expect(within(firstDataRow).getAllByRole('cell')).toHaveLength(4);
    expect(screen.getByText('throw new AuthError("Missing");')).toBeInTheDocument();

    // Right Diagram & Chat drawer is collapsed by default
    expect(screen.queryByLabelText('Agent chat')).not.toBeInTheDocument();
  });

  it('switches between Side-by-side and Unified diff views, and opens uncovered files bucket', async () => {
    const user = userEvent.setup();
    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });

    // Switch to Unified view
    await user.click(screen.getByRole('button', { name: /^unified$/i }));
    expect(screen.queryByRole('table', { name: /src\/auth\.ts/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('unified-diff-view')).toBeInTheDocument();
    expect(screen.getByText('throw new AuthError("Missing");')).toBeInTheDocument();

    // Switch back to Side-by-side
    await user.click(screen.getByRole('button', { name: /side-by-side/i }));
    expect(screen.getByRole('table', { name: /src\/auth\.ts/i })).toBeInTheDocument();

    // Click Other / Mechanical Changes bucket
    await user.click(screen.getByRole('button', { name: /other \/ mechanical changes/i }));
    expect(
      screen.getByRole('heading', { name: /other \/ mechanical changes/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('package-lock.json')).toBeInTheDocument();
    expect(screen.getByText('"version": "1.0.1"')).toBeInTheDocument();
  });

  it('supports stop selection, Mark as read checkboxes, Export Markdown/HTML, and keyboard shortcuts', async () => {
    const user = userEvent.setup();
    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });

    // Mark stop 1 as read via checkbox
    const checkbox = screen.getByRole('checkbox', {
      name: /mark stop 1 as read/i,
    });
    await user.click(checkbox);
    expect(api.toggleCodeStopReviewed).toHaveBeenCalledWith('cw-sess-1', 'stop-1');
    expect(await screen.findByText(/1\/2 reviewed/i)).toBeInTheDocument();

    // Keyboard shortcut 'j' moves to next stop
    fireEvent.keyDown(window, { key: 'j' });
    expect(api.selectCodeStop).toHaveBeenCalledWith('cw-sess-1', 1);
    expect(
      await screen.findByRole('heading', { name: 'Emit structured audit log' }),
    ).toBeInTheDocument();

    // Keyboard shortcut 'k' moves back to previous stop
    fireEvent.keyDown(window, { key: 'k' });
    expect(api.selectCodeStop).toHaveBeenCalledWith('cw-sess-1', 0);
    expect(
      await screen.findByRole('heading', { name: 'Reject missing or guest tokens' }),
    ).toBeInTheDocument();

    // Keyboard shortcut 'r' toggles reviewed on current stop
    fireEvent.keyDown(window, { key: 'r' });
    expect(api.toggleCodeStopReviewed).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/0\/2 reviewed/i)).toBeInTheDocument();

    // Keyboard shortcut '[' collapses left stops rail
    expect(screen.getByTestId('code-stops-rail')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: '[' });
    expect(screen.queryByTestId('code-stops-rail')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: '[' });
    expect(screen.getByTestId('code-stops-rail')).toBeInTheDocument();

    // Export Markdown & HTML buttons
    await user.click(screen.getByRole('button', { name: /export markdown/i }));
    expect(api.exportCodeWalkthrough).toHaveBeenCalledWith('cw-sess-1', 'markdown');
    await user.click(screen.getByRole('button', { name: /export html/i }));
    expect(api.exportCodeWalkthrough).toHaveBeenCalledWith('cw-sess-1', 'html');
  });

  it('opens Diagram & Chat drawer via Ask agent about this hunk, Highlight in Diagram, and ] shortcut without firing shortcuts while typing', async () => {
    const user = userEvent.setup();
    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });

    // Click "Ask agent about this hunk" -> opens drawer & prefills chat input
    await user.click(screen.getByRole('button', { name: /ask agent about this hunk/i }));

    const chatInput = await screen.findByLabelText('Message agent');
    expect((chatInput as HTMLInputElement).value).toContain('src/auth.ts');
    expect((chatInput as HTMLInputElement).value).toContain('10-14');

    // Typing 'j' or 'r' inside chat input must NOT trigger navigation/reviewed shortcuts
    const selectCallsBeforeTyping = (api.selectCodeStop as ReturnType<typeof vi.fn>).mock.calls.length;
    await user.type(chatInput, 'jkr Why throw here?');
    expect((api.selectCodeStop as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      selectCallsBeforeTyping,
    );

    await user.click(screen.getByRole('button', { name: /^send$/i }));
    expect(api.postUserMessage).toHaveBeenCalledWith(
      'cw-sess-1',
      expect.stringContaining('src/auth.ts'),
    );

    // Close drawer via ']' shortcut, then re-open via "Highlight in Diagram"
    chatInput.blur();
    fireEvent.keyDown(window, { key: ']' });
    expect(screen.queryByLabelText('Agent chat')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /highlight in diagram/i }));
    expect(await screen.findByLabelText('Agent chat')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Auth Flow' })).toBeInTheDocument();
  });

  it('supports switching between Live Walkthrough and Code Walkthrough and Jump to Live Step on paired sessions', async () => {
    const user = userEvent.setup();
    const { api } = createStatefulFakeApi(makePairedSession());
    render(<App api={api} />);

    // Paired session starts in Live Walkthrough mode
    expect(await screen.findByText('Open login page')).toBeInTheDocument();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });

    // Switch to Code Walkthrough mode -> hides native browser
    await user.click(screen.getByRole('tab', { name: /code walkthrough/i }));
    expect(
      await screen.findByRole('heading', { name: 'Reject missing or guest tokens' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    // Click "Jump to Live Step" -> jumps to linkedStepId ('step-2') in Live mode
    await user.click(screen.getByRole('button', { name: /jump to live step/i }));
    expect(api.selectSnapshot).toHaveBeenCalledWith('paired-sess-1', 1);
    expect(await screen.findByText(/viewing step 2 snapshot/i)).toBeInTheDocument();
  });
});

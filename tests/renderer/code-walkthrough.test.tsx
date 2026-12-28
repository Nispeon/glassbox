// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    clearStepError: vi.fn(async () => structuredClone(state)),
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

function getDiffCodeLine(expectedText: string): HTMLElement {
  return screen.getByText(
    (_, element) =>
      Boolean(element?.classList.contains('gb-diff-code-text')) &&
      element?.textContent?.trim() === expectedText.trim(),
  );
}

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
      store.set(key, String(value));
    },
  };
}

describe('Code Walkthrough full-window UI', () => {
  const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(window, 'localStorage');
  const originalInnerWidthDesc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  const originalInnerHeightDesc = Object.getOwnPropertyDescriptor(window, 'innerHeight');
  const originalClientHeightDesc = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'clientHeight',
  );

  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      writable: true,
      value: createMemoryStorage(),
    });
  });

  afterEach(() => {
    if (originalLocalStorageDesc) {
      Object.defineProperty(window, 'localStorage', originalLocalStorageDesc);
    } else {
      Reflect.deleteProperty(window, 'localStorage');
    }
    if (originalInnerWidthDesc) {
      Object.defineProperty(window, 'innerWidth', originalInnerWidthDesc);
    }
    if (originalInnerHeightDesc) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeightDesc);
    }
    if (originalClientHeightDesc) {
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeightDesc);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
    }
  });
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
    expect(screen.queryByTestId('inline-coverage-warning')).not.toBeInTheDocument();
    const rail = screen.getByTestId('code-stops-rail');
    expect(within(rail).getByText('Key change')).toBeInTheDocument();
    expect(within(rail).getByText('Context')).toBeInTheDocument();

    // "Other / Mechanical Changes" button must appear above the stop list in DOM order
    const uncoveredBtn = within(rail).getByRole('button', {
      name: /other \/ mechanical changes/i,
    });
    const stopList = within(rail).getByRole('list');
    expect(
      Boolean(uncoveredBtn.compareDocumentPosition(stopList) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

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
    expect(getDiffCodeLine('throw new AuthError("Missing");')).toBeInTheDocument();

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
    expect(getDiffCodeLine('throw new AuthError("Missing");')).toBeInTheDocument();

    // Switch back to Side-by-side
    await user.click(screen.getByRole('button', { name: /side-by-side/i }));
    expect(screen.getByRole('table', { name: /src\/auth\.ts/i })).toBeInTheDocument();

    // Click Other / Mechanical Changes bucket
    await user.click(screen.getByRole('button', { name: /other \/ mechanical changes/i }));
    expect(
      screen.getByRole('heading', { name: /other \/ mechanical changes/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('package-lock.json')).toBeInTheDocument();
    expect(getDiffCodeLine('"version": "1.0.1"')).toBeInTheDocument();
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

    const chatInput = (await screen.findByLabelText('Message agent')) as HTMLTextAreaElement;
    expect(chatInput.value).toContain('src/auth.ts');
    expect(chatInput.value).toContain('10-14');
    // Cursor and focus must be positioned at the very end of the prefilled prompt
    expect(document.activeElement).toBe(chatInput);
    expect(chatInput.selectionStart).toBe(chatInput.value.length);
    expect(chatInput.selectionEnd).toBe(chatInput.value.length);

    // Typing immediately appends at the end, and 'j'/'r' inside chat input must NOT trigger shortcuts
    const selectCallsBeforeTyping = (api.selectCodeStop as ReturnType<typeof vi.fn>).mock.calls.length;
    await user.keyboard('jkr Why throw here?');
    expect((api.selectCodeStop as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      selectCallsBeforeTyping,
    );
    expect(chatInput.value).toMatch(/Regarding src\/auth\.ts \(lines 10-14\): jkr Why throw here\?$/);

    await user.click(screen.getByRole('button', { name: /^send$/i }));
    expect(api.postUserMessage).toHaveBeenCalledWith(
      'cw-sess-1',
      'Regarding src/auth.ts (lines 10-14): jkr Why throw here?',
    );

    // Close drawer via ']' shortcut, then re-open via "Highlight in Diagram" -> stale prefill must not return
    chatInput.blur();
    fireEvent.keyDown(window, { key: ']' });
    expect(screen.queryByLabelText('Agent chat')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /highlight in diagram/i }));
    const reopenedInput = (await screen.findByLabelText('Message agent')) as HTMLTextAreaElement;
    expect(reopenedInput.value).toBe('');
    expect(screen.getByRole('img', { name: 'Auth Flow' })).toBeInTheDocument();
  });

  it('supports GitHub-style single line, Shift+click range, and drag selection in side-by-side and unified diff views', async () => {
    const user = userEvent.setup();
    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });

    // 1. Single line click on right (new) side line 11
    const line11Btn = screen.getByRole('button', { name: 'Select line 11' });
    await user.click(line11Btn);

    const selectionBar = screen.getByRole('region', { name: /selected diff lines/i });
    expect(within(selectionBar).getByText(/src\/auth\.ts:L11\b/)).toBeInTheDocument();
    expect(line11Btn.closest('td')).toHaveAttribute('data-selected', 'true');

    // 2. Shift+click line 13 to extend selection to range L11-L13 (bar moves under line 13)
    const line13Btn = screen.getByRole('button', { name: 'Select line 13' });
    fireEvent.mouseDown(line13Btn, { button: 0, shiftKey: true });
    fireEvent.mouseUp(window);
    const rangeSelectionBar = screen.getByRole('region', { name: /selected diff lines/i });
    expect(within(rangeSelectionBar).getByText(/src\/auth\.ts:L11–L13/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select line 12' }).closest('td')).toHaveAttribute(
      'data-selected',
      'true',
    );
    expect(line13Btn.closest('td')).toHaveAttribute('data-selected', 'true');

    // Ask agent about the selected range -> opens drawer, prefills range, puts cursor at end & scrolls
    await user.click(
      within(rangeSelectionBar).getByRole('button', { name: /ask agent about l11–l13/i }),
    );
    const chatInput = (await screen.findByLabelText('Message agent')) as HTMLTextAreaElement;
    expect(chatInput.value).toBe('Regarding src/auth.ts:L11-L13: ');
    expect(document.activeElement).toBe(chatInput);
    expect(chatInput.selectionStart).toBe(chatInput.value.length);
    expect(chatInput.selectionEnd).toBe(chatInput.value.length);

    // Typing directly sends the targeted question with Enter
    await user.keyboard('Should we log before throwing?{Enter}');
    expect(api.postUserMessage).toHaveBeenCalledWith(
      'cw-sess-1',
      'Regarding src/auth.ts:L11-L13: Should we log before throwing?',
    );

    // 3. Click + drag across old (deleted) line numbers on the left side
    const oldLine10Btn = screen.getByRole('button', { name: 'Select old line 10' });
    const oldLine11Btn = screen.getByRole('button', { name: 'Select old line 11' });
    fireEvent.mouseDown(oldLine10Btn, { button: 0 });
    fireEvent.mouseEnter(oldLine11Btn);
    fireEvent.mouseUp(window);

    const oldSelectionBar = screen.getByRole('region', { name: /selected diff lines/i });
    expect(within(oldSelectionBar).getByText(/src\/auth\.ts:L10–L11/)).toBeInTheDocument();
    await user.click(within(oldSelectionBar).getByRole('button', { name: /ask agent about/i }));
    expect(chatInput.value).toBe('Regarding src/auth.ts:L10-L11 (old): ');
    expect(document.activeElement).toBe(chatInput);
    expect(chatInput.selectionStart).toBe(chatInput.value.length);

    // Escape clears line selection (when focus is outside inputs)
    chatInput.blur();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: /selected diff lines/i })).not.toBeInTheDocument();

    // 4. Clicking directly on a code line also selects it when no text is highlighted
    await user.click(getDiffCodeLine('throw new AuthError("Missing");'));
    expect(
      within(screen.getByRole('region', { name: /selected diff lines/i })).getByText(
        /src\/auth\.ts:L11\b/,
      ),
    ).toBeInTheDocument();

    // 5. Unified view: drag from line 10 across deleted line 11 to new line 12
    await user.click(screen.getByRole('button', { name: /^unified$/i }));
    const unifiedLine10 = screen.getByRole('button', { name: 'Select line 10' });
    const unifiedLine12 = screen.getByRole('button', { name: 'Select line 12' });
    fireEvent.mouseDown(unifiedLine10, { button: 0 });
    fireEvent.mouseEnter(unifiedLine12);
    fireEvent.mouseUp(window);

    const unifiedBar = screen.getByRole('region', { name: /selected diff lines/i });
    expect(within(unifiedBar).getByText(/src\/auth\.ts:L10–L12/)).toBeInTheDocument();
    await user.click(within(unifiedBar).getByRole('button', { name: /ask agent about l10–l12/i }));
    expect(chatInput.value).toBe('Regarding src/auth.ts:L10-L12: ');
    expect(chatInput.selectionStart).toBe(chatInput.value.length);

    // Clear button dismisses selection
    await user.click(within(unifiedBar).getByRole('button', { name: /clear line selection/i }));
    expect(screen.queryByRole('region', { name: /selected diff lines/i })).not.toBeInTheDocument();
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

  it('shows unverified inline coverage notice when created without repoPath or git-diff hunks', async () => {
    const inlineSession = makeStandaloneCodeSession();
    inlineSession.codeWalkthrough = makeCodeWalkthroughState({
      uncoveredFiles: [],
      coverage: { coveredFiles: 1, totalFiles: 1 },
      stops: [
        {
          id: 'stop-inline-1',
          title: 'Inline-only change',
          tag: 'key-change',
          summary: 'Provided via inlineDiff only.',
          hunks: [
            {
              file: 'src/inline.ts',
              status: 'modified',
              source: 'inline',
              hunks: [
                {
                  header: '@@ -1,1 +1,2 @@',
                  oldStart: 1,
                  oldLines: 1,
                  newStart: 1,
                  newLines: 2,
                  lines: [
                    { type: 'context', content: 'const a = 1;', oldLine: 1, newLine: 1 },
                    { type: 'add', content: 'const b = 2;', newLine: 2 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const { api } = createStatefulFakeApi(inlineSession);
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Inline-only change' });
    const notice = screen.getByTestId('inline-coverage-warning');
    expect(notice).toBeInTheDocument();
    expect(notice).toHaveTextContent(/inline diff mode/i);
    expect(notice).toHaveTextContent(/unverified/i);
  });

  it('does not show inline-only coverage notice when uncoveredFiles are present without repoPath or git-diff hunks', async () => {
    const session = makeStandaloneCodeSession();
    session.codeWalkthrough = makeCodeWalkthroughState({
      stops: [
        {
          id: 'stop-inline-with-uncovered',
          title: 'Inline stop with uncovered files',
          tag: 'key-change',
          summary: 'Hunks lack git-diff source, but uncoveredFiles are present.',
          hunks: [
            {
              file: 'src/inline.ts',
              status: 'modified',
              source: 'inline',
              hunks: [
                {
                  header: '@@ -1,1 +1,2 @@',
                  oldStart: 1,
                  oldLines: 1,
                  newStart: 1,
                  newLines: 2,
                  lines: [
                    { type: 'context', content: 'const a = 1;', oldLine: 1, newLine: 1 },
                    { type: 'add', content: 'const b = 2;', newLine: 2 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const { api } = createStatefulFakeApi(session);
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Inline stop with uncovered files' });
    expect(screen.queryByTestId('inline-coverage-warning')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /other \/ mechanical changes/i }),
    ).toBeInTheDocument();
  });

  it('clamps oversized stored drawer dimensions immediately and shrinks without a dead zone on inward keys', async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1000,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 600,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('gb-cw-drawer') ? 400 : 0;
      },
    });
    window.localStorage.setItem('glassbox:cw-drawer-width', '2000');
    window.localStorage.setItem('glassbox:cw-drawer-diagram-height', '2000');

    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });
    await user.click(screen.getByRole('button', { name: /highlight in diagram/i }));

    const drawer = await screen.findByRole('complementary', { name: /diagram and agent chat/i });
    const diagramBox = drawer.querySelector('.gb-cw-drawer-diagram') as HTMLElement;
    const widthSeparator = within(drawer).getByRole('separator', {
      name: /resize diagram and chat drawer/i,
    });
    const splitSeparator = within(drawer).getByRole('separator', {
      name: /resize diagram and chat split/i,
    });

    // Clamped immediately on mount: width max = round(1000 * 0.6) = 600, height max = round(400 * 0.65) = 260
    expect(widthSeparator).toHaveAttribute('aria-valuemax', '600');
    expect(widthSeparator).toHaveAttribute('aria-valuenow', '600');
    expect(Number(widthSeparator.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(
      Number(widthSeparator.getAttribute('aria-valuemax')),
    );
    expect(drawer.style.width).toBe('600px');

    expect(splitSeparator).toHaveAttribute('aria-valuemax', '260');
    expect(splitSeparator).toHaveAttribute('aria-valuenow', '260');
    expect(Number(splitSeparator.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(
      Number(splitSeparator.getAttribute('aria-valuemax')),
    );
    expect(diagramBox.style.height).toBe('260px');

    // Inward keys shrink immediately without any dead zone
    fireEvent.keyDown(widthSeparator, { key: 'ArrowRight' });
    expect(widthSeparator).toHaveAttribute('aria-valuenow', '580');
    expect(drawer.style.width).toBe('580px');

    fireEvent.keyDown(splitSeparator, { key: 'ArrowUp' });
    expect(splitSeparator).toHaveAttribute('aria-valuenow', '240');
    expect(diagramBox.style.height).toBe('240px');
  });

  it('re-clamps drawer aria-valuenow and aria-valuemax when window shrinks and dispatches resize', async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1200,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 800,
    });
    window.localStorage.setItem('glassbox:cw-drawer-width', '600');
    window.localStorage.setItem('glassbox:cw-drawer-diagram-height', '400');

    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });
    await user.click(screen.getByRole('button', { name: /highlight in diagram/i }));

    const drawer = await screen.findByRole('complementary', { name: /diagram and agent chat/i });
    const diagramBox = drawer.querySelector('.gb-cw-drawer-diagram') as HTMLElement;
    const widthSeparator = within(drawer).getByRole('separator', {
      name: /resize diagram and chat drawer/i,
    });
    const splitSeparator = within(drawer).getByRole('separator', {
      name: /resize diagram and chat split/i,
    });

    expect(widthSeparator).toHaveAttribute('aria-valuemax', '720');
    expect(widthSeparator).toHaveAttribute('aria-valuenow', '600');
    expect(splitSeparator).toHaveAttribute('aria-valuemax', '520');
    expect(splitSeparator).toHaveAttribute('aria-valuenow', '400');

    // Shrink viewport and fire resize
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 600,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 400,
    });
    fireEvent(window, new Event('resize'));

    expect(widthSeparator).toHaveAttribute('aria-valuemax', '360');
    expect(widthSeparator).toHaveAttribute('aria-valuenow', '360');
    expect(Number(widthSeparator.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(
      Number(widthSeparator.getAttribute('aria-valuemax')),
    );
    expect(drawer.style.width).toBe('360px');

    expect(splitSeparator).toHaveAttribute('aria-valuemax', '260');
    expect(splitSeparator).toHaveAttribute('aria-valuenow', '260');
    expect(Number(splitSeparator.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(
      Number(splitSeparator.getAttribute('aria-valuemax')),
    );
    expect(diagramBox.style.height).toBe('260px');

    // Pressing inward keys after resize also shrinks immediately from the new clamped bounds
    fireEvent.keyDown(widthSeparator, { key: 'ArrowRight' });
    expect(widthSeparator).toHaveAttribute('aria-valuenow', '340');
    expect(drawer.style.width).toBe('340px');

    fireEvent.keyDown(splitSeparator, { key: 'ArrowUp' });
    expect(splitSeparator).toHaveAttribute('aria-valuenow', '240');
    expect(diagramBox.style.height).toBe('240px');
  });

  it('supports resizing the right drawer width and diagram/chat vertical split via drag and keyboard, persisting to localStorage', async () => {
    const user = userEvent.setup();
    const { api } = createStatefulFakeApi(makeStandaloneCodeSession());
    const { unmount } = render(<App api={api} />);

    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });

    // Open the right drawer
    await user.click(screen.getByRole('button', { name: /highlight in diagram/i }));
    const drawer = await screen.findByRole('complementary', { name: /diagram and agent chat/i });
    const diagramBox = drawer.querySelector('.gb-cw-drawer-diagram') as HTMLElement;
    expect(diagramBox).not.toBeNull();
    expect(drawer.style.width).toBe('380px');
    expect(diagramBox.style.height).toBe('220px');

    const widthSeparator = within(drawer).getByRole('separator', {
      name: /resize diagram and chat drawer/i,
    });
    const splitSeparator = within(drawer).getByRole('separator', {
      name: /resize diagram and chat split/i,
    });

    // Drag width handle 100px to the left -> widens drawer from 380px to 480px
    fireEvent.mouseDown(widthSeparator, { clientX: 600 });
    fireEvent.mouseMove(window, { clientX: 500 });
    fireEvent.mouseUp(window);
    expect(drawer.style.width).toBe('480px');
    expect(window.localStorage.getItem('glassbox:cw-drawer-width')).toBe('480');

    // Keyboard ArrowRight on width separator shrinks by 20px without changing active stop
    widthSeparator.focus();
    fireEvent.keyDown(widthSeparator, { key: 'ArrowRight' });
    expect(drawer.style.width).toBe('460px');
    expect(window.localStorage.getItem('glassbox:cw-drawer-width')).toBe('460');
    expect(api.selectCodeStop).not.toHaveBeenCalled();

    // Keyboard ArrowLeft widens by 20px
    fireEvent.keyDown(widthSeparator, { key: 'ArrowLeft' });
    expect(drawer.style.width).toBe('480px');
    expect(window.localStorage.getItem('glassbox:cw-drawer-width')).toBe('480');

    // Drag vertical diagram/chat split down 60px -> diagram height increases from 220px to 280px
    fireEvent.mouseDown(splitSeparator, { clientY: 300 });
    fireEvent.mouseMove(window, { clientY: 360 });
    fireEvent.mouseUp(window);
    expect(diagramBox.style.height).toBe('280px');
    expect(window.localStorage.getItem('glassbox:cw-drawer-diagram-height')).toBe('280');

    // Keyboard ArrowUp decreases diagram height by 20px (gives chat more space)
    splitSeparator.focus();
    fireEvent.keyDown(splitSeparator, { key: 'ArrowUp' });
    expect(diagramBox.style.height).toBe('260px');
    expect(window.localStorage.getItem('glassbox:cw-drawer-diagram-height')).toBe('260');

    // Remount restores persisted width and diagram height
    unmount();
    render(<App api={api} />);
    await screen.findByRole('heading', { name: 'Reject missing or guest tokens' });
    await user.click(screen.getByRole('button', { name: /highlight in diagram/i }));
    const restoredDrawer = await screen.findByRole('complementary', {
      name: /diagram and agent chat/i,
    });
    const restoredDiagram = restoredDrawer.querySelector('.gb-cw-drawer-diagram') as HTMLElement;
    expect(restoredDrawer.style.width).toBe('480px');
    expect(restoredDiagram.style.height).toBe('260px');
  });
});

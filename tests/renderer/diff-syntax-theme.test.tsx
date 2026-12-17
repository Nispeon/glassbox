// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeWalkthroughState, WalkthroughSessionState } from '../../src/core/types.js';
import { App } from '../../src/renderer/App.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';
import {
  DIFF_SYNTAX_THEME_STORAGE_KEY,
  SYNTAX_THEME_PRESETS,
  getPresetById,
  hexToRgba,
} from '../../src/renderer/syntax/themes.js';

function makeMultiLangSession(): WalkthroughSessionState {
  const cw: CodeWalkthroughState = {
    plan: {
      title: 'Multi-language Syntax & XSS Walkthrough',
      summary: 'Verifies syntax highlighting, themes, and XSS safety across languages.',
      stops: [
        {
          id: 'stop-1',
          title: 'Tokenize TypeScript, Python, JSON, and HTML safely',
          tag: 'key-change',
          summary: 'Adds guarded token verification and configuration.',
          hunks: [
            { file: 'src/auth.ts' },
            { file: 'scripts/check.py' },
            { file: 'config.json' },
            { file: 'public/widget.html' },
          ],
        },
      ],
    },
    stops: [
      {
        id: 'stop-1',
        title: 'Tokenize TypeScript, Python, JSON, and HTML safely',
        tag: 'key-change',
        summary: 'Adds guarded token verification and configuration.',
        hunks: [
          {
            file: 'src/auth.ts',
            status: 'modified',
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -1,4 +1,6 @@',
                oldStart: 1,
                oldLines: 4,
                newStart: 1,
                newLines: 6,
                lines: [
                  {
                    type: 'context',
                    content: 'export function verifyToken(token: string) {',
                    oldLine: 1,
                    newLine: 1,
                  },
                  {
                    type: 'del',
                    content: '  return null;',
                    oldLine: 2,
                  },
                  {
                    type: 'add',
                    content: '  /* multi-line',
                    newLine: 2,
                  },
                  {
                    type: 'add',
                    content: '   * guard comment */',
                    newLine: 3,
                  },
                  {
                    type: 'add',
                    content: '  throw new AuthError("Missing");',
                    newLine: 4,
                  },
                  {
                    type: 'add',
                    content: '  // trailing note',
                    newLine: 5,
                  },
                  {
                    type: 'context',
                    content: '}',
                    oldLine: 4,
                    newLine: 6,
                  },
                ],
              },
            ],
          },
          {
            file: 'scripts/check.py',
            status: 'added',
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -0,0 +1,2 @@',
                oldStart: 0,
                oldLines: 0,
                newStart: 1,
                newLines: 2,
                lines: [
                  { type: 'add', content: 'def validate_count(limit: int = 42) -> bool:', newLine: 1 },
                  { type: 'add', content: '    return limit > 0', newLine: 2 },
                ],
              },
            ],
          },
          {
            file: 'config.json',
            status: 'modified',
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -1,1 +1,1 @@',
                oldStart: 1,
                oldLines: 1,
                newStart: 1,
                newLines: 1,
                lines: [
                  { type: 'del', content: '"retries": 2', oldLine: 1 },
                  { type: 'add', content: '"retries": 5', newLine: 1 },
                ],
              },
            ],
          },
          {
            file: 'public/widget.html',
            status: 'added',
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -0,0 +1,1 @@',
                oldStart: 0,
                oldLines: 0,
                newStart: 1,
                newLines: 1,
                lines: [
                  {
                    type: 'add',
                    content: '<script>alert(1)</script><div class="card">Hi &amp; bye</div>',
                    newLine: 1,
                  },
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
        file: 'src/helper.js',
        status: 'modified',
        hunks: [
          {
            header: '@@ -1,1 +1,1 @@',
            oldStart: 1,
            oldLines: 1,
            newStart: 1,
            newLines: 1,
            lines: [
              { type: 'add', content: 'const answer = 42;', newLine: 1 },
            ],
          },
        ],
      },
    ],
    coverage: { coveredFiles: 4, totalFiles: 5 },
  };

  return {
    sessionId: 'syntax-sess-1',
    plan: {
      title: cw.plan.title,
      summary: cw.plan.summary,
      baseUrl: '',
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

function makeFakeApi(session: WalkthroughSessionState): GlassboxApi {
  let state = structuredClone(session);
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
    exportCodeWalkthrough: vi.fn(async () => ({ filename: 'w.md', content: '# w' })),
    postUserMessage: vi.fn(async (_id, text) => ({
      id: 'm1',
      sender: 'user' as const,
      text,
      timestamp: Date.now(),
    })),
    sendStepErrorToAgent: vi.fn(async () => {
      throw new Error('not used');
    }),
    clearStepError: vi.fn(async () => structuredClone(state)),
    endSession: vi.fn(async () => structuredClone(state)),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
  };
}

function installMemoryStorage(): Storage {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  return storage;
}

describe('Diff syntax highlighting and theme customizer', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('renders syntax token spans across TypeScript, Python, JSON, and HTML in split & unified views without HTML injection', async () => {
    const user = userEvent.setup();
    const { container } = render(<App api={makeFakeApi(makeMultiLangSession())} />);

    await screen.findByRole('heading', {
      name: /tokenize typescript, python, json, and html safely/i,
    });

    // TypeScript table: keyword, function, class, string, multi-line comment
    const tsTable = screen.getByRole('table', { name: /src\/auth\.ts/i });
    expect(tsTable.querySelector('.gb-syn-keyword')?.textContent).toBe('export');
    expect(
      Array.from(tsTable.querySelectorAll('.gb-syn-function')).some(
        (el) => el.textContent === 'verifyToken',
      ),
    ).toBe(true);
    expect(
      Array.from(tsTable.querySelectorAll('.gb-syn-class')).some(
        (el) => el.textContent === 'AuthError',
      ),
    ).toBe(true);
    expect(
      Array.from(tsTable.querySelectorAll('.gb-syn-string')).some(
        (el) => el.textContent === '"Missing"',
      ),
    ).toBe(true);
    const commentTexts = Array.from(tsTable.querySelectorAll('.gb-syn-comment')).map(
      (el) => el.textContent,
    );
    expect(commentTexts).toContain('/* multi-line');
    expect(commentTexts).toContain('   * guard comment */');
    expect(commentTexts).toContain('// trailing note');

    // Python table: keyword, function, number
    const pyTable = screen.getByRole('table', { name: /scripts\/check\.py/i });
    expect(pyTable.querySelector('.gb-syn-keyword')?.textContent).toBe('def');
    expect(pyTable.querySelector('.gb-syn-function')?.textContent).toBe('validate_count');
    expect(
      Array.from(pyTable.querySelectorAll('.gb-syn-number')).some((el) => el.textContent === '42'),
    ).toBe(true);

    // JSON table: property & number on both deleted and added sides
    const jsonTable = screen.getByRole('table', { name: /config\.json/i });
    expect(jsonTable.querySelector('.gb-syn-property')?.textContent).toBe('"retries"');
    const jsonNumbers = Array.from(jsonTable.querySelectorAll('.gb-syn-number')).map(
      (el) => el.textContent,
    );
    expect(jsonNumbers).toEqual(['2', '5']);

    // XSS safety: <script>alert(1)</script> must NOT inject an actual <script> element
    const htmlTable = screen.getByRole('table', { name: /public\/widget\.html/i });
    expect(container.querySelector('script')).toBeNull();
    expect(htmlTable.querySelector('.gb-syn-tag')).toBeInTheDocument();
    expect(
      Array.from(htmlTable.querySelectorAll('.gb-diff-code-text')).some(
        (el) => el.textContent === '<script>alert(1)</script><div class="card">Hi &amp; bye</div>',
      ),
    ).toBe(true);

    // Clicking directly on a syntax token span inside a code cell triggers line selection
    const throwKeyword = Array.from(tsTable.querySelectorAll('.gb-syn-keyword')).find(
      (el) => el.textContent === 'throw',
    );
    expect(throwKeyword).toBeTruthy();
    await user.click(throwKeyword!);
    const selectionBar = screen.getByRole('region', { name: /selected diff lines/i });
    expect(within(selectionBar).getByText(/src\/auth\.ts:L4\b/)).toBeInTheDocument();

    // Switch to Unified view: syntax tokens remain intact
    await user.click(screen.getByRole('button', { name: /^unified$/i }));
    const unifiedViews = screen.getAllByTestId('unified-diff-view');
    expect(unifiedViews[0]?.querySelector('.gb-syn-class')?.textContent).toBe('AuthError');
    expect(unifiedViews[2]?.querySelector('.gb-syn-property')?.textContent).toBe('"retries"');
    expect(container.querySelector('script')).toBeNull();
  });

  it('switches curated theme presets, updates CSS variables live, and persists to localStorage', async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(<App api={makeFakeApi(makeMultiLangSession())} />);

    await screen.findByRole('heading', {
      name: /tokenize typescript, python, json, and html safely/i,
    });

    const cwShell = container.querySelector('.gb-cw-shell') as HTMLElement;
    const ocean = getPresetById('ocean-blue').palette;
    expect(cwShell.style.getPropertyValue('--gb-syn-keyword')).toBe(ocean.keyword);
    expect(cwShell.style.getPropertyValue('--gb-diff-add-bg')).toBe(
      hexToRgba(ocean.diffAddTint, 0.16),
    );

    const themeSelect = screen.getByRole('combobox', {
      name: /syntax theme/i,
    }) as HTMLSelectElement;
    expect(themeSelect.options).toHaveLength(SYNTAX_THEME_PRESETS.length);
    expect(themeSelect.value).toBe('ocean-blue');

    // Switch to Dracula
    await user.selectOptions(themeSelect, 'dracula');
    const dracula = getPresetById('dracula').palette;
    expect(cwShell.style.getPropertyValue('--gb-syn-keyword')).toBe(dracula.keyword);
    expect(cwShell.style.getPropertyValue('--gb-syn-string')).toBe(dracula.string);
    expect(cwShell.style.getPropertyValue('--gb-diff-del-bg')).toBe(
      hexToRgba(dracula.diffDelTint, 0.16),
    );

    const saved = JSON.parse(
      window.localStorage.getItem(DIFF_SYNTAX_THEME_STORAGE_KEY) ?? '{}',
    ) as { presetId?: string };
    expect(saved.presetId).toBe('dracula');

    // Remount restores persisted preset
    unmount();
    const remounted = render(<App api={makeFakeApi(makeMultiLangSession())} />);
    await remounted.findByRole('heading', {
      name: /tokenize typescript, python, json, and html safely/i,
    });
    const remountSelect = remounted.getByRole('combobox', {
      name: /syntax theme/i,
    }) as HTMLSelectElement;
    expect(remountSelect.value).toBe('dracula');
    expect(
      (remounted.container.querySelector('.gb-cw-shell') as HTMLElement).style.getPropertyValue(
        '--gb-syn-keyword',
      ),
    ).toBe(dracula.keyword);
  });

  it('edits token colors live in the popover, persists across remount, closes on Esc, and resets preset', async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(<App api={makeFakeApi(makeMultiLangSession())} />);

    await screen.findByRole('heading', {
      name: /tokenize typescript, python, json, and html safely/i,
    });

    const colorsBtn = screen.getByRole('button', { name: /customize syntax colors/i });
    expect(colorsBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(colorsBtn);
    expect(colorsBtn).toHaveAttribute('aria-expanded', 'true');

    const dialog = screen.getByRole('dialog', { name: /syntax theme colors/i });
    expect(dialog).toBeInTheDocument();

    // Edit Keywords via color input
    const keywordsPicker = within(dialog).getByLabelText('Keywords color') as HTMLInputElement;
    fireEvent.change(keywordsPicker, { target: { value: '#ff00aa' } });

    // Edit Functions via hex input
    const functionsHex = within(dialog).getByLabelText('Functions hex') as HTMLInputElement;
    await user.clear(functionsHex);
    await user.type(functionsHex, '#22d3ee');

    // Edit Added line bg via hex input
    const addBgHex = within(dialog).getByLabelText('Added line bg hex') as HTMLInputElement;
    fireEvent.change(addBgHex, { target: { value: '#10b981' } });

    const cwShell = container.querySelector('.gb-cw-shell') as HTMLElement;
    expect(cwShell.style.getPropertyValue('--gb-syn-keyword')).toBe('#ff00aa');
    expect(cwShell.style.getPropertyValue('--gb-syn-function')).toBe('#22d3ee');
    expect(cwShell.style.getPropertyValue('--gb-diff-add-bg')).toBe(hexToRgba('#10b981', 0.16));
    expect(within(dialog).getByText('Custom')).toBeInTheDocument();

    // Escape closes popover cleanly
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /syntax theme colors/i })).not.toBeInTheDocument();

    // Remount keeps custom overrides
    unmount();
    const remounted = render(<App api={makeFakeApi(makeMultiLangSession())} />);
    await remounted.findByRole('heading', {
      name: /tokenize typescript, python, json, and html safely/i,
    });
    const remountShell = remounted.container.querySelector('.gb-cw-shell') as HTMLElement;
    expect(remountShell.style.getPropertyValue('--gb-syn-keyword')).toBe('#ff00aa');
    expect(remountShell.style.getPropertyValue('--gb-syn-function')).toBe('#22d3ee');

    // Reset preset restores Ocean Blue defaults
    await user.click(remounted.getByRole('button', { name: /customize syntax colors/i }));
    const reopenedDialog = remounted.getByRole('dialog', { name: /syntax theme colors/i });
    await user.click(within(reopenedDialog).getByRole('button', { name: /reset preset/i }));

    const ocean = getPresetById('ocean-blue').palette;
    expect(remountShell.style.getPropertyValue('--gb-syn-keyword')).toBe(ocean.keyword);
    expect(remountShell.style.getPropertyValue('--gb-syn-function')).toBe(ocean.function);
    expect(remountShell.style.getPropertyValue('--gb-diff-add-bg')).toBe(
      hexToRgba(ocean.diffAddTint, 0.16),
    );

    // Close button closes dialog; uncovered files view also exposes theme controls
    await user.click(within(reopenedDialog).getByRole('button', { name: /close/i }));
    expect(
      remounted.queryByRole('dialog', { name: /syntax theme colors/i }),
    ).not.toBeInTheDocument();

    await user.click(remounted.getByRole('button', { name: /other \/ mechanical changes/i }));
    expect(remounted.getByRole('combobox', { name: /syntax theme/i })).toBeInTheDocument();
    expect(
      remounted.container.querySelector('.gb-syn-keyword')?.textContent,
    ).toBe('const');
  });
});

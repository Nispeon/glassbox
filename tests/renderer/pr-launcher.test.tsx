// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WalkthroughPlan, WalkthroughSessionState } from '../../src/core/types.js';
import type {
  LaunchedPrSession,
  ProjectLauncherConfig,
  RemotePrSummary,
  RepoGlassboxConfig,
} from '../../src/launcher/index.js';
import { App } from '../../src/renderer/App.js';
import { fr } from '../../src/renderer/i18n/locales/fr.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';

function makeActiveSession(overrides: Partial<WalkthroughPlan> = {}): WalkthroughSessionState {
  const plan: WalkthroughPlan = {
    title: 'Active walkthrough',
    baseUrl: 'http://localhost:3000',
    steps: [
      {
        id: 's1',
        title: 'Home',
        headline: 'Opens home page',
        action: { type: 'goto', url: '/' },
      },
    ],
    ...overrides,
  };
  return {
    sessionId: 'sess-live',
    plan,
    steps: [{ spec: plan.steps[0]!, status: 'paused' }],
    currentStepIndex: 0,
    viewingSnapshotIndex: null,
    agentState: 'waiting',
    chat: [],
    liveUrl: 'http://localhost:3000',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

function makeFakeApi(opts?: {
  session?: WalkthroughSessionState | null;
  projects?: ProjectLauncherConfig[];
  prs?: RemotePrSummary[];
  activeLaunch?: LaunchedPrSession | null;
  repoConfig?: RepoGlassboxConfig | null;
}) {
  let projects = [...(opts?.projects ?? [])];
  const prs = opts?.prs ?? [];
  let activeLaunch = opts?.activeLaunch ?? null;
  let sessionListener: ((state: WalkthroughSessionState) => void) | null = null;

  const listProjects = vi.fn(async () => [...projects]);
  const upsertProject = vi.fn(async (project: ProjectLauncherConfig) => {
    const idx = projects.findIndex((p) => p.id === project.id);
    projects =
      idx >= 0
        ? projects.map((p, i) => (i === idx ? project : p))
        : [...projects, project];
    return [...projects];
  });
  const removeProject = vi.fn(async (projectId: string) => {
    projects = projects.filter((p) => p.id !== projectId);
    return [...projects];
  });
  const readRepoConfig = vi.fn(async () => opts?.repoConfig ?? null);
  const listPullRequests = vi.fn(async (_projectId: string, search?: string) => {
    const q = search?.trim().toLowerCase() ?? '';
    if (!q) return [...prs];
    return prs.filter(
      (pr) =>
        pr.title.toLowerCase().includes(q) ||
        pr.author.toLowerCase().includes(q) ||
        pr.headRefName.toLowerCase().includes(q) ||
        String(pr.number).includes(q.replace(/^#/, '')),
    );
  });
  const launchPullRequest = vi.fn(async (projectId: string, pr: RemotePrSummary) => {
    const project = projects.find((p) => p.id === projectId);
    activeLaunch = {
      launchId: `launch-${pr.number}`,
      projectId,
      repo: project?.repo ?? 'acme/webapp',
      pr,
      worktreePath: `/tmp/glassbox-worktrees/acme-webapp-pr-${pr.number}`,
      appUrl: project?.appUrl,
      status: 'running',
      devServerRunning: Boolean(project?.devCommand),
      agentRunning: true,
      createdAt: 1_700_000_010_000,
    };
    return activeLaunch;
  });
  const getActivePrLaunch = vi.fn(async () => activeLaunch);
  const cleanupPrWorktree = vi.fn(async () => {
    if (!activeLaunch) return null;
    const cleaned = {
      ...activeLaunch,
      status: 'cleaned' as const,
      devServerRunning: false,
      agentRunning: false,
    };
    activeLaunch = null;
    return cleaned;
  });

  const api: GlassboxApi = {
    getActiveSession: vi.fn(async () => opts?.session ?? null),
    onSessionUpdate: vi.fn((cb) => {
      sessionListener = cb;
      return () => {
        if (sessionListener === cb) sessionListener = null;
      };
    }),
    runNextStep: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    runStep: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    replayFromStart: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    selectSnapshot: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    returnToLive: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    selectCodeStop: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    toggleCodeStopReviewed: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    exportCodeWalkthrough: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    postUserMessage: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    sendStepErrorToAgent: vi.fn(async () => {
      throw new Error('not stubbed');
    }),
    clearStepError: vi.fn(async () => makeActiveSession()),
    endSession: vi.fn(async () => makeActiveSession()),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
    listProjects,
    upsertProject,
    removeProject,
    readRepoConfig,
    listPullRequests,
    launchPullRequest,
    getActivePrLaunch,
    cleanupPrWorktree,
  };

  return {
    api,
    listPullRequests,
    cleanupPrWorktree,
    setActiveLaunch(next: LaunchedPrSession | null) {
      activeLaunch = next;
    },
    emitSessionUpdate(next: WalkthroughSessionState) {
      sessionListener?.(next);
    },
  };
}

describe('Remote PR Launcher UI', () => {
  afterEach(() => {
    window.localStorage?.clear?.();
    document.documentElement.lang = 'en';
  });
  it('opens modal via Open PR button, hides live WebContentsView while open, and restores visibility on close', async () => {
    const user = userEvent.setup();
    const { api } = makeFakeApi({ session: makeActiveSession() });

    render(<App api={api} />);

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });

    const topBar = screen.getByRole('banner');
    await user.click(within(topBar).getByRole('button', { name: /open pr/i }));

    const dialog = await screen.findByRole('dialog', { name: /remote pr launcher/i });
    expect(dialog).toBeInTheDocument();

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    expect(
      within(dialog).getByText(/no projects configured/i),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /close/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: true }),
      );
    });
  });

  it('adds and deletes a project in the Projects tab', async () => {
    const user = userEvent.setup();
    const { api } = makeFakeApi();

    render(<App api={api} />);

    // Empty state also exposes an Open PR button
    const emptyState = await screen.findByText(/no active walkthrough/i);
    const openPrBtn = within(emptyState.closest('.gb-empty-state')!).getByRole('button', {
      name: /open pr/i,
    });
    await user.click(openPrBtn);

    const dialog = await screen.findByRole('dialog', { name: /remote pr launcher/i });
    await user.click(within(dialog).getByRole('tab', { name: /projects/i }));

    await user.type(within(dialog).getByLabelText(/repository/i), 'acme/webapp');
    await user.type(within(dialog).getByLabelText(/local path/i), '/srv/repos/webapp');
    await user.type(within(dialog).getByLabelText(/dev command/i), 'npm run dev');
    await user.type(within(dialog).getByLabelText(/app url/i), 'http://localhost:3000');
    await user.selectOptions(within(dialog).getByLabelText(/agent cli/i), 'opencode');

    await user.click(within(dialog).getByRole('button', { name: /save project/i }));

    expect(api.upsertProject).toHaveBeenCalledWith(
      expect.objectContaining({
        repo: 'acme/webapp',
        localPath: '/srv/repos/webapp',
        devCommand: 'npm run dev',
        appUrl: 'http://localhost:3000',
        agentCli: 'opencode',
      }),
    );

    expect(await within(dialog).findByText('acme/webapp')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /delete/i }));
    expect(api.removeProject).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(within(dialog).queryByText('acme/webapp')).not.toBeInTheDocument();
    });
  });

  it('lists and searches PRs, shows inline gh auth error, launches walkthrough, and cleans up worktree', async () => {
    const user = userEvent.setup();
    const project: ProjectLauncherConfig = {
      id: 'proj-1',
      repo: 'acme/webapp',
      localPath: '/srv/repos/webapp',
      devCommand: 'npm run dev',
      appUrl: 'http://localhost:3000',
      agentCli: 'claude',
    };
    const prs: RemotePrSummary[] = [
      {
        id: 'github:acme/webapp#42',
        number: 42,
        title: 'Add promo code validation',
        author: 'alice',
        headRefName: 'feat/promo',
        baseRefName: 'main',
        url: 'https://github.com/acme/webapp/pull/42',
        state: 'OPEN',
        isDraft: false,
        updatedAt: '2026-12-01T10:00:00Z',
        source: 'github',
      },
      {
        id: 'github:acme/webapp#58',
        number: 58,
        title: 'WIP: Billing retry queue',
        author: 'bob',
        headRefName: 'fix/billing-retry',
        baseRefName: 'main',
        url: 'https://github.com/acme/webapp/pull/58',
        state: 'OPEN',
        isDraft: true,
        updatedAt: '2026-12-02T10:00:00Z',
        source: 'github',
      },
    ];

    const { api, listPullRequests } = makeFakeApi({ projects: [project], prs });
    render(<App api={api} />);

    const topBar = screen.getByRole('banner');
    await user.click(within(topBar).getByRole('button', { name: /open pr/i }));

    const dialog = await screen.findByRole('dialog', { name: /remote pr launcher/i });

    expect(await within(dialog).findByText('#42')).toBeInTheDocument();
    expect(within(dialog).getByText('Add promo code validation')).toBeInTheDocument();
    expect(within(dialog).getByText('feat/promo')).toBeInTheDocument();
    expect(within(dialog).getByText('#58')).toBeInTheDocument();
    expect(within(dialog).getByText('Draft')).toBeInTheDocument();
    expect(listPullRequests).toHaveBeenCalledTimes(1);

    // Search filters PR list locally without spawning gh pr list on every keystroke
    const searchInput = within(dialog).getByRole('textbox', { name: /search pull requests/i });
    await user.type(searchInput, 'promo');

    await waitFor(() => {
      expect(within(dialog).getByText('#42')).toBeInTheDocument();
      expect(within(dialog).queryByText('#58')).not.toBeInTheDocument();
    });
    expect(listPullRequests).toHaveBeenCalledTimes(1);

    // Simulate gh error on refresh
    listPullRequests.mockRejectedValueOnce(
      new Error("GitHub CLI (gh) is not authenticated. Run 'gh auth login' and try again."),
    );
    await user.click(within(dialog).getByRole('button', { name: /refresh/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/gh auth login/i);
    expect(listPullRequests).toHaveBeenCalledTimes(2);

    // Clear search and refresh back to normal
    await user.clear(searchInput);
    await user.click(within(dialog).getByRole('button', { name: /refresh/i }));
    expect(await within(dialog).findByText('#42')).toBeInTheDocument();
    expect(listPullRequests).toHaveBeenCalledTimes(3);

    // Launch walkthrough on PR #42
    const pr42Row = within(dialog).getByText('#42').closest('li')!;
    await user.click(within(pr42Row).getByRole('button', { name: /launch walkthrough/i }));

    expect(api.launchPullRequest).toHaveBeenCalledWith('proj-1', prs[0]);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Worktree status strip appears in App
    const statusStrip = await screen.findByTestId('worktree-status-strip');
    expect(statusStrip).toHaveTextContent('#42');
    expect(statusStrip).toHaveTextContent('/tmp/glassbox-worktrees/acme-webapp-pr-42');
    expect(statusStrip).toHaveTextContent(/dev server running/i);

    // 1-click Clean up worktree
    await user.click(within(statusStrip).getByRole('button', { name: /clean up worktree/i }));
    expect(api.cleanupPrWorktree).toHaveBeenCalledWith('launch-42');
    await waitFor(() => {
      expect(screen.queryByTestId('worktree-status-strip')).not.toBeInTheDocument();
    });
  });

  it('validates customAgentCmd, preserves worktreeBaseDir on edit without injecting .glassbox.json defaults, and pre-fills on add', async () => {
    const user = userEvent.setup();
    const existingProject: ProjectLauncherConfig = {
      id: 'proj-existing',
      repo: 'acme/webapp',
      localPath: '/srv/repos/webapp',
      appUrl: 'http://localhost:3000',
      agentCli: 'claude',
      worktreeBaseDir: '/srv/custom-worktrees',
    };

    const { api } = makeFakeApi({
      projects: [existingProject],
      repoConfig: {
        repo: 'acme/from-repo-json',
        devCommand: 'pnpm dev',
        appUrl: 'http://localhost:5173',
        agentCli: 'codex',
      },
    });

    render(<App api={api} />);

    const topBar = await screen.findByRole('banner');
    await user.click(within(topBar).getByRole('button', { name: /open pr/i }));
    const dialog = await screen.findByRole('dialog', { name: /remote pr launcher/i });
    await user.click(within(dialog).getByRole('tab', { name: /projects/i }));

    // Edit existing project: devCommand stays empty, worktreeBaseDir is preserved on save
    await user.click(within(dialog).getByRole('button', { name: /edit/i }));
    const devCmdInput = within(dialog).getByLabelText(/dev command/i) as HTMLInputElement;
    expect(devCmdInput.value).toBe('');

    // Selecting custom without customAgentCmd shows validation error and blocks save
    await user.selectOptions(within(dialog).getByLabelText(/agent cli/i), 'custom');
    await user.type(within(dialog).getByLabelText(/custom agent command/i), '   ');
    await user.click(within(dialog).getByRole('button', { name: /save project/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/custom agent command/i);
    expect(api.upsertProject).not.toHaveBeenCalled();

    // Fill custom command and save -> worktreeBaseDir preserved
    await user.clear(within(dialog).getByLabelText(/custom agent command/i));
    await user.type(within(dialog).getByLabelText(/custom agent command/i), 'my-cli --run');
    await user.click(within(dialog).getByRole('button', { name: /save project/i }));

    await waitFor(() => {
      expect(api.upsertProject).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'proj-existing',
          agentCli: 'custom',
          customAgentCmd: 'my-cli --run',
          worktreeBaseDir: '/srv/custom-worktrees',
          devCommand: undefined,
        }),
      );
    });

    // Adding a new project pre-fills empty fields from .glassbox.json on localPath blur
    const localPathInput = within(dialog).getByLabelText(/local path/i);
    await user.type(localPathInput, '/srv/repos/new-app');
    fireEvent.blur(localPathInput);

    await waitFor(() => {
      expect(api.readRepoConfig).toHaveBeenCalledWith('/srv/repos/new-app');
      expect((within(dialog).getByLabelText(/repository/i) as HTMLInputElement).value).toBe(
        'acme/from-repo-json',
      );
      expect((within(dialog).getByLabelText(/dev command/i) as HTMLInputElement).value).toBe(
        'pnpm dev',
      );
      expect((within(dialog).getByLabelText(/app url/i) as HTMLInputElement).value).toBe(
        'http://localhost:5173',
      );
      expect((within(dialog).getByLabelText(/agent cli/i) as HTMLSelectElement).value).toBe(
        'codex',
      );
    });
  });

  it('handles cleanupPrWorktree rejection safely, re-reads getActivePrLaunch, and refreshes devServerRunning on session updates', async () => {
    const user = userEvent.setup();
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const samplePr: RemotePrSummary = {
      id: 'github:acme/webapp#77',
      number: 77,
      title: 'Harden PR launcher',
      author: 'alice',
      headRefName: 'fix/launcher',
      baseRefName: 'main',
      url: 'https://github.com/acme/webapp/pull/77',
      state: 'OPEN',
      isDraft: false,
      updatedAt: '2026-12-01T10:00:00Z',
      source: 'github',
    };

    const initialLaunch: LaunchedPrSession = {
      launchId: 'launch-77',
      projectId: 'proj-1',
      repo: 'acme/webapp',
      pr: samplePr,
      worktreePath: '/tmp/glassbox-worktrees/acme-webapp-pr-77',
      status: 'running',
      devServerRunning: true,
      agentRunning: true,
      createdAt: 1_700_000_000_000,
    };

    const session = makeActiveSession();
    const { api, cleanupPrWorktree, setActiveLaunch, emitSessionUpdate } = makeFakeApi({
      session,
      activeLaunch: initialLaunch,
    });

    try {
      render(<App api={api} />);

      const strip = await screen.findByTestId('worktree-status-strip');
      expect(strip).toHaveTextContent('Dev server running');

      // Simulate dev server exiting early and a session update arriving
      setActiveLaunch({
        ...initialLaunch,
        devServerRunning: false,
        status: 'running',
      });
      act(() => {
        emitSessionUpdate({ ...session, updatedAt: session.updatedAt + 100 });
      });

      await waitFor(() => {
        expect(screen.getByTestId('worktree-status-strip')).toHaveTextContent('Dev server stopped');
      });

      // Rejected cleanupPrWorktree must show error alert and keep activeLaunch from getActivePrLaunch()
      cleanupPrWorktree.mockRejectedValueOnce(new Error('Permission denied removing worktree'));
      await user.click(within(strip).getByRole('button', { name: /clean up worktree/i }));

      expect(await within(strip).findByRole('alert')).toHaveTextContent(
        'Permission denied removing worktree',
      );
      expect(screen.getByTestId('worktree-status-strip')).toBeInTheDocument();
    } finally {
      consoleErrSpy.mockRestore();
    }
  });

  it('pauses GuidedTourOverlay while PrLauncherModal is open and translates launcher UI across locales', async () => {
    const user = userEvent.setup();
    const demoSession = makeActiveSession({ prRef: 'demo/express-checkout' });
    const { api } = makeFakeApi({ session: demoSession });

    render(<App api={api} />);

    // Open Guided Tour
    await user.click(await screen.findByRole('button', { name: /guided tour/i }));
    expect(
      await screen.findByRole('dialog', { name: /glassbox guided tour/i }),
    ).toBeInTheDocument();

    // Opening PR Launcher pauses GuidedTourOverlay and hides WebContentsView
    await user.click(screen.getByRole('button', { name: /open pr/i }));
    expect(
      screen.queryByRole('dialog', { name: /glassbox guided tour/i }),
    ).not.toBeInTheDocument();
    const launcherDialog = await screen.findByRole('dialog', { name: /remote pr launcher/i });

    await waitFor(() => {
      expect(api.setBrowserBounds).toHaveBeenLastCalledWith(
        expect.objectContaining({ visible: false }),
      );
    });

    // Closing PR Launcher resumes GuidedTourOverlay
    await user.click(within(launcherDialog).getByRole('button', { name: /close/i }));
    expect(
      await screen.findByRole('dialog', { name: /glassbox guided tour/i }),
    ).toBeInTheDocument();

    // Close tour and switch language to French to verify translated PR Launcher UI
    await user.click(screen.getByRole('button', { name: /skip tour/i }));
    await user.selectOptions(screen.getByLabelText('Language'), 'fr');

    const openPrBtnFr = screen.getByRole('button', { name: fr.topBar.openPrButton });
    await user.click(openPrBtnFr);
    const frDialog = await screen.findByRole('dialog', {
      name: fr.prLauncher.dialogAriaLabel,
    });
    expect(within(frDialog).getByRole('tab', { name: fr.prLauncher.pullRequestsTab })).toBeInTheDocument();
    expect(within(frDialog).getByRole('tab', { name: fr.prLauncher.projectsTab })).toBeInTheDocument();
  });

  it('debounces remote PR search and merges older matching PRs by id', async () => {
    const project: ProjectLauncherConfig = {
      id: 'proj-1',
      repo: 'acme/webapp',
      localPath: '/srv/repos/webapp',
      agentCli: 'claude',
    };
    const initialPrs: RemotePrSummary[] = [
      {
        id: 'github:acme/webapp#200',
        number: 200,
        title: 'Recent PR',
        author: 'alice',
        headRefName: 'feat/recent',
        baseRefName: 'main',
        url: 'https://github.com/acme/webapp/pull/200',
        state: 'OPEN',
        isDraft: false,
        updatedAt: '2026-12-05T10:00:00Z',
        source: 'github',
      },
    ];
    const olderPr: RemotePrSummary = {
      id: 'github:acme/webapp#12',
      number: 12,
      title: 'Legacy billing migration',
      author: 'bob',
      headRefName: 'feat/legacy-billing',
      baseRefName: 'main',
      url: 'https://github.com/acme/webapp/pull/12',
      state: 'OPEN',
      isDraft: false,
      updatedAt: '2026-01-01T10:00:00Z',
      source: 'github',
    };

    const { api, listPullRequests } = makeFakeApi({ projects: [project], prs: initialPrs });
    listPullRequests.mockImplementation(async (_projectId: string, search?: string) => {
      if (search === 'legacy') {
        return [olderPr];
      }
      return [...initialPrs];
    });

    const user = userEvent.setup();
    render(<App api={api} />);

    const topBar = screen.getByRole('banner');
    await user.click(within(topBar).getByRole('button', { name: /open pr/i }));
    const dialog = await screen.findByRole('dialog', { name: /remote pr launcher/i });

    expect(await within(dialog).findByText('#200')).toBeInTheDocument();

    const searchInput = within(dialog).getByRole('textbox', { name: /search pull requests/i });
    fireEvent.change(searchInput, { target: { value: 'legacy' } });

    await waitFor(() => {
      expect(listPullRequests).toHaveBeenCalledWith('proj-1', 'legacy');
      expect(within(dialog).getByText('#12')).toBeInTheDocument();
    });

    // Clearing search keeps merged PRs visible alongside initial PRs
    fireEvent.change(searchInput, { target: { value: '' } });
    expect(within(dialog).getByText('#200')).toBeInTheDocument();
    expect(within(dialog).getByText('#12')).toBeInTheDocument();
  });
});

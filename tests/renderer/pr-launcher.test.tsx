// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { WalkthroughPlan, WalkthroughSessionState } from '../../src/core/types.js';
import type {
  LaunchedPrSession,
  ProjectLauncherConfig,
  RemotePrSummary,
} from '../../src/launcher/index.js';
import { App } from '../../src/renderer/App.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';

function makeActiveSession(): WalkthroughSessionState {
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
}) {
  let projects = [...(opts?.projects ?? [])];
  const prs = opts?.prs ?? [];
  let activeLaunch = opts?.activeLaunch ?? null;

  const api: GlassboxApi = {
    getActiveSession: vi.fn(async () => opts?.session ?? null),
    onSessionUpdate: vi.fn(() => () => undefined),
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
    endSession: vi.fn(async () => makeActiveSession()),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
    listProjects: vi.fn(async () => [...projects]),
    upsertProject: vi.fn(async (project) => {
      const idx = projects.findIndex((p) => p.id === project.id);
      projects =
        idx >= 0
          ? projects.map((p, i) => (i === idx ? project : p))
          : [...projects, project];
      return [...projects];
    }),
    removeProject: vi.fn(async (projectId) => {
      projects = projects.filter((p) => p.id !== projectId);
      return [...projects];
    }),
    listPullRequests: vi.fn(async (_projectId, search) => {
      const q = search?.trim().toLowerCase() ?? '';
      if (!q) return [...prs];
      return prs.filter(
        (pr) =>
          pr.title.toLowerCase().includes(q) ||
          pr.author.toLowerCase().includes(q) ||
          pr.headRefName.toLowerCase().includes(q) ||
          String(pr.number).includes(q.replace(/^#/, '')),
      );
    }),
    launchPullRequest: vi.fn(async (projectId, pr) => {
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
    }),
    getActivePrLaunch: vi.fn(async () => activeLaunch),
    cleanupPrWorktree: vi.fn(async () => {
      if (!activeLaunch) return null;
      const cleaned = {
        ...activeLaunch,
        status: 'cleaned' as const,
        devServerRunning: false,
        agentRunning: false,
      };
      activeLaunch = null;
      return cleaned;
    }),
  };

  return { api };
}

describe('Remote PR Launcher UI', () => {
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

    const { api } = makeFakeApi({ projects: [project], prs });
    render(<App api={api} />);

    const topBar = screen.getByRole('banner');
    await user.click(within(topBar).getByRole('button', { name: /open pr/i }));

    const dialog = await screen.findByRole('dialog', { name: /remote pr launcher/i });

    expect(await within(dialog).findByText('#42')).toBeInTheDocument();
    expect(within(dialog).getByText('Add promo code validation')).toBeInTheDocument();
    expect(within(dialog).getByText('feat/promo')).toBeInTheDocument();
    expect(within(dialog).getByText('#58')).toBeInTheDocument();
    expect(within(dialog).getByText('Draft')).toBeInTheDocument();

    // Search filters PR list
    const searchInput = within(dialog).getByRole('textbox', { name: /search pull requests/i });
    await user.type(searchInput, 'promo');

    await waitFor(() => {
      expect(within(dialog).getByText('#42')).toBeInTheDocument();
      expect(within(dialog).queryByText('#58')).not.toBeInTheDocument();
    });

    // Simulate gh error on refresh
    vi.mocked(api.listPullRequests).mockRejectedValueOnce(
      new Error("GitHub CLI (gh) is not authenticated. Run 'gh auth login' and try again."),
    );
    await user.click(within(dialog).getByRole('button', { name: /refresh/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/gh auth login/i);

    // Clear search and refresh back to normal
    await user.clear(searchInput);
    await user.click(within(dialog).getByRole('button', { name: /refresh/i }));
    expect(await within(dialog).findByText('#42')).toBeInTheDocument();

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
});

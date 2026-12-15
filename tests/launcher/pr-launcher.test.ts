import { execFile as nodeExecFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectLauncherConfig } from '../../src/launcher/project-config.js';
import type { RemotePrSummary } from '../../src/launcher/pr-provider.js';
import {
  buildAgentLaunchCommand,
  createPrLauncher,
  type SpawnedProcess,
} from '../../src/launcher/pr-launcher.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runGit(cwd: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    nodeExecFile('git', ['-C', cwd, ...args], { encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`git ${args.join(' ')} failed: ${stderr || err.message}`));
        return;
      }
      resolve(stdout.trim());
    });
  });
}

async function setupTempGitRepoWithPrBranch(): Promise<{
  localPath: string;
  remotePath: string;
  prBranch: string;
}> {
  const root = makeTempDir('gb-git-test-');
  const remotePath = path.join(root, 'remote.git');
  const localPath = path.join(root, 'local');
  const seedPath = path.join(root, 'seed');

  await runGit(root, ['init', '--bare', remotePath]);
  await runGit(root, ['clone', remotePath, seedPath]);
  await runGit(seedPath, ['config', 'user.email', 'test@example.com']);
  await runGit(seedPath, ['config', 'user.name', 'Test User']);
  await runGit(seedPath, ['checkout', '-b', 'main']);

  writeFileSync(path.join(seedPath, 'README.md'), 'main baseline\n', 'utf8');
  await runGit(seedPath, ['add', 'README.md']);
  await runGit(seedPath, ['commit', '-m', 'Initial main commit']);
  await runGit(seedPath, ['push', '-u', 'origin', 'main']);

  // Create a PR branch on remote from a separate seed clone
  const prBranch = 'feat/promo-ui';
  await runGit(seedPath, ['checkout', '-b', prBranch]);
  writeFileSync(path.join(seedPath, 'feature.txt'), 'pr feature change\n', 'utf8');
  await runGit(seedPath, ['add', 'feature.txt']);
  await runGit(seedPath, ['commit', '-m', 'Add promo UI feature']);
  await runGit(seedPath, ['push', '-u', 'origin', prBranch]);

  // Clone main into localPath (this simulates the user's main checkout)
  await runGit(root, ['clone', '--branch', 'main', remotePath, localPath]);

  return { localPath, remotePath, prBranch };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('buildAgentLaunchCommand', () => {
  it('builds safe argv arrays for claude, opencode, agy, codex, and custom without shell interpolation', () => {
    const dangerousPrompt = 'Walk through PR #99 "$(touch /tmp/pwn)" `id`; rm -rf /';

    expect(buildAgentLaunchCommand('claude', dangerousPrompt)).toEqual({
      command: 'claude',
      args: ['-p', dangerousPrompt],
    });
    expect(buildAgentLaunchCommand('opencode', dangerousPrompt)).toEqual({
      command: 'opencode',
      args: ['run', dangerousPrompt],
    });
    expect(buildAgentLaunchCommand('agy', dangerousPrompt)).toEqual({
      command: 'agy',
      args: ['-p', dangerousPrompt],
    });
    expect(buildAgentLaunchCommand('codex', dangerousPrompt)).toEqual({
      command: 'codex',
      args: ['exec', dangerousPrompt],
    });

    expect(
      buildAgentLaunchCommand('custom', dangerousPrompt, {
        customAgentCmd: 'my-agent --model fast --prompt {prompt}',
      }),
    ).toEqual({
      command: 'my-agent',
      args: ['--model', 'fast', '--prompt', dangerousPrompt],
    });

    expect(
      buildAgentLaunchCommand('custom', dangerousPrompt, {
        customAgentCmd: 'my-agent --headless',
      }),
    ).toEqual({
      command: 'my-agent',
      args: ['--headless', dangerousPrompt],
    });
  });

  it('throws when custom agentCli is missing customAgentCmd', () => {
    expect(() => buildAgentLaunchCommand('custom', 'hello')).toThrow(/customAgentCmd/i);
  });
});

describe('createPrLauncher', () => {
  const samplePr: RemotePrSummary = {
    id: 'github:acme/webapp#42',
    number: 42,
    title: 'Add promo UI "$(evil)"',
    author: 'alice',
    headRefName: 'feat/promo-ui',
    baseRefName: 'main',
    url: 'https://github.com/acme/webapp/pull/42',
    state: 'OPEN',
    isDraft: false,
    updatedAt: '2026-12-01T12:00:00Z',
    source: 'github',
  };

  it('creates an isolated git worktree without modifying main checkout, spawns dev server + agent, stops processes, and cleans up worktree', async () => {
    const { localPath } = await setupTempGitRepoWithPrBranch();
    const worktreeBaseDir = makeTempDir('gb-worktrees-');

    const spawned: Array<{
      command: string;
      args: readonly string[];
      cwd: string;
      shell?: boolean;
      proc: SpawnedProcess & { kill: ReturnType<typeof vi.fn> };
    }> = [];

    const spawnProcess = vi.fn((command, args, options) => {
      const proc: SpawnedProcess & { kill: ReturnType<typeof vi.fn> } = {
        pid: 10_000 + spawned.length,
        killed: false,
        kill: vi.fn(() => {
          proc.killed = true;
          return true;
        }),
        on: vi.fn().mockReturnThis(),
      };
      spawned.push({
        command,
        args,
        cwd: options.cwd,
        shell: options.shell,
        proc,
      });
      return proc;
    });

    const launcher = createPrLauncher({ spawnProcess });

    const project: ProjectLauncherConfig = {
      id: 'proj-1',
      repo: 'acme/webapp',
      localPath,
      devCommand: 'npm run dev',
      appUrl: 'http://localhost:3000',
      agentCli: 'claude',
      worktreeBaseDir,
    };

    const launched = await launcher.launchPullRequest({ project, pr: samplePr });

    expect(launched.status).toBe('running');
    expect(launched.projectId).toBe('proj-1');
    expect(launched.repo).toBe('acme/webapp');
    expect(launched.pr.number).toBe(42);
    expect(launched.appUrl).toBe('http://localhost:3000');
    expect(launched.devServerRunning).toBe(true);
    expect(launched.agentRunning).toBe(true);
    expect(existsSync(launched.worktreePath)).toBe(true);
    expect(readFileSync(path.join(launched.worktreePath, 'feature.txt'), 'utf8')).toBe(
      'pr feature change\n',
    );

    // Main checkout remains untouched on main without feature.txt
    expect(await runGit(localPath, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(existsSync(path.join(localPath, 'feature.txt'))).toBe(false);

    // Verify dev server & agent spawns
    expect(spawned).toHaveLength(2);
    expect(spawned[0]?.cwd).toBe(launched.worktreePath);
    expect(spawned[0]?.command).toBe('npm run dev');
    expect(spawned[0]?.shell).toBe(true);

    expect(spawned[1]?.cwd).toBe(launched.worktreePath);
    expect(spawned[1]?.command).toBe('claude');
    expect(spawned[1]?.shell).toBe(false);
    expect(spawned[1]?.args[0]).toBe('-p');
    const promptArg = spawned[1]?.args[1] ?? '';
    expect(promptArg).toContain('#42');
    expect(promptArg).toContain('main');
    expect(promptArg).toContain('http://localhost:3000');

    expect(launcher.getActiveLaunch()?.launchId).toBe(launched.launchId);
    expect(launcher.listLaunches()).toHaveLength(1);

    // Stop launched processes: kills dev server & agent, keeps worktree on disk
    const stopped = await launcher.stopLaunchedProcesses(launched.launchId);
    expect(stopped?.status).toBe('stopped');
    expect(stopped?.devServerRunning).toBe(false);
    expect(stopped?.agentRunning).toBe(false);
    expect(spawned[0]?.proc.kill).toHaveBeenCalledTimes(1);
    expect(spawned[1]?.proc.kill).toHaveBeenCalledTimes(1);
    expect(existsSync(launched.worktreePath)).toBe(true);
    expect(launcher.getActiveLaunch()?.status).toBe('stopped');

    // Cleanup worktree removes directory and git worktree registration
    const cleaned = await launcher.cleanupWorktree(launched.launchId);
    expect(cleaned?.status).toBe('cleaned');
    expect(existsSync(launched.worktreePath)).toBe(false);
    expect(launcher.getActiveLaunch()).toBeNull();

    const worktreeList = await runGit(localPath, ['worktree', 'list']);
    expect(worktreeList).not.toContain(launched.worktreePath);
  });

  it('stops still-running processes automatically when cleanupWorktree is called directly', async () => {
    const { localPath } = await setupTempGitRepoWithPrBranch();
    const worktreeBaseDir = makeTempDir('gb-worktrees-');

    const killMock = vi.fn(() => true);
    const spawnProcess = vi.fn(() => ({
      pid: 22222,
      kill: killMock,
      on: vi.fn().mockReturnThis(),
    }));

    const launcher = createPrLauncher({ spawnProcess });
    const launched = await launcher.launchPullRequest({
      project: {
        id: 'proj-2',
        repo: 'acme/webapp',
        localPath,
        agentCli: 'opencode',
        worktreeBaseDir,
      },
      pr: samplePr,
    });

    // No devCommand -> only agent spawned
    expect(launched.devServerRunning).toBe(false);
    expect(launched.agentRunning).toBe(true);
    expect(spawnProcess).toHaveBeenCalledTimes(1);

    const cleaned = await launcher.cleanupWorktree(launched.launchId);
    expect(killMock).toHaveBeenCalledTimes(1);
    expect(cleaned?.status).toBe('cleaned');
    expect(existsSync(launched.worktreePath)).toBe(false);
  });
});

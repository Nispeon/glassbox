import { execFile as nodeExecFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectLauncherConfig } from '../../src/launcher/project-config.js';
import type { RemotePrSummary } from '../../src/launcher/pr-provider.js';
import {
  buildAgentLaunchCommand,
  createLaunchSessionTracker,
  createPrLauncher,
  resolveDefaultWorktreeBaseDir,
  splitCommandArgs,
  type SpawnedProcess,
} from '../../src/launcher/pr-launcher.js';
import { createWalkthroughEngine } from '../../src/core/engine.js';
import type { BrowserDriver } from '../../src/core/types.js';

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
  await runGit(seedPath, ['push', 'origin', 'HEAD:refs/pull/42/head']);

  // Clone main into localPath (this simulates the user's main checkout)
  await runGit(root, ['clone', '--branch', 'main', remotePath, localPath]);

  return { localPath, remotePath, prBranch };
}

function createFakeSpawnedProcess(
  pid: number,
  opts?: { spawnError?: Error },
): EventEmitter & SpawnedProcess & { kill: ReturnType<typeof vi.fn> } {
  const emitter = new EventEmitter() as EventEmitter &
    SpawnedProcess & { kill: ReturnType<typeof vi.fn> };
  emitter.pid = pid;
  emitter.killed = false;
  emitter.kill = vi.fn(() => {
    emitter.killed = true;
    return true;
  });
  queueMicrotask(() => {
    if (opts?.spawnError) {
      emitter.emit('error', opts.spawnError);
    } else {
      emitter.emit('spawn');
    }
  });
  return emitter;
}

afterEach(() => {
  vi.restoreAllMocks();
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

  it('preserves Windows backslashes and POSIX escaped spaces/quotes in splitCommandArgs', () => {
    expect(splitCommandArgs('C:\\Tools\\agent.exe', 'win32')).toEqual(['C:\\Tools\\agent.exe']);
    expect(splitCommandArgs('C:\\Tools\\agent.exe', 'linux')).toEqual(['C:\\Tools\\agent.exe']);

    expect(splitCommandArgs('"C:\\Program Files\\Agent\\agent.exe" --flag', 'win32')).toEqual([
      'C:\\Program Files\\Agent\\agent.exe',
      '--flag',
    ]);
    expect(splitCommandArgs('"C:\\Program Files\\Agent\\agent.exe" --flag', 'linux')).toEqual([
      'C:\\Program Files\\Agent\\agent.exe',
      '--flag',
    ]);

    expect(splitCommandArgs('\\\\server\\share\\agent.exe', 'win32')).toEqual([
      '\\\\server\\share\\agent.exe',
    ]);
    expect(splitCommandArgs('"say \\"hi\\""', 'win32')).toEqual(['say "hi"']);

    expect(
      splitCommandArgs('/path/with\\ spaces/agent --arg "quoted \\"text\\"" \'raw\\ text\'', 'linux'),
    ).toEqual(['/path/with spaces/agent', '--arg', 'quoted "text"', 'raw\\ text']);

    expect(
      buildAgentLaunchCommand('custom', 'run task', {
        customAgentCmd: '"C:\\Program Files\\Agent\\agent.exe" --flag',
      }),
    ).toEqual({
      command: 'C:\\Program Files\\Agent\\agent.exe',
      args: ['--flag', 'run task'],
    });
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
      const proc = createFakeSpawnedProcess(10_000 + spawned.length);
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

    let proc: ReturnType<typeof createFakeSpawnedProcess> | undefined;
    const spawnProcess = vi.fn(() => {
      proc = createFakeSpawnedProcess(22222);
      return proc;
    });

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
    expect(proc?.kill).toHaveBeenCalledTimes(1);
    expect(cleaned?.status).toBe('cleaned');
    expect(existsSync(launched.worktreePath)).toBe(false);
  });

  it('validates customAgentCmd before creating git worktrees, recording launches, or spawning devProc', async () => {
    const execGit = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const spawnProcess = vi.fn();
    const launcher = createPrLauncher({ execGit, spawnProcess });

    await expect(
      launcher.launchPullRequest({
        project: {
          id: 'proj-bad-custom',
          repo: 'acme/webapp',
          localPath: '/tmp/nonexistent-repo',
          devCommand: 'npm run dev',
          agentCli: 'custom',
          customAgentCmd: '   ',
        },
        pr: samplePr,
      }),
    ).rejects.toThrow(/customAgentCmd/i);

    expect(execGit).not.toHaveBeenCalled();
    expect(spawnProcess).not.toHaveBeenCalled();
    expect(launcher.getActiveLaunch()).toBeNull();
    expect(launcher.listLaunches()).toEqual([]);
  });

  it('attaches error listeners to both devProc and agentProc so ENOENT/EACCES never trigger uncaughtException', async () => {
    const { localPath } = await setupTempGitRepoWithPrBranch();
    const worktreeBaseDir = makeTempDir('gb-worktrees-');

    const procs: Array<EventEmitter & SpawnedProcess> = [];
    const spawnProcess = vi.fn(() => {
      const emitter = createFakeSpawnedProcess(30_000 + procs.length);
      procs.push(emitter);
      return emitter;
    });

    const launcher = createPrLauncher({ spawnProcess });
    const launched = await launcher.launchPullRequest({
      project: {
        id: 'proj-err',
        repo: 'acme/webapp',
        localPath,
        devCommand: 'missing-dev-cli',
        agentCli: 'claude',
        worktreeBaseDir,
      },
      pr: samplePr,
    });

    expect(launched.status).toBe('running');
    expect(procs).toHaveLength(2);
    expect(procs[0]?.listenerCount('error')).toBeGreaterThanOrEqual(1);
    expect(procs[1]?.listenerCount('error')).toBeGreaterThanOrEqual(1);

    // Emitting error events must not throw unhandled 'error' event
    const devErr = Object.assign(new Error('spawn missing-dev-cli ENOENT'), { code: 'ENOENT' });
    procs[0]?.emit('error', devErr);
    expect(launcher.getActiveLaunch()?.devServerRunning).toBe(false);
    expect(launcher.getActiveLaunch()?.agentRunning).toBe(true);
    expect(launcher.getActiveLaunch()?.status).toBe('running');

    const agentErr = Object.assign(new Error('spawn claude EACCES'), { code: 'EACCES' });
    procs[1]?.emit('error', agentErr);
    expect(launcher.getActiveLaunch()?.agentRunning).toBe(false);
    expect(launcher.getActiveLaunch()?.status).toBe('stopped');
  });

  it('rejects unsafe git refspec characters including +evil:refs/heads/main, HEAD:secret, and --upload-pack=...', async () => {
    const execGit = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const spawnProcess = vi.fn();
    const launcher = createPrLauncher({ execGit, spawnProcess });

    const project: ProjectLauncherConfig = {
      id: 'proj-sec',
      repo: 'acme/webapp',
      localPath: '/tmp/repo',
      agentCli: 'claude',
    };

    const maliciousRefs = [
      '+evil:refs/heads/main',
      'HEAD:secret',
      '--upload-pack=evil',
      '-flag',
      'feat..main',
      'feat~1',
      'feat^2',
      'feat?glob',
      'feat*glob',
      'feat[0]',
      'feat\\slash',
      'feat with spaces',
      '',
    ];

    for (const badRef of maliciousRefs) {
      await expect(
        launcher.launchPullRequest({
          project,
          pr: { ...samplePr, headRefName: badRef },
        }),
      ).rejects.toThrow(/unsafe git branch reference|invalid|headRefName/i);
    }

    await expect(
      launcher.launchPullRequest({
        project,
        pr: { ...samplePr, baseRefName: 'HEAD:secret' },
      }),
    ).rejects.toThrow(/unsafe git branch reference/i);

    expect(execGit).not.toHaveBeenCalled();
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it('rejects launchPullRequest and stops devProc when agentProc emits async ENOENT error', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async () => ({ stdout: '', stderr: '' }));
    let devProc: (EventEmitter & SpawnedProcess & { kill: ReturnType<typeof vi.fn> }) | undefined;
    const spawnProcess = vi.fn((command: string) => {
      if (command === 'npm run dev') {
        devProc = createFakeSpawnedProcess(45_001);
        return devProc;
      }
      const err = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' });
      return createFakeSpawnedProcess(45_002, { spawnError: err });
    });

    const launcher = createPrLauncher({ execGit, spawnProcess });
    await expect(
      launcher.launchPullRequest({
        project: {
          id: 'proj-async-agent-err',
          repo: 'acme/webapp',
          localPath: '/tmp/repo',
          devCommand: 'npm run dev',
          agentCli: 'claude',
          worktreeBaseDir,
        },
        pr: samplePr,
      }),
    ).rejects.toMatchObject({ code: 'ENOENT' });

    expect(devProc?.kill).toHaveBeenCalledTimes(1);
    const record = launcher.getActiveLaunch();
    expect(record?.status).toBe('stopped');
    expect(record?.devServerRunning).toBe(false);
    expect(record?.agentRunning).toBe(false);
  });

  it('rejects launchPullRequest and skips agentProc when devProc emits async error', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const spawnProcess = vi.fn(() => {
      const err = Object.assign(new Error('spawn missing-dev ENOENT'), { code: 'ENOENT' });
      return createFakeSpawnedProcess(46_001, { spawnError: err });
    });

    const launcher = createPrLauncher({ execGit, spawnProcess });
    await expect(
      launcher.launchPullRequest({
        project: {
          id: 'proj-async-dev-err',
          repo: 'acme/webapp',
          localPath: '/tmp/repo',
          devCommand: 'missing-dev',
          agentCli: 'claude',
          worktreeBaseDir,
        },
        pr: samplePr,
      }),
    ).rejects.toMatchObject({ code: 'ENOENT' });

    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(launcher.getActiveLaunch()?.status).toBe('stopped');
  });

  it('rejects asynchronously with ENOENT when real defaultSpawnProcess launches a nonexistent command', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const launcher = createPrLauncher({ execGit });

    await expect(
      launcher.launchPullRequest({
        project: {
          id: 'proj-real-enoent',
          repo: 'acme/webapp',
          localPath: '/tmp/repo',
          agentCli: 'custom',
          customAgentCmd: 'glassbox-nonexistent-binary-999999',
          worktreeBaseDir,
        },
        pr: samplePr,
      }),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('falls back to explicit refs/heads/<branch> when pull/<number>/head fails and FETCH_HEAD matches headRefOid', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async (_file: string, args: readonly string[]) => {
      if (args.includes('pull/42/head')) {
        throw new Error('no pull ref');
      }
      if (args.includes('rev-parse') && args.includes('FETCH_HEAD')) {
        return { stdout: 'AbCdEf1234567890\n', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    });
    const spawnProcess = vi.fn(() => createFakeSpawnedProcess(41_000));

    const launcher = createPrLauncher({ execGit, spawnProcess });
    await launcher.launchPullRequest({
      project: {
        id: 'proj-fetch',
        repo: 'acme/webapp',
        localPath: '/tmp/repo',
        agentCli: 'claude',
        worktreeBaseDir,
      },
      pr: { ...samplePr, headRefOid: 'abcdef1234567890', isCrossRepository: false },
    });

    expect(execGit).toHaveBeenCalledWith('git', [
      '-C',
      '/tmp/repo',
      'fetch',
      '--no-tags',
      'origin',
      'refs/heads/feat/promo-ui',
    ]);
    expect(execGit).toHaveBeenCalledWith('git', [
      '-C',
      '/tmp/repo',
      'rev-parse',
      'FETCH_HEAD',
    ]);
  });

  it('refuses unsafe branch fallback for fork PRs (isCrossRepository: true) or missing headRefOid', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async (_file: string, args: readonly string[]) => {
      if (args.includes('pull/42/head')) {
        throw new Error('no pull ref');
      }
      return { stdout: '', stderr: '' };
    });
    const spawnProcess = vi.fn();

    const launcher = createPrLauncher({ execGit, spawnProcess });
    const project: ProjectLauncherConfig = {
      id: 'proj-fork',
      repo: 'acme/webapp',
      localPath: '/tmp/repo',
      agentCli: 'claude',
      worktreeBaseDir,
    };

    await expect(
      launcher.launchPullRequest({
        project,
        pr: { ...samplePr, headRefName: 'main', isCrossRepository: true, headRefOid: 'deadbeef' },
      }),
    ).rejects.toThrow(/fork|cross-repository|refusing unsafe branch fallback/i);

    await expect(
      launcher.launchPullRequest({
        project,
        pr: { ...samplePr, headRefOid: undefined },
      }),
    ).rejects.toThrow(/headRefOid|refusing unsafe branch fallback/i);

    expect(execGit).not.toHaveBeenCalledWith(
      'git',
      expect.arrayContaining(['refs/heads/main']),
    );
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it('throws when fallback fetch rev-parse FETCH_HEAD mismatches headRefOid', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async (_file: string, args: readonly string[]) => {
      if (args.includes('pull/42/head')) {
        throw new Error('no pull ref');
      }
      if (args.includes('rev-parse') && args.includes('FETCH_HEAD')) {
        return { stdout: '9999999999999999\n', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    });
    const spawnProcess = vi.fn();

    const launcher = createPrLauncher({ execGit, spawnProcess });
    await expect(
      launcher.launchPullRequest({
        project: {
          id: 'proj-sha-mismatch',
          repo: 'acme/webapp',
          localPath: '/tmp/repo',
          agentCli: 'claude',
          worktreeBaseDir,
        },
        pr: { ...samplePr, headRefOid: '1111111111111111', isCrossRepository: false },
      }),
    ).rejects.toThrow(/does not match expected headRefOid/i);

    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it('retires prior launch records on re-launch so cleanupWorktree leaves getActiveLaunch() as null', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async () => ({ stdout: '', stderr: '' }));
    let pidSeq = 60_000;
    const spawnProcess = vi.fn(() => createFakeSpawnedProcess(pidSeq++));

    const launcher = createPrLauncher({ execGit, spawnProcess });
    const project: ProjectLauncherConfig = {
      id: 'proj-relaunch',
      repo: 'acme/webapp',
      localPath: '/tmp/repo',
      agentCli: 'claude',
      worktreeBaseDir,
    };

    const first = await launcher.launchPullRequest({ project, pr: samplePr });
    const second = await launcher.launchPullRequest({ project, pr: samplePr });
    expect(second.launchId).not.toBe(first.launchId);

    await launcher.cleanupWorktree(second.launchId);
    expect(launcher.getActiveLaunch()).toBeNull();
  });

  it('creates default worktree base directory under ~/.cache/glassbox/worktrees with 0o700 permissions', async () => {
    const fakeHome = makeTempDir('gb-home-');
    vi.spyOn(os, 'homedir').mockReturnValue(fakeHome);

    const { localPath } = await setupTempGitRepoWithPrBranch();
    const spawnProcess = vi.fn(() => createFakeSpawnedProcess(51_000));

    const launcher = createPrLauncher({ spawnProcess });
    const launched = await launcher.launchPullRequest({
      project: {
        id: 'proj-default-dir',
        repo: 'acme/webapp',
        localPath,
        agentCli: 'claude',
      },
      pr: samplePr,
    });

    const expectedBase = path.join(fakeHome, '.cache', 'glassbox', 'worktrees');
    expect(resolveDefaultWorktreeBaseDir()).toBe(expectedBase);
    expect(launched.worktreePath).toBe(path.join(expectedBase, 'acme-webapp-pr-42'));
    expect(statSync(expectedBase).mode & 0o777).toBe(0o700);
    expect(existsSync(launched.worktreePath)).toBe(true);

    await launcher.cleanupWorktree(launched.launchId);
  });
});

describe('createLaunchSessionTracker', () => {
  function makeStubBrowser(): BrowserDriver {
    return {
      goto: vi.fn(async () => undefined),
      performAction: vi.fn(async () => undefined),
      highlight: vi.fn(async () => undefined),
      highlightMany: vi.fn(async () => undefined),
      clearHighlight: vi.fn(async () => undefined),
      getCurrentUrl: vi.fn(async () => 'http://localhost:3000'),
      captureScreenshot: vi.fn(async () => undefined),
      captureDomSnapshot: vi.fn(async () => ''),
      beginStepCapture: vi.fn(async () => undefined),
      endStepCapture: vi.fn(async () => ({
        url: 'http://localhost:3000',
        network: [],
        webSockets: [],
        consoleLogs: [],
      })),
      resetSession: vi.fn(async () => undefined),
    };
  }

  it('does not stop a newly launched PR when ending a pre-existing session, but stops it when ending its own session', async () => {
    const worktreeBaseDir = makeTempDir('gb-worktrees-');
    const execGit = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const spawnProcess = vi.fn(() => createFakeSpawnedProcess(70_000));
    const launcher = createPrLauncher({ execGit, spawnProcess });

    const engine = createWalkthroughEngine({ browser: makeStubBrowser() });
    const tracker = createLaunchSessionTracker();
    const unsubscribe = engine.subscribe((state) => tracker.onSessionUpdate(state));

    try {
      const preexisting = engine.createSession({
        title: 'Existing walkthrough',
        baseUrl: 'http://localhost:3000',
        steps: [
          {
            id: 's1',
            title: 'Step 1',
            headline: 'Old session',
            action: { type: 'goto', url: '/' },
          },
        ],
      });

      const launched = await launcher.launchPullRequest({
        project: {
          id: 'proj-tracker',
          repo: 'acme/webapp',
          localPath: '/tmp/repo',
          agentCli: 'claude',
          worktreeBaseDir,
        },
        pr: {
          id: 'github:acme/webapp#42',
          number: 42,
          title: 'PR #42',
          author: 'alice',
          headRefName: 'feat/promo-ui',
          baseRefName: 'main',
          url: 'https://github.com/acme/webapp/pull/42',
          state: 'OPEN',
          isDraft: false,
          updatedAt: '2026-12-01T12:00:00Z',
          source: 'github',
        },
      });
      tracker.onLaunchStarted(launched.launchId, engine.getActiveSession()?.sessionId ?? null);

      // Ending the pre-existing session must NOT stop the newly launched PR.
      engine.endSession(preexisting.sessionId);
      const unrelatedLaunchId = tracker.consumeSessionLaunch(preexisting.sessionId);
      expect(unrelatedLaunchId).toBeNull();
      expect(launcher.getActiveLaunch()?.status).toBe('running');

      // Now the launched PR's agent creates its own walkthrough session.
      const prSession = engine.createSession({
        title: 'PR #42 walkthrough',
        baseUrl: 'http://localhost:3000',
        steps: [
          {
            id: 's1',
            title: 'PR step',
            headline: 'New session',
            action: { type: 'goto', url: '/' },
          },
        ],
      });

      engine.endSession(prSession.sessionId);
      const associatedLaunchId = tracker.consumeSessionLaunch(prSession.sessionId);
      expect(associatedLaunchId).toBe(launched.launchId);
      await launcher.stopLaunchedProcesses(associatedLaunchId!);
      expect(launcher.getActiveLaunch()?.status).toBe('stopped');
    } finally {
      unsubscribe();
    }
  });
});

import { ChildProcess, execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ProjectLauncherConfigSchema,
  type AgentCliKind,
  type ProjectLauncherConfig,
} from './project-config.js';
import type { ExecFileFn, RemotePrSummary } from './pr-provider.js';

export interface AgentCommandSpec {
  command: string;
  args: string[];
}

export interface SpawnedProcess {
  pid?: number;
  killed?: boolean;
  kill(signal?: NodeJS.Signals | number): boolean;
  on?(event: 'exit' | 'error', listener: (...args: unknown[]) => void): this;
}

export type SpawnProcessFn = (
  command: string,
  args: readonly string[],
  options: {
    cwd: string;
    shell?: boolean;
    detached?: boolean;
    stdio?: 'ignore' | 'pipe';
  },
) => SpawnedProcess;

export type LaunchedPrStatus = 'running' | 'stopped' | 'cleaned';

export interface LaunchedPrSession {
  launchId: string;
  projectId: string;
  repo: string;
  pr: RemotePrSummary;
  worktreePath: string;
  appUrl?: string;
  status: LaunchedPrStatus;
  devServerRunning: boolean;
  agentRunning: boolean;
  createdAt: number;
}

export interface LaunchPullRequestInput {
  project: ProjectLauncherConfig;
  pr: RemotePrSummary;
}

export interface PrLauncher {
  launchPullRequest(input: LaunchPullRequestInput): Promise<LaunchedPrSession>;
  stopLaunchedProcesses(launchId: string): Promise<LaunchedPrSession | null>;
  cleanupWorktree(launchId: string): Promise<LaunchedPrSession | null>;
  getActiveLaunch(): LaunchedPrSession | null;
  listLaunches(): LaunchedPrSession[];
}

export interface PrLauncherDeps {
  execGit?: ExecFileFn;
  spawnProcess?: SpawnProcessFn;
  now?: () => number;
  idGenerator?: () => string;
}

function defaultExecGit(
  file: string,
  args: readonly string[],
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    nodeExecFile(
      file,
      [...args],
      { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const enriched = error as Error & { stderr?: string };
          if (stderr && !enriched.stderr) {
            enriched.stderr = stderr;
          }
          reject(enriched);
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });
}

function defaultSpawnProcess(
  command: string,
  args: readonly string[],
  options: {
    cwd: string;
    shell?: boolean;
    detached?: boolean;
    stdio?: 'ignore' | 'pipe';
  },
): SpawnedProcess {
  const child = nodeSpawn(command, [...args], {
    cwd: options.cwd,
    shell: options.shell ?? false,
    detached: options.detached ?? false,
    stdio: options.stdio ?? 'ignore',
  });
  child.unref();
  return child;
}

function splitCommandArgs(rawCommand: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (const ch of rawCommand.trim()) {
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Builds an argv-safe command specification for launching a supported coding agent CLI.
 * Untrusted prompt text is always passed as a discrete argument, never shell-interpolated.
 */
export function buildAgentLaunchCommand(
  agentCli: AgentCliKind,
  prompt: string,
  opts?: { customAgentCmd?: string },
): AgentCommandSpec {
  switch (agentCli) {
    case 'claude':
      return { command: 'claude', args: ['-p', prompt] };
    case 'opencode':
      return { command: 'opencode', args: ['run', prompt] };
    case 'agy':
      return { command: 'agy', args: ['-p', prompt] };
    case 'codex':
      return { command: 'codex', args: ['exec', prompt] };
    case 'custom': {
      const rawCustom = opts?.customAgentCmd?.trim();
      if (!rawCustom) {
        throw new Error('customAgentCmd is required when agentCli is "custom".');
      }
      const tokens = splitCommandArgs(rawCustom);
      const command = tokens[0];
      if (!command) {
        throw new Error('customAgentCmd must specify an executable.');
      }
      let replacedPrompt = false;
      const args = tokens.slice(1).map((token) => {
        if (token.includes('{prompt}')) {
          replacedPrompt = true;
          return token.replaceAll('{prompt}', prompt);
        }
        return token;
      });
      if (!replacedPrompt) {
        args.push(prompt);
      }
      return { command, args };
    }
  }
}

function assertSafeGitRef(refName: string): string {
  const trimmed = refName.trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('+') ||
    trimmed.includes('..') ||
    /[\s\x00-\x1f\x7f~^:?*\[\\]/.test(trimmed)
  ) {
    throw new Error(`Unsafe git branch reference: "${refName}".`);
  }
  return trimmed;
}

/**
 * Resolves the user-owned default base directory for isolated PR worktrees (`~/.cache/glassbox/worktrees`).
 */
export function resolveDefaultWorktreeBaseDir(): string {
  return path.join(os.homedir(), '.cache', 'glassbox', 'worktrees');
}

function buildWalkthroughPrompt(project: ProjectLauncherConfig, pr: RemotePrSummary): string {
  const appUrlPart = project.appUrl
    ? ` The app dev server URL is ${project.appUrl}.`
    : '';
  return [
    `Create an interactive Glassbox visual walkthrough for PR #${pr.number} ("${pr.title}") in ${project.repo}.`,
    `You are in an isolated git worktree on branch "${pr.headRefName}" (base branch: "${pr.baseRefName}").${appUrlPart}`,
    `Inspect the changes against "${pr.baseRefName}" (e.g. git diff origin/${pr.baseRefName}...HEAD or git diff ${pr.baseRefName}...HEAD),`,
    `call walkthrough_create on the glassbox-mcp server with a crisp 3-8 step visual walkthrough + animated backend flow diagram,`,
    `and then stay connected in the walkthrough_await_user loop to answer questions.`,
  ].join(' ');
}

function terminateProcess(proc: SpawnedProcess | undefined): void {
  if (!proc) return;
  if (proc instanceof ChildProcess && typeof proc.pid === 'number' && proc.pid > 0) {
    try {
      // Negative PID signals the detached process group (e.g., sh + dev server children).
      process.kill(-proc.pid, 'SIGTERM');
      return;
    } catch {
      // Fall back to direct child signal below.
    }
  }
  try {
    proc.kill('SIGTERM');
  } catch {
    // Process already exited.
  }
}

interface InternalLaunchRecord {
  session: LaunchedPrSession;
  localPath: string;
  devProc?: SpawnedProcess;
  agentProc?: SpawnedProcess;
}

function cloneSession(session: LaunchedPrSession): LaunchedPrSession {
  return {
    ...session,
    pr: { ...session.pr },
  };
}

/**
 * Creates a manager for isolated PR git worktrees and spawned dev server / agent processes.
 */
export function createPrLauncher(deps: PrLauncherDeps = {}): PrLauncher {
  const execGit = deps.execGit ?? defaultExecGit;
  const spawnProcess = deps.spawnProcess ?? defaultSpawnProcess;
  const now = deps.now ?? (() => Date.now());
  const idGenerator = deps.idGenerator ?? (() => randomUUID());

  const launches = new Map<string, InternalLaunchRecord>();

  const stopRecordProcesses = (record: InternalLaunchRecord): LaunchedPrSession => {
    if (record.devProc) {
      terminateProcess(record.devProc);
      record.devProc = undefined;
    }
    if (record.agentProc) {
      terminateProcess(record.agentProc);
      record.agentProc = undefined;
    }
    record.session.devServerRunning = false;
    record.session.agentRunning = false;
    if (record.session.status === 'running') {
      record.session.status = 'stopped';
    }
    return cloneSession(record.session);
  };

  return {
    async launchPullRequest({ project, pr }: LaunchPullRequestInput): Promise<LaunchedPrSession> {
      const validatedProject = ProjectLauncherConfigSchema.parse(project);
      const safeRepo = validatedProject.repo;
      if (!Number.isInteger(pr.number) || pr.number <= 0) {
        throw new Error(`Invalid PR number: ${pr.number}`);
      }
      const safeHeadRef = assertSafeGitRef(pr.headRefName);
      assertSafeGitRef(pr.baseRefName);

      // Build and validate the agent command up front before touching git worktrees or spawning processes.
      const prompt = buildWalkthroughPrompt(validatedProject, pr);
      const agentCmd = buildAgentLaunchCommand(validatedProject.agentCli, prompt, {
        customAgentCmd: validatedProject.customAgentCmd,
      });

      // Stop any previously running launch so dev server ports don't conflict.
      for (const existing of launches.values()) {
        if (existing.session.status === 'running') {
          stopRecordProcesses(existing);
        }
      }

      const worktreeBaseDir =
        validatedProject.worktreeBaseDir && validatedProject.worktreeBaseDir.length > 0
          ? validatedProject.worktreeBaseDir
          : resolveDefaultWorktreeBaseDir();
      if (!existsSync(worktreeBaseDir)) {
        mkdirSync(worktreeBaseDir, { recursive: true, mode: 0o700 });
        chmodSync(worktreeBaseDir, 0o700);
      }

      const repoSlug = safeRepo.replace(/[^A-Za-z0-9_.-]+/g, '-');
      const worktreePath = path.join(worktreeBaseDir, `${repoSlug}-pr-${pr.number}`);

      // Fetch PR head commit without modifying the user's active checkout.
      try {
        await execGit('git', [
          '-C',
          validatedProject.localPath,
          'fetch',
          '--no-tags',
          'origin',
          `pull/${pr.number}/head`,
        ]);
      } catch {
        await execGit('git', [
          '-C',
          validatedProject.localPath,
          'fetch',
          '--no-tags',
          'origin',
          `refs/heads/${safeHeadRef}`,
        ]);
      }

      // Clear stale worktree registration/directory if re-launching the same PR.
      await execGit('git', [
        '-C',
        validatedProject.localPath,
        'worktree',
        'remove',
        '--force',
        '--',
        worktreePath,
      ]).catch(() => undefined);
      await execGit('git', ['-C', validatedProject.localPath, 'worktree', 'prune']).catch(
        () => undefined,
      );
      if (existsSync(worktreePath)) {
        rmSync(worktreePath, { recursive: true, force: true });
      }

      await execGit('git', [
        '-C',
        validatedProject.localPath,
        'worktree',
        'add',
        '--detach',
        '--',
        worktreePath,
        'FETCH_HEAD',
      ]);

      const launchId = idGenerator();
      const session: LaunchedPrSession = {
        launchId,
        projectId: validatedProject.id,
        repo: safeRepo,
        pr: { ...pr },
        worktreePath,
        appUrl: validatedProject.appUrl,
        status: 'running',
        devServerRunning: false,
        agentRunning: false,
        createdAt: now(),
      };

      const record: InternalLaunchRecord = {
        session,
        localPath: validatedProject.localPath,
      };
      launches.set(launchId, record);

      const syncExitedStatus = () => {
        if (
          record.session.status === 'running' &&
          !record.session.devServerRunning &&
          !record.session.agentRunning
        ) {
          record.session.status = 'stopped';
        }
      };

      const attachLifecycle = (proc: SpawnedProcess, onStopped: () => void) => {
        const handleStop = () => {
          onStopped();
          syncExitedStatus();
        };
        proc.on?.('exit', handleStop);
        proc.on?.('error', handleStop);
      };

      if (validatedProject.devCommand && validatedProject.devCommand.trim().length > 0) {
        const devProc = spawnProcess(validatedProject.devCommand.trim(), [], {
          cwd: worktreePath,
          shell: true,
          detached: process.platform !== 'win32',
          stdio: 'ignore',
        });
        record.devProc = devProc;
        record.session.devServerRunning = true;
        attachLifecycle(devProc, () => {
          record.session.devServerRunning = false;
          record.devProc = undefined;
        });
      }

      try {
        const agentProc = spawnProcess(agentCmd.command, agentCmd.args, {
          cwd: worktreePath,
          shell: false,
          detached: process.platform !== 'win32',
          stdio: 'ignore',
        });
        record.agentProc = agentProc;
        record.session.agentRunning = true;
        attachLifecycle(agentProc, () => {
          record.session.agentRunning = false;
          record.agentProc = undefined;
        });
      } catch (err) {
        stopRecordProcesses(record);
        throw err;
      }

      return cloneSession(record.session);
    },

    async stopLaunchedProcesses(launchId: string): Promise<LaunchedPrSession | null> {
      const record = launches.get(launchId);
      if (!record) return null;
      return stopRecordProcesses(record);
    },

    async cleanupWorktree(launchId: string): Promise<LaunchedPrSession | null> {
      const record = launches.get(launchId);
      if (!record) return null;

      stopRecordProcesses(record);

      try {
        await execGit('git', [
          '-C',
          record.localPath,
          'worktree',
          'remove',
          '--force',
          '--',
          record.session.worktreePath,
        ]);
      } catch {
        rmSync(record.session.worktreePath, { recursive: true, force: true });
        await execGit('git', ['-C', record.localPath, 'worktree', 'prune']).catch(() => undefined);
      }

      if (existsSync(record.session.worktreePath)) {
        rmSync(record.session.worktreePath, { recursive: true, force: true });
      }

      record.session.status = 'cleaned';
      return cloneSession(record.session);
    },

    getActiveLaunch(): LaunchedPrSession | null {
      const values = Array.from(launches.values());
      for (let i = values.length - 1; i >= 0; i -= 1) {
        const entry = values[i];
        if (entry && entry.session.status !== 'cleaned') {
          return cloneSession(entry.session);
        }
      }
      return null;
    },

    listLaunches(): LaunchedPrSession[] {
      return Array.from(launches.values()).map((entry) => cloneSession(entry.session));
    },
  };
}

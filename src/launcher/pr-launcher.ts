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
  on?(event: 'exit' | 'error' | 'spawn', listener: (...args: unknown[]) => void): this;
  once?(event: 'exit' | 'error' | 'spawn', listener: (...args: unknown[]) => void): this;
  off?(event: 'exit' | 'error' | 'spawn', listener: (...args: unknown[]) => void): this;
  removeListener?(
    event: 'exit' | 'error' | 'spawn',
    listener: (...args: unknown[]) => void,
  ): this;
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

export function splitCommandArgs(
  rawCommand: string,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const input = rawCommand.trim();
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (platform === 'win32') {
      if (ch === '\\' && next === '"') {
        current += '"';
        i += 1;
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
      continue;
    }

    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (quote === '"') {
      if (ch === '\\' && (next === '"' || next === '\\')) {
        current += next;
        i += 1;
        continue;
      }
      if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (
      ch === '\\' &&
      next !== undefined &&
      (/\s/.test(next) || next === '"' || next === "'" || next === '\\')
    ) {
      current += next;
      i += 1;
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

function removeProcessListener(
  proc: SpawnedProcess,
  event: 'exit' | 'error' | 'spawn',
  listener: (...args: unknown[]) => void,
): void {
  if (typeof proc.off === 'function') {
    proc.off(event, listener);
  } else if (typeof proc.removeListener === 'function') {
    proc.removeListener(event, listener);
  }
}

function awaitProcessSpawn(proc: SpawnedProcess): Promise<void> {
  if (typeof proc.on !== 'function') {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      removeProcessListener(proc, 'spawn', onSpawn);
      removeProcessListener(proc, 'error', onError);
      removeProcessListener(proc, 'exit', onExit);
    };
    const onSpawn = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    const onExit = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    proc.on!('spawn', onSpawn);
    proc.on!('error', onError);
    proc.on!('exit', onExit);
  });
}

export interface LaunchSessionTracker {
  onLaunchStarted(launchId: string, currentActiveSessionId: string | null): void;
  onSessionUpdate(state: { sessionId: string; agentState: string }): void;
  consumeSessionLaunch(sessionId: string): string | null;
  onLaunchCleaned(launchId: string): void;
}

/**
 * Associates a launched PR with the walkthrough session subsequently created by its agent,
 * preventing unrelated pre-existing sessions from stopping a newly launched PR on teardown.
 */
export function createLaunchSessionTracker(): LaunchSessionTracker {
  let pendingLaunchId: string | null = null;
  let ignoredSessionId: string | null = null;
  const launchBySessionId = new Map<string, string>();

  return {
    onLaunchStarted(launchId: string, currentActiveSessionId: string | null): void {
      pendingLaunchId = launchId;
      ignoredSessionId = currentActiveSessionId;
    },

    onSessionUpdate(state: { sessionId: string; agentState: string }): void {
      if (!pendingLaunchId) return;
      if (state.agentState === 'ended') return;
      if (state.sessionId === ignoredSessionId) return;
      launchBySessionId.set(state.sessionId, pendingLaunchId);
      pendingLaunchId = null;
      ignoredSessionId = null;
    },

    consumeSessionLaunch(sessionId: string): string | null {
      const launchId = launchBySessionId.get(sessionId) ?? null;
      if (launchId !== null) {
        launchBySessionId.delete(sessionId);
      }
      return launchId;
    },

    onLaunchCleaned(launchId: string): void {
      if (pendingLaunchId === launchId) {
        pendingLaunchId = null;
        ignoredSessionId = null;
      }
      for (const [sessionId, mappedLaunchId] of launchBySessionId.entries()) {
        if (mappedLaunchId === launchId) {
          launchBySessionId.delete(sessionId);
        }
      }
    },
  };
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
        if (pr.isCrossRepository === true || !pr.headRefOid) {
          const reason = pr.isCrossRepository
            ? 'it is a fork (cross-repository) PR'
            : 'the PR head commit SHA (headRefOid) is unavailable';
          throw new Error(
            `Failed to fetch refs/pull/${pr.number}/head and refusing unsafe branch fallback for "${safeHeadRef}" because ${reason}.`,
          );
        }
        await execGit('git', [
          '-C',
          validatedProject.localPath,
          'fetch',
          '--no-tags',
          'origin',
          `refs/heads/${safeHeadRef}`,
        ]);
        const { stdout: fetchedShaRaw } = await execGit('git', [
          '-C',
          validatedProject.localPath,
          'rev-parse',
          'FETCH_HEAD',
        ]);
        const fetchedSha = fetchedShaRaw.trim().toLowerCase();
        const expectedSha = pr.headRefOid.trim().toLowerCase();
        if (!fetchedSha || fetchedSha !== expectedSha) {
          throw new Error(
            `Refusing fallback checkout for PR #${pr.number} ("${safeHeadRef}"): fetched commit ${fetchedSha || '<unknown>'} does not match expected headRefOid ${expectedSha}.`,
          );
        }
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

      // Retire any prior launch records targeting this same worktree path so getActiveLaunch()
      // cannot resurrect a ghost 'stopped' entry after cleanupWorktree().
      for (const existing of launches.values()) {
        if (existing.session.worktreePath === worktreePath) {
          existing.session.status = 'cleaned';
        }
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

      const spawnAndAwait = async (
        proc: SpawnedProcess,
        assignProc: (value: SpawnedProcess | undefined) => void,
        setRunning: (running: boolean) => void,
      ) => {
        let exitedEarly = false;
        const onEarlyExit = () => {
          exitedEarly = true;
        };
        proc.on?.('exit', onEarlyExit);
        assignProc(proc);
        try {
          await awaitProcessSpawn(proc);
        } finally {
          removeProcessListener(proc, 'exit', onEarlyExit);
        }

        if (exitedEarly) {
          assignProc(undefined);
          setRunning(false);
          syncExitedStatus();
          return;
        }

        setRunning(true);
        attachLifecycle(proc, () => {
          setRunning(false);
          assignProc(undefined);
        });
      };

      try {
        if (validatedProject.devCommand && validatedProject.devCommand.trim().length > 0) {
          const devProc = spawnProcess(validatedProject.devCommand.trim(), [], {
            cwd: worktreePath,
            shell: true,
            detached: process.platform !== 'win32',
            stdio: 'ignore',
          });
          await spawnAndAwait(
            devProc,
            (value) => {
              record.devProc = value;
            },
            (running) => {
              record.session.devServerRunning = running;
            },
          );
        }

        const agentProc = spawnProcess(agentCmd.command, agentCmd.args, {
          cwd: worktreePath,
          shell: false,
          detached: process.platform !== 'win32',
          stdio: 'ignore',
        });
        await spawnAndAwait(
          agentProc,
          (value) => {
            record.agentProc = value;
          },
          (running) => {
            record.session.agentRunning = running;
          },
        );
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

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_EXPAND_ALL_LINES } from '../../src/core/diff-context.js';
import { createWalkthroughEngine } from '../../src/core/engine.js';
import { parseUnifiedDiff } from '../../src/core/git-diff.js';
import type { BrowserDriver, CodeFileLinesRequest } from '../../src/core/types.js';
import {
  createLocalGitDiffProvider,
  readGitFileLines,
  readSessionGitFileLines,
} from '../../src/main/git-diff-reader.js';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Glassbox Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Glassbox Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

describe('createLocalGitDiffProvider', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function initRepo(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'glassbox-git-diff-'));
    tempDirs.push(dir);
    git(dir, 'init', '-b', 'main');
    writeFileSync(path.join(dir, 'app.ts'), 'export const v = 1;\n', 'utf8');
    git(dir, 'add', 'app.ts');
    git(dir, 'commit', '-m', 'Initial commit');
    return dir;
  }

  it('reads baseRef...headRef diff across real git commits', async () => {
    const repo = initRepo();
    git(repo, 'checkout', '-b', 'feat/promo');
    writeFileSync(path.join(repo, 'app.ts'), 'export const v = 2;\nexport const promo = true;\n', 'utf8');
    writeFileSync(path.join(repo, 'promo.ts'), 'export function check() { return true; }\n', 'utf8');
    git(repo, 'add', 'app.ts', 'promo.ts');
    git(repo, 'commit', '-m', 'Add promo');

    const provider = createLocalGitDiffProvider();
    const raw = await provider({
      repoPath: repo,
      baseRef: 'main',
      headRef: 'HEAD',
    });

    const parsed = parseUnifiedDiff(raw);
    expect(parsed.map((f) => f.file)).toEqual(['app.ts', 'promo.ts']);
    expect(parsed[0]!.status).toBe('modified');
    expect(parsed[1]!.status).toBe('added');
  });

  it('reads working-tree tracked changes and untracked files when baseRef is omitted', async () => {
    const repo = initRepo();
    writeFileSync(path.join(repo, 'app.ts'), 'export const v = 99;\n', 'utf8');
    writeFileSync(path.join(repo, 'untracked.ts'), 'export const fresh = 1;\n', 'utf8');

    const provider = createLocalGitDiffProvider();
    const raw = await provider({ repoPath: repo });

    const parsed = parseUnifiedDiff(raw);
    expect(parsed.map((f) => f.file)).toEqual(['app.ts', 'untracked.ts']);
    expect(parsed[0]!.status).toBe('modified');
    expect(parsed[1]!.status).toBe('added');
    expect(parsed[1]!.hunks[0]!.lines[0]!.content).toBe('export const fresh = 1;');
  });

  it('rejects option-like git refs to prevent flag injection', async () => {
    const repo = initRepo();
    const provider = createLocalGitDiffProvider();

    await expect(
      provider({ repoPath: repo, baseRef: '--output=/tmp/pwn' }),
    ).rejects.toThrow(/invalid git ref/i);

    await expect(
      provider({ repoPath: repo, baseRef: 'main', headRef: '--exec=evil' }),
    ).rejects.toThrow(/invalid git ref/i);

    await expect(
      provider({ repoPath: repo, baseRef: '--ext-diff' }),
    ).rejects.toThrow(/invalid git ref/i);

    await expect(
      provider({ repoPath: repo, baseRef: 'main', headRef: 'HEAD:secret' }),
    ).rejects.toThrow(/invalid git ref/i);
  });
});

describe('readGitFileLines', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function initMultiCommitRepo(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'glassbox-read-lines-'));
    tempDirs.push(dir);
    git(dir, 'init', '-b', 'main');
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(
      path.join(dir, 'src', 'app.ts'),
      ['line 1 old', 'line 2 old', 'line 3 old', 'line 4 old'].join('\n') + '\n',
      'utf8',
    );
    git(dir, 'add', 'src/app.ts');
    git(dir, 'commit', '-m', 'Base commit');

    git(dir, 'checkout', '-b', 'feat/expand');
    writeFileSync(
      path.join(dir, 'src', 'app.ts'),
      ['line 1 new', 'line 2 new', 'line 3 new', 'line 4 new', 'line 5 new'].join('\n') + '\n',
      'utf8',
    );
    git(dir, 'add', 'src/app.ts');
    git(dir, 'commit', '-m', 'Head commit');
    return dir;
  }

  it('reads working tree, headRef, and baseRef old-side lines with exact totalLines and EOF clamping', async () => {
    const repo = initMultiCommitRepo();
    writeFileSync(
      path.join(repo, 'src', 'app.ts'),
      ['wt 1', 'wt 2', 'wt 3', 'wt 4', 'wt 5', 'wt 6'].join('\n') + '\n',
      'utf8',
    );

    const wtResult = await readGitFileLines({
      repoPath: repo,
      file: 'src/app.ts',
      startLine: 4,
      endLine: 20,
    });
    expect(wtResult).toEqual({
      lines: ['wt 4', 'wt 5', 'wt 6'],
      startLine: 4,
      endLine: 6,
      totalLines: 6,
    });

    const headResult = await readGitFileLines({
      repoPath: repo,
      file: 'src/app.ts',
      headRef: 'HEAD',
      startLine: 2,
      endLine: 4,
    });
    expect(headResult).toEqual({
      lines: ['line 2 new', 'line 3 new', 'line 4 new'],
      startLine: 2,
      endLine: 4,
      totalLines: 5,
    });

    const oldResult = await readGitFileLines({
      repoPath: repo,
      file: 'src/app.ts',
      baseRef: 'main',
      side: 'old',
      startLine: 1,
      endLine: 3,
    });
    expect(oldResult).toEqual({
      lines: ['line 1 old', 'line 2 old', 'line 3 old'],
      startLine: 1,
      endLine: 3,
      totalLines: 4,
    });
  });

  it('rejects path traversal, absolute paths, symlinks outside repo, invalid git refs, and oversized line ranges', async () => {
    const repo = initMultiCommitRepo();
    const outsideDir = mkdtempSync(path.join(tmpdir(), 'glassbox-outside-'));
    tempDirs.push(outsideDir);
    const secretFile = path.join(outsideDir, 'secret.txt');
    writeFileSync(secretFile, 'top-secret\n', 'utf8');
    symlinkSync(secretFile, path.join(repo, 'escape-link.txt'));

    await expect(
      readGitFileLines({ repoPath: repo, file: '../etc/passwd', startLine: 1, endLine: 5 }),
    ).rejects.toThrow(/traversal/i);

    await expect(
      readGitFileLines({ repoPath: repo, file: '/etc/passwd', startLine: 1, endLine: 5 }),
    ).rejects.toThrow(/absolute/i);

    await expect(
      readGitFileLines({ repoPath: repo, file: 'src/app.ts\0.txt', startLine: 1, endLine: 5 }),
    ).rejects.toThrow(/null/i);

    await expect(
      readGitFileLines({ repoPath: repo, file: 'escape-link.txt', startLine: 1, endLine: 5 }),
    ).rejects.toThrow(/outside/i);

    await expect(
      readGitFileLines({
        repoPath: repo,
        file: 'src/app.ts',
        headRef: '--output=/tmp/pwn',
        startLine: 1,
        endLine: 5,
      }),
    ).rejects.toThrow(/invalid git ref/i);

    await expect(
      readGitFileLines({
        repoPath: repo,
        file: 'src/app.ts',
        baseRef: '--ext-diff',
        side: 'old',
        startLine: 1,
        endLine: 5,
      }),
    ).rejects.toThrow(/invalid git ref/i);

    await expect(
      readGitFileLines({
        repoPath: repo,
        file: 'src/app.ts',
        headRef: 'HEAD:secret',
        startLine: 1,
        endLine: 5,
      }),
    ).rejects.toThrow(/invalid git ref/i);

    await expect(
      readGitFileLines({
        repoPath: repo,
        file: 'src/app.ts',
        startLine: 1,
        endLine: MAX_EXPAND_ALL_LINES + 1,
      }),
    ).rejects.toThrow(/exceeds maximum/i);

    // Valid repo directory/file starting with '..' (not '..' traversal) must succeed
    mkdirSync(path.join(repo, '..fixtures'), { recursive: true });
    writeFileSync(path.join(repo, '..fixtures', 'test.ts'), 'export const dotdot = 1;\n', 'utf8');
    const dotdotRes = await readGitFileLines({
      repoPath: repo,
      file: '..fixtures/test.ts',
      startLine: 1,
      endLine: 5,
    });
    expect(dotdotRes).toEqual({
      lines: ['export const dotdot = 1;'],
      startLine: 1,
      endLine: 1,
      totalLines: 1,
    });

    await expect(
      readGitFileLines({ repoPath: repo, file: '../outside.txt', startLine: 1, endLine: 5 }),
    ).rejects.toThrow(/traversal/i);
  });

  it('resolves repoPath, baseRef, and headRef strictly from session state and rejects missing repoPath', async () => {
    const repo = initMultiCommitRepo();
    const dummyBrowser: BrowserDriver = {
      goto: async () => undefined,
      performAction: async () => undefined,
      highlight: async () => undefined,
      highlightMany: async () => undefined,
      clearHighlight: async () => undefined,
      getCurrentUrl: async () => 'http://localhost:3000',
      captureScreenshot: async () => undefined,
      captureDomSnapshot: async () => '<html></html>',
      beginStepCapture: async () => undefined,
      endStepCapture: async () => ({ network: [], webSockets: [], consoleLogs: [] }),
      resetSession: async () => undefined,
    };
    const engine = createWalkthroughEngine({
      browser: dummyBrowser,
      gitDiffProvider: createLocalGitDiffProvider(),
    });

    await expect(
      readSessionGitFileLines(engine, {
        sessionId: 'missing-session',
        file: 'src/app.ts',
        startLine: 1,
        endLine: 3,
      }),
    ).rejects.toThrow(/Walkthrough session "missing-session" not found/i);

    const noRepoSession = engine.createSession({
      title: 'Live session without repoPath',
      baseUrl: 'http://localhost:3000',
      steps: [
        {
          id: 'step-1',
          title: 'Open home',
          headline: 'Opens home page',
          action: { type: 'goto', url: '/' },
        },
      ],
    });
    await expect(
      readSessionGitFileLines(engine, {
        sessionId: noRepoSession.sessionId,
        file: 'src/app.ts',
        startLine: 1,
        endLine: 3,
      }),
    ).rejects.toThrow(/no repoPath/i);

    const cwSession = await engine.createCodeWalkthrough({
      title: 'Auth diff',
      repoPath: repo,
      baseRef: 'main',
      headRef: 'HEAD',
      stops: [
        {
          id: 'stop-1',
          title: 'Update app.ts',
          summary: 'Adds line 5',
          hunks: [{ file: 'src/app.ts' }],
        },
      ],
    });

    // Even if an untrusted IPC payload attempts to inject repoPath/baseRef/headRef,
    // readSessionGitFileLines ignores them and resolves strictly from the session.
    const spoofedReq = {
      sessionId: cwSession.sessionId,
      repoPath: '/etc',
      baseRef: '--ext-diff',
      headRef: 'HEAD:secret',
      file: 'src/app.ts',
      startLine: 2,
      endLine: 4,
    } as unknown as CodeFileLinesRequest;

    const headRes = await readSessionGitFileLines(engine, spoofedReq);
    expect(headRes).toEqual({
      lines: ['line 2 new', 'line 3 new', 'line 4 new'],
      startLine: 2,
      endLine: 4,
      totalLines: 5,
    });

    const oldRes = await readSessionGitFileLines(engine, {
      sessionId: cwSession.sessionId,
      file: 'src/app.ts',
      side: 'old',
      startLine: 1,
      endLine: 2,
    });
    expect(oldRes).toEqual({
      lines: ['line 1 old', 'line 2 old'],
      startLine: 1,
      endLine: 2,
      totalLines: 4,
    });
  });
});

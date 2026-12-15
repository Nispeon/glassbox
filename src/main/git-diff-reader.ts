import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GitDiffProvider } from '../core/engine.js';

const execFileAsync = promisify(execFile);
const MAX_DIFF_BUFFER_BYTES = 20 * 1024 * 1024;
const SAFE_GIT_REF_RE = /^[A-Za-z0-9._/@^{}~:-]+$/;

function assertSafeGitRef(ref: string, label: string): void {
  if (!ref || ref.startsWith('-') || !SAFE_GIT_REF_RE.test(ref) || ref.includes('..@')) {
    throw new Error(`Invalid git ref for ${label}: "${ref}"`);
  }
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_DIFF_BUFFER_BYTES,
  });
  return stdout;
}

async function diffUntrackedFile(cwd: string, relativeFile: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        'diff',
        '--no-ext-diff',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--no-index',
        '--',
        '/dev/null',
        relativeFile,
      ],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: MAX_DIFF_BUFFER_BYTES,
      },
    );
    return stdout;
  } catch (err) {
    const execErr = err as { code?: number; stdout?: string };
    // `git diff --no-index` exits with code 1 when differences exist.
    if (execErr.code === 1 && typeof execErr.stdout === 'string') {
      return execErr.stdout;
    }
    throw err;
  }
}

/**
 * Creates a `GitDiffProvider` that invokes local `git` via `execFile`
 * with zero shell interpolation.
 */
export function createLocalGitDiffProvider(): GitDiffProvider {
  return async ({ repoPath, baseRef, headRef }) => {
    if (!repoPath || !repoPath.trim()) {
      throw new Error('repoPath must be a non-empty directory path');
    }

    if (baseRef !== undefined) {
      assertSafeGitRef(baseRef, 'baseRef');
      const resolvedHead = headRef ?? 'HEAD';
      assertSafeGitRef(resolvedHead, 'headRef');
      return runGit(repoPath, [
        'diff',
        '--no-ext-diff',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--find-renames',
        '--unified=3',
        `${baseRef}...${resolvedHead}`,
      ]);
    }

    if (headRef !== undefined) {
      assertSafeGitRef(headRef, 'headRef');
      return runGit(repoPath, [
        'diff',
        '--no-ext-diff',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--find-renames',
        '--unified=3',
        headRef,
      ]);
    }

    let trackedDiff = '';
    try {
      trackedDiff = await runGit(repoPath, [
        'diff',
        '--no-ext-diff',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--find-renames',
        '--unified=3',
        'HEAD',
      ]);
    } catch {
      // Unborn repository (no HEAD commit yet): combine staged and unstaged diffs.
      const staged = await runGit(repoPath, [
        'diff',
        '--no-ext-diff',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--find-renames',
        '--unified=3',
        '--cached',
      ]);
      const unstaged = await runGit(repoPath, [
        'diff',
        '--no-ext-diff',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--find-renames',
        '--unified=3',
      ]);
      trackedDiff = [staged, unstaged].filter((part) => part.length > 0).join('\n');
    }

    const untrackedRaw = await runGit(repoPath, [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
    ]);
    const untrackedFiles = untrackedRaw.split('\0').filter((entry) => entry.length > 0);
    if (untrackedFiles.length === 0) {
      return trackedDiff;
    }

    const untrackedDiffs: string[] = [];
    for (const file of untrackedFiles) {
      const piece = await diffUntrackedFile(repoPath, file);
      if (piece.length > 0) {
        untrackedDiffs.push(piece);
      }
    }

    return [trackedDiff, ...untrackedDiffs].filter((part) => part.length > 0).join('\n');
  };
}

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { MAX_EXPAND_ALL_LINES, sliceTextLines } from '../core/diff-context.js';
import type { GitDiffProvider, WalkthroughEngine } from '../core/engine.js';
import type {
  CodeFileLinesRequest,
  CodeFileLinesResult,
  GitFileLinesRequest,
} from '../core/types.js';

const execFileAsync = promisify(execFile);
const MAX_DIFF_BUFFER_BYTES = 20 * 1024 * 1024;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const SAFE_GIT_REF_RE = /^[A-Za-z0-9._/@^{}~][A-Za-z0-9._/@^{}~-]*$/;

function assertSafeGitRef(ref: string, label: string): void {
  if (!ref || ref.startsWith('-') || !SAFE_GIT_REF_RE.test(ref) || ref.includes('..@')) {
    throw new Error(`Invalid git ref for ${label}: "${ref}"`);
  }
}

function validateRepoRelativePath(rawPath: string, label: string): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error(`Invalid ${label}: path must be a non-empty string`);
  }
  if (rawPath.includes('\0')) {
    throw new Error(`Invalid ${label}: null bytes are not allowed`);
  }
  if (
    rawPath.startsWith('/') ||
    rawPath.startsWith('\\') ||
    path.isAbsolute(rawPath) ||
    /^[A-Za-z]:/.test(rawPath)
  ) {
    throw new Error(`Invalid ${label}: absolute paths are not allowed ("${rawPath}")`);
  }

  const segments = rawPath.split(/[/\\]/);
  const cleanSegments: string[] = [];
  for (const seg of segments) {
    if (seg === '..') {
      throw new Error(`Invalid ${label}: path traversal ("..") is not allowed ("${rawPath}")`);
    }
    if (seg === '' || seg === '.') {
      continue;
    }
    cleanSegments.push(seg);
  }

  if (cleanSegments.length === 0) {
    throw new Error(`Invalid ${label}: path must reference a file inside the repository`);
  }

  return cleanSegments.join('/');
}

async function runGitShow(cwd: string, ref: string, repoRelPath: string): Promise<string> {
  const { stdout } = await execFileAsync('git', ['show', `${ref}:${repoRelPath}`], {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_FILE_BYTES,
  });
  return stdout;
}

/**
 * Safely reads a bounded range of 1-indexed lines from a repository file in the
 * working tree or at a validated git revision (`baseRef`/`headRef`/`HEAD`).
 */
export async function readGitFileLines(req: GitFileLinesRequest): Promise<CodeFileLinesResult> {
  if (!req.repoPath || !req.repoPath.trim()) {
    throw new Error('repoPath must be a non-empty directory path');
  }
  if (!fs.existsSync(req.repoPath)) {
    throw new Error(`Repository path does not exist: "${req.repoPath}"`);
  }

  const repoRealPath = fs.realpathSync(req.repoPath);
  if (!fs.statSync(repoRealPath).isDirectory()) {
    throw new Error(`Repository path is not a directory: "${req.repoPath}"`);
  }

  const normalizedFile = validateRepoRelativePath(req.file, 'file');
  const normalizedOldFile =
    req.oldFile !== undefined ? validateRepoRelativePath(req.oldFile, 'oldFile') : undefined;

  if (req.baseRef !== undefined) {
    assertSafeGitRef(req.baseRef, 'baseRef');
  }
  if (req.headRef !== undefined) {
    assertSafeGitRef(req.headRef, 'headRef');
  }

  if (!Number.isInteger(req.startLine) || req.startLine < 1) {
    throw new Error(`Invalid startLine (${req.startLine}): must be a positive integer.`);
  }
  if (!Number.isInteger(req.endLine) || req.endLine < req.startLine) {
    throw new Error(`Invalid endLine (${req.endLine}): must be >= startLine (${req.startLine}).`);
  }
  if (req.endLine - req.startLine + 1 > MAX_EXPAND_ALL_LINES) {
    throw new Error(
      `Requested line range (${req.startLine}-${req.endLine}) exceeds maximum of ${MAX_EXPAND_ALL_LINES} lines.`,
    );
  }

  let rawText: string;
  if (req.side === 'old') {
    const targetFile = normalizedOldFile ?? normalizedFile;
    const ref = req.baseRef ?? 'HEAD';
    assertSafeGitRef(ref, 'baseRef');
    rawText = await runGitShow(repoRealPath, ref, targetFile);
  } else if (req.headRef !== undefined) {
    rawText = await runGitShow(repoRealPath, req.headRef, normalizedFile);
  } else {
    const resolved = path.resolve(repoRealPath, normalizedFile);
    if (fs.existsSync(resolved)) {
      const fileRealPath = fs.realpathSync(resolved);
      const rel = path.relative(repoRealPath, fileRealPath);
      if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        throw new Error(`File "${normalizedFile}" resolves outside the repository root`);
      }
      const stat = fs.statSync(fileRealPath);
      if (!stat.isFile()) {
        throw new Error(`Path "${normalizedFile}" is not a regular file`);
      }
      if (stat.size > MAX_FILE_BYTES) {
        throw new Error(`File "${normalizedFile}" exceeds maximum readable size of ${MAX_FILE_BYTES} bytes`);
      }
      rawText = await readFile(fileRealPath, 'utf8');
    } else {
      rawText = await runGitShow(repoRealPath, 'HEAD', normalizedFile);
    }
  }

  return sliceTextLines(rawText, req.startLine, req.endLine);
}

/**
 * Resolves `repoPath`, `baseRef`, and `headRef` strictly from the active
 * walkthrough session on the server before reading repository file lines.
 */
export async function readSessionGitFileLines(
  engine: Pick<WalkthroughEngine, 'getState'>,
  req: CodeFileLinesRequest,
): Promise<CodeFileLinesResult> {
  if (!req || typeof req !== 'object' || typeof req.sessionId !== 'string' || !req.sessionId.trim()) {
    throw new Error('sessionId is required to read code walkthrough file lines.');
  }

  const state = engine.getState(req.sessionId);
  const cwPlan = state.codeWalkthrough?.plan;
  const repoPath = cwPlan?.repoPath ?? state.plan.repoPath;
  if (!repoPath || !repoPath.trim()) {
    throw new Error(
      `Session "${req.sessionId}" has no repoPath configured; cannot read repository file lines.`,
    );
  }

  return readGitFileLines({
    repoPath,
    file: req.file,
    ...(req.oldFile !== undefined ? { oldFile: req.oldFile } : {}),
    ...(cwPlan?.baseRef !== undefined ? { baseRef: cwPlan.baseRef } : {}),
    ...(cwPlan?.headRef !== undefined ? { headRef: cwPlan.headRef } : {}),
    ...(req.side !== undefined ? { side: req.side } : {}),
    startLine: req.startLine,
    endLine: req.endLine,
  });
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

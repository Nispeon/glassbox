import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../../src/core/git-diff.js';
import { createLocalGitDiffProvider } from '../../src/main/git-diff-reader.js';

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
  });
});

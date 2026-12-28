import { describe, expect, it, vi } from 'vitest';
import { createGitHubGhProvider } from '../../src/launcher/pr-provider.js';

describe('GitHub gh PR Provider', () => {
  it('invokes gh pr list via execFile with safe args and parses PR summaries', async () => {
    const execFile = vi.fn(async () => ({
      stdout: JSON.stringify([
        {
          number: 42,
          title: 'Add promo code validation',
          author: { login: 'alice' },
          headRefName: 'feat/promo-validation',
          baseRefName: 'main',
          url: 'https://github.com/acme/webapp/pull/42',
          state: 'OPEN',
          isDraft: false,
          updatedAt: '2026-12-01T10:00:00Z',
        },
        {
          number: 43,
          title: 'WIP: Refactor billing webhook',
          author: { login: 'bob' },
          headRefName: 'fix/webhook-retry',
          baseRefName: 'main',
          url: 'https://github.com/acme/webapp/pull/43',
          state: 'OPEN',
          isDraft: true,
          updatedAt: '2026-12-02T12:30:00Z',
        },
      ]),
      stderr: '',
    }));

    const provider = createGitHubGhProvider({ execFile });
    expect(provider.kind).toBe('github');

    const prs = await provider.listOpenPrs('acme/webapp', { limit: 25 });

    expect(execFile).toHaveBeenCalledWith('gh', [
      'pr',
      'list',
      '--repo',
      'acme/webapp',
      '--state',
      'open',
      '--limit',
      '25',
      '--json',
      'number,title,author,headRefName,baseRefName,headRefOid,isCrossRepository,url,state,isDraft,updatedAt',
    ]);

    expect(prs).toEqual([
      {
        id: 'github:acme/webapp#42',
        number: 42,
        title: 'Add promo code validation',
        author: 'alice',
        headRefName: 'feat/promo-validation',
        baseRefName: 'main',
        url: 'https://github.com/acme/webapp/pull/42',
        state: 'OPEN',
        isDraft: false,
        updatedAt: '2026-12-01T10:00:00Z',
        source: 'github',
      },
      {
        id: 'github:acme/webapp#43',
        number: 43,
        title: 'WIP: Refactor billing webhook',
        author: 'bob',
        headRefName: 'fix/webhook-retry',
        baseRefName: 'main',
        url: 'https://github.com/acme/webapp/pull/43',
        state: 'OPEN',
        isDraft: true,
        updatedAt: '2026-12-02T12:30:00Z',
        source: 'github',
      },
    ]);
  });

  it('filters PRs client-side across title, number, author, and branch name', async () => {
    const execFile = vi.fn(async () => ({
      stdout: JSON.stringify([
        {
          number: 101,
          title: 'Add SSO login',
          author: { login: 'carol' },
          headRefName: 'feat/sso',
          baseRefName: 'main',
          url: 'https://github.com/acme/webapp/pull/101',
          state: 'OPEN',
          isDraft: false,
          updatedAt: '2026-12-01T10:00:00Z',
        },
        {
          number: 202,
          title: 'Fix checkout rounding',
          author: { login: 'dave' },
          headRefName: 'fix/rounding-cents',
          baseRefName: 'main',
          url: 'https://github.com/acme/webapp/pull/202',
          state: 'OPEN',
          isDraft: false,
          updatedAt: '2026-12-02T10:00:00Z',
        },
      ]),
      stderr: '',
    }));

    const provider = createGitHubGhProvider({ execFile });

    expect((await provider.listOpenPrs('acme/webapp', { search: 'sso' })).map((p) => p.number)).toEqual([
      101,
    ]);
    expect((await provider.listOpenPrs('acme/webapp', { search: '#202' })).map((p) => p.number)).toEqual([
      202,
    ]);
    expect((await provider.listOpenPrs('acme/webapp', { search: 'CAROL' })).map((p) => p.number)).toEqual([
      101,
    ]);
    expect(
      (await provider.listOpenPrs('acme/webapp', { search: 'rounding-cents' })).map((p) => p.number),
    ).toEqual([202]);
  });

  it('rejects invalid or flag-injection repo strings before invoking gh', async () => {
    const execFile = vi.fn(async () => ({ stdout: '[]', stderr: '' }));
    const provider = createGitHubGhProvider({ execFile });

    const malicious = [
      '--help',
      '-R/evil',
      'acme/repo --web',
      'acme/repo;rm -rf /',
      '../evil/repo',
      'only-owner',
      '',
    ];

    for (const repo of malicious) {
      await expect(provider.listOpenPrs(repo)).rejects.toThrow(/owner\/name|invalid/i);
    }

    expect(execFile).not.toHaveBeenCalled();
  });

  it('reports actionable errors when gh is unauthenticated, missing, or returns invalid JSON', async () => {
    const unauthExec = vi.fn(async () => {
      const err = new Error('Command failed') as Error & { stderr?: string };
      err.stderr = 'To get started with GitHub CLI, please run:  gh auth login';
      throw err;
    });
    const unauthProvider = createGitHubGhProvider({ execFile: unauthExec });
    await expect(unauthProvider.listOpenPrs('acme/webapp')).rejects.toThrow(/gh auth login/i);

    const missingExec = vi.fn(async () => {
      const err = new Error('spawn gh ENOENT') as NodeJS.ErrnoException;
      err.code = 'ENOENT';
      throw err;
    });
    const missingProvider = createGitHubGhProvider({ execFile: missingExec });
    await expect(missingProvider.listOpenPrs('acme/webapp')).rejects.toThrow(/not installed|gh/i);

    const badJsonExec = vi.fn(async () => ({ stdout: 'not json', stderr: '' }));
    const badJsonProvider = createGitHubGhProvider({ execFile: badJsonExec });
    await expect(badJsonProvider.listOpenPrs('acme/webapp')).rejects.toThrow(/parse|json/i);
  });

  it('defaults limit to 100, guards NaN limit, passes --search=..., and maps headRefOid/isCrossRepository', async () => {
    const execFile = vi.fn(async () => ({
      stdout: JSON.stringify([
        {
          number: 77,
          title: 'Fork PR fix',
          author: { login: 'eve' },
          headRefName: 'main',
          baseRefName: 'main',
          headRefOid: 'deadbeef1234',
          isCrossRepository: true,
          url: 'https://github.com/acme/webapp/pull/77',
          state: 'OPEN',
          isDraft: false,
          updatedAt: '2026-12-03T10:00:00Z',
        },
      ]),
      stderr: '',
    }));

    const provider = createGitHubGhProvider({ execFile });

    const defaultPrs = await provider.listOpenPrs('acme/webapp');
    expect(execFile).toHaveBeenLastCalledWith('gh', [
      'pr',
      'list',
      '--repo',
      'acme/webapp',
      '--state',
      'open',
      '--limit',
      '100',
      '--json',
      'number,title,author,headRefName,baseRefName,headRefOid,isCrossRepository,url,state,isDraft,updatedAt',
    ]);
    expect(defaultPrs[0]).toMatchObject({
      number: 77,
      headRefOid: 'deadbeef1234',
      isCrossRepository: true,
    });

    await provider.listOpenPrs('acme/webapp', { limit: Number.NaN, search: '#77' });
    expect(execFile).toHaveBeenLastCalledWith('gh', [
      'pr',
      'list',
      '--repo',
      'acme/webapp',
      '--state',
      'open',
      '--limit',
      '100',
      '--json',
      'number,title,author,headRefName,baseRefName,headRefOid,isCrossRepository,url,state,isDraft,updatedAt',
      '--search=77',
    ]);

    await provider.listOpenPrs('acme/webapp', { search: '-leading-dash' });
    expect(execFile).toHaveBeenLastCalledWith(
      'gh',
      expect.arrayContaining(['--search=-leading-dash']),
    );
  });
});

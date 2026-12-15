import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createProjectRegistry,
  readRepoConfig,
  type ProjectLauncherConfig,
} from '../../src/launcher/project-config.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Project Registry & .glassbox.json merge', () => {
  it('returns an empty list when projects.json does not exist', () => {
    const configDir = makeTempDir('gb-config-');
    const registry = createProjectRegistry({ configDir });

    expect(registry.listProjects()).toEqual([]);
  });

  it('upserts projects with 0o700 dir and 0o600 file permissions and supports update & remove', () => {
    const baseDir = makeTempDir('gb-config-base-');
    const configDir = path.join(baseDir, 'nested-glassbox');
    const repoDir = makeTempDir('gb-repo-');
    const registry = createProjectRegistry({ configDir });

    const first: ProjectLauncherConfig = {
      id: 'proj-1',
      repo: 'acme/webapp',
      localPath: repoDir,
      devCommand: 'npm run dev',
      appUrl: 'http://localhost:3000',
      agentCli: 'claude',
    };

    const afterInsert = registry.upsertProject(first);
    expect(afterInsert).toEqual([first]);

    const dirMode = statSync(configDir).mode & 0o777;
    const fileMode = statSync(path.join(configDir, 'projects.json')).mode & 0o777;
    expect(dirMode).toBe(0o700);
    expect(fileMode).toBe(0o600);

    const updated = registry.upsertProject({
      ...first,
      agentCli: 'opencode',
      customAgentCmd: undefined,
    });
    expect(updated).toHaveLength(1);
    expect(updated[0]?.agentCli).toBe('opencode');

    const second: ProjectLauncherConfig = {
      id: 'proj-2',
      repo: 'acme/api',
      localPath: repoDir,
      agentCli: 'codex',
    };
    expect(registry.upsertProject(second)).toHaveLength(2);

    const afterRemove = registry.removeProject('proj-1');
    expect(afterRemove.map((p) => p.id)).toEqual(['proj-2']);
    expect(registry.listProjects().map((p) => p.id)).toEqual(['proj-2']);
  });

  it('validates project config with Zod on upsert', () => {
    const configDir = makeTempDir('gb-config-');
    const registry = createProjectRegistry({ configDir });

    expect(() =>
      registry.upsertProject({
        id: '',
        repo: 'acme/webapp',
        localPath: '/tmp/repo',
        agentCli: 'claude',
      }),
    ).toThrow();

    expect(() =>
      registry.upsertProject({
        id: 'proj-1',
        repo: 'invalid repo with spaces',
        localPath: '/tmp/repo',
        agentCli: 'claude',
      }),
    ).toThrow();
  });

  it('reads .glassbox.json safely and returns null when missing or invalid', () => {
    const repoDir = makeTempDir('gb-repo-');
    expect(readRepoConfig(repoDir)).toBeNull();

    writeFileSync(path.join(repoDir, '.glassbox.json'), '{not-valid-json', 'utf8');
    expect(readRepoConfig(repoDir)).toBeNull();

    writeFileSync(
      path.join(repoDir, '.glassbox.json'),
      JSON.stringify({ agentCli: 'unsupported-cli' }),
      'utf8',
    );
    expect(readRepoConfig(repoDir)).toBeNull();

    writeFileSync(
      path.join(repoDir, '.glassbox.json'),
      JSON.stringify({
        repo: 'acme/webapp',
        devCommand: 'pnpm dev',
        appUrl: 'http://localhost:5173',
        agentCli: 'agy',
      }),
      'utf8',
    );
    expect(readRepoConfig(repoDir)).toEqual({
      repo: 'acme/webapp',
      devCommand: 'pnpm dev',
      appUrl: 'http://localhost:5173',
      agentCli: 'agy',
    });
  });

  it('merges .glassbox.json defaults into saved projects while letting user config take precedence', () => {
    const configDir = makeTempDir('gb-config-');
    const repoDir = makeTempDir('gb-repo-');
    writeFileSync(
      path.join(repoDir, '.glassbox.json'),
      JSON.stringify({
        repo: 'acme/from-repo',
        devCommand: 'npm run dev -- --port 4000',
        appUrl: 'http://localhost:4000',
        agentCli: 'agy',
      }),
      'utf8',
    );

    const registry = createProjectRegistry({ configDir });
    const merged = registry.upsertProject({
      id: 'proj-1',
      repo: 'acme/user-override',
      localPath: repoDir,
      appUrl: 'http://localhost:3005',
      agentCli: 'claude',
    });

    expect(merged).toEqual([
      {
        id: 'proj-1',
        repo: 'acme/user-override',
        localPath: repoDir,
        devCommand: 'npm run dev -- --port 4000',
        appUrl: 'http://localhost:3005',
        agentCli: 'claude',
      },
    ]);

    // Raw file keeps user-specified config without baking in ephemeral repo defaults
    const persisted = JSON.parse(
      readFileSync(path.join(configDir, 'projects.json'), 'utf8'),
    ) as ProjectLauncherConfig[];
    expect(persisted[0]?.devCommand).toBeUndefined();
  });

  it('uses GLASSBOX_CONFIG_DIR env var when configDir option is omitted', () => {
    const configDir = makeTempDir('gb-env-config-');
    const repoDir = makeTempDir('gb-repo-');
    mkdirSync(configDir, { recursive: true });
    const prev = process.env.GLASSBOX_CONFIG_DIR;
    process.env.GLASSBOX_CONFIG_DIR = configDir;
    try {
      const registry = createProjectRegistry();
      registry.upsertProject({
        id: 'proj-env',
        repo: 'acme/env-repo',
        localPath: repoDir,
        agentCli: 'custom',
        customAgentCmd: 'my-agent --prompt {prompt}',
      });
      expect(readFileSync(path.join(configDir, 'projects.json'), 'utf8')).toContain('proj-env');
    } finally {
      if (prev === undefined) {
        delete process.env.GLASSBOX_CONFIG_DIR;
      } else {
        process.env.GLASSBOX_CONFIG_DIR = prev;
      }
    }
  });
});

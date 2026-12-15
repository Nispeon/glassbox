import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

export const AgentCliKindSchema = z.enum(['claude', 'opencode', 'agy', 'codex', 'custom']);
export type AgentCliKind = z.infer<typeof AgentCliKindSchema>;

export const RepoSlugSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_.][A-Za-z0-9_.-]*\/[A-Za-z0-9_.][A-Za-z0-9_.-]*$/, {
    message: 'Repository must be in owner/name format',
  })
  .refine((val) => !val.includes('..'), {
    message: 'Repository must not contain ".."',
  });

export const ProjectLauncherConfigSchema = z.object({
  id: z.string().trim().min(1),
  repo: RepoSlugSchema,
  localPath: z.string().trim().min(1),
  devCommand: z.string().trim().min(1).optional(),
  appUrl: z.string().trim().min(1).optional(),
  agentCli: AgentCliKindSchema,
  customAgentCmd: z.string().trim().min(1).optional(),
  worktreeBaseDir: z.string().trim().min(1).optional(),
});
export type ProjectLauncherConfig = z.infer<typeof ProjectLauncherConfigSchema>;

export const RepoGlassboxConfigSchema = z.object({
  repo: RepoSlugSchema.optional(),
  devCommand: z.string().trim().min(1).optional(),
  appUrl: z.string().trim().min(1).optional(),
  agentCli: AgentCliKindSchema.optional(),
});
export type RepoGlassboxConfig = z.infer<typeof RepoGlassboxConfigSchema>;

export interface ProjectRegistry {
  listProjects(): ProjectLauncherConfig[];
  upsertProject(project: ProjectLauncherConfig): ProjectLauncherConfig[];
  removeProject(projectId: string): ProjectLauncherConfig[];
  getProject(projectId: string): ProjectLauncherConfig | null;
}

const ProjectListSchema = z.array(ProjectLauncherConfigSchema);

function resolveConfigDir(configDir?: string): string {
  if (configDir && configDir.length > 0) {
    return configDir;
  }
  const envDir = process.env.GLASSBOX_CONFIG_DIR;
  if (envDir && envDir.length > 0) {
    return envDir;
  }
  return path.join(os.homedir(), '.config', 'glassbox');
}

function getProjectsFilePath(configDir?: string): string {
  return path.join(resolveConfigDir(configDir), 'projects.json');
}

/**
 * Safely parses `<localPath>/.glassbox.json` if present and valid, returning `null` otherwise.
 */
export function readRepoConfig(localPath: string): RepoGlassboxConfig | null {
  if (!localPath) return null;
  const filePath = path.join(localPath, '.glassbox.json');
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const result = RepoGlassboxConfigSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

function mergeWithRepoConfig(project: ProjectLauncherConfig): ProjectLauncherConfig {
  const repoConfig = readRepoConfig(project.localPath);
  if (!repoConfig) {
    return { ...project };
  }
  return {
    ...project,
    repo: project.repo || repoConfig.repo || project.repo,
    devCommand: project.devCommand ?? repoConfig.devCommand,
    appUrl: project.appUrl ?? repoConfig.appUrl,
    agentCli: project.agentCli ?? repoConfig.agentCli,
  };
}

function readRawProjects(filePath: string): ProjectLauncherConfig[] {
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const result = ProjectListSchema.safeParse(parsed);
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

function writeRawProjects(filePath: string, projects: ProjectLauncherConfig[]): void {
  const dirPath = path.dirname(filePath);
  mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  chmodSync(dirPath, 0o700);
  writeFileSync(filePath, `${JSON.stringify(projects, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  chmodSync(filePath, 0o600);
}

/**
 * Creates a persistent project registry backed by `projects.json` and enriched with `.glassbox.json`.
 */
export function createProjectRegistry(opts?: { configDir?: string }): ProjectRegistry {
  const filePath = getProjectsFilePath(opts?.configDir);

  const listProjects = (): ProjectLauncherConfig[] => {
    return readRawProjects(filePath).map(mergeWithRepoConfig);
  };

  return {
    listProjects,

    getProject(projectId: string): ProjectLauncherConfig | null {
      return listProjects().find((project) => project.id === projectId) ?? null;
    },

    upsertProject(project: ProjectLauncherConfig): ProjectLauncherConfig[] {
      const validated = ProjectLauncherConfigSchema.parse(project);
      const existing = readRawProjects(filePath);
      const index = existing.findIndex((item) => item.id === validated.id);
      const next =
        index >= 0
          ? existing.map((item, idx) => (idx === index ? validated : item))
          : [...existing, validated];
      writeRawProjects(filePath, next);
      return next.map(mergeWithRepoConfig);
    },

    removeProject(projectId: string): ProjectLauncherConfig[] {
      const existing = readRawProjects(filePath);
      const next = existing.filter((item) => item.id !== projectId);
      if (next.length !== existing.length) {
        writeRawProjects(filePath, next);
      }
      return next.map(mergeWithRepoConfig);
    },
  };
}

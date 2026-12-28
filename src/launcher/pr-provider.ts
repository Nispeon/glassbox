import { execFile as nodeExecFile } from 'node:child_process';
import { z } from 'zod';
import { RepoSlugSchema } from './project-config.js';

export const PrProviderKindSchema = z.enum(['github', 'jira']);
export type PrProviderKind = z.infer<typeof PrProviderKindSchema>;

export const RemotePrSummarySchema = z.object({
  id: z.string().trim().min(1),
  number: z.number().int().positive(),
  title: z.string(),
  author: z.string(),
  headRefName: z.string().trim().min(1),
  baseRefName: z.string().trim().min(1),
  headRefOid: z.string().trim().min(1).optional(),
  isCrossRepository: z.boolean().optional(),
  url: z.string().trim().min(1),
  state: z.string(),
  isDraft: z.boolean(),
  updatedAt: z.string(),
  source: PrProviderKindSchema,
});
export type RemotePrSummary = z.infer<typeof RemotePrSummarySchema>;

export interface ListPrsOptions {
  limit?: number;
  search?: string;
}

export interface RemotePrProvider {
  readonly kind: PrProviderKind;
  listOpenPrs(repo: string, opts?: ListPrsOptions): Promise<RemotePrSummary[]>;
}

export type ExecFileFn = (
  file: string,
  args: readonly string[],
) => Promise<{ stdout: string; stderr: string }>;

const GhPrRowSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  author: z
    .union([
      z.object({
        login: z.string().optional(),
        name: z.string().optional(),
      }),
      z.string(),
      z.null(),
    ])
    .optional(),
  headRefName: z.string(),
  baseRefName: z.string(),
  headRefOid: z.string().trim().min(1).optional(),
  isCrossRepository: z.boolean().optional(),
  url: z.string(),
  state: z.string(),
  isDraft: z.boolean().default(false),
  updatedAt: z.string(),
});

const GhPrListSchema = z.array(GhPrRowSchema);

function defaultExecFile(
  file: string,
  args: readonly string[],
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    nodeExecFile(
      file,
      [...args],
      { encoding: 'utf8', timeout: 20_000, maxBuffer: 4 * 1024 * 1024 },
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

function extractAuthorName(
  author: z.infer<typeof GhPrRowSchema>['author'],
): string {
  if (!author) return 'unknown';
  if (typeof author === 'string') return author || 'unknown';
  return author.login || author.name || 'unknown';
}

function matchesSearch(pr: RemotePrSummary, rawSearch: string): boolean {
  const query = rawSearch.trim().toLowerCase();
  if (!query) return true;
  const normalizedNum = query.startsWith('#') ? query.slice(1) : query;
  return (
    pr.title.toLowerCase().includes(query) ||
    pr.author.toLowerCase().includes(query) ||
    pr.headRefName.toLowerCase().includes(query) ||
    pr.baseRefName.toLowerCase().includes(query) ||
    (normalizedNum.length > 0 && String(pr.number).includes(normalizedNum))
  );
}

function formatGhError(repo: string, error: unknown): Error {
  const err = error as NodeJS.ErrnoException & { stderr?: string };
  if (err?.code === 'ENOENT') {
    return new Error(
      'GitHub CLI (gh) is not installed or not found on PATH. Install gh and run `gh auth login`.',
    );
  }
  const detail = (err?.stderr ?? err?.message ?? 'Unknown error').trim();
  if (/gh auth login|not logged into/i.test(detail)) {
    return new Error(
      "GitHub CLI (gh) is not authenticated. Run 'gh auth login' and try again.",
    );
  }
  return new Error(`Failed to list pull requests for ${repo}: ${detail}`);
}

/**
 * Creates a GitHub pull request provider backed by the `gh` CLI (`execFile` without shell interpolation).
 */
export function createGitHubGhProvider(deps?: {
  execFile?: ExecFileFn;
}): RemotePrProvider {
  const execFile = deps?.execFile ?? defaultExecFile;

  return {
    kind: 'github',

    async listOpenPrs(repo: string, opts?: ListPrsOptions): Promise<RemotePrSummary[]> {
      const parsedRepo = RepoSlugSchema.safeParse(repo);
      if (!parsedRepo.success) {
        throw new Error(
          `Invalid repository "${repo}": expected owner/name format without unsafe characters.`,
        );
      }

      const safeRepo = parsedRepo.data;
      const rawLimit = opts?.limit;
      const finiteLimit =
        typeof rawLimit === 'number' && Number.isFinite(rawLimit) ? rawLimit : 100;
      const limit = Math.max(1, Math.min(100, Math.floor(finiteLimit)));
      const trimmedSearch = opts?.search?.trim() ?? '';

      const ghArgs = [
        'pr',
        'list',
        '--repo',
        safeRepo,
        '--state',
        'open',
        '--limit',
        String(limit),
        '--json',
        'number,title,author,headRefName,baseRefName,headRefOid,isCrossRepository,url,state,isDraft,updatedAt',
      ];
      if (trimmedSearch.length > 0) {
        const normalizedQuery = /^#\d+$/.test(trimmedSearch)
          ? trimmedSearch.slice(1)
          : trimmedSearch;
        ghArgs.push(`--search=${normalizedQuery}`);
      }

      let stdout: string;
      try {
        const result = await execFile('gh', ghArgs);
        stdout = result.stdout;
      } catch (error) {
        throw formatGhError(safeRepo, error);
      }

      let rawJson: unknown;
      try {
        rawJson = JSON.parse(stdout);
      } catch {
        throw new Error(`Failed to parse JSON output from gh for ${safeRepo}.`);
      }

      const parsedRows = GhPrListSchema.safeParse(rawJson);
      if (!parsedRows.success) {
        throw new Error(`Unexpected pull request payload format from gh for ${safeRepo}.`);
      }

      const summaries: RemotePrSummary[] = parsedRows.data.map((row) => ({
        id: `github:${safeRepo}#${row.number}`,
        number: row.number,
        title: row.title,
        author: extractAuthorName(row.author),
        headRefName: row.headRefName,
        baseRefName: row.baseRefName,
        ...(row.headRefOid !== undefined ? { headRefOid: row.headRefOid } : {}),
        ...(row.isCrossRepository !== undefined
          ? { isCrossRepository: row.isCrossRepository }
          : {}),
        url: row.url,
        state: row.state,
        isDraft: row.isDraft,
        updatedAt: row.updatedAt,
        source: 'github',
      }));

      if (trimmedSearch.length === 0) {
        return summaries;
      }
      return summaries.filter((pr) => matchesSearch(pr, trimmedSearch));
    },
  };
}

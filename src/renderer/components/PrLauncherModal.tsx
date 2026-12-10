import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type {
  AgentCliKind,
  LaunchedPrSession,
  ProjectLauncherConfig,
  RemotePrSummary,
} from '../../launcher/index.js';
import type { GlassboxApi } from '../ipc-types.js';

export interface PrLauncherModalProps {
  open: boolean;
  api?: GlassboxApi;
  onClose: () => void;
  onLaunched: (session: LaunchedPrSession) => void;
}

type LauncherTab = 'prs' | 'projects';

interface ProjectFormState {
  id?: string;
  repo: string;
  localPath: string;
  devCommand: string;
  appUrl: string;
  agentCli: AgentCliKind;
  customAgentCmd: string;
}

const EMPTY_FORM: ProjectFormState = {
  repo: '',
  localPath: '',
  devCommand: '',
  appUrl: '',
  agentCli: 'claude',
  customAgentCmd: '',
};

const AGENT_CLI_OPTIONS: Array<{ value: AgentCliKind; label: string }> = [
  { value: 'claude', label: 'Claude Code (claude)' },
  { value: 'opencode', label: 'OpenCode (opencode)' },
  { value: 'agy', label: 'Antigravity (agy)' },
  { value: 'codex', label: 'Codex (codex)' },
  { value: 'custom', label: 'Custom CLI' },
];

function createProjectId(repo: string): string {
  const slug = repo.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${slug || 'project'}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${slug || 'project'}-${Date.now()}`;
}

export function PrLauncherModal({
  open,
  api,
  onClose,
  onLaunched,
}: PrLauncherModalProps) {
  const formIdPrefix = useId();
  const [tab, setTab] = useState<LauncherTab>('prs');
  const [projects, setProjects] = useState<ProjectLauncherConfig[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [search, setSearch] = useState('');
  const [prs, setPrs] = useState<RemotePrSummary[]>([]);
  const [loadingPrs, setLoadingPrs] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [launchingPrId, setLaunchingPrId] = useState<string | null>(null);

  const [form, setForm] = useState<ProjectFormState>(EMPTY_FORM);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [savingProject, setSavingProject] = useState(false);

  const prRequestSeq = useRef(0);

  const loadPullRequests = useCallback(
    async (projectId: string, query: string) => {
      if (!api || !projectId) {
        setPrs([]);
        return;
      }
      const reqId = ++prRequestSeq.current;
      setLoadingPrs(true);
      setPrError(null);
      try {
        const result = await api.listPullRequests(projectId, query.trim() || undefined);
        if (reqId !== prRequestSeq.current) return;
        setPrs(result);
      } catch (err) {
        if (reqId !== prRequestSeq.current) return;
        setPrs([]);
        setPrError(err instanceof Error ? err.message : 'Failed to load pull requests.');
      } finally {
        if (reqId === prRequestSeq.current) {
          setLoadingPrs(false);
        }
      }
    },
    [api],
  );

  useEffect(() => {
    if (!open || !api) return;
    let active = true;
    setPrError(null);
    setProjectError(null);

    void api
      .listProjects()
      .then((loaded) => {
        if (!active) return;
        setProjects(loaded);
        setSelectedProjectId((prev) => {
          if (prev && loaded.some((p) => p.id === prev)) return prev;
          return loaded[0]?.id ?? '';
        });
      })
      .catch((err) => {
        if (!active) return;
        setPrError(err instanceof Error ? err.message : 'Failed to load projects.');
      });

    return () => {
      active = false;
    };
  }, [open, api]);

  useEffect(() => {
    if (!open || tab !== 'prs' || !selectedProjectId) return;
    void loadPullRequests(selectedProjectId, search);
  }, [open, tab, selectedProjectId, search, loadPullRequests]);

  if (!open) return null;

  const handleLaunch = async (pr: RemotePrSummary) => {
    if (!api || !selectedProjectId) return;
    setLaunchingPrId(pr.id);
    setPrError(null);
    try {
      const launched = await api.launchPullRequest(selectedProjectId, pr);
      onLaunched(launched);
      onClose();
    } catch (err) {
      setPrError(err instanceof Error ? err.message : 'Failed to launch PR walkthrough.');
    } finally {
      setLaunchingPrId(null);
    }
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!api) return;
    const repo = form.repo.trim();
    const localPath = form.localPath.trim();
    if (!repo || !localPath) {
      setProjectError('Repository (owner/name) and local path are required.');
      return;
    }

    setSavingProject(true);
    setProjectError(null);
    try {
      const payload: ProjectLauncherConfig = {
        id: form.id ?? createProjectId(repo),
        repo,
        localPath,
        devCommand: form.devCommand.trim() || undefined,
        appUrl: form.appUrl.trim() || undefined,
        agentCli: form.agentCli,
        customAgentCmd:
          form.agentCli === 'custom' ? form.customAgentCmd.trim() || undefined : undefined,
      };
      const updated = await api.upsertProject(payload);
      setProjects(updated);
      setSelectedProjectId(payload.id);
      setForm(EMPTY_FORM);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : 'Failed to save project.');
    } finally {
      setSavingProject(false);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    if (!api) return;
    setProjectError(null);
    try {
      const updated = await api.removeProject(projectId);
      setProjects(updated);
      setSelectedProjectId((prev) =>
        prev === projectId ? (updated[0]?.id ?? '') : prev,
      );
      if (form.id === projectId) {
        setForm(EMPTY_FORM);
      }
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : 'Failed to delete project.');
    }
  };

  return (
    <div
      className="gb-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="gb-modal gb-pr-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Remote PR Launcher"
      >
        <div className="gb-modal-header">
          <div className="gb-pr-modal-title-row">
            <span>Remote PR Launcher</span>
            <div className="gb-pr-tabs" role="tablist" aria-label="PR launcher sections">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'prs'}
                className={`gb-btn gb-btn--sm ${tab === 'prs' ? 'gb-btn--primary' : ''}`}
                onClick={() => setTab('prs')}
              >
                Pull Requests
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'projects'}
                className={`gb-btn gb-btn--sm ${tab === 'projects' ? 'gb-btn--primary' : ''}`}
                onClick={() => setTab('projects')}
              >
                Projects
              </button>
            </div>
          </div>
          <button type="button" className="gb-btn gb-btn--sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="gb-modal-body gb-pr-modal-body">
          {tab === 'prs' ? (
            projects.length === 0 ? (
              <div className="gb-pr-empty">
                <p>No projects configured yet. Add a project to browse open GitHub pull requests.</p>
                <button
                  type="button"
                  className="gb-btn gb-btn--primary"
                  onClick={() => setTab('projects')}
                >
                  Add project
                </button>
              </div>
            ) : (
              <>
                <div className="gb-pr-toolbar">
                  <select
                    aria-label="Project"
                    className="gb-pr-select"
                    value={selectedProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                  >
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.repo} ({project.localPath})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    aria-label="Search pull requests"
                    className="gb-pr-input"
                    placeholder="Search by #number, title, author, or branch…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm"
                    disabled={loadingPrs || !selectedProjectId}
                    onClick={() => {
                      void loadPullRequests(selectedProjectId, search);
                    }}
                  >
                    Refresh
                  </button>
                </div>

                {prError ? (
                  <div className="gb-error-alert" role="alert">
                    <span className="gb-error-alert-text">{prError}</span>
                  </div>
                ) : null}

                {loadingPrs && prs.length === 0 ? (
                  <div className="gb-pr-empty">Loading open pull requests…</div>
                ) : prs.length === 0 && !prError ? (
                  <div className="gb-pr-empty">No open pull requests found.</div>
                ) : (
                  <ul className="gb-pr-list">
                    {prs.map((pr) => (
                      <li key={pr.id} className="gb-pr-item">
                        <div className="gb-pr-item-main">
                          <div className="gb-pr-item-title-row">
                            <span className="gb-pr-number">#{pr.number}</span>
                            <span className="gb-pr-title">{pr.title}</span>
                            {pr.isDraft ? (
                              <span className="gb-pr-badge gb-pr-badge--draft">Draft</span>
                            ) : null}
                          </div>
                          <div className="gb-pr-meta">
                            <span>@{pr.author}</span>
                            <span>·</span>
                            <code className="gb-pr-branch">{pr.headRefName}</code>
                            <span>→</span>
                            <code className="gb-pr-branch">{pr.baseRefName}</code>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="gb-btn gb-btn--sm gb-btn--primary"
                          disabled={launchingPrId !== null}
                          onClick={() => {
                            void handleLaunch(pr);
                          }}
                        >
                          {launchingPrId === pr.id ? 'Launching…' : 'Launch Walkthrough'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )
          ) : (
            <div className="gb-pr-projects-layout">
              <div className="gb-pr-projects-list-wrap">
                <div className="gb-section-label">Configured projects</div>
                {projects.length === 0 ? (
                  <p className="gb-pr-muted">No saved projects yet.</p>
                ) : (
                  <ul className="gb-pr-list">
                    {projects.map((project) => (
                      <li key={project.id} className="gb-pr-item">
                        <div className="gb-pr-item-main">
                          <div className="gb-pr-item-title-row">
                            <span className="gb-pr-title">{project.repo}</span>
                            <span className="gb-pr-badge">{project.agentCli}</span>
                          </div>
                          <div className="gb-pr-meta">
                            <span>{project.localPath}</span>
                            {project.devCommand ? <span>· {project.devCommand}</span> : null}
                            {project.appUrl ? <span>· {project.appUrl}</span> : null}
                          </div>
                        </div>
                        <div className="gb-pr-item-actions">
                          <button
                            type="button"
                            className="gb-btn gb-btn--sm"
                            onClick={() => {
                              setForm({
                                id: project.id,
                                repo: project.repo,
                                localPath: project.localPath,
                                devCommand: project.devCommand ?? '',
                                appUrl: project.appUrl ?? '',
                                agentCli: project.agentCli,
                                customAgentCmd: project.customAgentCmd ?? '',
                              });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="gb-btn gb-btn--sm gb-btn--danger"
                            onClick={() => {
                              void handleDeleteProject(project.id);
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <form className="gb-pr-form" onSubmit={handleSaveProject}>
                <div className="gb-section-label">
                  {form.id ? 'Edit project' : 'Add project'}
                </div>

                {projectError ? (
                  <div className="gb-error-alert" role="alert">
                    <span className="gb-error-alert-text">{projectError}</span>
                  </div>
                ) : null}

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-repo`}>
                  <span>Repository (owner/name)</span>
                  <input
                    id={`${formIdPrefix}-repo`}
                    type="text"
                    className="gb-pr-input"
                    placeholder="acme/webapp"
                    value={form.repo}
                    onChange={(e) => setForm((prev) => ({ ...prev, repo: e.target.value }))}
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-localPath`}>
                  <span>Local path</span>
                  <input
                    id={`${formIdPrefix}-localPath`}
                    type="text"
                    className="gb-pr-input"
                    placeholder="/path/to/repo"
                    value={form.localPath}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, localPath: e.target.value }))
                    }
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-devCommand`}>
                  <span>Dev command (optional)</span>
                  <input
                    id={`${formIdPrefix}-devCommand`}
                    type="text"
                    className="gb-pr-input"
                    placeholder="npm run dev"
                    value={form.devCommand}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, devCommand: e.target.value }))
                    }
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-appUrl`}>
                  <span>App URL (optional)</span>
                  <input
                    id={`${formIdPrefix}-appUrl`}
                    type="text"
                    className="gb-pr-input"
                    placeholder="http://localhost:3000"
                    value={form.appUrl}
                    onChange={(e) => setForm((prev) => ({ ...prev, appUrl: e.target.value }))}
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-agentCli`}>
                  <span>Agent CLI</span>
                  <select
                    id={`${formIdPrefix}-agentCli`}
                    className="gb-pr-select"
                    value={form.agentCli}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        agentCli: e.target.value as AgentCliKind,
                      }))
                    }
                  >
                    {AGENT_CLI_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                {form.agentCli === 'custom' ? (
                  <label className="gb-pr-field" htmlFor={`${formIdPrefix}-customAgentCmd`}>
                    <span>Custom agent command</span>
                    <input
                      id={`${formIdPrefix}-customAgentCmd`}
                      type="text"
                      className="gb-pr-input"
                      placeholder="my-agent --prompt {prompt}"
                      value={form.customAgentCmd}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, customAgentCmd: e.target.value }))
                      }
                    />
                  </label>
                ) : null}

                <div className="gb-pr-form-actions">
                  <button
                    type="submit"
                    className="gb-btn gb-btn--sm gb-btn--primary"
                    disabled={savingProject}
                  >
                    {savingProject ? 'Saving…' : 'Save project'}
                  </button>
                  {form.id ? (
                    <button
                      type="button"
                      className="gb-btn gb-btn--sm"
                      onClick={() => setForm(EMPTY_FORM)}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

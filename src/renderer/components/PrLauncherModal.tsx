import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  AgentCliKind,
  LaunchedPrSession,
  ProjectLauncherConfig,
  RemotePrSummary,
} from '../../launcher/index.js';
import { useI18n } from '../i18n/context.js';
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
  worktreeBaseDir?: string;
}

const EMPTY_FORM: ProjectFormState = {
  repo: '',
  localPath: '',
  devCommand: '',
  appUrl: '',
  agentCli: 'claude',
  customAgentCmd: '',
};

const AGENT_CLI_VALUES: readonly AgentCliKind[] = [
  'claude',
  'opencode',
  'agy',
  'codex',
  'custom',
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
  const { t } = useI18n();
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
  const searchRequestSeq = useRef(0);
  const searchDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repoConfigReqSeq = useRef(0);
  const agentCliTouchedRef = useRef(false);

  const clearSearchDebounce = useCallback(() => {
    if (searchDebounceTimer.current !== null) {
      clearTimeout(searchDebounceTimer.current);
      searchDebounceTimer.current = null;
    }
  }, []);

  const loadPullRequests = useCallback(
    async (projectId: string) => {
      clearSearchDebounce();
      searchRequestSeq.current += 1;
      if (!api?.listPullRequests || !projectId) {
        setPrs([]);
        return;
      }
      const reqId = ++prRequestSeq.current;
      setLoadingPrs(true);
      setPrError(null);
      try {
        const result = await api.listPullRequests(projectId);
        if (reqId !== prRequestSeq.current) return;
        setPrs(result);
      } catch (err) {
        if (reqId !== prRequestSeq.current) return;
        setPrs([]);
        setPrError(err instanceof Error ? err.message : t.prLauncher.loadPrsErrorFallback);
      } finally {
        if (reqId === prRequestSeq.current) {
          setLoadingPrs(false);
        }
      }
    },
    [api, clearSearchDebounce, t.prLauncher.loadPrsErrorFallback],
  );

  useEffect(() => {
    if (!open || !api?.listProjects) return;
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
        setPrError(err instanceof Error ? err.message : t.prLauncher.loadProjectsErrorFallback);
      });

    return () => {
      active = false;
    };
  }, [open, api, t.prLauncher.loadProjectsErrorFallback]);

  useEffect(() => {
    if (!open || !selectedProjectId) return;
    void loadPullRequests(selectedProjectId);
  }, [open, selectedProjectId, loadPullRequests]);

  useEffect(() => {
    clearSearchDebounce();
    if (!open || !selectedProjectId || !api?.listPullRequests) {
      return;
    }
    const trimmedSearch = search.trim();
    if (!trimmedSearch) {
      return;
    }

    const listPullRequests = api.listPullRequests;
    searchDebounceTimer.current = setTimeout(() => {
      searchDebounceTimer.current = null;
      const searchReqId = ++searchRequestSeq.current;
      const loadReqIdAtStart = prRequestSeq.current;

      void listPullRequests(selectedProjectId, trimmedSearch)
        .then((remoteResults) => {
          if (
            searchReqId !== searchRequestSeq.current ||
            loadReqIdAtStart !== prRequestSeq.current
          ) {
            return;
          }
          setPrs((prev) => {
            const byId = new Map<string, RemotePrSummary>();
            for (const item of prev) {
              byId.set(item.id, item);
            }
            for (const item of remoteResults) {
              byId.set(item.id, item);
            }
            return Array.from(byId.values());
          });
        })
        .catch(() => {
          // Keep locally loaded PRs visible if debounced remote search fails.
        });
    }, 300);

    return () => {
      clearSearchDebounce();
      searchRequestSeq.current += 1;
    };
  }, [open, selectedProjectId, search, api, clearSearchDebounce]);

  const filteredPrs = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return prs;
    const normalizedNum = query.startsWith('#') ? query.slice(1) : query;
    return prs.filter(
      (pr) =>
        pr.title.toLowerCase().includes(query) ||
        pr.author.toLowerCase().includes(query) ||
        pr.headRefName.toLowerCase().includes(query) ||
        pr.baseRefName.toLowerCase().includes(query) ||
        (normalizedNum.length > 0 && String(pr.number).includes(normalizedNum)),
    );
  }, [prs, search]);

  if (!open) return null;

  const resetForm = () => {
    repoConfigReqSeq.current += 1;
    agentCliTouchedRef.current = false;
    setForm(EMPTY_FORM);
  };

  const handleLocalPathBlur = () => {
    if (form.id || !api?.readRepoConfig) return;
    const targetPath = form.localPath.trim();
    if (!targetPath) return;

    const reqId = ++repoConfigReqSeq.current;
    void api
      .readRepoConfig(targetPath)
      .then((defaults) => {
        if (!defaults || reqId !== repoConfigReqSeq.current) return;
        setForm((prev) => {
          if (prev.id || prev.localPath.trim() !== targetPath) {
            return prev;
          }
          return {
            ...prev,
            repo: prev.repo.trim() ? prev.repo : (defaults.repo ?? prev.repo),
            devCommand: prev.devCommand.trim()
              ? prev.devCommand
              : (defaults.devCommand ?? prev.devCommand),
            appUrl: prev.appUrl.trim() ? prev.appUrl : (defaults.appUrl ?? prev.appUrl),
            agentCli:
              !agentCliTouchedRef.current && defaults.agentCli
                ? defaults.agentCli
                : prev.agentCli,
          };
        });
      })
      .catch(() => undefined);
  };

  const handleLaunch = async (pr: RemotePrSummary) => {
    if (!api?.launchPullRequest || !selectedProjectId) return;
    setLaunchingPrId(pr.id);
    setPrError(null);
    try {
      const launched = await api.launchPullRequest(selectedProjectId, pr);
      onLaunched(launched);
      onClose();
    } catch (err) {
      setPrError(err instanceof Error ? err.message : t.prLauncher.launchPrErrorFallback);
    } finally {
      setLaunchingPrId(null);
    }
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!api?.upsertProject) return;
    const repo = form.repo.trim();
    const localPath = form.localPath.trim();
    if (!repo || !localPath) {
      setProjectError(t.prLauncher.repoAndPathRequiredError);
      return;
    }

    const trimmedCustomCmd = form.customAgentCmd.trim();
    if (form.agentCli === 'custom' && !trimmedCustomCmd) {
      setProjectError(t.prLauncher.customAgentCmdRequiredError);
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
        customAgentCmd: form.agentCli === 'custom' ? trimmedCustomCmd : undefined,
        worktreeBaseDir: form.worktreeBaseDir?.trim() || undefined,
      };
      const updated = await api.upsertProject(payload);
      setProjects(updated);
      setSelectedProjectId(payload.id);
      resetForm();
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : t.prLauncher.saveProjectErrorFallback);
    } finally {
      setSavingProject(false);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    if (!api?.removeProject) return;
    setProjectError(null);
    try {
      const updated = await api.removeProject(projectId);
      setProjects(updated);
      setSelectedProjectId((prev) =>
        prev === projectId ? (updated[0]?.id ?? '') : prev,
      );
      if (form.id === projectId) {
        resetForm();
      }
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : t.prLauncher.deleteProjectErrorFallback);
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
        aria-label={t.prLauncher.dialogAriaLabel}
      >
        <div className="gb-modal-header">
          <div className="gb-pr-modal-title-row">
            <span>{t.prLauncher.title}</span>
            <div className="gb-pr-tabs" role="tablist" aria-label={t.prLauncher.tabsAriaLabel}>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'prs'}
                className={`gb-btn gb-btn--sm ${tab === 'prs' ? 'gb-btn--primary' : ''}`}
                onClick={() => setTab('prs')}
              >
                {t.prLauncher.pullRequestsTab}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'projects'}
                className={`gb-btn gb-btn--sm ${tab === 'projects' ? 'gb-btn--primary' : ''}`}
                onClick={() => setTab('projects')}
              >
                {t.prLauncher.projectsTab}
              </button>
            </div>
          </div>
          <button type="button" className="gb-btn gb-btn--sm" onClick={onClose}>
            {t.prLauncher.closeButton}
          </button>
        </div>

        <div className="gb-modal-body gb-pr-modal-body">
          {tab === 'prs' ? (
            projects.length === 0 ? (
              <div className="gb-pr-empty">
                <p>{t.prLauncher.noProjectsPrompt}</p>
                <button
                  type="button"
                  className="gb-btn gb-btn--primary"
                  onClick={() => setTab('projects')}
                >
                  {t.prLauncher.addProjectButton}
                </button>
              </div>
            ) : (
              <>
                <div className="gb-pr-toolbar">
                  <select
                    aria-label={t.prLauncher.projectSelectAriaLabel}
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
                    aria-label={t.prLauncher.searchPrsAriaLabel}
                    className="gb-pr-input"
                    placeholder={t.prLauncher.searchPrsPlaceholder}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm"
                    disabled={loadingPrs || !selectedProjectId}
                    onClick={() => {
                      void loadPullRequests(selectedProjectId);
                    }}
                  >
                    {t.prLauncher.refreshButton}
                  </button>
                </div>

                {prError ? (
                  <div className="gb-error-alert" role="alert">
                    <span className="gb-error-alert-text">{prError}</span>
                  </div>
                ) : null}

                {loadingPrs && prs.length === 0 ? (
                  <div className="gb-pr-empty">{t.prLauncher.loadingPrs}</div>
                ) : filteredPrs.length === 0 && !prError ? (
                  <div className="gb-pr-empty">
                    {prs.length === 0
                      ? t.prLauncher.noOpenPrsFound
                      : t.prLauncher.noMatchingPrsFound}
                  </div>
                ) : (
                  <ul className="gb-pr-list">
                    {filteredPrs.map((pr) => (
                      <li key={pr.id} className="gb-pr-item">
                        <div className="gb-pr-item-main">
                          <div className="gb-pr-item-title-row">
                            <span className="gb-pr-number">#{pr.number}</span>
                            <span className="gb-pr-title">{pr.title}</span>
                            {pr.isDraft ? (
                              <span className="gb-pr-badge gb-pr-badge--draft">
                                {t.prLauncher.draftBadge}
                              </span>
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
                          {launchingPrId === pr.id
                            ? t.prLauncher.launchingButton
                            : t.prLauncher.launchWalkthroughButton}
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
                <div className="gb-section-label">{t.prLauncher.configuredProjectsHeading}</div>
                {projects.length === 0 ? (
                  <p className="gb-pr-muted">{t.prLauncher.noSavedProjects}</p>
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
                              repoConfigReqSeq.current += 1;
                              agentCliTouchedRef.current = true;
                              setProjectError(null);
                              setForm({
                                id: project.id,
                                repo: project.repo,
                                localPath: project.localPath,
                                devCommand: project.devCommand ?? '',
                                appUrl: project.appUrl ?? '',
                                agentCli: project.agentCli,
                                customAgentCmd: project.customAgentCmd ?? '',
                                worktreeBaseDir: project.worktreeBaseDir,
                              });
                            }}
                          >
                            {t.prLauncher.editButton}
                          </button>
                          <button
                            type="button"
                            className="gb-btn gb-btn--sm gb-btn--danger"
                            onClick={() => {
                              void handleDeleteProject(project.id);
                            }}
                          >
                            {t.prLauncher.deleteButton}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <form className="gb-pr-form" onSubmit={handleSaveProject}>
                <div className="gb-section-label">
                  {form.id ? t.prLauncher.editProjectHeading : t.prLauncher.addProjectHeading}
                </div>

                {projectError ? (
                  <div className="gb-error-alert" role="alert">
                    <span className="gb-error-alert-text">{projectError}</span>
                  </div>
                ) : null}

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-repo`}>
                  <span>{t.prLauncher.repoLabel}</span>
                  <input
                    id={`${formIdPrefix}-repo`}
                    type="text"
                    className="gb-pr-input"
                    placeholder={t.prLauncher.repoPlaceholder}
                    value={form.repo}
                    onChange={(e) => setForm((prev) => ({ ...prev, repo: e.target.value }))}
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-localPath`}>
                  <span>{t.prLauncher.localPathLabel}</span>
                  <input
                    id={`${formIdPrefix}-localPath`}
                    type="text"
                    className="gb-pr-input"
                    placeholder={t.prLauncher.localPathPlaceholder}
                    value={form.localPath}
                    onBlur={handleLocalPathBlur}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, localPath: e.target.value }))
                    }
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-devCommand`}>
                  <span>{t.prLauncher.devCommandLabel}</span>
                  <input
                    id={`${formIdPrefix}-devCommand`}
                    type="text"
                    className="gb-pr-input"
                    placeholder={t.prLauncher.devCommandPlaceholder}
                    value={form.devCommand}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, devCommand: e.target.value }))
                    }
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-appUrl`}>
                  <span>{t.prLauncher.appUrlLabel}</span>
                  <input
                    id={`${formIdPrefix}-appUrl`}
                    type="text"
                    className="gb-pr-input"
                    placeholder={t.prLauncher.appUrlPlaceholder}
                    value={form.appUrl}
                    onChange={(e) => setForm((prev) => ({ ...prev, appUrl: e.target.value }))}
                  />
                </label>

                <label className="gb-pr-field" htmlFor={`${formIdPrefix}-agentCli`}>
                  <span>{t.prLauncher.agentCliLabel}</span>
                  <select
                    id={`${formIdPrefix}-agentCli`}
                    className="gb-pr-select"
                    value={form.agentCli}
                    onChange={(e) => {
                      agentCliTouchedRef.current = true;
                      setForm((prev) => ({
                        ...prev,
                        agentCli: e.target.value as AgentCliKind,
                      }));
                    }}
                  >
                    {AGENT_CLI_VALUES.map((value) => (
                      <option key={value} value={value}>
                        {t.prLauncher.agentCliOptions[value]}
                      </option>
                    ))}
                  </select>
                </label>

                {form.agentCli === 'custom' ? (
                  <label className="gb-pr-field" htmlFor={`${formIdPrefix}-customAgentCmd`}>
                    <span>{t.prLauncher.customAgentCmdLabel}</span>
                    <input
                      id={`${formIdPrefix}-customAgentCmd`}
                      type="text"
                      className="gb-pr-input"
                      placeholder={t.prLauncher.customAgentCmdPlaceholder}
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
                    {savingProject ? t.prLauncher.savingButton : t.prLauncher.saveProjectButton}
                  </button>
                  {form.id ? (
                    <button
                      type="button"
                      className="gb-btn gb-btn--sm"
                      onClick={resetForm}
                    >
                      {t.prLauncher.cancelButton}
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

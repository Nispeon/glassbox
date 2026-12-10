import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentConnectionState, ChatMessage, WalkthroughSessionState } from '../core/types.js';
import type { LaunchedPrSession } from '../launcher/index.js';
import { ChatPanel } from './components/ChatPanel.js';
import { PrLauncherModal } from './components/PrLauncherModal.js';
import { StepInspector } from './components/StepInspector.js';
import { TransportBar } from './components/TransportBar.js';
import type { GlassboxApi } from './ipc-types.js';

export interface AppProps {
  api?: GlassboxApi;
}

const AGENT_STATUS_LABELS: Record<AgentConnectionState, string> = {
  connected: 'Connected',
  waiting: 'Listening',
  paused: 'Paused',
  ended: 'Ended',
};

function appendChatMessage(
  session: WalkthroughSessionState | null,
  message: ChatMessage,
): WalkthroughSessionState | null {
  if (!session) return session;
  if (session.chat.some((existing) => existing.id === message.id)) {
    return session;
  }
  return {
    ...session,
    chat: [...session.chat, message],
  };
}

export function App({ api }: AppProps) {
  const resolvedApi = api ?? (typeof window !== 'undefined' ? window.glassbox : undefined);
  const [session, setSession] = useState<WalkthroughSessionState | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [leftRatio, setLeftRatio] = useState(65);
  const [chatHeight, setChatHeight] = useState(250);
  const [diagramModalOpen, setDiagramModalOpen] = useState(false);
  const [prLauncherOpen, setPrLauncherOpen] = useState(false);
  const [activeLaunch, setActiveLaunch] = useState<LaunchedPrSession | null>(null);
  const [cleaningWorktree, setCleaningWorktree] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!resolvedApi) return;

    let mounted = true;
    void resolvedApi.getActiveSession().then((initial) => {
      if (!mounted) return;
      setSession(initial);
      if (initial) {
        setUrlInput(initial.liveUrl);
      }
    });

    void resolvedApi.getActivePrLaunch().then((launch) => {
      if (!mounted) return;
      setActiveLaunch(launch);
    });

    const unsubscribe = resolvedApi.onSessionUpdate((nextState) => {
      if (!mounted) return;
      setSession(nextState);
      setUrlInput(nextState.liveUrl);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [resolvedApi]);

  const isLiveBrowserVisible =
    session !== null &&
    session.viewingSnapshotIndex === null &&
    !diagramModalOpen &&
    !prLauncherOpen;

  const syncBrowserBounds = useCallback(() => {
    if (!resolvedApi) return;
    const el = viewportRef.current;
    const rect = el?.getBoundingClientRect();
    void resolvedApi.setBrowserBounds({
      x: Math.round(rect?.left ?? 0),
      y: Math.round(rect?.top ?? 0),
      width: Math.round(rect?.width ?? 0),
      height: Math.round(rect?.height ?? 0),
      visible: isLiveBrowserVisible,
    });
  }, [resolvedApi, isLiveBrowserVisible]);

  useEffect(() => {
    syncBrowserBounds();

    const el = viewportRef.current;
    let observer: ResizeObserver | undefined;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        syncBrowserBounds();
      });
      observer.observe(el);
    }

    window.addEventListener('resize', syncBrowserBounds);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncBrowserBounds);
    };
  }, [syncBrowserBounds]);

  const agentBadgeLabel = session ? AGENT_STATUS_LABELS[session.agentState] : 'Disconnected';

  const snapshotStep =
    session && session.viewingSnapshotIndex !== null
      ? session.steps[session.viewingSnapshotIndex] ?? null
      : null;

  return (
    <div className="gb-shell">
      <header className="gb-topbar">
        <div className="gb-brand">
          <span className="gb-brand-dot" aria-hidden="true" />
          <span>Glassbox</span>
          {session?.plan.title ? (
            <span className="gb-plan-title" title={session.plan.title}>
              {session.plan.title}
            </span>
          ) : null}
        </div>

        <form
          className="gb-url-form"
          onSubmit={(e) => {
            e.preventDefault();
            const raw = urlInput.trim();
            if (!resolvedApi || !raw) return;
            const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw) ? raw : `http://${raw}`;
            setUrlInput(normalized);
            void resolvedApi.navigateBrowser(normalized);
          }}
        >
          <input
            type="text"
            aria-label="Browser URL"
            className="gb-url-input"
            placeholder="http://localhost:3000"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
          />
          <button type="submit" className="gb-btn gb-btn--sm">
            Go
          </button>
        </form>

        <div className="gb-topbar-actions">
          <span
            className={`gb-status-badge ${
              session ? `gb-status-badge--${session.agentState}` : ''
            }`}
          >
            {agentBadgeLabel}
          </span>
          <button
            type="button"
            className="gb-btn gb-btn--sm gb-btn--primary"
            onClick={() => setPrLauncherOpen(true)}
          >
            Open PR
          </button>
          <button
            type="button"
            className="gb-btn gb-btn--sm"
            onClick={() => {
              void resolvedApi?.resetBrowserSession();
            }}
          >
            Reset session
          </button>
          <button
            type="button"
            className="gb-btn gb-btn--sm gb-btn--danger"
            disabled={!session || session.agentState === 'ended'}
            onClick={() => {
              if (!resolvedApi || !session) return;
              void resolvedApi.endSession(session.sessionId).then((next) => {
                setSession(next);
                void resolvedApi.getActivePrLaunch().then((launch) => setActiveLaunch(launch));
              });
            }}
          >
            End walkthrough
          </button>
        </div>
      </header>

      {activeLaunch && activeLaunch.status !== 'cleaned' ? (
        <div className="gb-worktree-strip" data-testid="worktree-status-strip" role="status">
          <div className="gb-worktree-strip-info">
            <span className="gb-pr-number">PR #{activeLaunch.pr.number}</span>
            <span className="gb-worktree-repo">{activeLaunch.repo}</span>
            <code className="gb-worktree-path" title={activeLaunch.worktreePath}>
              {activeLaunch.worktreePath}
            </code>
            <span
              className={`gb-pr-badge ${
                activeLaunch.devServerRunning ? 'gb-pr-badge--running' : ''
              }`}
            >
              {activeLaunch.devServerRunning ? 'Dev server running' : 'Dev server stopped'}
            </span>
          </div>
          <button
            type="button"
            className="gb-btn gb-btn--sm gb-btn--danger"
            disabled={cleaningWorktree}
            onClick={() => {
              if (!resolvedApi) return;
              setCleaningWorktree(true);
              void resolvedApi
                .cleanupPrWorktree(activeLaunch.launchId)
                .then(() => setActiveLaunch(null))
                .finally(() => setCleaningWorktree(false));
            }}
          >
            {cleaningWorktree ? 'Cleaning…' : 'Clean up worktree'}
          </button>
        </div>
      ) : null}

      <div className="gb-main">
        <section className="gb-left-pane" style={{ width: `${leftRatio}%` }}>
          {session ? (
            <TransportBar
              session={session}
              onSelectSnapshot={(stepIndex) => {
                if (!resolvedApi) return;
                void resolvedApi
                  .selectSnapshot(session.sessionId, stepIndex)
                  .then((next) => setSession(next));
              }}
              onReturnToLive={() => {
                if (!resolvedApi) return;
                void resolvedApi
                  .returnToLive(session.sessionId)
                  .then((next) => setSession(next));
              }}
              onRunNextStep={() => {
                if (!resolvedApi) return;
                void resolvedApi
                  .runNextStep(session.sessionId)
                  .then((next) => setSession(next));
              }}
              onReplayFromStart={() => {
                if (!resolvedApi) return;
                void resolvedApi
                  .replayFromStart(session.sessionId)
                  .then((next) => setSession(next));
              }}
            />
          ) : null}

          <div className="gb-viewport" data-testid="browser-viewport" ref={viewportRef}>
            {session === null ? (
              <div className="gb-empty-state">
                <h2>No active walkthrough</h2>
                <p>
                  Connect your coding agent via MCP so it can start an interactive Glassbox
                  walkthrough of your branch or pull request.
                </p>
                <div className="gb-empty-actions">
                  <button
                    type="button"
                    className="gb-btn gb-btn--primary"
                    onClick={() => setPrLauncherOpen(true)}
                  >
                    Open PR
                  </button>
                </div>
                <code className="gb-empty-code">
                  glassbox-mcp → walkthrough_create(title, baseUrl, steps, diagram)
                </code>
              </div>
            ) : session.viewingSnapshotIndex !== null ? (
              <>
                <div className="gb-snapshot-banner" role="status">
                  <span>Viewing Step {session.viewingSnapshotIndex + 1} snapshot</span>
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm"
                    onClick={() => {
                      if (!resolvedApi) return;
                      void resolvedApi
                        .returnToLive(session.sessionId)
                        .then((next) => setSession(next));
                    }}
                  >
                    Return to Live
                  </button>
                </div>
                <div className="gb-snapshot-body">
                  {snapshotStep?.snapshot?.screenshotDataUrl ? (
                    <img
                      className="gb-snapshot-img"
                      src={snapshotStep.snapshot.screenshotDataUrl}
                      alt={`Step ${session.viewingSnapshotIndex + 1} snapshot`}
                    />
                  ) : (
                    <div className="gb-snapshot-fallback">
                      <strong>{snapshotStep?.spec.title ?? 'Step snapshot'}</strong>
                      <p>{snapshotStep?.snapshot?.url ?? session.liveUrl}</p>
                      {snapshotStep?.snapshot?.domSummary ? (
                        <pre className="gb-pre">{snapshotStep.snapshot.domSummary}</pre>
                      ) : (
                        <p>No screenshot captured for this step.</p>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="gb-live-placeholder">Live browser active</div>
            )}
          </div>
        </section>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize panes"
          className="gb-divider"
          onMouseDown={(e) => {
            e.preventDefault();
            const startX = e.clientX;
            const startRatio = leftRatio;
            const containerWidth = window.innerWidth || 1200;
            const onMove = (moveEvent: MouseEvent) => {
              const deltaPct = ((moveEvent.clientX - startX) / containerWidth) * 100;
              setLeftRatio(Math.max(30, Math.min(80, Math.round(startRatio + deltaPct))));
            };
            const onUp = () => {
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          }}
        />

        <aside className="gb-right-pane">
          {session ? (
            <>
              <StepInspector
                session={session}
                diagramModalOpen={diagramModalOpen}
                onDiagramModalOpenChange={setDiagramModalOpen}
                onSendErrorToAgent={(stepIndex) => {
                  if (!resolvedApi) return;
                  void resolvedApi
                    .sendStepErrorToAgent(session.sessionId, stepIndex)
                    .then((msg) => setSession((prev) => appendChatMessage(prev, msg)));
                }}
              />
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize chat panel"
                className="gb-divider-horizontal"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const startY = e.clientY;
                  const startHeight = chatHeight;
                  const maxHeight = Math.max(280, Math.round((window.innerHeight || 900) * 0.72));
                  const onMove = (moveEvent: MouseEvent) => {
                    const deltaY = startY - moveEvent.clientY;
                    setChatHeight(Math.max(140, Math.min(maxHeight, Math.round(startHeight + deltaY))));
                  };
                  const onUp = () => {
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                  };
                  window.addEventListener('mousemove', onMove);
                  window.addEventListener('mouseup', onUp);
                }}
              />
              <ChatPanel
                messages={session.chat}
                disabled={session.agentState === 'ended'}
                height={chatHeight}
                onSendMessage={(text) => {
                  if (!resolvedApi) return;
                  void resolvedApi
                    .postUserMessage(session.sessionId, text)
                    .then((msg) => setSession((prev) => appendChatMessage(prev, msg)));
                }}
              />
            </>
          ) : (
            <div className="gb-inspector">
              <p className="gb-step-headline">Waiting for an agent walkthrough session…</p>
            </div>
          )}
        </aside>
      </div>

      <PrLauncherModal
        open={prLauncherOpen}
        api={resolvedApi}
        onClose={() => setPrLauncherOpen(false)}
        onLaunched={(launched) => {
          setActiveLaunch(launched);
          if (launched.appUrl) {
            setUrlInput(launched.appUrl);
          }
        }}
      />
    </div>
  );
}

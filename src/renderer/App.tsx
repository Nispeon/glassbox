import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AgentConnectionState, ChatMessage, WalkthroughSessionState } from '../core/types.js';
import { ChatPanel } from './components/ChatPanel.js';
import { CodeWalkthroughView } from './components/CodeWalkthroughView.js';
import { getGuidedTourSteps } from './components/demo-tour-steps.js';
import { GlassboxLogo } from './components/GlassboxLogo.js';
import { GuidedTourOverlay } from './components/GuidedTourOverlay.js';
import { StepInspector } from './components/StepInspector.js';
import { TransportBar } from './components/TransportBar.js';
import type { GlassboxApi } from './ipc-types.js';

export interface AppProps {
  api?: GlassboxApi;
  liveViewport?: ReactNode;
  tourOpen?: boolean;
  onTourOpenChange?: (open: boolean) => void;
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

export function App({ api, liveViewport, tourOpen, onTourOpenChange }: AppProps) {
  const resolvedApi = api ?? (typeof window !== 'undefined' ? window.glassbox : undefined);
  const [session, setSession] = useState<WalkthroughSessionState | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [leftRatio, setLeftRatio] = useState(65);
  const [chatHeight, setChatHeight] = useState(250);
  const [diagramModalOpen, setDiagramModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'live' | 'code'>('live');
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [internalTourOpen, setInternalTourOpen] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lastSessionIdRef = useRef<string | null>(null);
  const prevTourOpenRef = useRef(false);

  const isTourOpen = tourOpen ?? internalTourOpen;
  const setTourOpen = useCallback(
    (next: boolean) => {
      if (next) {
        setTourStepIndex(0);
      }
      if (tourOpen === undefined) {
        setInternalTourOpen(next);
      }
      onTourOpenChange?.(next);
    },
    [tourOpen, onTourOpenChange],
  );

  useEffect(() => {
    if (isTourOpen && !prevTourOpenRef.current) {
      setTourStepIndex(0);
    }
    prevTourOpenRef.current = isTourOpen;
  }, [isTourOpen]);

  const tourSteps = useMemo(
    () => getGuidedTourSteps(Boolean(session?.codeWalkthrough)),
    [session?.codeWalkthrough],
  );
  const activeTourStepIndex =
    tourSteps.length > 0 ? Math.min(Math.max(0, tourStepIndex), tourSteps.length - 1) : 0;
  const activeTourStep = isTourOpen ? tourSteps[activeTourStepIndex] : undefined;

  useEffect(() => {
    if (!isTourOpen || !activeTourStep) return;
    setViewMode(activeTourStep.mode);
  }, [isTourOpen, activeTourStep]);

  const applyIncomingSession = useCallback((nextState: WalkthroughSessionState | null) => {
    setSession(nextState);
    if (!nextState) {
      lastSessionIdRef.current = null;
      setViewMode('live');
      setCodeDrawerOpen(false);
      return;
    }

    setUrlInput(nextState.liveUrl);
    const isNewSession = lastSessionIdRef.current !== nextState.sessionId;
    lastSessionIdRef.current = nextState.sessionId;

    if (nextState.steps.length === 0 && nextState.codeWalkthrough) {
      setViewMode('code');
      if (isNewSession) {
        setCodeDrawerOpen(false);
      }
    } else if (isNewSession) {
      setViewMode('live');
      setCodeDrawerOpen(false);
    }
  }, []);

  useEffect(() => {
    if (!resolvedApi) return;

    let mounted = true;
    void resolvedApi.getActiveSession().then((initial) => {
      if (!mounted) return;
      applyIncomingSession(initial);
    });

    const unsubscribe = resolvedApi.onSessionUpdate((nextState) => {
      if (!mounted) return;
      applyIncomingSession(nextState);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [resolvedApi, applyIncomingSession]);

  const isLiveBrowserVisible =
    session !== null &&
    viewMode === 'live' &&
    session.viewingSnapshotIndex === null &&
    !diagramModalOpen &&
    !isTourOpen;

  const tourPreviewStep = useMemo(() => {
    if (!session) return null;
    const current =
      session.currentStepIndex >= 0 ? session.steps[session.currentStepIndex] : undefined;
    if (current?.snapshot?.screenshotDataUrl) return current;
    for (let i = session.steps.length - 1; i >= 0; i -= 1) {
      const candidate = session.steps[i];
      if (candidate?.snapshot?.screenshotDataUrl) return candidate;
    }
    return current ?? session.steps[0] ?? null;
  }, [session]);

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
          <GlassboxLogo size={20} />
          <span>Glassbox</span>
          {session?.plan.title ? (
            <span className="gb-plan-title" title={session.plan.title}>
              {session.plan.title}
            </span>
          ) : null}
        </div>

        {session ? (
          <div className="gb-segmented" role="tablist" aria-label="Walkthrough view" data-tour="view-switcher">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'live'}
              className={`gb-seg-btn ${viewMode === 'live' ? 'gb-seg-btn--active' : ''}`}
              disabled={session.steps.length === 0}
              onClick={() => setViewMode('live')}
            >
              Live Walkthrough
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'code'}
              className={`gb-seg-btn ${viewMode === 'code' ? 'gb-seg-btn--active' : ''}`}
              disabled={!session.codeWalkthrough}
              onClick={() => setViewMode('code')}
            >
              Code Walkthrough
            </button>
          </div>
        ) : null}

        {viewMode === 'live' || !session ? (
          <form
            className="gb-url-form"
            onSubmit={(e) => {
              e.preventDefault();
              const raw = urlInput.trim();
              if (!resolvedApi || !raw) return;
              const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)
                ? raw
                : `http://${raw}`;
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
        ) : (
          <div className="gb-topbar-spacer" />
        )}

        <div className="gb-topbar-actions">
          {session?.plan.prRef === 'demo/express-checkout' && tourOpen === undefined ? (
            <button
              type="button"
              className={`gb-btn gb-btn--sm ${isTourOpen ? 'gb-btn--primary' : ''}`}
              onClick={() => setTourOpen(true)}
            >
              Guided Tour
            </button>
          ) : null}
          {viewMode === 'code' && session?.codeWalkthrough ? (
            <button
              type="button"
              className={`gb-btn gb-btn--sm ${codeDrawerOpen ? 'gb-btn--primary' : ''}`}
              aria-expanded={codeDrawerOpen}
              onClick={() => setCodeDrawerOpen((prev) => !prev)}
            >
              Diagram &amp; Chat
            </button>
          ) : null}
          <span
            className={`gb-status-badge ${
              session ? `gb-status-badge--${session.agentState}` : ''
            }`}
          >
            {agentBadgeLabel}
          </span>
          {viewMode === 'live' ? (
            <button
              type="button"
              className="gb-btn gb-btn--sm"
              onClick={() => {
                void resolvedApi?.resetBrowserSession();
              }}
            >
              Reset session
            </button>
          ) : null}
          <button
            type="button"
            className="gb-btn gb-btn--sm gb-btn--danger"
            disabled={!session || session.agentState === 'ended'}
            onClick={() => {
              if (!resolvedApi || !session) return;
              void resolvedApi.endSession(session.sessionId).then((next) => setSession(next));
            }}
          >
            End walkthrough
          </button>
        </div>
      </header>

      {viewMode === 'code' && session ? (
        <CodeWalkthroughView
          session={session}
          rightDrawerOpen={codeDrawerOpen}
          onRightDrawerOpenChange={setCodeDrawerOpen}
          diagramModalOpen={diagramModalOpen}
          onDiagramModalOpenChange={setDiagramModalOpen}
          tourOpen={isTourOpen}
          onSelectStop={(index) => {
            if (!resolvedApi) return;
            void resolvedApi
              .selectCodeStop(session.sessionId, index)
              .then((next) => setSession(next));
          }}
          onToggleReviewed={(stopId) => {
            if (!resolvedApi) return;
            void resolvedApi
              .toggleCodeStopReviewed(session.sessionId, stopId)
              .then((next) => setSession(next));
          }}
          onExport={(format) => {
            if (!resolvedApi) return;
            void resolvedApi.exportCodeWalkthrough(session.sessionId, format);
          }}
          onSendMessage={(text) => {
            if (!resolvedApi) return;
            void resolvedApi
              .postUserMessage(session.sessionId, text)
              .then((msg) => setSession((prev) => appendChatMessage(prev, msg)));
          }}
          onJumpToLiveStep={(stepId) => {
            const targetIndex = session.steps.findIndex((s) => s.spec.id === stepId);
            setViewMode('live');
            if (!resolvedApi || targetIndex === -1) return;
            const targetStep = session.steps[targetIndex];
            if (targetStep?.snapshot) {
              void resolvedApi
                .selectSnapshot(session.sessionId, targetIndex)
                .then((next) => setSession(next));
            } else if (session.currentStepIndex !== targetIndex) {
              void resolvedApi
                .runStep(session.sessionId, targetIndex)
                .then((next) => setSession(next));
            }
          }}
        />
      ) : null}

      {!(viewMode === 'code' && session) || liveViewport !== undefined ? (
      <div
        className="gb-main"
        style={viewMode === 'code' && session ? { display: 'none' } : undefined}
      >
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

          <div
            className="gb-viewport"
            data-testid="browser-viewport"
            data-tour="live-viewport"
            ref={viewportRef}
          >
            {liveViewport !== undefined ? (
              <div
                className="gb-live-viewport-host"
                style={{
                  display: session !== null && session.viewingSnapshotIndex === null ? 'flex' : 'none',
                }}
              >
                {liveViewport}
              </div>
            ) : null}
            {session === null ? (
              <div className="gb-empty-state">
                <div className="gb-empty-brand">
                  <GlassboxLogo size={40} />
                  <div>
                    <div className="gb-empty-tagline">See through every PR.</div>
                    <h2>No active walkthrough</h2>
                  </div>
                </div>
                <p>
                  Connect your coding agent via MCP so it can start an interactive Glassbox
                  walkthrough of your branch or pull request.
                </p>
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
            ) : liveViewport === undefined ? (
              isTourOpen ? (
                <div className="gb-snapshot-body gb-tour-preview-body">
                  {tourPreviewStep?.snapshot?.screenshotDataUrl ? (
                    <img
                      className="gb-snapshot-img"
                      src={tourPreviewStep.snapshot.screenshotDataUrl}
                      alt={`${tourPreviewStep.spec.title} preview`}
                    />
                  ) : (
                    <div className="gb-snapshot-fallback">
                      <strong>{tourPreviewStep?.spec.title ?? session.plan.title}</strong>
                      <p>{tourPreviewStep?.snapshot?.url ?? session.liveUrl}</p>
                      <p>Live browser paused while the guided tour is open.</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="gb-live-placeholder">Live browser active</div>
              )
            ) : null}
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
                forceNetworkOpen={Boolean(activeTourStep?.openNetworkDrawer)}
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
                dataTour="agent-chat"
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
      ) : null}

      <GuidedTourOverlay
        open={isTourOpen && session !== null}
        steps={tourSteps}
        stepIndex={activeTourStepIndex}
        onStepIndexChange={setTourStepIndex}
        onClose={() => setTourOpen(false)}
      />
    </div>
  );
}

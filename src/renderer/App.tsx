import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  mapKeyInputToNavAction,
  mapMouseButtonToNavAction,
  type BrowserNavAction,
} from '../core/navigation-gestures.js';
import type { ChatMessage, WalkthroughSessionState } from '../core/types.js';
import type { LaunchedPrSession } from '../launcher/index.js';
import { ChatPanel } from './components/ChatPanel.js';
import { CodeWalkthroughView } from './components/CodeWalkthroughView.js';
import { getGuidedTourSteps } from './components/demo-tour-steps.js';
import { GlassboxLogo } from './components/GlassboxLogo.js';
import { GuidedTourOverlay } from './components/GuidedTourOverlay.js';
import { LinkPreviewModal } from './components/LinkPreviewModal.js';
import { PrLauncherModal } from './components/PrLauncherModal.js';
import { StepInspector } from './components/StepInspector.js';
import { TransportBar } from './components/TransportBar.js';
import { I18nProvider, isSupportedLocale, useI18n } from './i18n/context.js';
import { SUPPORTED_LOCALES } from './i18n/types.js';
import type { BrowserNavigationState, GlassboxApi } from './ipc-types.js';

export interface AppProps {
  api?: GlassboxApi;
  liveViewport?: ReactNode;
  tourOpen?: boolean;
  onTourOpenChange?: (open: boolean) => void;
  tourAutoAdvanceDelayMs?: number;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable || Boolean(target.closest('[contenteditable="true"]'));
}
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

function AppInner({
  api,
  liveViewport,
  tourOpen,
  onTourOpenChange,
  tourAutoAdvanceDelayMs = 900,
}: AppProps) {
  const { locale, setLocale, t } = useI18n();
  const resolvedApi = api ?? (typeof window !== 'undefined' ? window.glassbox : undefined);
  const [session, setSession] = useState<WalkthroughSessionState | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [navState, setNavState] = useState<BrowserNavigationState>({
    url: '',
    canGoBack: false,
    canGoForward: false,
    isLoading: false,
  });
  const [leftRatio, setLeftRatio] = useState(65);
  const [chatHeight, setChatHeight] = useState(250);
  const [diagramModalOpen, setDiagramModalOpen] = useState(false);
  const [prLauncherOpen, setPrLauncherOpen] = useState(false);
  const [activeLaunch, setActiveLaunch] = useState<LaunchedPrSession | null>(null);
  const [cleaningWorktree, setCleaningWorktree] = useState(false);
  const [worktreeError, setWorktreeError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'live' | 'code'>('live');
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [internalTourOpen, setInternalTourOpen] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState(0);
  const [tourRunStepExecuted, setTourRunStepExecuted] = useState(false);
  const [tourChatActionTriggered, setTourChatActionTriggered] = useState(false);
  const [linkPreview, setLinkPreview] = useState<{ url: string; label?: string } | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const isEditingUrlRef = useRef(false);
  const lastSessionIdRef = useRef<string | null>(null);
  const prevTourOpenRef = useRef(false);
  const isTourOpenRef = useRef(false);
  const setTourOpenRef = useRef<(next: boolean) => void>(() => undefined);
  const tourRunStepBaselineRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
      setCodeDrawerOpen(false);
    }
    prevTourOpenRef.current = isTourOpen;
  }, [isTourOpen]);

  isTourOpenRef.current = isTourOpen;
  setTourOpenRef.current = setTourOpen;

  const tourSteps = useMemo(() => {
    const base = getGuidedTourSteps(Boolean(session?.codeWalkthrough), t.tour.steps);
    if (!tourChatActionTriggered) {
      return base;
    }
    return base.map((step) =>
      step.id === 'agent-chat'
        ? { ...step, secondaryTargetSelector: '[data-tour="live-viewport"]' }
        : step,
    );
  }, [session?.codeWalkthrough, t.tour.steps, tourChatActionTriggered]);

  const activeTourStepIndex =
    tourSteps.length > 0 ? Math.min(Math.max(0, tourStepIndex), tourSteps.length - 1) : 0;
  const activeTourStep = isTourOpen ? tourSteps[activeTourStepIndex] : undefined;

  useEffect(() => {
    if (!isTourOpen || !activeTourStep) return;
    setViewMode(activeTourStep.mode);
  }, [isTourOpen, activeTourStep]);

  useEffect(() => {
    if (!isTourOpen || activeTourStep?.id !== 'agent-chat') {
      setTourChatActionTriggered(false);
    }
  }, [isTourOpen, activeTourStep?.id]);

  useEffect(() => {
    setTourRunStepExecuted(false);
    if (isTourOpen && activeTourStep?.id === 'run-next-step') {
      tourRunStepBaselineRef.current = session?.currentStepIndex ?? null;
    } else {
      tourRunStepBaselineRef.current = null;
    }
    // Reset baseline only when entering or leaving the 'run-next-step' tour step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTourOpen, activeTourStep?.id]);

  useEffect(() => {
    if (!isTourOpen || activeTourStep?.id !== 'run-next-step' || !session) return;
    const baseline = tourRunStepBaselineRef.current;
    const activeStepState =
      session.currentStepIndex >= 0 ? session.steps[session.currentStepIndex] : undefined;
    if (
      baseline !== null &&
      session.currentStepIndex !== baseline &&
      activeStepState?.status !== 'running'
    ) {
      setTourRunStepExecuted(true);
    }
  }, [isTourOpen, activeTourStep?.id, session]);

  useEffect(() => {
    if (!isTourOpen || activeTourStep?.id !== 'run-next-step' || !tourRunStepExecuted) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setTourStepIndex((prev) =>
        prev === activeTourStepIndex ? Math.min(prev + 1, tourSteps.length - 1) : prev,
      );
    }, tourAutoAdvanceDelayMs);
    return () => clearTimeout(timer);
  }, [
    isTourOpen,
    activeTourStep?.id,
    activeTourStepIndex,
    tourSteps.length,
    tourRunStepExecuted,
    tourAutoAdvanceDelayMs,
  ]);

  const handleCodeDrawerOpenChange = useCallback(
    (nextOpen: boolean) => {
      setCodeDrawerOpen(nextOpen);
      if (nextOpen && isTourOpen && activeTourStep?.id === 'code-diff-stage') {
        setTourOpen(false);
      }
    },
    [isTourOpen, activeTourStep?.id, setTourOpen],
  );

  useEffect(() => {
    if (isTourOpen && activeTourStep?.id === 'code-diff-stage') {
      // Ensure any carried-over Code Walkthrough drawer is closed on entering Step 7 so
      // the diff stage is unobstructed and only an explicit interaction in Step 7 finishes the tour.
      setCodeDrawerOpen(false);
    }
  }, [isTourOpen, activeTourStep?.id]);

  useEffect(() => {
    if (isTourOpen && session?.agentState === 'ended') {
      setTourOpen(false);
    }
  }, [isTourOpen, session?.agentState, setTourOpen]);

  const applyIncomingSession = useCallback(
    (nextState: WalkthroughSessionState | null) => {
      setSession(nextState);
      if (!nextState) {
        const hadSession = lastSessionIdRef.current !== null;
        lastSessionIdRef.current = null;
        setViewMode('live');
        setCodeDrawerOpen(false);
        setLinkPreview(null);
        if (hadSession && isTourOpenRef.current) {
          setTourOpenRef.current(false);
        }
        return;
      }

      if (!isEditingUrlRef.current && document.activeElement !== urlInputRef.current) {
        setUrlInput(nextState.liveUrl);
      }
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
    },
    [],
  );

  useEffect(() => {
    if (!resolvedApi) return;

    let mounted = true;
    const refreshActiveLaunch = () => {
      void resolvedApi
        .getActivePrLaunch?.()
        .then((launch) => {
          if (!mounted) return;
          setActiveLaunch(launch);
        })
        .catch(() => undefined);
    };

    void resolvedApi.getActiveSession().then((initial) => {
      if (!mounted) return;
      applyIncomingSession(initial);
    });

    refreshActiveLaunch();

    const unsubscribe = resolvedApi.onSessionUpdate((nextState) => {
      if (!mounted) return;
      applyIncomingSession(nextState);
      refreshActiveLaunch();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [resolvedApi, applyIncomingSession]);

  const handleChatLinkClick = useCallback((url: string, label: string) => {
    setLinkPreview({ url, label });
  }, []);

  useEffect(() => {
    if (!resolvedApi) return;
    let mounted = true;

    const handleNavUpdate = (nextNav: BrowserNavigationState) => {
      if (!mounted) return;
      setNavState(nextNav);
      if (
        nextNav.url &&
        !isEditingUrlRef.current &&
        document.activeElement !== urlInputRef.current
      ) {
        setUrlInput(nextNav.url);
      }
    };

    if (resolvedApi.getBrowserNavigationState) {
      void resolvedApi.getBrowserNavigationState().then(handleNavUpdate);
    }

    const unsubscribeNav = resolvedApi.onBrowserNavigationUpdate?.(handleNavUpdate);

    return () => {
      mounted = false;
      unsubscribeNav?.();
    };
  }, [resolvedApi]);

  const invokeNavAction = useCallback(
    (action: BrowserNavAction) => {
      if (!resolvedApi) return;
      switch (action) {
        case 'back':
          void resolvedApi.browserGoBack?.();
          break;
        case 'forward':
          void resolvedApi.browserGoForward?.();
          break;
        case 'reload':
          void resolvedApi.browserReload?.();
          break;
      }
    },
    [resolvedApi],
  );

  useEffect(() => {
    if (!resolvedApi || viewMode !== 'live') return;

    const onMouseUp = (event: MouseEvent) => {
      const action = mapMouseButtonToNavAction(event.button);
      if (!action) return;
      event.preventDefault();
      invokeNavAction(action);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const action = mapKeyInputToNavAction({
        key: event.key,
        alt: event.altKey,
        control: event.ctrlKey,
        meta: event.metaKey,
        shift: event.shiftKey,
        isAutoRepeat: event.repeat,
      });
      if (!action) return;
      event.preventDefault();
      invokeNavAction(action);
    };

    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [resolvedApi, viewMode, invokeNavAction]);

  const tourNeedsLiveBrowser =
    isTourOpen &&
    (activeTourStep?.id === 'run-next-step' ||
      (activeTourStep?.id === 'agent-chat' && tourChatActionTriggered));

  const isLiveBrowserVisible =
    session !== null &&
    viewMode === 'live' &&
    session.viewingSnapshotIndex === null &&
    !diagramModalOpen &&
    !linkPreview &&
    !prLauncherOpen &&
    (!isTourOpen || tourNeedsLiveBrowser);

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

  const pushBrowserBounds = useCallback(
    (visible: boolean) => {
      if (!resolvedApi) return;
      const el = viewportRef.current;
      const rect = el?.getBoundingClientRect();
      return resolvedApi.setBrowserBounds({
        x: Math.round(rect?.left ?? 0),
        y: Math.round(rect?.top ?? 0),
        width: Math.round(rect?.width ?? 0),
        height: Math.round(rect?.height ?? 0),
        visible,
      });
    },
    [resolvedApi],
  );

  const syncBrowserBounds = useCallback(() => {
    void pushBrowserBounds(isLiveBrowserVisible);
  }, [pushBrowserBounds, isLiveBrowserVisible]);

  const sendUserChatMessage = useCallback(
    (text: string) => {
      if (!resolvedApi || !session || session.agentState === 'ended') return;
      const isTourAgentChat = isTourOpen && activeTourStep?.id === 'agent-chat';
      const shouldShowLiveBrowserBeforeSend =
        isTourAgentChat &&
        viewMode === 'live' &&
        session.viewingSnapshotIndex === null &&
        !diagramModalOpen &&
        !linkPreview &&
        !prLauncherOpen;

      if (isTourAgentChat) {
        setTourChatActionTriggered(true);
      }

      const dispatchMessage = () => {
        void resolvedApi.postUserMessage(session.sessionId, text).then((msg) => {
          if (!mountedRef.current) return;
          setSession((prev) => appendChatMessage(prev, msg));
        });
      };

      if (shouldShowLiveBrowserBeforeSend) {
        // Ensure Electron unhides WebContentsView and resumes its compositor before the agent acts.
        void Promise.resolve(pushBrowserBounds(true))
          .catch(() => undefined)
          .then(() => {
            if (!mountedRef.current) return;
            dispatchMessage();
          });
        return;
      }

      dispatchMessage();
    },
    [
      resolvedApi,
      session,
      isTourOpen,
      activeTourStep?.id,
      viewMode,
      diagramModalOpen,
      linkPreview,
      prLauncherOpen,
      pushBrowserBounds,
    ],
  );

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

  const agentBadgeLabel = session
    ? t.topBar.agentStatus[session.agentState]
    : t.topBar.disconnectedBadge;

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
          <div
            className="gb-segmented"
            role="tablist"
            aria-label={t.topBar.walkthroughViewAriaLabel}
            data-tour="view-switcher"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'live'}
              className={`gb-seg-btn ${viewMode === 'live' ? 'gb-seg-btn--active' : ''}`}
              disabled={session.steps.length === 0}
              onClick={() => setViewMode('live')}
            >
              {t.topBar.liveWalkthroughTab}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'code'}
              className={`gb-seg-btn ${viewMode === 'code' ? 'gb-seg-btn--active' : ''}`}
              data-tour="code-tab"
              disabled={!session.codeWalkthrough}
              onClick={() => {
                setViewMode('code');
                if (isTourOpen && activeTourStep?.id === 'code-tab') {
                  setTourStepIndex((prev) => Math.min(prev + 1, tourSteps.length - 1));
                }
              }}
            >
              {t.topBar.codeWalkthroughTab}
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
              isEditingUrlRef.current = false;
              setUrlInput(normalized);
              void resolvedApi.navigateBrowser(normalized);
            }}
          >
            <div
              className="gb-nav-controls"
              role="group"
              aria-label={t.topBar.browserNavigationAriaLabel}
            >
              <button
                type="button"
                className="gb-btn gb-btn--sm gb-nav-btn"
                aria-label={t.topBar.backButton}
                title={t.topBar.backTitle}
                disabled={!resolvedApi?.browserGoBack || !navState.canGoBack}
                onClick={() => invokeNavAction('back')}
              >
                ←
              </button>
              <button
                type="button"
                className="gb-btn gb-btn--sm gb-nav-btn"
                aria-label={t.topBar.forwardButton}
                title={t.topBar.forwardTitle}
                disabled={!resolvedApi?.browserGoForward || !navState.canGoForward}
                onClick={() => invokeNavAction('forward')}
              >
                →
              </button>
              <button
                type="button"
                className="gb-btn gb-btn--sm gb-nav-btn"
                aria-label={navState.isLoading ? t.topBar.stopLoadingButton : t.topBar.reloadButton}
                title={navState.isLoading ? t.topBar.stopLoadingButton : t.topBar.reloadTitle}
                disabled={!resolvedApi?.browserReload}
                onClick={() => invokeNavAction('reload')}
              >
                {navState.isLoading ? '×' : '↻'}
              </button>
            </div>
            <input
              ref={urlInputRef}
              type="text"
              aria-label={t.topBar.browserUrlAriaLabel}
              className="gb-url-input"
              placeholder="http://localhost:3000"
              value={urlInput}
              onFocus={() => {
                isEditingUrlRef.current = true;
              }}
              onBlur={() => {
                isEditingUrlRef.current = false;
              }}
              onChange={(e) => {
                isEditingUrlRef.current = true;
                setUrlInput(e.target.value);
              }}
            />
            <button type="submit" className="gb-btn gb-btn--sm">
              {t.topBar.goButton}
            </button>
          </form>
        ) : (
          <div className="gb-topbar-spacer" />
        )}

        <div className="gb-topbar-actions">
          <select
            aria-label="Language"
            title={t.topBar.languageTitle}
            className="gb-lang-select"
            data-tour="language-select"
            value={locale}
            onChange={(e) => {
              const next = e.target.value;
              if (isSupportedLocale(next)) {
                setLocale(next);
              }
            }}
          >
            {SUPPORTED_LOCALES.map((code) => (
              <option key={code} value={code} title={t.localeNames[code]}>
                {code.toUpperCase()}
              </option>
            ))}
          </select>
          {session?.plan.prRef === 'demo/express-checkout' && tourOpen === undefined ? (
            <button
              type="button"
              className={`gb-btn gb-btn--sm ${isTourOpen ? 'gb-btn--primary' : ''}`}
              onClick={() => setTourOpen(true)}
            >
              {t.topBar.guidedTourButton}
            </button>
          ) : null}
          {viewMode === 'code' && session?.codeWalkthrough ? (
            <button
              type="button"
              className={`gb-btn gb-btn--sm ${codeDrawerOpen ? 'gb-btn--primary' : ''}`}
              aria-expanded={codeDrawerOpen}
              onClick={() => handleCodeDrawerOpenChange(!codeDrawerOpen)}
            >
              {t.topBar.diagramAndChatButton}
            </button>
          ) : null}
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
            {t.topBar.openPrButton}
          </button>
          {viewMode === 'live' ? (
            <button
              type="button"
              className="gb-btn gb-btn--sm"
              onClick={() => {
                void resolvedApi?.resetBrowserSession();
              }}
            >
              {t.topBar.resetSessionButton}
            </button>
          ) : null}
          <button
            type="button"
            className="gb-btn gb-btn--sm gb-btn--danger"
            disabled={!session || session.agentState === 'ended'}
            onClick={() => {
              if (!resolvedApi || !session) return;
              void resolvedApi
                .endSession(session.sessionId)
                .then((next) => {
                  if (!mountedRef.current) return;
                  setSession(next);
                  return resolvedApi.getActivePrLaunch?.().then((launch) => {
                    if (!mountedRef.current) return;
                    setActiveLaunch(launch);
                  });
                })
                .catch(() => undefined);
            }}
          >
            {t.topBar.endWalkthroughButton}
          </button>
        </div>
      </header>

      {activeLaunch && activeLaunch.status !== 'cleaned' ? (
        <div className="gb-worktree-strip" data-testid="worktree-status-strip" role="status">
          <div className="gb-worktree-strip-info">
            <span className="gb-pr-number">
              {t.worktreeStrip.prBadge(activeLaunch.pr.number)}
            </span>
            <span className="gb-worktree-repo">{activeLaunch.repo}</span>
            <code className="gb-worktree-path" title={activeLaunch.worktreePath}>
              {activeLaunch.worktreePath}
            </code>
            <span
              className={`gb-pr-badge ${
                activeLaunch.devServerRunning ? 'gb-pr-badge--running' : ''
              }`}
            >
              {activeLaunch.devServerRunning
                ? t.worktreeStrip.devServerRunning
                : t.worktreeStrip.devServerStopped}
            </span>
          </div>
          <div className="gb-worktree-strip-actions">
            {worktreeError ? (
              <span className="gb-worktree-strip-error" role="alert">
                {worktreeError}
              </span>
            ) : null}
            <button
              type="button"
              className="gb-btn gb-btn--sm gb-btn--danger"
              disabled={cleaningWorktree}
              onClick={() => {
                if (!resolvedApi?.cleanupPrWorktree) return;
                setCleaningWorktree(true);
                setWorktreeError(null);
                void resolvedApi
                  .cleanupPrWorktree(activeLaunch.launchId)
                  .then(() => resolvedApi.getActivePrLaunch?.() ?? null)
                  .then((launch) => {
                    if (!mountedRef.current) return;
                    setActiveLaunch(launch);
                  })
                  .catch((err) => {
                    if (!mountedRef.current) return;
                    const message =
                      err instanceof Error ? err.message : t.worktreeStrip.cleanupFailedError;
                    setWorktreeError(message);
                    console.error('Failed to clean up PR worktree:', err);
                    return resolvedApi
                      .getActivePrLaunch?.()
                      .then((launch) => {
                        if (!mountedRef.current) return;
                        setActiveLaunch(launch);
                      })
                      .catch(() => undefined);
                  })
                  .finally(() => {
                    if (!mountedRef.current) return;
                    setCleaningWorktree(false);
                  });
              }}
            >
              {cleaningWorktree ? t.worktreeStrip.cleaningButton : t.worktreeStrip.cleanupButton}
            </button>
          </div>
        </div>
      ) : null}

      {viewMode === 'code' && session ? (
        <CodeWalkthroughView
          session={session}
          rightDrawerOpen={codeDrawerOpen}
          onRightDrawerOpenChange={handleCodeDrawerOpenChange}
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
          onLinkClick={handleChatLinkClick}
          onJumpToLiveStep={(stepId) => {
            if (isTourOpen) {
              setTourOpen(false);
            }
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
        <section
          className="gb-left-pane"
          data-tour="left-pane"
          style={{ width: `${leftRatio}%` }}
        >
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
                const triggeredDuringTour = isTourOpen && activeTourStep?.id === 'run-next-step';
                void resolvedApi.runNextStep(session.sessionId).then((next) => {
                  if (!mountedRef.current) return;
                  setSession(next);
                  if (triggeredDuringTour) {
                    setTourRunStepExecuted(true);
                  }
                });
              }}
              onReplayFromStart={() => {
                if (!resolvedApi) return;
                const triggeredDuringTour = isTourOpen && activeTourStep?.id === 'run-next-step';
                void resolvedApi.replayFromStart(session.sessionId).then((next) => {
                  if (!mountedRef.current) return;
                  setSession(next);
                  if (triggeredDuringTour) {
                    setTourRunStepExecuted(true);
                  }
                });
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
                  display:
                    session !== null &&
                    viewMode === 'live' &&
                    session.viewingSnapshotIndex === null &&
                    !prLauncherOpen
                      ? 'flex'
                      : 'none',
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
                    <div className="gb-empty-tagline">{t.emptyState.tagline}</div>
                    <h2>{t.emptyState.heading}</h2>
                  </div>
                </div>
                <p>
                  {t.emptyState.description}
                </p>
                <div className="gb-empty-actions">
                  <button
                    type="button"
                    className="gb-btn gb-btn--primary"
                    onClick={() => setPrLauncherOpen(true)}
                  >
                    {t.topBar.openPrButton}
                  </button>
                </div>
                <code className="gb-empty-code">
                  glassbox-mcp → walkthrough_create(title, baseUrl, steps, diagram)
                </code>
              </div>
            ) : session.viewingSnapshotIndex !== null ? (
              <>
                <div className="gb-snapshot-banner" role="status">
                  <span>{t.viewport.viewingSnapshotBanner(session.viewingSnapshotIndex + 1)}</span>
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
                    {t.viewport.returnToLiveButton}
                  </button>
                </div>
                <div className="gb-snapshot-body">
                  {snapshotStep?.snapshot?.screenshotDataUrl ? (
                    <img
                      className="gb-snapshot-img"
                      src={snapshotStep.snapshot.screenshotDataUrl}
                      alt={t.viewport.snapshotImageAlt(session.viewingSnapshotIndex + 1)}
                    />
                  ) : (
                    <div className="gb-snapshot-fallback">
                      <strong>{snapshotStep?.spec.title ?? t.viewport.snapshotFallbackTitle}</strong>
                      <p>{snapshotStep?.snapshot?.url ?? session.liveUrl}</p>
                      {snapshotStep?.snapshot?.domSummary ? (
                        <pre className="gb-pre">{snapshotStep.snapshot.domSummary}</pre>
                      ) : (
                        <p>{t.viewport.noScreenshotCaptured}</p>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : liveViewport === undefined ? (
              isTourOpen && !tourNeedsLiveBrowser && viewMode === 'live' ? (
                <div className="gb-snapshot-body gb-tour-preview-body">
                  {tourPreviewStep?.snapshot?.screenshotDataUrl ? (
                    <img
                      className="gb-snapshot-img"
                      src={tourPreviewStep.snapshot.screenshotDataUrl}
                      alt={t.viewport.tourPreviewImageAlt(tourPreviewStep.spec.title)}
                    />
                  ) : (
                    <div className="gb-snapshot-fallback">
                      <strong>{tourPreviewStep?.spec.title ?? session.plan.title}</strong>
                      <p>{tourPreviewStep?.snapshot?.url ?? session.liveUrl}</p>
                      <p>{t.viewport.tourPreviewPausedMessage}</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="gb-live-placeholder">{t.viewport.liveBrowserActive}</div>
              )
            ) : null}
          </div>
        </section>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t.viewport.resizePanesAriaLabel}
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
                onClearStepError={(stepIndex) => {
                  if (!resolvedApi) return;
                  void resolvedApi
                    .clearStepError(session.sessionId, stepIndex)
                    .then((next) => setSession(next));
                }}
              />
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label={t.viewport.resizeChatPanelAriaLabel}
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
                onLinkClick={handleChatLinkClick}
                onSendMessage={sendUserChatMessage}
              />
            </>
          ) : (
            <div className="gb-inspector">
              <p className="gb-step-headline">{t.emptyState.waitingRightPane}</p>
            </div>
          )}
        </aside>
      </div>
      ) : null}

      <PrLauncherModal
        open={prLauncherOpen}
        api={resolvedApi}
        onClose={() => setPrLauncherOpen(false)}
        onLaunched={(launched) => {
          setWorktreeError(null);
          setActiveLaunch(launched);
          if (launched.appUrl) {
            setUrlInput(launched.appUrl);
          }
        }}
      />

      <GuidedTourOverlay
        open={
          isTourOpen &&
          session !== null &&
          session.agentState !== 'ended' &&
          !diagramModalOpen &&
          !linkPreview &&
          !prLauncherOpen
        }
        steps={tourSteps}
        stepIndex={activeTourStepIndex}
        onStepIndexChange={setTourStepIndex}
        onClose={() => setTourOpen(false)}
        statusHint={
          activeTourStep?.id === 'run-next-step' && tourRunStepExecuted
            ? t.tour.stepExecutedHint
            : null
        }
        onQuickAction={sendUserChatMessage}
      />

      {linkPreview ? (
        <LinkPreviewModal
          url={linkPreview.url}
          {...(linkPreview.label ? { label: linkPreview.label } : {})}
          {...(resolvedApi?.fetchLinkPreview
            ? { onFetchPreview: (url) => resolvedApi.fetchLinkPreview!(url) }
            : {})}
          onOpenInGlassbox={(url) => {
            setViewMode('live');
            setUrlInput(url);
            void resolvedApi?.navigateBrowser(url);
            setLinkPreview(null);
          }}
          onOpenExternal={(url) => {
            if (resolvedApi?.openExternalUrl) {
              void resolvedApi.openExternalUrl(url);
            } else if (typeof window !== 'undefined') {
              window.open(url, '_blank', 'noopener,noreferrer');
            }
            setLinkPreview(null);
          }}
          onClose={() => setLinkPreview(null)}
        />
      ) : null}
    </div>
  );
}

export function App(props: AppProps) {
  return (
    <I18nProvider>
      <AppInner {...props} />
    </I18nProvider>
  );
}

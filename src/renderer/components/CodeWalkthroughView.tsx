import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildDiagramLayout } from '../../core/diagram.js';
import type { CodeWalkthroughTag, WalkthroughSessionState } from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import { ChatPanel } from './ChatPanel.js';
import { DiffHunkCard, type DiffAskTarget } from './DiffHunkCard.js';
import { DiffThemeControls } from './DiffThemeControls.js';
import { FlowDiagram } from './FlowDiagram.js';
import {
  loadDiffSyntaxThemePreference,
  paletteToCssVars,
  resolvePalette,
  saveDiffSyntaxThemePreference,
  type DiffSyntaxThemePreference,
  type SyntaxPaletteKey,
  type SyntaxThemePresetId,
} from '../syntax/themes.js';

export interface CodeWalkthroughViewProps {
  session: WalkthroughSessionState;
  rightDrawerOpen: boolean;
  onRightDrawerOpenChange: (open: boolean) => void;
  diagramModalOpen: boolean;
  onDiagramModalOpenChange: (open: boolean) => void;
  tourOpen?: boolean;
  onSelectStop: (index: number) => void;
  onToggleReviewed: (stopId: string) => void;
  onExport: (format: 'markdown' | 'html') => void;
  onSendMessage: (text: string) => void;
  onJumpToLiveStep?: (stepId: string) => void;
  onLinkClick?: (url: string, label: string) => void;
}

const DRAWER_WIDTH_STORAGE_KEY = 'glassbox:cw-drawer-width';
const DRAWER_DIAGRAM_HEIGHT_STORAGE_KEY = 'glassbox:cw-drawer-diagram-height';
const DEFAULT_DRAWER_WIDTH = 380;
const MIN_DRAWER_WIDTH = 280;
const MAX_DRAWER_WIDTH_CAP = 760;
const DEFAULT_DIAGRAM_HEIGHT = 220;
const MIN_DIAGRAM_HEIGHT = 120;
const RESIZE_STEP_PX = 20;

const TAG_CLASSES: Record<CodeWalkthroughTag, string | null> = {
  'key-change': 'gb-cw-tag--key-change',
  context: 'gb-cw-tag--context',
  normal: null,
};

function getMaxDrawerWidth(): number {
  const viewportWidth =
    typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  return Math.max(
    MIN_DRAWER_WIDTH,
    Math.min(MAX_DRAWER_WIDTH_CAP, Math.round(viewportWidth * 0.6)),
  );
}

function clampDrawerWidth(width: number): number {
  return Math.max(MIN_DRAWER_WIDTH, Math.min(getMaxDrawerWidth(), Math.round(width)));
}

function getMaxDiagramHeight(drawerHeight?: number): number {
  const containerHeight =
    drawerHeight && drawerHeight > 0
      ? drawerHeight
      : typeof window !== 'undefined' && window.innerHeight > 0
        ? window.innerHeight
        : 800;
  return Math.max(MIN_DIAGRAM_HEIGHT, Math.round(containerHeight * 0.65));
}

function clampDiagramHeight(height: number, drawerHeight?: number): number {
  return Math.max(
    MIN_DIAGRAM_HEIGHT,
    Math.min(getMaxDiagramHeight(drawerHeight), Math.round(height)),
  );
}

function loadStoredDimension(
  key: string,
  fallback: number,
  clamp: (value: number) => number,
): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > 0) {
          return clamp(parsed);
        }
      }
    }
  } catch {
    // Ignore restricted storage errors.
  }
  return clamp(fallback);
}

function saveStoredDimension(key: string, value: number): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, String(Math.round(value)));
    }
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const inputType = (target as HTMLInputElement).type;
    return inputType !== 'checkbox' && inputType !== 'radio' && inputType !== 'button';
  }
  return false;
}

export function CodeWalkthroughView({
  session,
  rightDrawerOpen,
  onRightDrawerOpenChange,
  diagramModalOpen,
  onDiagramModalOpenChange,
  tourOpen = false,
  onSelectStop,
  onToggleReviewed,
  onExport,
  onSendMessage,
  onJumpToLiveStep,
  onLinkClick,
}: CodeWalkthroughViewProps) {
  const { t } = useI18n();
  const cw = session.codeWalkthrough;
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [diffMode, setDiffMode] = useState<'split' | 'unified'>('split');
  const [viewingUncovered, setViewingUncovered] = useState(false);
  const [chatPrefill, setChatPrefill] = useState<{ key: number; text: string } | null>(null);
  const [activeSelectionCardKey, setActiveSelectionCardKey] = useState<string | null>(null);
  const [themePref, setThemePref] = useState<DiffSyntaxThemePreference>(() =>
    loadDiffSyntaxThemePreference(),
  );
  const [drawerWidth, setDrawerWidth] = useState<number>(() =>
    loadStoredDimension(DRAWER_WIDTH_STORAGE_KEY, DEFAULT_DRAWER_WIDTH, clampDrawerWidth),
  );
  const [diagramHeight, setDiagramHeight] = useState<number>(() =>
    loadStoredDimension(DRAWER_DIAGRAM_HEIGHT_STORAGE_KEY, DEFAULT_DIAGRAM_HEIGHT, (v) =>
      clampDiagramHeight(v),
    ),
  );
  const [draggingDrawerWidth, setDraggingDrawerWidth] = useState(false);
  const [draggingDiagramSplit, setDraggingDiagramSplit] = useState(false);
  const [measuredDrawerHeight, setMeasuredDrawerHeight] = useState<number | undefined>(undefined);
  const [, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const prefillSeqRef = useRef(0);
  const drawerRef = useRef<HTMLElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const updateDrawerWidth = (nextWidth: number) => {
    const clamped = clampDrawerWidth(nextWidth);
    setDrawerWidth(clamped);
    saveStoredDimension(DRAWER_WIDTH_STORAGE_KEY, clamped);
  };

  const updateDiagramHeight = (nextHeight: number) => {
    const clamped = clampDiagramHeight(
      nextHeight,
      drawerRef.current?.clientHeight ?? measuredDrawerHeight,
    );
    setDiagramHeight(clamped);
    saveStoredDimension(DRAWER_DIAGRAM_HEIGHT_STORAGE_KEY, clamped);
  };

  const syntaxPalette = useMemo(
    () => resolvePalette(themePref.presetId, themePref.overrides[themePref.presetId]),
    [themePref],
  );
  const syntaxCssVars = useMemo(() => paletteToCssVars(syntaxPalette), [syntaxPalette]);

  const updateThemePref = (
    updater: (prev: DiffSyntaxThemePreference) => DiffSyntaxThemePreference,
  ) => {
    setThemePref((prev) => {
      const next = updater(prev);
      saveDiffSyntaxThemePreference(next);
      return next;
    });
  };

  const handleSelectThemePreset = (presetId: SyntaxThemePresetId) => {
    updateThemePref((prev) => ({ ...prev, presetId }));
  };

  const handleChangeSyntaxColor = (key: SyntaxPaletteKey, hex: string) => {
    updateThemePref((prev) => ({
      ...prev,
      overrides: {
        ...prev.overrides,
        [prev.presetId]: {
          ...prev.overrides[prev.presetId],
          [key]: hex,
        },
      },
    }));
  };

  const handleResetThemePreset = () => {
    updateThemePref((prev) => {
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[prev.presetId];
      return {
        ...prev,
        overrides: nextOverrides,
      };
    });
  };

  const stops = cw?.stops ?? [];
  const selectedIndex = cw ? Math.min(Math.max(0, cw.selectedStopIndex), Math.max(0, stops.length - 1)) : 0;
  const activeStop = stops[selectedIndex];
  const reviewedSet = useMemo(() => new Set(cw?.reviewedStopIds ?? []), [cw?.reviewedStopIds]);

  const effectiveDiagram = cw?.plan.diagram ?? session.plan.diagram;
  const diagramLayout = useMemo(
    () => (effectiveDiagram ? buildDiagramLayout(effectiveDiagram, activeStop?.activePath) : null),
    [effectiveDiagram, activeStop?.activePath],
  );
  const hasDiagram = Boolean(diagramLayout);
  const hasWalkthrough = Boolean(cw);

  useLayoutEffect(() => {
    const syncDrawerHeight = () => {
      const nextHeight = drawerRef.current?.clientHeight;
      setMeasuredDrawerHeight((prev) => (prev === nextHeight ? prev : nextHeight));
    };

    syncDrawerHeight();

    if (!rightDrawerOpen || !drawerRef.current || typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(() => {
      syncDrawerHeight();
    });
    observer.observe(drawerRef.current);
    return () => observer.disconnect();
  }, [rightDrawerOpen, hasDiagram, hasWalkthrough]);

  useEffect(() => {
    const handleWindowResize = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
      const nextHeight = drawerRef.current?.clientHeight;
      setMeasuredDrawerHeight((prev) => (prev === nextHeight ? prev : nextHeight));
    };

    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandlerRef.current = (event: KeyboardEvent) => {
    if (!cw || diagramModalOpen || tourOpen) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    if (event.target instanceof HTMLElement && event.target.getAttribute('role') === 'separator') {
      return;
    }

    if (event.key === 'j' || event.key === 'ArrowRight') {
      if (!viewingUncovered && selectedIndex < stops.length - 1) {
        event.preventDefault();
        onSelectStop(selectedIndex + 1);
      }
    } else if (event.key === 'k' || event.key === 'ArrowLeft') {
      if (!viewingUncovered && selectedIndex > 0) {
        event.preventDefault();
        onSelectStop(selectedIndex - 1);
      }
    } else if (event.key === 'r') {
      if (!viewingUncovered && activeStop) {
        event.preventDefault();
        onToggleReviewed(activeStop.id);
      }
    } else if (event.key === '[') {
      event.preventDefault();
      setRailCollapsed((prev) => !prev);
    } else if (event.key === ']') {
      event.preventDefault();
      onRightDrawerOpenChange(!rightDrawerOpen);
    }
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      keyHandlerRef.current(event);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!cw) {
    return (
      <div className="gb-cw-empty">
        <div className="gb-empty-state">
          <h2>{t.codeWalkthrough.emptyHeading}</h2>
          <p>
            {t.codeWalkthrough.emptyDescriptionBeforeCode}
            <code>code_walkthrough_create</code>
            {t.codeWalkthrough.emptyDescriptionAfterCode}
          </p>
        </div>
      </div>
    );
  }

  const reviewedCount = cw.reviewedStopIds.length;
  const totalStops = stops.length;
  const reviewPct = totalStops > 0 ? Math.round((reviewedCount / totalStops) * 100) : 0;
  const hasLinkedLiveStep = Boolean(
    activeStop?.linkedStepId && session.steps.some((s) => s.spec.id === activeStop.linkedStepId),
  );

  const renderTagBadge = (tag: CodeWalkthroughTag) => {
    const cls = TAG_CLASSES[tag];
    if (!cls || tag === 'normal') return null;
    return <span className={`gb-cw-tag ${cls}`}>{t.codeWalkthrough.tags[tag]}</span>;
  };

  const handleAskAboutHunk = (info: DiffAskTarget) => {
    let promptText: string;
    if (info.isLineSelection && info.startLine !== undefined) {
      const lineRef =
        info.endLine !== undefined && info.endLine !== info.startLine
          ? `L${info.startLine}-L${info.endLine}`
          : `L${info.startLine}`;
      promptText = t.codeWalkthrough.askAboutLinesPrompt(
        info.file,
        lineRef,
        info.side === 'old',
      );
    } else {
      promptText = t.codeWalkthrough.askAboutHunkPrompt(info.file, info.startLine, info.endLine);
    }
    prefillSeqRef.current += 1;
    setChatPrefill({
      key: prefillSeqRef.current,
      text: promptText,
    });
    onRightDrawerOpenChange(true);
  };

  const stageHasDiffCards = viewingUncovered
    ? cw.uncoveredFiles.length > 0
    : Boolean(activeStop && activeStop.hunks.length > 0);
  const hasGitDiffSource = cw.stops.some((stop) =>
    stop.hunks.some((hunk) => hunk.source === 'git-diff'),
  );
  const isInlineOnlyMode = !cw.plan.repoPath && !hasGitDiffSource && cw.uncoveredFiles.length === 0;
  const maxDrawerWidth = getMaxDrawerWidth();
  const effectiveDrawerWidth = clampDrawerWidth(drawerWidth);
  const activeDrawerHeight = measuredDrawerHeight ?? drawerRef.current?.clientHeight;
  const maxDiagramHeight = getMaxDiagramHeight(activeDrawerHeight);
  const effectiveDiagramHeight = clampDiagramHeight(diagramHeight, activeDrawerHeight);

  return (
    <div className="gb-cw-shell" style={syntaxCssVars}>
      {!railCollapsed ? (
        <aside
          className="gb-cw-rail"
          data-testid="code-stops-rail"
          data-tour="code-stops-rail"
          aria-label={t.codeWalkthrough.stopsRailAriaLabel}
        >
          <div className="gb-cw-rail-header">
            <div className="gb-cw-rail-title-row">
              <span className="gb-section-label">{t.codeWalkthrough.walkthroughStopsHeading}</span>
              <button
                type="button"
                className="gb-btn gb-btn--sm"
                aria-label={t.codeWalkthrough.collapseRailAriaLabel}
                title={t.codeWalkthrough.collapseRailTitle}
                onClick={() => setRailCollapsed(true)}
              >
                «
              </button>
            </div>

            <div className="gb-cw-metrics">
              <div className="gb-cw-metric-row">
                <span>
                  {t.codeWalkthrough.reviewedProgress(reviewedCount, totalStops)}
                </span>
                <span>{reviewPct}%</span>
              </div>
              <div className="gb-cw-progress-track" aria-hidden="true">
                <div className="gb-cw-progress-fill" style={{ width: `${reviewPct}%` }} />
              </div>
              <div className="gb-cw-coverage">
                {t.codeWalkthrough.diffCoverage(cw.coverage.coveredFiles, cw.coverage.totalFiles)}
              </div>
              {isInlineOnlyMode ? (
                <div
                  className="gb-cw-coverage-unverified"
                  data-testid="inline-coverage-warning"
                  role="note"
                >
                  <span className="gb-cw-coverage-unverified-icon" aria-hidden="true">
                    i
                  </span>
                  <span>{t.codeWalkthrough.unverifiedInlineCoverage}</span>
                </div>
              ) : null}
            </div>

            {cw.uncoveredFiles.length > 0 ? (
              <div className="gb-cw-uncovered-top">
                <button
                  type="button"
                  className={`gb-cw-uncovered-btn ${
                    viewingUncovered ? 'gb-cw-uncovered-btn--active' : ''
                  }`}
                  onClick={() => setViewingUncovered(true)}
                >
                  <span>{t.codeWalkthrough.otherMechanicalChanges}</span>
                  <span className="gb-count-badge gb-cw-uncovered-badge">
                    {cw.uncoveredFiles.length}
                  </span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="gb-cw-stop-list" role="list">
            {stops.map((stop, index) => {
              const isSelected = !viewingUncovered && index === selectedIndex;
              const isReviewed = reviewedSet.has(stop.id);
              const fileCount = stop.hunks.length;

              return (
                <div
                  key={stop.id}
                  role="listitem"
                  className={`gb-cw-stop-item ${isSelected ? 'gb-cw-stop-item--active' : ''} ${
                    isReviewed ? 'gb-cw-stop-item--reviewed' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="gb-cw-stop-btn"
                    aria-current={isSelected ? 'step' : undefined}
                    onClick={() => {
                      setViewingUncovered(false);
                      onSelectStop(index);
                    }}
                  >
                    <div className="gb-cw-stop-top">
                      <span className="gb-cw-stop-num">{index + 1}.</span>
                      <span className="gb-cw-stop-title">{stop.title}</span>
                    </div>
                    <div className="gb-cw-stop-meta">
                      {renderTagBadge(stop.tag)}
                      <span className="gb-cw-file-count">
                        {t.codeWalkthrough.fileCount(fileCount)}
                      </span>
                    </div>
                  </button>

                  <label className="gb-cw-check-wrap" title={t.codeWalkthrough.markStopReadTitle}>
                    <input
                      type="checkbox"
                      aria-label={t.codeWalkthrough.markStopReadAriaLabel(index + 1)}
                      checked={isReviewed}
                      onChange={() => onToggleReviewed(stop.id)}
                    />
                  </label>
                </div>
              );
            })}
          </div>
        </aside>
      ) : (
        <div className="gb-cw-rail-collapsed" data-tour="code-stops-rail">
          <button
            type="button"
            className="gb-btn gb-btn--sm"
            aria-label={t.codeWalkthrough.expandRailAriaLabel}
            title={t.codeWalkthrough.expandRailTitle}
            onClick={() => setRailCollapsed(false)}
          >
            »
          </button>
        </div>
      )}

      <main
        className="gb-cw-stage"
        data-tour={!stageHasDiffCards ? 'code-diff-stage' : undefined}
      >
        {viewingUncovered ? (
          <>
            <header className="gb-cw-stage-header">
              <div className="gb-cw-stage-title-block">
                <span className="gb-step-kicker">{t.codeWalkthrough.uncoveredDiffsKicker}</span>
                <h2 className="gb-cw-stage-title">{t.codeWalkthrough.otherMechanicalChanges}</h2>
                <p className="gb-step-headline">
                  {t.codeWalkthrough.uncoveredDiffsDescription}
                </p>
              </div>

              <div className="gb-cw-stage-controls">
                <div className="gb-segmented" role="group" aria-label={t.codeWalkthrough.diffLayoutAriaLabel}>
                  <button
                    type="button"
                    className={`gb-seg-btn ${diffMode === 'split' ? 'gb-seg-btn--active' : ''}`}
                    aria-pressed={diffMode === 'split'}
                    onClick={() => setDiffMode('split')}
                  >
                    {t.codeWalkthrough.sideBySideButton}
                  </button>
                  <button
                    type="button"
                    className={`gb-seg-btn ${diffMode === 'unified' ? 'gb-seg-btn--active' : ''}`}
                    aria-pressed={diffMode === 'unified'}
                    onClick={() => setDiffMode('unified')}
                  >
                    {t.codeWalkthrough.unifiedButton}
                  </button>
                </div>
                <DiffThemeControls
                  preference={themePref}
                  palette={syntaxPalette}
                  onSelectPreset={handleSelectThemePreset}
                  onChangeColor={handleChangeSyntaxColor}
                  onResetPreset={handleResetThemePreset}
                />
                <button
                  type="button"
                  className="gb-btn gb-btn--sm"
                  onClick={() => onExport('markdown')}
                >
                  {t.codeWalkthrough.exportMarkdownButton}
                </button>
                <button
                  type="button"
                  className="gb-btn gb-btn--sm"
                  onClick={() => onExport('html')}
                >
                  {t.codeWalkthrough.exportHtmlButton}
                </button>
              </div>
            </header>

            <div className="gb-cw-hunks">
              {cw.uncoveredFiles.map((file, idx) => {
                const cardKey = `uncovered-${file.file}-${idx}`;
                return (
                  <DiffHunkCard
                    key={cardKey}
                    file={file.file}
                    {...(file.oldFile !== undefined ? { oldFile: file.oldFile } : {})}
                    status={file.status}
                    hunks={file.hunks}
                    mode={diffMode}
                    {...(idx === 0 ? { dataTour: 'code-diff-stage' } : {})}
                    selectionActive={activeSelectionCardKey === cardKey}
                    onSelectionStart={() => setActiveSelectionCardKey(cardKey)}
                    onAskAboutHunk={handleAskAboutHunk}
                  />
                );
              })}
            </div>
          </>
        ) : activeStop ? (
          <>
            <header className="gb-cw-stage-header">
              <div className="gb-cw-stage-title-block">
                <div className="gb-cw-stage-kicker-row">
                  <span className="gb-step-kicker">
                    {t.codeWalkthrough.stopKicker(selectedIndex + 1, totalStops)}
                  </span>
                  {renderTagBadge(activeStop.tag)}
                </div>
                <h2 className="gb-cw-stage-title">{activeStop.title}</h2>
                <p className="gb-step-headline">{activeStop.summary}</p>
              </div>

              <div className="gb-cw-stage-controls">
                {hasLinkedLiveStep && activeStop.linkedStepId ? (
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm gb-btn--primary"
                    onClick={() => onJumpToLiveStep?.(activeStop.linkedStepId!)}
                  >
                    {t.codeWalkthrough.jumpToLiveStepButton}
                  </button>
                ) : null}
                {diagramLayout ? (
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm"
                    onClick={() => onRightDrawerOpenChange(true)}
                  >
                    {t.codeWalkthrough.highlightInDiagramButton}
                  </button>
                ) : null}
                <div className="gb-segmented" role="group" aria-label={t.codeWalkthrough.diffLayoutAriaLabel}>
                  <button
                    type="button"
                    className={`gb-seg-btn ${diffMode === 'split' ? 'gb-seg-btn--active' : ''}`}
                    aria-pressed={diffMode === 'split'}
                    onClick={() => setDiffMode('split')}
                  >
                    {t.codeWalkthrough.sideBySideButton}
                  </button>
                  <button
                    type="button"
                    className={`gb-seg-btn ${diffMode === 'unified' ? 'gb-seg-btn--active' : ''}`}
                    aria-pressed={diffMode === 'unified'}
                    onClick={() => setDiffMode('unified')}
                  >
                    {t.codeWalkthrough.unifiedButton}
                  </button>
                </div>
                <DiffThemeControls
                  preference={themePref}
                  palette={syntaxPalette}
                  onSelectPreset={handleSelectThemePreset}
                  onChangeColor={handleChangeSyntaxColor}
                  onResetPreset={handleResetThemePreset}
                />
                <button
                  type="button"
                  className="gb-btn gb-btn--sm"
                  onClick={() => onExport('markdown')}
                >
                  {t.codeWalkthrough.exportMarkdownButton}
                </button>
                <button
                  type="button"
                  className="gb-btn gb-btn--sm"
                  onClick={() => onExport('html')}
                >
                  {t.codeWalkthrough.exportHtmlButton}
                </button>
              </div>
            </header>

            {activeStop.observations ? (
              <div className="gb-cw-observations" role="note">
                <strong>{t.codeWalkthrough.observationsLabel}</strong> {activeStop.observations}
              </div>
            ) : null}

            <div className="gb-cw-hunks">
              {activeStop.hunks.map((hunkRef, idx) => {
                const cardKey = `${activeStop.id}-${hunkRef.file}-${idx}`;
                return (
                  <DiffHunkCard
                    key={cardKey}
                    file={hunkRef.file}
                    {...(hunkRef.oldFile !== undefined ? { oldFile: hunkRef.oldFile } : {})}
                    status={hunkRef.status}
                    {...(hunkRef.startLine !== undefined ? { startLine: hunkRef.startLine } : {})}
                    {...(hunkRef.endLine !== undefined ? { endLine: hunkRef.endLine } : {})}
                    {...(hunkRef.note !== undefined ? { note: hunkRef.note } : {})}
                    hunks={hunkRef.hunks}
                    source={hunkRef.source}
                    mode={diffMode}
                    {...(idx === 0 ? { dataTour: 'code-diff-stage' } : {})}
                    selectionActive={activeSelectionCardKey === cardKey}
                    onSelectionStart={() => setActiveSelectionCardKey(cardKey)}
                    onAskAboutHunk={handleAskAboutHunk}
                  />
                );
              })}
            </div>
          </>
        ) : null}
      </main>

      {rightDrawerOpen ? (
        <aside
          ref={drawerRef}
          className="gb-cw-drawer"
          style={{ width: `${effectiveDrawerWidth}px` }}
          aria-label={t.codeWalkthrough.drawerAriaLabel}
        >
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label={t.codeWalkthrough.resizeDrawerAriaLabel}
            aria-valuemin={MIN_DRAWER_WIDTH}
            aria-valuemax={maxDrawerWidth}
            aria-valuenow={effectiveDrawerWidth}
            title={t.codeWalkthrough.resizeDrawerTitle}
            className={`gb-divider gb-cw-drawer-resizer ${
              draggingDrawerWidth ? 'gb-divider--dragging' : ''
            }`}
            onMouseDown={(e) => {
              e.preventDefault();
              dragCleanupRef.current?.();
              const startX = e.clientX;
              const startWidth = effectiveDrawerWidth;
              setDraggingDrawerWidth(true);
              const onMove = (moveEvent: MouseEvent) => {
                const deltaX = startX - moveEvent.clientX;
                updateDrawerWidth(startWidth + deltaX);
              };
              const onUp = () => {
                setDraggingDrawerWidth(false);
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                dragCleanupRef.current = null;
              };
              dragCleanupRef.current = onUp;
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                e.stopPropagation();
                updateDrawerWidth(effectiveDrawerWidth + RESIZE_STEP_PX);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();
                updateDrawerWidth(effectiveDrawerWidth - RESIZE_STEP_PX);
              }
            }}
          />

          <div className="gb-cw-drawer-header">
            <span>{t.codeWalkthrough.drawerHeader}</span>
            <button
              type="button"
              className="gb-btn gb-btn--sm"
              aria-label={t.codeWalkthrough.closeDrawerAriaLabel}
              onClick={() => onRightDrawerOpenChange(false)}
            >
              {t.codeWalkthrough.closeDrawerButton}
            </button>
          </div>

          {diagramLayout ? (
            <>
              <div
                className="gb-cw-drawer-diagram"
                style={{ height: `${effectiveDiagramHeight}px` }}
              >
                <FlowDiagram
                  layout={diagramLayout}
                  modalOpen={diagramModalOpen}
                  onModalOpenChange={onDiagramModalOpenChange}
                />
              </div>
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="horizontal"
                aria-label={t.codeWalkthrough.resizeDrawerChatAriaLabel}
                aria-valuemin={MIN_DIAGRAM_HEIGHT}
                aria-valuemax={maxDiagramHeight}
                aria-valuenow={effectiveDiagramHeight}
                title={t.codeWalkthrough.resizeDrawerChatTitle}
                className={`gb-divider-horizontal ${
                  draggingDiagramSplit ? 'gb-divider-horizontal--dragging' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  dragCleanupRef.current?.();
                  const startY = e.clientY;
                  const startHeight = effectiveDiagramHeight;
                  setDraggingDiagramSplit(true);
                  const onMove = (moveEvent: MouseEvent) => {
                    const deltaY = moveEvent.clientY - startY;
                    updateDiagramHeight(startHeight + deltaY);
                  };
                  const onUp = () => {
                    setDraggingDiagramSplit(false);
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                    dragCleanupRef.current = null;
                  };
                  dragCleanupRef.current = onUp;
                  window.addEventListener('mousemove', onMove);
                  window.addEventListener('mouseup', onUp);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    e.stopPropagation();
                    updateDiagramHeight(effectiveDiagramHeight + RESIZE_STEP_PX);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                    updateDiagramHeight(effectiveDiagramHeight - RESIZE_STEP_PX);
                  }
                }}
              />
            </>
          ) : null}

          <div className="gb-cw-drawer-chat">
            <ChatPanel
              messages={session.chat}
              disabled={session.agentState === 'ended'}
              prefill={chatPrefill}
              onPrefillApplied={(key) =>
                setChatPrefill((prev) => (prev?.key === key ? null : prev))
              }
              onSendMessage={onSendMessage}
              {...(onLinkClick ? { onLinkClick } : {})}
            />
          </div>
        </aside>
      ) : null}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { buildDiagramLayout } from '../../core/diagram.js';
import type {
  CodeFileLinesResult,
  CodeWalkthroughTag,
  WalkthroughSessionState,
} from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import { ChatPanel } from './ChatPanel.js';
import {
  DiffHunkCard,
  type DiffAskTarget,
  type ExpandContextRequest,
} from './DiffHunkCard.js';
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
  onExpandContext?: (req: ExpandContextRequest) => Promise<CodeFileLinesResult>;
}

const TAG_CLASSES: Record<CodeWalkthroughTag, string | null> = {
  'key-change': 'gb-cw-tag--key-change',
  context: 'gb-cw-tag--context',
  normal: null,
};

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
  onExpandContext,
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
  const prefillSeqRef = useRef(0);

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

  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandlerRef.current = (event: KeyboardEvent) => {
    if (!cw || diagramModalOpen || tourOpen) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;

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
            </div>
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

          {cw.uncoveredFiles.length > 0 ? (
            <div className="gb-cw-rail-footer">
              <button
                type="button"
                className={`gb-cw-uncovered-btn ${
                  viewingUncovered ? 'gb-cw-uncovered-btn--active' : ''
                }`}
                onClick={() => setViewingUncovered(true)}
              >
                <span>{t.codeWalkthrough.otherMechanicalChanges}</span>
                <span className="gb-count-badge">{cw.uncoveredFiles.length}</span>
              </button>
            </div>
          ) : null}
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
                const fileHunks =
                  cw.fileHunks && Object.hasOwn(cw.fileHunks, file.file)
                    ? cw.fileHunks[file.file]
                    : undefined;
                return (
                  <DiffHunkCard
                    key={cardKey}
                    file={file.file}
                    {...(file.oldFile !== undefined ? { oldFile: file.oldFile } : {})}
                    status={file.status}
                    hunks={file.hunks}
                    {...(fileHunks ? { fileHunks } : {})}
                    mode={diffMode}
                    {...(idx === 0 ? { dataTour: 'code-diff-stage' } : {})}
                    selectionActive={activeSelectionCardKey === cardKey}
                    onSelectionStart={() => setActiveSelectionCardKey(cardKey)}
                    onAskAboutHunk={handleAskAboutHunk}
                    {...(onExpandContext ? { onExpandContext } : {})}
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
                const fileHunks =
                  cw.fileHunks && Object.hasOwn(cw.fileHunks, hunkRef.file)
                    ? cw.fileHunks[hunkRef.file]
                    : undefined;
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
                    {...(fileHunks ? { fileHunks } : {})}
                    source={hunkRef.source}
                    mode={diffMode}
                    {...(idx === 0 ? { dataTour: 'code-diff-stage' } : {})}
                    selectionActive={activeSelectionCardKey === cardKey}
                    onSelectionStart={() => setActiveSelectionCardKey(cardKey)}
                    onAskAboutHunk={handleAskAboutHunk}
                    {...(onExpandContext ? { onExpandContext } : {})}
                  />
                );
              })}
            </div>
          </>
        ) : null}
      </main>

      {rightDrawerOpen ? (
        <aside className="gb-cw-drawer" aria-label={t.codeWalkthrough.drawerAriaLabel}>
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
            <div className="gb-cw-drawer-diagram">
              <FlowDiagram
                layout={diagramLayout}
                modalOpen={diagramModalOpen}
                onModalOpenChange={onDiagramModalOpenChange}
              />
            </div>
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

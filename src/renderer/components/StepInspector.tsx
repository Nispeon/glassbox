import { useEffect, useMemo, useState } from 'react';
import { resolveStepDiagram } from '../../core/diagram.js';
import type { ElementLocator, StepAction, WalkthroughSessionState } from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import type { TranslationCatalog } from '../i18n/types.js';
import { FlowDiagram } from './FlowDiagram.js';
import { NetworkDrawer } from './NetworkDrawer.js';

function formatLocatorLabel(locator: ElementLocator, placeholderPrefix: string): string {
  switch (locator.by) {
    case 'role':
      return locator.name ? `${locator.role} "${locator.name}"` : locator.role;
    case 'label':
      return `"${locator.label}"`;
    case 'placeholder':
      return `${placeholderPrefix} "${locator.placeholder}"`;
    case 'text':
      return `"${locator.text}"`;
    case 'testId':
      return `[data-testid="${locator.testId}"]`;
    case 'css':
      return locator.selector;
  }
}

function formatActionPill(
  action: StepAction,
  actionsCopy: TranslationCatalog['stepInspector']['actions'],
): { verb: string; detail: string } {
  switch (action.type) {
    case 'goto':
      return { verb: actionsCopy.gotoVerb, detail: action.url };
    case 'click':
      return {
        verb: actionsCopy.clickVerb,
        detail: formatLocatorLabel(action.locator, actionsCopy.placeholderPrefix),
      };
    case 'fill':
      return {
        verb: actionsCopy.fillVerb,
        detail: `${formatLocatorLabel(action.locator, actionsCopy.placeholderPrefix)} → ${action.value}`,
      };
    case 'select':
      return {
        verb: actionsCopy.selectVerb,
        detail: `${formatLocatorLabel(action.locator, actionsCopy.placeholderPrefix)} → ${action.value}`,
      };
    case 'press':
      return {
        verb: actionsCopy.pressVerb,
        detail: action.locator
          ? actionsCopy.pressOn(
              action.key,
              formatLocatorLabel(action.locator, actionsCopy.placeholderPrefix),
            )
          : action.key,
      };
    case 'wait':
      return {
        verb: actionsCopy.waitVerb,
        detail: action.locator
          ? actionsCopy.waitFor(formatLocatorLabel(action.locator, actionsCopy.placeholderPrefix))
          : `${action.ms ?? 0}ms`,
      };
    case 'assert': {
      const state = action.state ?? 'visible';
      return {
        verb: actionsCopy.assertVerb,
        detail: actionsCopy.assertDetail(
          state,
          formatLocatorLabel(action.locator, actionsCopy.placeholderPrefix),
          action.textContains,
        ),
      };
    }
    case 'highlight': {
      const target = formatLocatorLabel(action.locator, actionsCopy.placeholderPrefix);
      return {
        verb: actionsCopy.highlightVerb,
        detail: action.label ? `${target} — ${action.label}` : target,
      };
    }
    case 'batch':
      return {
        verb: actionsCopy.batchVerb,
        detail: actionsCopy.batchDetail(
          action.actions.length,
          action.actions.map((sub) => sub.type),
        ),
      };
  }
}

export interface StepInspectorProps {
  session: WalkthroughSessionState;
  diagramModalOpen: boolean;
  onDiagramModalOpenChange: (open: boolean) => void;
  forceNetworkOpen?: boolean;
  onSendErrorToAgent?: (stepIndex: number) => void;
  onClearStepError?: (stepIndex: number) => void;
}

export function StepInspector({
  session,
  diagramModalOpen,
  onDiagramModalOpenChange,
  forceNetworkOpen = false,
  onSendErrorToAgent,
  onClearStepError,
}: StepInspectorProps) {
  const { t } = useI18n();
  const inspectedIndex =
    session.viewingSnapshotIndex !== null
      ? session.viewingSnapshotIndex
      : session.currentStepIndex >= 0
        ? session.currentStepIndex
        : 0;

  const step = session.steps[inspectedIndex];
  const diagramLayout = useMemo(
    () => (step ? resolveStepDiagram(session.plan, inspectedIndex) : null),
    [session.plan, inspectedIndex, step],
  );

  const [diagramOpen, setDiagramOpen] = useState(diagramLayout !== null);
  const [explanationOpen, setExplanationOpen] = useState(false);

  useEffect(() => {
    setExplanationOpen(false);
  }, [step?.spec.id]);

  useEffect(() => {
    setDiagramOpen(diagramLayout !== null);
  }, [step?.spec.id, diagramLayout !== null]);

  if (!step) {
    return (
      <div className="gb-inspector">
        <p className="gb-step-headline">{t.stepInspector.noStepsDefined}</p>
      </div>
    );
  }

  const isPreview =
    session.currentStepIndex === -1 && session.viewingSnapshotIndex === null;

  return (
    <div className="gb-inspector">
      <div className="gb-step-header">
        <span className="gb-step-kicker">
          {t.stepInspector.stepKicker(inspectedIndex + 1, session.steps.length, isPreview)}
        </span>
        <h2 className="gb-step-title">{step.spec.title}</h2>
        <p className="gb-step-headline">{step.spec.headline}</p>
        {(() => {
          const pill = formatActionPill(step.spec.action, t.stepInspector.actions);
          return (
            <div className="gb-action-pill" data-testid="step-action-pill">
              <span className="gb-action-pill-verb">{pill.verb}</span>
              <span className="gb-action-pill-detail" title={pill.detail}>
                {pill.detail}
              </span>
            </div>
          );
        })()}
      </div>

      {step.status === 'failed' || step.error !== undefined ? (
        <div className="gb-error-alert" role="alert">
          <div className="gb-error-alert-text">
            {step.error ?? t.stepInspector.stepExecutionFailed}
          </div>
          <div className="gb-error-actions">
            <button
              type="button"
              className="gb-btn gb-btn--sm gb-btn--danger"
              onClick={() => onSendErrorToAgent?.(inspectedIndex)}
            >
              {t.stepInspector.sendErrorToAgentButton}
            </button>
            <button
              type="button"
              className="gb-btn gb-btn--sm"
              onClick={() => onClearStepError?.(inspectedIndex)}
            >
              {t.stepInspector.clearErrorButton}
            </button>
          </div>
        </div>
      ) : null}

      {diagramLayout ? (
        <div className="gb-drawer" data-tour="flow-diagram">
          <button
            type="button"
            className="gb-drawer-toggle"
            aria-expanded={diagramOpen}
            onClick={() => setDiagramOpen((prev) => !prev)}
          >
            <span>{t.stepInspector.animatedFlowDiagramToggle}</span>
            <span aria-hidden="true">{diagramOpen ? '▾' : '▸'}</span>
          </button>

          {diagramOpen ? (
            <div className="gb-drawer-body">
              <FlowDiagram
                layout={diagramLayout}
                modalOpen={diagramModalOpen}
                onModalOpenChange={onDiagramModalOpenChange}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      <NetworkDrawer step={step} forceOpen={forceNetworkOpen} />

      <div className="gb-drawer">
        <button
          type="button"
          className="gb-drawer-toggle"
          aria-expanded={explanationOpen}
          onClick={() => setExplanationOpen((prev) => !prev)}
        >
          <span>{t.stepInspector.writtenExplanationToggle}</span>
          <span aria-hidden="true">{explanationOpen ? '▾' : '▸'}</span>
        </button>

        {explanationOpen ? (
          <div className="gb-drawer-body">
            <p className="gb-explanation-text">
              {step.spec.explanation ?? t.stepInspector.noWrittenExplanation}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

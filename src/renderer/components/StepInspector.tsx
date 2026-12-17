import { useEffect, useMemo, useState } from 'react';
import { resolveStepDiagram } from '../../core/diagram.js';
import type { ElementLocator, StepAction, WalkthroughSessionState } from '../../core/types.js';
import { FlowDiagram } from './FlowDiagram.js';
import { NetworkDrawer } from './NetworkDrawer.js';

function formatLocatorLabel(locator: ElementLocator): string {
  switch (locator.by) {
    case 'role':
      return locator.name ? `${locator.role} "${locator.name}"` : locator.role;
    case 'label':
      return `"${locator.label}"`;
    case 'placeholder':
      return `placeholder "${locator.placeholder}"`;
    case 'text':
      return `"${locator.text}"`;
    case 'testId':
      return `[data-testid="${locator.testId}"]`;
    case 'css':
      return locator.selector;
  }
}

function formatActionPill(action: StepAction): { verb: string; detail: string } {
  switch (action.type) {
    case 'goto':
      return { verb: 'Go to', detail: action.url };
    case 'click':
      return { verb: 'Click', detail: formatLocatorLabel(action.locator) };
    case 'fill':
      return {
        verb: 'Fill',
        detail: `${formatLocatorLabel(action.locator)} → ${action.value}`,
      };
    case 'select':
      return {
        verb: 'Select',
        detail: `${formatLocatorLabel(action.locator)} → ${action.value}`,
      };
    case 'press':
      return {
        verb: 'Press',
        detail: action.locator
          ? `${action.key} on ${formatLocatorLabel(action.locator)}`
          : action.key,
      };
    case 'wait':
      return {
        verb: 'Wait',
        detail: action.locator
          ? `for ${formatLocatorLabel(action.locator)}`
          : `${action.ms ?? 0}ms`,
      };
    case 'assert': {
      const state = action.state ?? 'visible';
      const suffix = action.textContains ? ` containing "${action.textContains}"` : '';
      return {
        verb: 'Assert',
        detail: `${state} ${formatLocatorLabel(action.locator)}${suffix}`,
      };
    }
    case 'highlight':
      return {
        verb: 'Highlight',
        detail: action.label
          ? `${formatLocatorLabel(action.locator)} — ${action.label}`
          : formatLocatorLabel(action.locator),
      };
  }
}

export interface StepInspectorProps {
  session: WalkthroughSessionState;
  diagramModalOpen: boolean;
  onDiagramModalOpenChange: (open: boolean) => void;
  onSendErrorToAgent?: (stepIndex: number) => void;
  onClearStepError?: (stepIndex: number) => void;
}

export function StepInspector({
  session,
  diagramModalOpen,
  onDiagramModalOpenChange,
  onSendErrorToAgent,
  onClearStepError,
}: StepInspectorProps) {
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
        <p className="gb-step-headline">No walkthrough steps defined.</p>
      </div>
    );
  }

  return (
    <div className="gb-inspector">
      <div className="gb-step-header">
        <span className="gb-step-kicker">
          Step {inspectedIndex + 1} of {session.steps.length}
          {session.currentStepIndex === -1 && session.viewingSnapshotIndex === null
            ? ' · Preview'
            : ''}
        </span>
        <h2 className="gb-step-title">{step.spec.title}</h2>
        <p className="gb-step-headline">{step.spec.headline}</p>
        {(() => {
          const pill = formatActionPill(step.spec.action);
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
            {step.error ?? 'Step execution failed.'}
          </div>
          <div className="gb-error-actions">
            <button
              type="button"
              className="gb-btn gb-btn--sm gb-btn--danger"
              onClick={() => onSendErrorToAgent?.(inspectedIndex)}
            >
              Send error to agent
            </button>
            <button
              type="button"
              className="gb-btn gb-btn--sm"
              onClick={() => onClearStepError?.(inspectedIndex)}
            >
              Clear error
            </button>
          </div>
        </div>
      ) : null}

      {diagramLayout ? (
        <div className="gb-drawer">
          <button
            type="button"
            className="gb-drawer-toggle"
            aria-expanded={diagramOpen}
            onClick={() => setDiagramOpen((prev) => !prev)}
          >
            <span>Animated Flow Diagram</span>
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

      <NetworkDrawer step={step} />

      <div className="gb-drawer">
        <button
          type="button"
          className="gb-drawer-toggle"
          aria-expanded={explanationOpen}
          onClick={() => setExplanationOpen((prev) => !prev)}
        >
          <span>Written Explanation</span>
          <span aria-hidden="true">{explanationOpen ? '▾' : '▸'}</span>
        </button>

        {explanationOpen ? (
          <div className="gb-drawer-body">
            <p className="gb-explanation-text">
              {step.spec.explanation ?? 'No detailed written explanation for this step.'}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

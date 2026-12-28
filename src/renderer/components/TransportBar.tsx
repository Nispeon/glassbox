import { useEffect, useRef } from 'react';
import type { WalkthroughSessionState } from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import { StepStatusIcon } from './Icons.js';

export interface TransportBarProps {
  session: WalkthroughSessionState;
  onSelectSnapshot: (stepIndex: number) => void;
  onReturnToLive: () => void;
  onRunNextStep: () => void;
  onReplayFromStart: () => void;
}

export function TransportBar({
  session,
  onSelectSnapshot,
  onReturnToLive,
  onRunNextStep,
  onReplayFromStart,
}: TransportBarProps) {
  const { t } = useI18n();
  const isRunning = session.steps.some((step) => step.status === 'running');
  const canRunNext = !isRunning && session.currentStepIndex < session.steps.length - 1;
  const canReplay = !isRunning && session.steps.length > 0;
  const pillRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const focusedStepIndex =
    session.viewingSnapshotIndex !== null
      ? session.viewingSnapshotIndex
      : session.currentStepIndex;

  useEffect(() => {
    if (focusedStepIndex < 0) return;
    const activePill = pillRefs.current[focusedStepIndex];
    if (activePill && typeof activePill.scrollIntoView === 'function') {
      activePill.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [focusedStepIndex]);

  return (
    <div className="gb-transport" data-tour="transport-bar">
      <div className="gb-step-pills" role="list" aria-label={t.transport.stepsAriaLabel}>
        {session.steps.map((step, index) => {
          const isViewingSnapshot = session.viewingSnapshotIndex === index;
          const isCurrentLive =
            session.viewingSnapshotIndex === null && session.currentStepIndex === index;
          const isLiveStepWhileViewingSnapshot =
            session.viewingSnapshotIndex !== null && session.currentStepIndex === index;
          const canClick =
            step.snapshot !== undefined || index === session.currentStepIndex;

          const pillClass = [
            'gb-step-pill',
            isCurrentLive ? 'gb-step-pill--active' : '',
            isViewingSnapshot ? 'gb-step-pill--snapshot' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button
              key={step.spec.id}
              ref={(el) => {
                pillRefs.current[index] = el;
              }}
              type="button"
              className={pillClass}
              disabled={!canClick}
              aria-current={isViewingSnapshot || isCurrentLive ? 'step' : undefined}
              onClick={() => {
                if (isLiveStepWhileViewingSnapshot || isCurrentLive) {
                  onReturnToLive();
                  return;
                }
                if (step.snapshot !== undefined) {
                  onSelectSnapshot(index);
                }
              }}
            >
              <span
                className={`gb-step-dot gb-step-dot--${step.status}`}
                aria-hidden="true"
              >
                <StepStatusIcon status={step.status} size={13} />
              </span>
              <span>
                {index + 1}. {step.spec.title}
              </span>
            </button>
          );
        })}
      </div>

      <div className="gb-transport-actions">
        <button
          type="button"
          className="gb-btn gb-btn--sm gb-btn--primary"
          data-tour="run-next-step"
          disabled={!canRunNext}
          onClick={onRunNextStep}
        >
          {t.transport.runNextStepButton}
        </button>
        <button
          type="button"
          className="gb-btn gb-btn--sm"
          disabled={!canReplay}
          onClick={onReplayFromStart}
        >
          {t.transport.replayFromStartButton}
        </button>
      </div>
    </div>
  );
}

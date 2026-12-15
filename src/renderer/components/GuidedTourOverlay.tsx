import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/context.js';
import type { GuidedTourStep } from './demo-tour-steps.js';

export interface GuidedTourOverlayProps {
  open: boolean;
  steps: GuidedTourStep[];
  stepIndex: number;
  onStepIndexChange: (index: number) => void;
  onClose: () => void;
  onQuickAction?: (message: string) => void;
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

interface CutoutRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

interface PopoverPosition {
  left: number;
  top: number;
  placement: 'right' | 'left' | 'bottom' | 'top' | 'center-bottom';
}

const CUTOUT_PADDING = 8;
const VIEWPORT_EDGE_PAD = 4;
const POPOVER_MARGIN = 12;
const POPOVER_GAP = 14;
const POPOVER_MAX_WIDTH = 340;
const DEFAULT_POPOVER_HEIGHT = 220;

function getViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 760 };
  }
  return {
    width: window.innerWidth || 1280,
    height: window.innerHeight || 760,
  };
}

function measureTargetCutout(selector: string): CutoutRect | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector(selector);
  if (!el) return null;

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  let visibleLeft = rect.left;
  let visibleTop = rect.top;
  let visibleRight = rect.right;
  let visibleBottom = rect.bottom;

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    let parent = el.parentElement;
    while (parent && parent !== document.body && parent !== document.documentElement) {
      const style = window.getComputedStyle(parent);
      const clipsX =
        style.overflowX === 'auto' ||
        style.overflowX === 'scroll' ||
        style.overflowX === 'hidden' ||
        style.overflowX === 'clip';
      const clipsY =
        style.overflowY === 'auto' ||
        style.overflowY === 'scroll' ||
        style.overflowY === 'hidden' ||
        style.overflowY === 'clip';

      if (clipsX || clipsY) {
        const parentRect = parent.getBoundingClientRect();
        if (parentRect.width > 0 && parentRect.height > 0) {
          if (clipsX) {
            visibleLeft = Math.max(visibleLeft, parentRect.left);
            visibleRight = Math.min(visibleRight, parentRect.right);
          }
          if (clipsY) {
            visibleTop = Math.max(visibleTop, parentRect.top);
            visibleBottom = Math.min(visibleBottom, parentRect.bottom);
          }
        }
      }
      parent = parent.parentElement;
    }
  }

  const viewport = getViewportSize();
  const left = Math.max(VIEWPORT_EDGE_PAD, Math.round(visibleLeft - CUTOUT_PADDING));
  const top = Math.max(VIEWPORT_EDGE_PAD, Math.round(visibleTop - CUTOUT_PADDING));
  const right = Math.min(viewport.width - VIEWPORT_EDGE_PAD, Math.round(visibleRight + CUTOUT_PADDING));
  const bottom = Math.min(viewport.height - VIEWPORT_EDGE_PAD, Math.round(visibleBottom + CUTOUT_PADDING));
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);

  if (width <= 0 || height <= 0) {
    return null;
  }

  return { left, top, width, height, right, bottom };
}

function computePopoverPosition(
  cutout: CutoutRect | null,
  popoverWidth: number,
  popoverHeight: number,
): PopoverPosition {
  const viewport = getViewportSize();
  const maxLeft = Math.max(POPOVER_MARGIN, viewport.width - POPOVER_MARGIN - popoverWidth);
  const maxTop = Math.max(POPOVER_MARGIN, viewport.height - POPOVER_MARGIN - popoverHeight);

  const clampLeft = (val: number) => Math.max(POPOVER_MARGIN, Math.min(maxLeft, Math.round(val)));
  const clampTop = (val: number) => Math.max(POPOVER_MARGIN, Math.min(maxTop, Math.round(val)));

  if (!cutout) {
    return {
      left: clampLeft((viewport.width - popoverWidth) / 2),
      top: clampTop(viewport.height - POPOVER_MARGIN - popoverHeight - 24),
      placement: 'center-bottom',
    };
  }

  const spaceRight = viewport.width - POPOVER_MARGIN - (cutout.right + POPOVER_GAP);
  const spaceLeft = cutout.left - POPOVER_GAP - POPOVER_MARGIN;
  const spaceBottom = viewport.height - POPOVER_MARGIN - (cutout.bottom + POPOVER_GAP);
  const spaceTop = cutout.top - POPOVER_GAP - POPOVER_MARGIN;

  const candidates: Array<{
    side: 'right' | 'left' | 'bottom' | 'top';
    fits: boolean;
    surplus: number;
  }> = [
    { side: 'right', fits: spaceRight >= popoverWidth, surplus: spaceRight - popoverWidth },
    { side: 'left', fits: spaceLeft >= popoverWidth, surplus: spaceLeft - popoverWidth },
    { side: 'bottom', fits: spaceBottom >= popoverHeight, surplus: spaceBottom - popoverHeight },
    { side: 'top', fits: spaceTop >= popoverHeight, surplus: spaceTop - popoverHeight },
  ];

  const fitting = candidates.filter((c) => c.fits);
  if (fitting.length === 0) {
    return {
      left: clampLeft((viewport.width - popoverWidth) / 2),
      top: clampTop(viewport.height - POPOVER_MARGIN - popoverHeight),
      placement: 'center-bottom',
    };
  }

  fitting.sort((a, b) => b.surplus - a.surplus);
  const best = fitting[0]!.side;

  const centeredAlongX = clampLeft(cutout.left + (cutout.width - popoverWidth) / 2);
  const centeredAlongY = clampTop(cutout.top + (cutout.height - popoverHeight) / 2);

  switch (best) {
    case 'right':
      return {
        left: clampLeft(cutout.right + POPOVER_GAP),
        top: centeredAlongY,
        placement: 'right',
      };
    case 'left':
      return {
        left: clampLeft(cutout.left - POPOVER_GAP - popoverWidth),
        top: centeredAlongY,
        placement: 'left',
      };
    case 'bottom':
      return {
        left: centeredAlongX,
        top: clampTop(cutout.bottom + POPOVER_GAP),
        placement: 'bottom',
      };
    case 'top':
      return {
        left: centeredAlongX,
        top: clampTop(cutout.top - POPOVER_GAP - popoverHeight),
        placement: 'top',
      };
  }
}

export function GuidedTourOverlay({
  open,
  steps,
  stepIndex,
  onStepIndexChange,
  onClose,
  onQuickAction,
}: GuidedTourOverlayProps) {
  const { t } = useI18n();
  const maskId = useId();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const scrolledStepRef = useRef<string | null>(null);

  const safeIndex = steps.length > 0 ? Math.min(Math.max(0, stepIndex), steps.length - 1) : 0;
  const activeStep = open && steps.length > 0 ? steps[safeIndex] : undefined;

  const [cutout, setCutout] = useState<CutoutRect | null>(null);
  const [popoverSize, setPopoverSize] = useState<{ width: number; height: number }>({
    width: POPOVER_MAX_WIDTH,
    height: DEFAULT_POPOVER_HEIGHT,
  });

  const measureAndSync = useCallback(
    (allowScrollIntoView: boolean) => {
      if (!open || !activeStep) {
        setCutout(null);
        return;
      }

      const el = typeof document !== 'undefined' ? document.querySelector(activeStep.targetSelector) : null;
      if (el && allowScrollIntoView && scrolledStepRef.current !== activeStep.id) {
        scrolledStepRef.current = activeStep.id;
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }

      setCutout(measureTargetCutout(activeStep.targetSelector));

      const card = popoverRef.current;
      if (card) {
        const viewport = getViewportSize();
        const width = Math.min(
          POPOVER_MAX_WIDTH,
          Math.max(220, viewport.width - POPOVER_MARGIN * 2),
          card.offsetWidth || POPOVER_MAX_WIDTH,
        );
        const height = card.offsetHeight || DEFAULT_POPOVER_HEIGHT;
        setPopoverSize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        );
      }
    },
    [open, activeStep],
  );

  useEffect(() => {
    if (!open) {
      scrolledStepRef.current = null;
    }
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !activeStep) {
      setCutout(null);
      return;
    }

    measureAndSync(true);

    let raf1 = 0;
    let raf2 = 0;
    if (typeof requestAnimationFrame === 'function') {
      raf1 = requestAnimationFrame(() => {
        measureAndSync(true);
        raf2 = requestAnimationFrame(() => {
          measureAndSync(false);
        });
      });
    }

    const handleViewportChange = () => {
      measureAndSync(false);
    };

    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        measureAndSync(false);
      });
      const targetEl = document.querySelector(activeStep.targetSelector);
      if (targetEl) {
        observer.observe(targetEl);
      }
      if (document.body) {
        observer.observe(document.body);
      }
      if (popoverRef.current) {
        observer.observe(popoverRef.current);
      }
    }

    return () => {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      }
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
      observer?.disconnect();
    };
  }, [open, activeStep, measureAndSync]);

  useEffect(() => {
    if (!open || !activeStep) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        if (safeIndex < steps.length - 1) {
          onStepIndexChange(safeIndex + 1);
        } else {
          onClose();
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        if (safeIndex > 0) {
          onStepIndexChange(safeIndex - 1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, activeStep, safeIndex, steps.length, onStepIndexChange, onClose]);

  if (!open || !activeStep) {
    return null;
  }

  const isFirstStep = safeIndex === 0;
  const isLastStep = safeIndex === steps.length - 1;
  const viewport = getViewportSize();
  const effectiveWidth = Math.min(
    POPOVER_MAX_WIDTH,
    Math.max(220, viewport.width - POPOVER_MARGIN * 2),
  );
  const popoverPos = computePopoverPosition(cutout, effectiveWidth, popoverSize.height);

  return (
    <div
      className="gb-tour-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t.tour.dialogAriaLabel}
      data-tour-step={activeStep.id}
    >
      <svg
        className="gb-tour-backdrop"
        width="100%"
        height="100%"
        aria-hidden="true"
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {cutout ? (
              <rect
                x={cutout.left}
                y={cutout.top}
                width={cutout.width}
                height={cutout.height}
                rx={10}
                ry={10}
                fill="black"
              />
            ) : null}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(3, 9, 15, 0.74)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {cutout ? (
        <>
          <div
            className="gb-tour-shield"
            data-tour-shield="top"
            aria-hidden="true"
            style={{ left: 0, top: 0, right: 0, height: `${cutout.top}px` }}
            onClick={onClose}
          />
          <div
            className="gb-tour-shield"
            data-tour-shield="bottom"
            aria-hidden="true"
            style={{ left: 0, top: `${cutout.bottom}px`, right: 0, bottom: 0 }}
            onClick={onClose}
          />
          <div
            className="gb-tour-shield"
            data-tour-shield="left"
            aria-hidden="true"
            style={{
              left: 0,
              top: `${cutout.top}px`,
              width: `${cutout.left}px`,
              height: `${cutout.height}px`,
            }}
            onClick={onClose}
          />
          <div
            className="gb-tour-shield"
            data-tour-shield="right"
            aria-hidden="true"
            style={{
              left: `${cutout.right}px`,
              top: `${cutout.top}px`,
              right: 0,
              height: `${cutout.height}px`,
            }}
            onClick={onClose}
          />
        </>
      ) : (
        <div
          className="gb-tour-shield"
          data-tour-shield="full"
          aria-hidden="true"
          style={{ inset: 0 }}
          onClick={onClose}
        />
      )}

      {cutout ? (
        <div
          className="gb-tour-cutout-frame"
          aria-hidden="true"
          style={{
            left: `${cutout.left}px`,
            top: `${cutout.top}px`,
            width: `${cutout.width}px`,
            height: `${cutout.height}px`,
          }}
        />
      ) : null}

      <div
        ref={popoverRef}
        className="gb-tour-popover"
        data-placement={popoverPos.placement}
        style={{
          left: `${popoverPos.left}px`,
          top: `${popoverPos.top}px`,
          width: `${effectiveWidth}px`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gb-tour-popover-header">
          <span className="gb-tour-kicker-group">
            <span className="gb-tour-kicker">
              {t.tour.stepKicker(safeIndex + 1, steps.length)}
            </span>
            {activeStep.interactive ? (
              <span className="gb-tour-try-badge">{t.tour.tryItBadge}</span>
            ) : null}
          </span>
          <button
            type="button"
            className="gb-tour-close"
            aria-label={t.tour.closeAriaLabel}
            title={t.tour.closeTitle}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <h3 className="gb-tour-title">{activeStep.title}</h3>
        <p className="gb-tour-body">{activeStep.description}</p>

        {activeStep.quickActionMessage && onQuickAction ? (
          <div className="gb-tour-quick-action">
            <button
              type="button"
              className="gb-btn gb-btn--sm gb-tour-quick-action-btn"
              onClick={() => onQuickAction(activeStep.quickActionMessage!)}
            >
              {t.tour.quickActionTestInvalidPromo}
            </button>
          </div>
        ) : null}

        <div className="gb-tour-footer">
          <div className="gb-tour-dots" role="tablist" aria-label={t.tour.stepsTablistAriaLabel}>
            {steps.map((step, idx) => (
              <button
                key={step.id}
                type="button"
                className={`gb-tour-dot ${idx === safeIndex ? 'gb-tour-dot--active' : ''}`}
                aria-label={t.tour.goToStepAriaLabel(idx + 1, step.title)}
                aria-current={idx === safeIndex ? 'step' : undefined}
                onClick={() => onStepIndexChange(idx)}
              />
            ))}
          </div>

          <div className="gb-tour-actions">
            <button type="button" className="gb-btn gb-btn--sm" onClick={onClose}>
              {t.tour.skipTourButton}
            </button>
            <button
              type="button"
              className="gb-btn gb-btn--sm"
              disabled={isFirstStep}
              onClick={() => {
                if (!isFirstStep) {
                  onStepIndexChange(safeIndex - 1);
                }
              }}
            >
              {t.tour.backButton}
            </button>
            <button
              type="button"
              className="gb-btn gb-btn--sm gb-btn--primary"
              onClick={() => {
                if (isLastStep) {
                  onClose();
                } else {
                  onStepIndexChange(safeIndex + 1);
                }
              }}
            >
              {isLastStep ? t.tour.finishButton : t.tour.nextButton}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

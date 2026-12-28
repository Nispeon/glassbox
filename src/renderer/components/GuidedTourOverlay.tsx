import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/context.js';
import { SUPPORTED_LOCALES } from '../i18n/types.js';
import type { GuidedTourStep } from './demo-tour-steps.js';
import { CloseIcon } from './Icons.js';

export interface GuidedTourOverlayProps {
  open: boolean;
  steps: GuidedTourStep[];
  stepIndex: number;
  onStepIndexChange: (index: number) => void;
  onClose: () => void;
  onQuickAction?: (message: string) => void;
  statusHint?: string | null;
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

interface MeasuredCutout {
  cutout: CutoutRect;
  raw: { left: number; top: number; right: number; bottom: number };
}

interface PopoverPosition {
  left: number;
  top: number;
  placement: 'right' | 'left' | 'bottom' | 'top' | 'bottom-right' | 'center-bottom';
}

const CUTOUT_PADDING = 8;
const CUTOUT_RADIUS = 8;
const CUTOUT_MIN_GAP = 2;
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

function measureTargetCutout(selector: string): MeasuredCutout | null {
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

  return {
    cutout: { left, top, width, height, right, bottom },
    raw: {
      left: visibleLeft,
      top: visibleTop,
      right: visibleRight,
      bottom: visibleBottom,
    },
  };
}

function rectsOverlap(a: CutoutRect, b: CutoutRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function measureStepCutouts(step: GuidedTourStep): CutoutRect[] {
  const primary = measureTargetCutout(step.targetSelector);
  const secondary = step.secondaryTargetSelector
    ? measureTargetCutout(step.secondaryTargetSelector)
    : null;

  if (!primary && !secondary) return [];
  if (primary && !secondary) return [primary.cutout];
  if (!primary && secondary) return [secondary.cutout];
  if (!primary || !secondary) return [];

  const a: CutoutRect = { ...primary.cutout };
  const b: CutoutRect = { ...secondary.cutout };

  // Keep cutouts disjoint so SVG fillRule="evenodd" never inverts an overlapping sliver.
  if (rectsOverlap(a, b)) {
    if (primary.raw.right <= secondary.raw.left) {
      const mid = Math.round((primary.raw.right + secondary.raw.left) / 2);
      a.right = Math.min(a.right, mid - Math.ceil(CUTOUT_MIN_GAP / 2));
      b.left = Math.max(b.left, mid + Math.ceil(CUTOUT_MIN_GAP / 2));
    } else if (secondary.raw.right <= primary.raw.left) {
      const mid = Math.round((secondary.raw.right + primary.raw.left) / 2);
      b.right = Math.min(b.right, mid - Math.ceil(CUTOUT_MIN_GAP / 2));
      a.left = Math.max(a.left, mid + Math.ceil(CUTOUT_MIN_GAP / 2));
    } else if (primary.raw.bottom <= secondary.raw.top) {
      const mid = Math.round((primary.raw.bottom + secondary.raw.top) / 2);
      a.bottom = Math.min(a.bottom, mid - Math.ceil(CUTOUT_MIN_GAP / 2));
      b.top = Math.max(b.top, mid + Math.ceil(CUTOUT_MIN_GAP / 2));
    } else if (secondary.raw.bottom <= primary.raw.top) {
      const mid = Math.round((secondary.raw.bottom + primary.raw.top) / 2);
      b.bottom = Math.min(b.bottom, mid - Math.ceil(CUTOUT_MIN_GAP / 2));
      a.top = Math.max(a.top, mid + Math.ceil(CUTOUT_MIN_GAP / 2));
    }

    a.width = Math.max(0, a.right - a.left);
    a.height = Math.max(0, a.bottom - a.top);
    b.width = Math.max(0, b.right - b.left);
    b.height = Math.max(0, b.bottom - b.top);
  }

  const results: CutoutRect[] = [];
  if (a.width > 0 && a.height > 0) results.push(a);
  if (b.width > 0 && b.height > 0 && !rectsOverlap(a, b)) results.push(b);
  return results;
}

function roundedRectSubpath(rect: CutoutRect, radius = CUTOUT_RADIUS): string {
  const r = Math.max(0, Math.min(radius, rect.width / 2, rect.height / 2));
  const x = rect.left;
  const y = rect.top;
  const w = rect.width;
  const h = rect.height;

  if (r === 0) {
    return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
  }

  return [
    `M ${x + r} ${y}`,
    `H ${x + w - r}`,
    `A ${r} ${r} 0 0 1 ${x + w} ${y + r}`,
    `V ${y + h - r}`,
    `A ${r} ${r} 0 0 1 ${x + w - r} ${y + h}`,
    `H ${x + r}`,
    `A ${r} ${r} 0 0 1 ${x} ${y + h - r}`,
    `V ${y + r}`,
    `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
    'Z',
  ].join(' ');
}

function buildEvenOddBackdropPath(
  viewportWidth: number,
  viewportHeight: number,
  cutouts: CutoutRect[],
): string {
  const outer = `M 0 0 H ${viewportWidth} V ${viewportHeight} H 0 Z`;
  if (cutouts.length === 0) {
    return outer;
  }
  return [outer, ...cutouts.map((rect) => roundedRectSubpath(rect))].join(' ');
}

function computeOverlapArea(
  rect: { left: number; top: number; right: number; bottom: number },
  cutouts: CutoutRect[],
): number {
  let area = 0;
  for (const cutout of cutouts) {
    const ix = Math.max(0, Math.min(rect.right, cutout.right) - Math.max(rect.left, cutout.left));
    const iy = Math.max(0, Math.min(rect.bottom, cutout.bottom) - Math.max(rect.top, cutout.top));
    area += ix * iy;
  }
  return area;
}

function computePopoverPosition(
  cutouts: CutoutRect[],
  popoverWidth: number,
  popoverHeight: number,
): PopoverPosition {
  const viewport = getViewportSize();
  const maxLeft = Math.max(POPOVER_MARGIN, viewport.width - POPOVER_MARGIN - popoverWidth);
  const maxTop = Math.max(POPOVER_MARGIN, viewport.height - POPOVER_MARGIN - popoverHeight);

  const clampLeft = (val: number) => Math.max(POPOVER_MARGIN, Math.min(maxLeft, Math.round(val)));
  const clampTop = (val: number) => Math.max(POPOVER_MARGIN, Math.min(maxTop, Math.round(val)));

  const primary = cutouts[0];
  if (!primary) {
    return {
      left: clampLeft((viewport.width - popoverWidth) / 2),
      top: clampTop(viewport.height - POPOVER_MARGIN - popoverHeight - 24),
      placement: 'center-bottom',
    };
  }

  const spaceRight = viewport.width - POPOVER_MARGIN - (primary.right + POPOVER_GAP);
  const spaceLeft = primary.left - POPOVER_GAP - POPOVER_MARGIN;
  const spaceBottom = viewport.height - POPOVER_MARGIN - (primary.bottom + POPOVER_GAP);
  const spaceTop = primary.top - POPOVER_GAP - POPOVER_MARGIN;

  const centeredAlongX = clampLeft(primary.left + (primary.width - popoverWidth) / 2);
  const rightAlignedAlongX = clampLeft(primary.right - popoverWidth);
  const leftAlignedAlongX = clampLeft(primary.left);
  const centeredAlongY = clampTop(primary.top + (primary.height - popoverHeight) / 2);

  const pickBestHorizontalX = (topVal: number): number => {
    const options = [centeredAlongX, rightAlignedAlongX, leftAlignedAlongX];
    let bestX = centeredAlongX;
    let bestOverlap = Infinity;
    for (const x of options) {
      const overlap = computeOverlapArea(
        { left: x, top: topVal, right: x + popoverWidth, bottom: topVal + popoverHeight },
        cutouts,
      );
      if (overlap < bestOverlap) {
        bestOverlap = overlap;
        bestX = x;
      }
    }
    return bestX;
  };

  const bottomTop = clampTop(primary.bottom + POPOVER_GAP);
  const topTop = clampTop(primary.top - POPOVER_GAP - popoverHeight);

  const candidates: Array<{
    side: 'right' | 'left' | 'bottom' | 'top';
    fits: boolean;
    surplus: number;
    left: number;
    top: number;
    overlapArea: number;
  }> = [
    {
      side: 'right' as const,
      fits: spaceRight >= popoverWidth,
      surplus: spaceRight - popoverWidth,
      left: clampLeft(primary.right + POPOVER_GAP),
      top: centeredAlongY,
    },
    {
      side: 'left' as const,
      fits: spaceLeft >= popoverWidth,
      surplus: spaceLeft - popoverWidth,
      left: clampLeft(primary.left - POPOVER_GAP - popoverWidth),
      top: centeredAlongY,
    },
    {
      side: 'bottom' as const,
      fits: spaceBottom >= popoverHeight,
      surplus: spaceBottom - popoverHeight,
      left: pickBestHorizontalX(bottomTop),
      top: bottomTop,
    },
    {
      side: 'top' as const,
      fits: spaceTop >= popoverHeight,
      surplus: spaceTop - popoverHeight,
      left: pickBestHorizontalX(topTop),
      top: topTop,
    },
  ].map((candidate) => ({
    ...candidate,
    overlapArea: computeOverlapArea(
      {
        left: candidate.left,
        top: candidate.top,
        right: candidate.left + popoverWidth,
        bottom: candidate.top + popoverHeight,
      },
      cutouts,
    ),
  }));

  const clearFitting = candidates.filter((c) => c.fits && c.overlapArea === 0);
  if (clearFitting.length > 0) {
    clearFitting.sort((a, b) => b.surplus - a.surplus);
    const best = clearFitting[0]!;
    return {
      left: best.left,
      top: best.top,
      placement: best.side,
    };
  }

  return {
    left: clampLeft(viewport.width - POPOVER_MARGIN - popoverWidth),
    top: clampTop(viewport.height - POPOVER_MARGIN - popoverHeight),
    placement: 'bottom-right',
  };
}

export function GuidedTourOverlay({
  open,
  steps,
  stepIndex,
  onStepIndexChange,
  onClose,
  onQuickAction,
  statusHint,
}: GuidedTourOverlayProps) {
  const { locale, setLocale, t } = useI18n();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const scrolledStepRef = useRef<string | null>(null);

  const safeIndex = steps.length > 0 ? Math.min(Math.max(0, stepIndex), steps.length - 1) : 0;
  const activeStep = open && steps.length > 0 ? steps[safeIndex] : undefined;

  const [cutouts, setCutouts] = useState<CutoutRect[]>([]);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() =>
    getViewportSize(),
  );
  const [popoverSize, setPopoverSize] = useState<{ width: number; height: number }>({
    width: POPOVER_MAX_WIDTH,
    height: DEFAULT_POPOVER_HEIGHT,
  });

  const measureAndSync = useCallback(
    (allowScrollIntoView: boolean) => {
      if (!open || !activeStep) {
        setCutouts([]);
        return;
      }

      const el =
        typeof document !== 'undefined' ? document.querySelector(activeStep.targetSelector) : null;
      if (el && allowScrollIntoView && scrolledStepRef.current !== activeStep.id) {
        scrolledStepRef.current = activeStep.id;
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }

      const viewport = getViewportSize();
      setViewportSize((prev) =>
        prev.width === viewport.width && prev.height === viewport.height ? prev : viewport,
      );
      setCutouts(measureStepCutouts(activeStep));

      const card = popoverRef.current;
      if (card) {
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
      setCutouts([]);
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
      if (activeStep.secondaryTargetSelector) {
        const secondaryEl = document.querySelector(activeStep.secondaryTargetSelector);
        if (secondaryEl) {
          observer.observe(secondaryEl);
        }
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
  const effectiveWidth = Math.min(
    POPOVER_MAX_WIDTH,
    Math.max(220, viewportSize.width - POPOVER_MARGIN * 2),
  );
  const popoverPos = computePopoverPosition(cutouts, effectiveWidth, popoverSize.height);
  const backdropPath = buildEvenOddBackdropPath(
    viewportSize.width,
    viewportSize.height,
    cutouts,
  );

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
        width={viewportSize.width}
        height={viewportSize.height}
        viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        style={{ pointerEvents: 'none' }}
      >
        <path
          data-testid="guided-tour-backdrop"
          d={backdropPath}
          fill="rgba(3, 9, 15, 0.74)"
          fillRule="evenodd"
          style={{ pointerEvents: 'fill', cursor: 'pointer' }}
          onClick={onClose}
        />
      </svg>

      {cutouts.map((rect, idx) => (
        <div
          key={`${activeStep.id}-cutout-${idx}`}
          className="gb-tour-cutout"
          aria-hidden="true"
          style={{
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
        />
      ))}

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
            <CloseIcon size={14} />
          </button>
        </div>

        <h3 className="gb-tour-title">{activeStep.title}</h3>
        <p className="gb-tour-body">{activeStep.description}</p>

        {activeStep.id === 'language' ? (
          <div
            className="gb-tour-lang-pills"
            role="group"
            aria-label={t.tour.languagePickerAriaLabel}
          >
            {SUPPORTED_LOCALES.map((code) => (
              <button
                key={code}
                type="button"
                className={`gb-tour-lang-pill ${
                  locale === code ? 'gb-tour-lang-pill--active' : ''
                }`}
                aria-pressed={locale === code}
                onClick={() => setLocale(code)}
              >
                {t.localeNames[code]}
              </button>
            ))}
          </div>
        ) : null}

        {statusHint ? (
          <div className="gb-tour-status-hint" role="status" aria-live="polite">
            {statusHint}
          </div>
        ) : null}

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

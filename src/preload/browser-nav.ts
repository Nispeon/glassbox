import { ipcRenderer } from 'electron';
import {
  createTrackpadSwipeTracker,
  mapMouseButtonToNavAction,
  type TrackpadSwipeIndicator,
} from '../core/navigation-gestures.js';

const MOUSE_DEDUP_WINDOW_MS = 80;
const PILL_IDLE_HIDE_MS = 360;
const PRELOAD_INERTIA_WINDOW_MS = 250;

const tracker = createTrackpadSwipeTracker();

let loadedAt = performance.now();
let firstWheelSeen = false;
let lastMouseNavAt = 0;
let pillEl: HTMLDivElement | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;

function ensurePill(): HTMLDivElement | null {
  const root = document.documentElement ?? document.body;
  if (!root) return null;

  if (pillEl && pillEl.isConnected) {
    return pillEl;
  }

  const el = document.createElement('div');
  el.setAttribute('data-glassbox-nav-pill', 'true');
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    top: '50%',
    left: '14px',
    right: 'auto',
    width: '40px',
    height: '40px',
    borderRadius: '999px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(14, 165, 233, 0.92)',
    border: '1px solid rgba(56, 189, 248, 0.85)',
    boxShadow: '0 6px 22px rgba(2, 132, 199, 0.45), 0 0 0 3px rgba(56, 189, 248, 0.22)',
    color: '#ffffff',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
    fontSize: '18px',
    fontWeight: '700',
    lineHeight: '1',
    pointerEvents: 'none',
    userSelect: 'none',
    zIndex: '2147483647',
    opacity: '0',
    transform: 'translateY(-50%) scale(0.88)',
    transition: 'opacity 150ms ease, transform 90ms ease-out',
  });
  root.appendChild(el);
  pillEl = el;
  return el;
}

function hidePill(): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  if (!pillEl) return;
  pillEl.style.opacity = '0';
  pillEl.style.transform = 'translateY(-50%) scale(0.88)';
}

function renderIndicator(indicator: TrackpadSwipeIndicator | null): void {
  if (!indicator) {
    hidePill();
    return;
  }

  const el = ensurePill();
  if (!el) return;

  if (hideTimer !== null) {
    clearTimeout(hideTimer);
  }

  const isBack = indicator.direction === 'back';
  el.textContent = isBack ? '←' : '→';
  el.style.left = isBack ? '14px' : 'auto';
  el.style.right = isBack ? 'auto' : '14px';

  const slideOffset = (isBack ? -12 : 12) * (1 - indicator.progress);
  const scale = 0.88 + 0.14 * indicator.progress;
  el.style.opacity = (0.35 + 0.65 * indicator.progress).toFixed(3);
  el.style.transform = `translateY(-50%) translateX(${slideOffset.toFixed(1)}px) scale(${scale.toFixed(3)})`;

  hideTimer = setTimeout(() => {
    hidePill();
  }, PILL_IDLE_HIDE_MS);
}

function getHorizontalScrollBounds(target: EventTarget | null): {
  canScrollLeft: boolean;
  canScrollRight: boolean;
} {
  let canScrollLeft = false;
  let canScrollRight = false;

  let el: Element | null =
    target instanceof Element ? target : target instanceof Node ? target.parentElement : null;

  while (el) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const style = window.getComputedStyle(el);
      const overflowX = style.overflowX;
      const isScrollContainer =
        el === document.documentElement ||
        el === document.body ||
        overflowX === 'auto' ||
        overflowX === 'scroll' ||
        overflowX === 'overlay';

      if (isScrollContainer) {
        if (el.scrollLeft > 0) {
          canScrollLeft = true;
        }
        if (el.scrollLeft + el.clientWidth < el.scrollWidth - 1) {
          canScrollRight = true;
        }
      }
    }
    el = el.parentElement;
  }

  return { canScrollLeft, canScrollRight };
}

function handleMouseNav(event: MouseEvent): void {
  const action = mapMouseButtonToNavAction(event.button);
  if (!action) return;

  event.preventDefault();
  const now = performance.now();
  if (now - lastMouseNavAt < MOUSE_DEDUP_WINDOW_MS) {
    return;
  }
  lastMouseNavAt = now;
  ipcRenderer.send('glassbox:browser-gesture-nav', { action, source: 'mouse' });
}

function handleWheel(event: WheelEvent): void {
  const now = performance.now();
  if (event.deltaMode === 0 && !firstWheelSeen) {
    firstWheelSeen = true;
    if (now - loadedAt < PRELOAD_INERTIA_WINDOW_MS) {
      tracker.lockCurrentMotion(now);
    }
  }

  const { canScrollLeft, canScrollRight } = getHorizontalScrollBounds(event.target);
  const result = tracker.feed({
    deltaX: event.deltaX,
    deltaY: event.deltaY,
    deltaMode: event.deltaMode,
    canScrollLeft,
    canScrollRight,
    nowMs: now,
  });

  if (result.action) {
    hidePill();
    ipcRenderer.send('glassbox:browser-gesture-nav', {
      action: result.action,
      source: 'swipe',
    });
    return;
  }

  renderIndicator(result.indicator);
}

function resetGestureState(): void {
  tracker.reset();
  hidePill();
}

window.addEventListener('mouseup', handleMouseNav, { capture: true });
window.addEventListener('auxclick', handleMouseNav, { capture: true });
window.addEventListener('wheel', handleWheel, { passive: true });
window.addEventListener('blur', resetGestureState);
window.addEventListener('pagehide', resetGestureState);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    loadedAt = performance.now();
    firstWheelSeen = false;
    resetGestureState();
  }
});

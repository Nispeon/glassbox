export type BrowserNavAction = 'back' | 'forward' | 'reload';

export interface BrowserNavigationState {
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
}

export interface KeyInputLike {
  key: string;
  alt?: boolean;
  control?: boolean;
  meta?: boolean;
  shift?: boolean;
  isAutoRepeat?: boolean;
}

export interface TrackpadSwipeTrackerOptions {
  triggerThresholdPx?: number;
  indicatorThresholdPx?: number;
  idleResetMs?: number;
  gestureGapMs?: number;
  minCooldownMs?: number;
  dominanceRatio?: number;
}

export interface TrackpadWheelSample {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  canScrollLeft: boolean;
  canScrollRight: boolean;
  nowMs: number;
}

export interface TrackpadSwipeIndicator {
  direction: 'back' | 'forward';
  progress: number;
}

export interface TrackpadSwipeResult {
  action: 'back' | 'forward' | null;
  indicator: TrackpadSwipeIndicator | null;
}

export interface TrackpadSwipeTracker {
  feed(sample: TrackpadWheelSample): TrackpadSwipeResult;
  lockCurrentMotion(nowMs: number): void;
  reset(): void;
}

function resolvePlatform(explicit?: string): string {
  if (explicit !== undefined) return explicit;
  if (typeof process !== 'undefined' && typeof process.platform === 'string') {
    return process.platform;
  }
  if (typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || '')) {
    return 'darwin';
  }
  return '';
}

/**
 * Maps Electron window `app-command` names to Glassbox browser navigation actions.
 */
export function mapAppCommandToNavAction(command: string): BrowserNavAction | null {
  switch (command) {
    case 'browser-backward':
      return 'back';
    case 'browser-forward':
      return 'forward';
    case 'browser-refresh':
      return 'reload';
    default:
      return null;
  }
}

/**
 * Maps mouse button indices (e.g., X1/Back = 3, X2/Forward = 4) to navigation actions.
 */
export function mapMouseButtonToNavAction(button: number): BrowserNavAction | null {
  switch (button) {
    case 3:
      return 'back';
    case 4:
      return 'forward';
    default:
      return null;
  }
}

/**
 * Maps keyboard input events (Electron `before-input-event` or DOM `keydown`) to navigation actions.
 */
export function mapKeyInputToNavAction(
  input: KeyInputLike,
  platform?: string,
): BrowserNavAction | null {
  if (input.isAutoRepeat) {
    return null;
  }

  const alt = Boolean(input.alt);
  const control = Boolean(input.control);
  const meta = Boolean(input.meta);
  const shift = Boolean(input.shift);
  const resolvedPlatform = resolvePlatform(platform);

  if (input.key === 'BrowserBack') {
    return 'back';
  }
  if (alt && !control && !meta && !shift && input.key === 'ArrowLeft') {
    return 'back';
  }
  if (resolvedPlatform === 'darwin' && meta && !control && !alt && !shift && input.key === '[') {
    return 'back';
  }

  if (input.key === 'BrowserForward') {
    return 'forward';
  }
  if (alt && !control && !meta && !shift && input.key === 'ArrowRight') {
    return 'forward';
  }
  if (resolvedPlatform === 'darwin' && meta && !control && !alt && !shift && input.key === ']') {
    return 'forward';
  }

  if (input.key === 'BrowserRefresh' || input.key === 'F5') {
    return 'reload';
  }
  if ((control || meta) && !alt && input.key.toLowerCase() === 'r') {
    return 'reload';
  }

  return null;
}

/**
 * Stateful deterministic tracker for 2-finger trackpad horizontal back/forward swipes.
 * Rejects vertical scrolls, respects horizontally scrollable ancestors, and applies momentum cooldown.
 */
export function createTrackpadSwipeTracker(
  opts: TrackpadSwipeTrackerOptions = {},
): TrackpadSwipeTracker {
  const triggerThresholdPx = opts.triggerThresholdPx ?? 160;
  const indicatorThresholdPx = opts.indicatorThresholdPx ?? 30;
  const idleResetMs = opts.idleResetMs ?? 320;
  const gestureGapMs = opts.gestureGapMs ?? 220;
  const minCooldownMs = opts.minCooldownMs ?? 400;
  const dominanceRatio = opts.dominanceRatio ?? 1.2;

  let accumulatedX = 0;
  let lastEventMs: number | null = null;
  let locked = false;
  let lockedAtMs = 0;

  function buildIndicator(): TrackpadSwipeIndicator | null {
    const absAcc = Math.abs(accumulatedX);
    if (absAcc < indicatorThresholdPx) {
      return null;
    }
    const direction: 'back' | 'forward' = accumulatedX < 0 ? 'back' : 'forward';
    const span = triggerThresholdPx - indicatorThresholdPx;
    const progress =
      span > 0
        ? Math.min(1, Math.max(0, (absAcc - indicatorThresholdPx) / span))
        : Math.min(1, Math.max(0, absAcc / Math.max(1, triggerThresholdPx)));
    return { direction, progress };
  }

  function lockCurrentMotion(nowMs: number): void {
    accumulatedX = 0;
    locked = true;
    lockedAtMs = nowMs;
    lastEventMs = nowMs;
  }

  function reset(): void {
    accumulatedX = 0;
    lastEventMs = null;
    locked = false;
    lockedAtMs = 0;
  }

  function feed(sample: TrackpadWheelSample): TrackpadSwipeResult {
    if (sample.deltaMode !== undefined && sample.deltaMode !== 0) {
      return { action: null, indicator: null };
    }

    if (locked) {
      const sinceLastEvent = lastEventMs === null ? Infinity : sample.nowMs - lastEventMs;
      const sinceLocked = sample.nowMs - lockedAtMs;
      if (sinceLastEvent < gestureGapMs || sinceLocked < minCooldownMs) {
        lastEventMs = sample.nowMs;
        return { action: null, indicator: null };
      }
      locked = false;
      accumulatedX = 0;
    }

    if (lastEventMs !== null && sample.nowMs - lastEventMs > idleResetMs) {
      accumulatedX = 0;
    }
    lastEventMs = sample.nowMs;

    const absX = Math.abs(sample.deltaX);
    const absY = Math.abs(sample.deltaY);

    if (absX === 0 && absY === 0) {
      return { action: null, indicator: buildIndicator() };
    }

    if (absY > 0 && absX < absY * dominanceRatio) {
      accumulatedX = 0;
      return { action: null, indicator: null };
    }

    if (sample.deltaX < 0) {
      if (sample.canScrollLeft) {
        accumulatedX = accumulatedX > 0 ? Math.max(0, accumulatedX + sample.deltaX) : 0;
      } else {
        accumulatedX += sample.deltaX;
      }
    } else if (sample.deltaX > 0) {
      if (sample.canScrollRight) {
        accumulatedX = accumulatedX < 0 ? Math.min(0, accumulatedX + sample.deltaX) : 0;
      } else {
        accumulatedX += sample.deltaX;
      }
    }

    if (Math.abs(accumulatedX) >= triggerThresholdPx) {
      const action: 'back' | 'forward' = accumulatedX < 0 ? 'back' : 'forward';
      lockCurrentMotion(sample.nowMs);
      return { action, indicator: null };
    }

    return { action: null, indicator: buildIndicator() };
  }

  return { feed, lockCurrentMotion, reset };
}

import type {
  BrowserCaptureBundle,
  BrowserDriver,
  ConsoleCapture,
  ElementLocator,
  NetworkCapture,
  StepAction,
  StepHighlightSpec,
  WebSocketCapture,
} from '../core/types.js';
import {
  buildDiagnoseLocatorExpression,
  buildFindElementExpression,
  formatLocatorDescription,
} from './locator-script.js';
import { filterNetworkCaptures } from './network-filter.js';

export interface CdpSessionAdapter {
  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  on(event: string, listener: (params: Record<string, unknown>) => void): void;
  off(event: string, listener: (params: Record<string, unknown>) => void): void;
}

export interface CdpBrowserDriverOptions {
  resolveUrl?: (url: string) => string;
  actionTimeoutMs?: number;
  telegraphMs?: number;
  screenshotFallback?: () => Promise<string | undefined>;
}

interface RemoteObject {
  type?: string;
  subtype?: string;
  value?: unknown;
  description?: string;
  objectId?: string;
}

interface EvaluateResult {
  result: RemoteObject;
  exceptionDetails?: {
    text?: string;
    exception?: RemoteObject;
  };
}

interface InternalNetworkEntry {
  capture: NetworkCapture;
  startCdpTs?: number;
}

interface KeyDescriptor {
  key: string;
  code: string;
  windowsVirtualKeyCode: number;
  text?: string;
}

const DEFAULT_ACTION_TIMEOUT_MS = 10000;
const POLL_INTERVAL_MS = 50;
const BODY_FETCH_SETTLE_TIMEOUT_MS = 500;

const SPECIAL_KEYS: Record<string, KeyDescriptor> = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  ' ': { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
};

function resolveKeyDescriptor(key: string): KeyDescriptor {
  const known = SPECIAL_KEYS[key];
  if (known) {
    return known;
  }
  if (key.length === 1) {
    const upper = key.toUpperCase();
    const charCode = upper.charCodeAt(0);
    const isLetter = upper >= 'A' && upper <= 'Z';
    const isDigit = key >= '0' && key <= '9';
    const code = isLetter ? `Key${upper}` : isDigit ? `Digit${key}` : key;
    return {
      key,
      code,
      windowsVirtualKeyCode: charCode,
      text: key,
    };
  }
  return {
    key,
    code: key,
    windowsVirtualKeyCode: 0,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>((resolve) => {
        timerId = setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

function normalizeHeaders(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v !== undefined && v !== null) {
      out[k] = String(v);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function formatRemoteArg(arg: RemoteObject): string {
  if (arg.value !== undefined) {
    return typeof arg.value === 'string' ? arg.value : JSON.stringify(arg.value);
  }
  if (arg.description) {
    return arg.description;
  }
  return arg.type ?? 'undefined';
}

function mapConsoleLevel(cdpType: string): ConsoleCapture['level'] {
  if (cdpType === 'error' || cdpType === 'assert') {
    return 'error';
  }
  if (cdpType === 'warning' || cdpType === 'warn') {
    return 'warn';
  }
  if (cdpType === 'info') {
    return 'info';
  }
  return 'log';
}

/**
 * Chromium DevTools Protocol driver implementing BrowserDriver over a minimal CdpSessionAdapter.
 */
export function createCdpBrowserDriver(
  cdp: CdpSessionAdapter,
  opts: CdpBrowserDriverOptions = {},
): BrowserDriver {
  const resolveUrl = opts.resolveUrl ?? ((u: string) => u);
  const actionTimeoutMs = opts.actionTimeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS;
  const telegraphMs = Math.max(0, opts.telegraphMs ?? 0);
  const screenshotFallback = opts.screenshotFallback;

  let enablePromise: Promise<void> | null = null;
  let capturing = false;
  let networkMap = new Map<string, InternalNetworkEntry>();
  let inFlightRequests = new Set<string>();
  let wsUrlMap = new Map<string, string>();
  let webSockets: WebSocketCapture[] = [];
  let consoleLogs: ConsoleCapture[] = [];
  let pendingBodyFetches: Promise<void>[] = [];
  let wsSeq = 0;

  function onRequestWillBeSent(params: Record<string, unknown>): void {
    if (!capturing) return;
    const requestId = String(params.requestId ?? '');
    const request = (params.request ?? {}) as Record<string, unknown>;
    const url = String(request.url ?? '');
    if (!requestId || !url) return;

    const wallTime = typeof params.wallTime === 'number' ? params.wallTime : undefined;
    const timestamp = wallTime ? Math.round(wallTime * 1000) : Date.now();
    const startCdpTs = typeof params.timestamp === 'number' ? params.timestamp : undefined;

    inFlightRequests.add(requestId);
    networkMap.set(requestId, {
      startCdpTs,
      capture: {
        id: requestId,
        method: String(request.method ?? 'GET'),
        url,
        resourceType: String(params.type ?? 'Other'),
        requestHeaders: normalizeHeaders(request.headers),
        requestBody: typeof request.postData === 'string' ? request.postData : undefined,
        timestamp,
      },
    });
  }

  function onResponseReceived(params: Record<string, unknown>): void {
    if (!capturing) return;
    const requestId = String(params.requestId ?? '');
    const entry = networkMap.get(requestId);
    if (!entry) return;

    const response = (params.response ?? {}) as Record<string, unknown>;
    if (typeof response.status === 'number') {
      entry.capture.status = response.status;
    }
    if (typeof params.type === 'string' && params.type) {
      entry.capture.resourceType = params.type;
    }
    const headers = normalizeHeaders(response.headers);
    if (headers) {
      entry.capture.responseHeaders = headers;
    }
    const ts = typeof params.timestamp === 'number' ? params.timestamp : undefined;
    if (ts !== undefined && entry.startCdpTs !== undefined) {
      entry.capture.durationMs = Math.max(0, Math.round((ts - entry.startCdpTs) * 1000));
    }
  }

  function onLoadingFinished(params: Record<string, unknown>): void {
    if (!capturing) return;
    const requestId = String(params.requestId ?? '');
    inFlightRequests.delete(requestId);
    const entry = networkMap.get(requestId);
    if (!entry) return;

    const ts = typeof params.timestamp === 'number' ? params.timestamp : undefined;
    if (ts !== undefined && entry.startCdpTs !== undefined) {
      entry.capture.durationMs = Math.max(0, Math.round((ts - entry.startCdpTs) * 1000));
    }

    const rtype = entry.capture.resourceType.toLowerCase();
    const isBinaryStatic = rtype === 'image' || rtype === 'font' || rtype === 'media';
    const isError = entry.capture.status !== undefined && entry.capture.status >= 400;
    if (isBinaryStatic && !isError) {
      return;
    }

    const fetchPromise = cdp
      .send<{ body?: string; base64Encoded?: boolean }>('Network.getResponseBody', { requestId })
      .then((res) => {
        if (typeof res?.body === 'string') {
          entry.capture.responseBody = res.base64Encoded
            ? Buffer.from(res.body, 'base64').toString('utf8')
            : res.body;
        }
      })
      .catch(() => {
        // Best-effort: redirects, 204s, or evicted bodies may not have a response body.
      });

    pendingBodyFetches.push(fetchPromise);
  }

  function onLoadingFailed(params: Record<string, unknown>): void {
    if (!capturing) return;
    const requestId = String(params.requestId ?? '');
    inFlightRequests.delete(requestId);
    const entry = networkMap.get(requestId);
    if (!entry) return;

    const ts = typeof params.timestamp === 'number' ? params.timestamp : undefined;
    if (ts !== undefined && entry.startCdpTs !== undefined) {
      entry.capture.durationMs = Math.max(0, Math.round((ts - entry.startCdpTs) * 1000));
    }
    const errorText = typeof params.errorText === 'string' && params.errorText
      ? params.errorText
      : params.canceled
        ? 'Canceled'
        : 'Request failed';
    entry.capture.errorText = errorText;
  }

  function onWebSocketCreated(params: Record<string, unknown>): void {
    if (!capturing) return;
    const requestId = String(params.requestId ?? '');
    const url = String(params.url ?? '');
    if (requestId) {
      wsUrlMap.set(requestId, url);
    }
  }

  function onWebSocketFrame(direction: 'sent' | 'received', params: Record<string, unknown>): void {
    if (!capturing) return;
    const requestId = String(params.requestId ?? '');
    const response = (params.response ?? {}) as Record<string, unknown>;
    const payload = String(response.payloadData ?? '');
    wsSeq += 1;
    webSockets.push({
      id: `${requestId}-${wsSeq}`,
      url: wsUrlMap.get(requestId) ?? '',
      direction,
      payload,
      timestamp: Date.now(),
    });
  }

  function onWebSocketFrameSent(params: Record<string, unknown>): void {
    onWebSocketFrame('sent', params);
  }

  function onWebSocketFrameReceived(params: Record<string, unknown>): void {
    onWebSocketFrame('received', params);
  }

  function onConsoleAPICalled(params: Record<string, unknown>): void {
    if (!capturing) return;
    const cdpType = String(params.type ?? 'log');
    const args = Array.isArray(params.args) ? (params.args as RemoteObject[]) : [];
    const text = args.map(formatRemoteArg).join(' ');
    consoleLogs.push({
      level: mapConsoleLevel(cdpType),
      text,
      timestamp: Date.now(),
    });
  }

  function onExceptionThrown(params: Record<string, unknown>): void {
    if (!capturing) return;
    const details = (params.exceptionDetails ?? {}) as {
      text?: string;
      exception?: RemoteObject;
    };
    const text =
      details.exception?.description ||
      (details.exception?.value !== undefined ? String(details.exception.value) : undefined) ||
      details.text ||
      'Uncaught page exception';
    consoleLogs.push({
      level: 'error',
      text,
      timestamp: Date.now(),
    });
  }

  async function ensureEnabled(): Promise<void> {
    if (!enablePromise) {
      enablePromise = (async () => {
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Network.enable');

        cdp.on('Network.requestWillBeSent', onRequestWillBeSent);
        cdp.on('Network.responseReceived', onResponseReceived);
        cdp.on('Network.loadingFinished', onLoadingFinished);
        cdp.on('Network.loadingFailed', onLoadingFailed);
        cdp.on('Network.webSocketCreated', onWebSocketCreated);
        cdp.on('Network.webSocketFrameSent', onWebSocketFrameSent);
        cdp.on('Network.webSocketFrameReceived', onWebSocketFrameReceived);
        cdp.on('Runtime.consoleAPICalled', onConsoleAPICalled);
        cdp.on('Runtime.exceptionThrown', onExceptionThrown);
      })().catch((err) => {
        enablePromise = null;
        throw err;
      });
    }
    return enablePromise;
  }

  async function evaluateValue<T>(expression: string): Promise<T> {
    await ensureEnabled();
    const res = await cdp.send<EvaluateResult>('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Page evaluation failed';
      throw new Error(msg);
    }
    return res.result.value as T;
  }

  async function findElementObjectId(
    locator: ElementLocator,
    locatorOpts?: { visibleOnly?: boolean; scrollIntoView?: boolean },
  ): Promise<string | null> {
    await ensureEnabled();
    const res = await cdp.send<EvaluateResult>('Runtime.evaluate', {
      expression: buildFindElementExpression(locator, locatorOpts),
      returnByValue: false,
    });
    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Locator evaluation failed';
      throw new Error(msg);
    }
    if (!res.result.objectId || res.result.subtype === 'null') {
      return null;
    }
    return res.result.objectId;
  }

  async function releaseObject(objectId: string): Promise<void> {
    await cdp.send('Runtime.releaseObject', { objectId }).catch(() => {});
  }

  async function resolveElementOrThrow(locator: ElementLocator): Promise<string> {
    const objectId = await findElementObjectId(locator, {
      visibleOnly: true,
      scrollIntoView: true,
    });
    if (objectId) {
      return objectId;
    }
    const diagnostic = await evaluateValue<string>(buildDiagnoseLocatorExpression(locator));
    throw new Error(diagnostic);
  }

  async function callOnElement<T>(
    objectId: string,
    functionDeclaration: string,
    args: unknown[] = [],
  ): Promise<T> {
    const res = await cdp.send<EvaluateResult>('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration,
      arguments: args.map((value) => ({ value })),
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Element action failed';
      throw new Error(msg);
    }
    return res.result.value as T;
  }

  async function waitForVisibleElement(locator: ElementLocator, timeoutMs: number): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const objectId = await findElementObjectId(locator, {
        visibleOnly: true,
        scrollIntoView: true,
      });
      if (objectId) {
        return objectId;
      }
      if (Date.now() >= deadline) {
        const diagnostic = await evaluateValue<string>(buildDiagnoseLocatorExpression(locator));
        throw new Error(diagnostic);
      }
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async function highlightObjectId(
    objectId: string,
    label?: string,
    opts?: {
      append?: boolean;
      index?: number;
      total?: number;
      scrollIntoView?: boolean;
    },
  ): Promise<void> {
    await callOnElement(
      objectId,
      `function(badgeLabel, append, index, total, shouldScroll) {
        const clearAll = () => {
          if (Array.isArray(window.__glassboxSpotlights)) {
            const existingFns = window.__glassboxSpotlights.slice();
            window.__glassboxSpotlights = [];
            for (let i = 0; i < existingFns.length; i++) {
              try { existingFns[i](); } catch {}
            }
          }
          if (typeof window.__glassboxSpotlightCleanup === 'function') {
            const legacy = window.__glassboxSpotlightCleanup;
            delete window.__glassboxSpotlightCleanup;
            try { legacy(); } catch {}
          }
          const existing = document.querySelectorAll('[data-glassbox-spotlight="true"]');
          for (let i = 0; i < existing.length; i++) existing[i].remove();
        };

        if (!append) {
          clearAll();
        }

        if (!document.querySelector('style[data-glassbox-spotlight-style="true"]')) {
          const styleEl = document.createElement('style');
          styleEl.setAttribute('data-glassbox-spotlight-style', 'true');
          styleEl.textContent = '@keyframes gb-spotlight-pulse { 0%, 100% { box-shadow: 0 0 0 4px rgba(56, 189, 248, 0.28), 0 0 18px rgba(56, 189, 248, 0.6); } 50% { box-shadow: 0 0 0 7px rgba(56, 189, 248, 0.16), 0 0 28px rgba(14, 165, 233, 0.85); } }';
          (document.head || document.documentElement).appendChild(styleEl);
        }

        const target = this;
        if (shouldScroll && typeof target.scrollIntoView === 'function') {
          const preRect = target.getBoundingClientRect();
          const outOfView =
            preRect.top < 16 ||
            preRect.bottom > window.innerHeight - 16 ||
            preRect.left < 0 ||
            preRect.right > window.innerWidth;
          if (outOfView) {
            target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          }
        }

        const pad = 4;
        const ring = document.createElement('div');
        ring.setAttribute('data-glassbox-spotlight', 'true');
        if (total > 1 && index > 0) {
          ring.setAttribute('data-glassbox-spotlight-index', String(index));
        }
        Object.assign(ring.style, {
          position: 'fixed',
          borderRadius: '8px',
          border: '2px solid #38bdf8',
          boxShadow: '0 0 0 4px rgba(56, 189, 248, 0.25), 0 0 18px rgba(56, 189, 248, 0.6)',
          animation: 'gb-spotlight-pulse 2s ease-in-out infinite',
          pointerEvents: 'none',
          zIndex: '2147483647',
          boxSizing: 'border-box',
        });

        let badge = null;
        if (badgeLabel || (total > 1 && index > 0)) {
          badge = document.createElement('div');
          badge.setAttribute('data-glassbox-spotlight-label', 'true');
          Object.assign(badge.style, {
            position: 'absolute',
            left: '0px',
            background: '#0ea5e9',
            color: '#ffffff',
            fontFamily: 'system-ui, sans-serif',
            fontSize: '12px',
            fontWeight: '600',
            lineHeight: '1',
            padding: '5px 8px',
            borderRadius: '6px',
            whiteSpace: 'nowrap',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.4)',
            pointerEvents: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          });
          if (total > 1 && index > 0) {
            const num = document.createElement('span');
            num.setAttribute('data-glassbox-spotlight-num', 'true');
            num.textContent = String(index);
            Object.assign(num.style, {
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: '16px',
              height: '16px',
              padding: '0 4px',
              borderRadius: '999px',
              background: 'rgba(3, 21, 37, 0.35)',
              fontSize: '10.5px',
              fontWeight: '700',
            });
            badge.appendChild(num);
          }
          if (badgeLabel) {
            const textNode = document.createElement('span');
            textNode.textContent = badgeLabel;
            badge.appendChild(textNode);
          }
          ring.appendChild(badge);
        }

        let rafId = 0;
        let stopped = false;

        const cleanup = () => {
          if (stopped) return;
          stopped = true;
          if (rafId) cancelAnimationFrame(rafId);
          window.removeEventListener('scroll', sync, true);
          window.removeEventListener('resize', sync);
          ring.remove();
          if (Array.isArray(window.__glassboxSpotlights)) {
            const idx = window.__glassboxSpotlights.indexOf(cleanup);
            if (idx !== -1) window.__glassboxSpotlights.splice(idx, 1);
          }
        };

        const sync = () => {
          if (stopped) return;
          if (!target || !target.isConnected) {
            cleanup();
            return;
          }
          const style = window.getComputedStyle(target);
          if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            Number.parseFloat(style.opacity || '1') === 0
          ) {
            cleanup();
            return;
          }
          const rect = target.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) {
            cleanup();
            return;
          }
          ring.style.top = (rect.top - pad) + 'px';
          ring.style.left = (rect.left - pad) + 'px';
          ring.style.width = (rect.width + pad * 2) + 'px';
          ring.style.height = (rect.height + pad * 2) + 'px';
          if (badge) {
            badge.style.top = rect.top < 36 ? 'calc(100% + 6px)' : '-30px';
            const badgeWidth = badge.offsetWidth || 0;
            if (badgeWidth > 0 && rect.left + badgeWidth > window.innerWidth - 8) {
              badge.style.left = 'auto';
              badge.style.right = '0px';
            } else {
              badge.style.left = '0px';
              badge.style.right = 'auto';
            }
          }
        };

        (document.documentElement || document.body).appendChild(ring);
        if (!Array.isArray(window.__glassboxSpotlights)) {
          window.__glassboxSpotlights = [];
        }
        window.__glassboxSpotlights.push(cleanup);
        window.__glassboxSpotlightCleanup = clearAll;
        window.addEventListener('scroll', sync, true);
        window.addEventListener('resize', sync);
        sync();

        const tick = () => {
          if (stopped) return;
          if (!ring.isConnected) {
            cleanup();
            return;
          }
          sync();
          if (!stopped) {
            rafId = requestAnimationFrame(tick);
          }
        };
        rafId = requestAnimationFrame(tick);
      }`,
      [
        label ?? '',
        Boolean(opts?.append),
        opts?.index ?? 0,
        opts?.total ?? 1,
        opts?.scrollIntoView !== false,
      ],
    );
  }

  async function goto(url: string): Promise<void> {
    await ensureEnabled();
    const targetUrl = resolveUrl(url);

    let resolveLoad!: () => void;
    const loadFired = new Promise<void>((resolve) => {
      resolveLoad = resolve;
    });
    const onLoad = () => resolveLoad();
    cdp.on('Page.loadEventFired', onLoad);

    try {
      const nav = await cdp.send<{ frameId?: string; loaderId?: string; errorText?: string }>(
        'Page.navigate',
        { url: targetUrl },
      );
      if (nav?.errorText) {
        throw new Error(`Navigation to "${targetUrl}" failed: ${nav.errorText}`);
      }
      if (!nav?.loaderId) {
        return;
      }

      const deadline = Date.now() + actionTimeoutMs;
      await raceWithTimeout(loadFired, actionTimeoutMs);

      // Ensure document.readyState settles to complete if loadEventFired raced.
      while (Date.now() < deadline) {
        const readyState = await evaluateValue<string>('document.readyState').catch(() => '');
        if (readyState === 'complete') {
          break;
        }
        await sleep(POLL_INTERVAL_MS);
      }
    } finally {
      cdp.off('Page.loadEventFired', onLoad);
    }
  }

  async function clearHighlight(): Promise<void> {
    await evaluateValue<void>(`(() => {
      if (Array.isArray(window.__glassboxSpotlights)) {
        const fns = window.__glassboxSpotlights.slice();
        window.__glassboxSpotlights = [];
        for (let i = 0; i < fns.length; i++) {
          try { fns[i](); } catch {}
        }
      }
      if (typeof window.__glassboxSpotlightCleanup === 'function') {
        const legacy = window.__glassboxSpotlightCleanup;
        delete window.__glassboxSpotlightCleanup;
        try { legacy(); } catch {}
      }
      const els = document.querySelectorAll('[data-glassbox-spotlight="true"]');
      for (let i = 0; i < els.length; i++) els[i].remove();
    })()`);
  }

  async function highlight(
    locator: ElementLocator,
    label?: string,
    opts?: { append?: boolean },
  ): Promise<void> {
    const objectId = await waitForVisibleElement(locator, actionTimeoutMs);
    try {
      await highlightObjectId(objectId, label, { append: opts?.append });
    } finally {
      await releaseObject(objectId);
    }
  }

  async function highlightMany(targets: StepHighlightSpec[]): Promise<void> {
    if (targets.length === 0) {
      await clearHighlight();
      return;
    }

    const resolvedObjectIds: string[] = [];
    try {
      for (const target of targets) {
        const objectId = await waitForVisibleElement(target.locator, actionTimeoutMs);
        resolvedObjectIds.push(objectId);
      }

      for (let i = 0; i < resolvedObjectIds.length; i++) {
        await highlightObjectId(resolvedObjectIds[i]!, targets[i]!.label, {
          append: i > 0,
          index: i + 1,
          total: resolvedObjectIds.length,
          scrollIntoView: i === 0,
        });
      }
    } finally {
      await Promise.all(resolvedObjectIds.map((id) => releaseObject(id)));
    }
  }

  async function emitClickRipple(x: number, y: number): Promise<void> {
    await evaluateValue<void>(`(() => {
      const ripple = document.createElement('div');
      ripple.setAttribute('data-glassbox-ripple', 'true');
      Object.assign(ripple.style, {
        position: 'fixed',
        left: (${x} - 14) + 'px',
        top: (${y} - 14) + 'px',
        width: '28px',
        height: '28px',
        borderRadius: '999px',
        border: '2px solid #38bdf8',
        background: 'rgba(56, 189, 248, 0.28)',
        pointerEvents: 'none',
        zIndex: '2147483647',
        transform: 'scale(0.5)',
        opacity: '1',
        transition: 'transform 380ms ease-out, opacity 380ms ease-out',
        boxSizing: 'border-box',
      });
      (document.documentElement || document.body).appendChild(ripple);
      requestAnimationFrame(() => {
        ripple.style.transform = 'scale(2.1)';
        ripple.style.opacity = '0';
      });
      setTimeout(() => ripple.remove(), 420);
    })()`).catch(() => undefined);
  }

  async function performAction(
    action: StepAction,
    actionOpts?: { spotlightLabel?: string; skipTelegraph?: boolean },
  ): Promise<void> {
    const label = actionOpts?.spotlightLabel;
    const effectiveTelegraphMs = actionOpts?.skipTelegraph ? 0 : telegraphMs;

    switch (action.type) {
      case 'goto': {
        await goto(action.url);
        return;
      }

      case 'click': {
        const objectId = await waitForVisibleElement(action.locator, actionTimeoutMs);
        try {
          await highlightObjectId(objectId, label);
          if (effectiveTelegraphMs > 0) {
            await sleep(effectiveTelegraphMs);
          }
          const center = await callOnElement<{ x: number; y: number }>(
            objectId,
            `function() {
              const rect = this.getBoundingClientRect();
              return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
            }`,
          );
          await emitClickRipple(center.x, center.y);
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: center.x,
            y: center.y,
          });
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: center.x,
            y: center.y,
            button: 'left',
            clickCount: 1,
          });
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: center.x,
            y: center.y,
            button: 'left',
            clickCount: 1,
          });
        } finally {
          await releaseObject(objectId);
        }
        return;
      }

      case 'fill': {
        const objectId = await waitForVisibleElement(action.locator, actionTimeoutMs);
        try {
          await highlightObjectId(objectId, label);
          if (effectiveTelegraphMs > 0) {
            await sleep(effectiveTelegraphMs);
          }
          await callOnElement(
            objectId,
            `function(val) {
              this.focus();
              const tag = this.tagName.toLowerCase();
              if (tag === 'textarea') {
                const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
                if (setter) setter.call(this, val);
                else this.value = val;
              } else if (tag === 'input') {
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
                if (setter) setter.call(this, val);
                else this.value = val;
              } else if (this.isContentEditable) {
                this.textContent = val;
              } else {
                this.value = val;
              }
              this.dispatchEvent(new Event('input', { bubbles: true }));
              this.dispatchEvent(new Event('change', { bubbles: true }));
            }`,
            [action.value],
          );
        } finally {
          await releaseObject(objectId);
        }
        return;
      }

      case 'select': {
        const objectId = await waitForVisibleElement(action.locator, actionTimeoutMs);
        try {
          await highlightObjectId(objectId, label);
          if (effectiveTelegraphMs > 0) {
            await sleep(effectiveTelegraphMs);
          }
          const selected = await callOnElement<{ ok: boolean; error?: string }>(
            objectId,
            `function(val) {
              if (this.tagName.toLowerCase() !== 'select') {
                return { ok: false, error: 'Target element is <' + this.tagName.toLowerCase() + '>, expected <select>' };
              }
              const opts = Array.from(this.options || []);
              let match = opts.find((o) => o.value === val);
              if (!match) {
                match = opts.find((o) => o.text.trim() === val);
              }
              if (!match) {
                const available = opts.map((o) => o.value + ' (' + o.text.trim() + ')').join(', ');
                return { ok: false, error: 'Option "' + val + '" not found in <select>. Available: ' + available };
              }
              this.focus();
              const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
              if (setter) setter.call(this, match.value);
              else this.value = match.value;
              this.dispatchEvent(new Event('input', { bubbles: true }));
              this.dispatchEvent(new Event('change', { bubbles: true }));
              return { ok: true };
            }`,
            [action.value],
          );
          if (!selected.ok) {
            throw new Error(selected.error || 'Failed to select option');
          }
        } finally {
          await releaseObject(objectId);
        }
        return;
      }

      case 'press': {
        await ensureEnabled();
        if (action.locator) {
          const objectId = await waitForVisibleElement(action.locator, actionTimeoutMs);
          try {
            await highlightObjectId(objectId, label);
            await callOnElement(objectId, 'function() { this.focus(); }');
          } finally {
            await releaseObject(objectId);
          }
        }
        const kd = resolveKeyDescriptor(action.key);
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: kd.key,
          code: kd.code,
          windowsVirtualKeyCode: kd.windowsVirtualKeyCode,
          nativeVirtualKeyCode: kd.windowsVirtualKeyCode,
          ...(kd.text !== undefined ? { text: kd.text, unmodifiedText: kd.text } : {}),
        });
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: kd.key,
          code: kd.code,
          windowsVirtualKeyCode: kd.windowsVirtualKeyCode,
          nativeVirtualKeyCode: kd.windowsVirtualKeyCode,
        });
        return;
      }

      case 'wait': {
        if (action.ms !== undefined && action.ms > 0) {
          await sleep(action.ms);
        }
        if (action.locator) {
          const objectId = await waitForVisibleElement(action.locator, actionTimeoutMs);
          try {
            await highlightObjectId(objectId, label);
          } finally {
            await releaseObject(objectId);
          }
        } else if (action.ms === undefined) {
          await sleep(100);
        }
        return;
      }

      case 'assert': {
        const expectedState = action.state ?? 'visible';
        const deadline = Date.now() + actionTimeoutMs;

        if (expectedState === 'hidden') {
          while (true) {
            const objectId = await findElementObjectId(action.locator, {
              visibleOnly: true,
              scrollIntoView: false,
            });
            if (!objectId) {
              return;
            }
            await releaseObject(objectId);
            if (Date.now() >= deadline) {
              throw new Error(
                `Assertion failed: expected [${formatLocatorDescription(action.locator)}] to be hidden, but it is still visible`,
              );
            }
            await sleep(POLL_INTERVAL_MS);
          }
        }

        let lastActualText = '';
        while (true) {
          const objectId = await findElementObjectId(action.locator, {
            visibleOnly: true,
            scrollIntoView: true,
          });
          if (objectId) {
            try {
              if (action.textContains === undefined) {
                await highlightObjectId(objectId, label);
                return;
              }
              lastActualText = await callOnElement<string>(
                objectId,
                `function() {
                  const tag = this.tagName.toLowerCase();
                  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
                    return String(this.value ?? '');
                  }
                  return String(this.innerText ?? this.textContent ?? '');
                }`,
              );
              if (lastActualText.includes(action.textContains)) {
                await highlightObjectId(objectId, label);
                return;
              }
            } finally {
              await releaseObject(objectId);
            }
          }

          if (Date.now() >= deadline) {
            if (action.textContains !== undefined && lastActualText !== '') {
              throw new Error(
                `Assertion failed for [${formatLocatorDescription(action.locator)}]: expected text containing ${JSON.stringify(action.textContains)}, got ${JSON.stringify(lastActualText.trim())}`,
              );
            }
            const diagnostic = await evaluateValue<string>(
              buildDiagnoseLocatorExpression(action.locator),
            );
            throw new Error(`Assertion failed: ${diagnostic}`);
          }
          await sleep(POLL_INTERVAL_MS);
        }
      }

      case 'highlight': {
        const objectId = await waitForVisibleElement(action.locator, actionTimeoutMs);
        try {
          await highlightObjectId(objectId, action.label ?? label);
        } finally {
          await releaseObject(objectId);
        }
        return;
      }

      case 'batch': {
        if (action.actions.length === 0) {
          throw new Error('Batch action must contain at least one sub-action');
        }
        for (let i = 0; i < action.actions.length; i++) {
          const subAction = action.actions[i]!;
          const isLast = i === action.actions.length - 1;
          try {
            await performAction(subAction, isLast ? actionOpts : { skipTelegraph: true });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            throw new Error(
              `Batch action ${i + 1}/${action.actions.length} (${subAction.type}) failed: ${msg}`,
            );
          }
        }
        return;
      }
    }
  }

  async function getCurrentUrl(): Promise<string> {
    return evaluateValue<string>('window.location.href');
  }

  async function captureScreenshot(): Promise<string | undefined> {
    await ensureEnabled();
    const res = await raceWithTimeout(
      cdp
        .send<{ data?: string }>('Page.captureScreenshot', {
          format: 'png',
        })
        .catch(() => undefined),
      1200,
    );
    if (res?.data) {
      return `data:image/png;base64,${res.data}`;
    }
    if (screenshotFallback) {
      return screenshotFallback().catch(() => undefined);
    }
    return undefined;
  }

  async function captureDomSnapshot(): Promise<string> {
    return evaluateValue<string>(`(() => {
      const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const trunc = (s, n = 80) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
      const isVis = (el) => {
        if (!el || !el.isConnected) return false;
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const lines = [
        'Title: ' + (norm(document.title) || '(untitled)'),
        'URL: ' + window.location.href,
      ];

      const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
        .filter(isVis)
        .map((h) => trunc(norm(h.textContent)))
        .filter(Boolean)
        .slice(0, 15);
      if (headings.length) lines.push('Headings: ' + headings.join(' | '));

      const alerts = Array.from(
        document.querySelectorAll('[role="alert"], [aria-live="assertive"], .alert, .error'),
      )
        .filter(isVis)
        .map((a) => trunc(norm(a.innerText || a.textContent), 120))
        .filter(Boolean)
        .slice(0, 10);
      if (alerts.length) lines.push('Alerts/Errors: ' + alerts.join(' | '));

      const buttons = Array.from(
        document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]'),
      )
        .filter(isVis)
        .map((b) => trunc(norm(b.innerText || b.value || b.getAttribute('aria-label') || b.id)))
        .filter(Boolean)
        .slice(0, 20);
      if (buttons.length) lines.push('Buttons: ' + buttons.join(' | '));

      const links = Array.from(document.querySelectorAll('a[href]'))
        .filter(isVis)
        .map((a) => {
          const text = trunc(norm(a.innerText || a.textContent || a.getAttribute('aria-label')), 40);
          const href = trunc(a.getAttribute('href') || '', 60);
          return text ? text + ' -> ' + href : href;
        })
        .filter(Boolean)
        .slice(0, 20);
      if (links.length) lines.push('Links: ' + links.join(' | '));

      const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea, select'))
        .filter(isVis)
        .map((el) => {
          const tag = el.tagName.toLowerCase();
          const type = tag === 'input' ? (el.type || 'text') : tag;
          const label =
            el.getAttribute('aria-label') ||
            el.getAttribute('placeholder') ||
            el.getAttribute('name') ||
            el.id ||
            'input';
          const val = type === 'password' ? '***' : trunc(String(el.value || ''), 30);
          return label + '[' + type + ']=' + JSON.stringify(val);
        })
        .slice(0, 20);
      if (inputs.length) lines.push('Inputs: ' + inputs.join(' | '));

      return lines.join('\\n');
    })()`);
  }

  async function beginStepCapture(): Promise<void> {
    await ensureEnabled();
    networkMap = new Map();
    inFlightRequests = new Set();
    wsUrlMap = new Map();
    webSockets = [];
    consoleLogs = [];
    pendingBodyFetches = [];
    wsSeq = 0;
    capturing = true;
  }

  async function endStepCapture(): Promise<BrowserCaptureBundle> {
    // Allow click-triggered async fetch/XHR calls a brief window to start and settle.
    await sleep(80);
    const settleDeadline = Date.now() + BODY_FETCH_SETTLE_TIMEOUT_MS;
    while (inFlightRequests.size > 0 && Date.now() < settleDeadline) {
      await sleep(25);
    }

    const pending = pendingBodyFetches.slice();
    if (pending.length > 0) {
      await raceWithTimeout(Promise.allSettled(pending), BODY_FETCH_SETTLE_TIMEOUT_MS);
    }
    capturing = false;

    const allNetwork = Array.from(networkMap.values()).map((entry) => entry.capture);
    const network = filterNetworkCaptures(allNetwork);
    const capturedWs = webSockets.slice();
    const capturedConsole = consoleLogs.slice();

    return {
      network,
      webSockets: capturedWs,
      consoleLogs: capturedConsole,
    };
  }

  async function resetSession(): Promise<void> {
    await ensureEnabled();
    await cdp.send('Network.clearBrowserCookies');
    await evaluateValue<void>(`(() => {
      try { window.localStorage.clear(); } catch {}
      try { window.sessionStorage.clear(); } catch {}
    })()`);
    await clearHighlight();
  }

  return {
    goto,
    performAction,
    highlight,
    highlightMany,
    clearHighlight,
    getCurrentUrl,
    captureScreenshot,
    captureDomSnapshot,
    beginStepCapture,
    endStepCapture,
    resetSession,
  };
}

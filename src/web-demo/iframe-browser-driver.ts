import {
  buildDiagnoseLocatorExpression,
  buildFindElementExpression,
  formatLocatorDescription,
} from '../browser/locator-script.js';
import { filterNetworkCaptures } from '../browser/network-filter.js';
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
import { buildDemoAppHtml } from './demo-app-shim.js';
import { DEMO_BASE_URL } from './demo-plans.js';

export interface IframeBrowserDriverOptions {
  getIframe: () => HTMLIFrameElement | null;
  baseUrl?: string;
  actionTimeoutMs?: number;
  telegraphMs?: number;
  fulfillmentDelayMs?: number;
  fetchDelayMs?: number;
  captureSettleMs?: number;
  onUrlChange?: (url: string) => void;
}

interface DemoCaptureState {
  network?: NetworkCapture[];
  webSockets?: WebSocketCapture[];
  consoleLogs?: ConsoleCapture[];
  inFlightCount?: number;
  pendingInitCount?: number;
  pendingFulfillmentCount?: number;
}

type AugmentedIframe = HTMLIFrameElement & {
  __glassboxCaptureSink?: (kind: 'network' | 'websocket' | 'console', entry: unknown) => void;
  __glassboxDemoBackendState?: {
    sessionId: string | null;
    user: { email: string; plan: string } | null;
    orders: unknown[];
  };
};

type AugmentedWindow = Window &
  typeof globalThis & {
    eval: (code: string) => unknown;
    __glassboxSpotlights?: Array<() => void>;
    __glassboxSpotlightCleanup?: () => void;
    __glassboxDemoCapture?: DemoCaptureState;
  };

const DEFAULT_ACTION_TIMEOUT_MS = 10_000;
const POLL_INTERVAL_MS = 35;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
}

function resolveVirtualUrl(rawUrl: string, baseUrl: string): string {
  try {
    return new URL(rawUrl, baseUrl).toString();
  } catch {
    return baseUrl;
  }
}

function normalizeText(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateText(raw: string, max = 80): string {
  return raw.length > max ? `${raw.slice(0, max - 1)}…` : raw;
}

/**
 * BrowserDriver implementation targeting an embedded same-origin/srcDoc HTMLIFrameElement
 * with Ocean Blue spotlights, click telegraphing, and in-page HTTP/WebSocket capture.
 */
export function createIframeBrowserDriver(opts: IframeBrowserDriverOptions): BrowserDriver {
  const baseUrl = (opts.baseUrl ?? DEMO_BASE_URL).replace(/\/+$/, '');
  const actionTimeoutMs = opts.actionTimeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS;
  const telegraphMs = Math.max(0, opts.telegraphMs ?? 1000);
  const fulfillmentDelayMs = opts.fulfillmentDelayMs ?? 160;
  const fetchDelayMs = opts.fetchDelayMs ?? 12;
  const captureSettleMs = opts.captureSettleMs ?? 45;

  let currentVirtualUrl = `${baseUrl}/`;
  let capturing = false;
  let capturedNetwork: NetworkCapture[] = [];
  let capturedWebSockets: WebSocketCapture[] = [];
  let capturedConsole: ConsoleCapture[] = [];
  let docSeq = 0;

  function requireIframe(): { iframe: AugmentedIframe; win: AugmentedWindow; doc: Document } {
    const iframe = opts.getIframe() as AugmentedIframe | null;
    if (!iframe) {
      throw new Error('Demo browser iframe is not mounted.');
    }
    const win = iframe.contentWindow as AugmentedWindow | null;
    const doc = iframe.contentDocument;
    if (!win || !doc) {
      throw new Error('Demo browser iframe document is unavailable.');
    }
    attachCaptureSink(iframe);
    return { iframe, win, doc };
  }

  function attachCaptureSink(iframe: AugmentedIframe): void {
    iframe.__glassboxCaptureSink = (kind, entry) => {
      if (!capturing) return;
      if (kind === 'network') {
        capturedNetwork.push(entry as NetworkCapture);
      } else if (kind === 'websocket') {
        capturedWebSockets.push(entry as WebSocketCapture);
      } else if (kind === 'console') {
        capturedConsole.push(entry as ConsoleCapture);
      }
    };
  }

  function clearSpotlightsInDoc(win: AugmentedWindow, doc: Document): void {
    if (Array.isArray(win.__glassboxSpotlights)) {
      const fns = win.__glassboxSpotlights.slice();
      win.__glassboxSpotlights = [];
      for (const fn of fns) {
        try {
          fn();
        } catch {
          // Ignore cleanup errors from stale elements.
        }
      }
    }
    if (typeof win.__glassboxSpotlightCleanup === 'function') {
      const legacy = win.__glassboxSpotlightCleanup;
      delete win.__glassboxSpotlightCleanup;
      try {
        legacy();
      } catch {
        // Ignore cleanup errors.
      }
    }
    const rings = doc.querySelectorAll('[data-glassbox-spotlight="true"]');
    rings.forEach((ring) => ring.remove());
  }

  function highlightElement(
    win: AugmentedWindow,
    doc: Document,
    target: HTMLElement,
    badgeLabel?: string,
    highlightOpts?: {
      append?: boolean;
      index?: number;
      total?: number;
      scrollIntoView?: boolean;
    },
  ): void {
    const append = Boolean(highlightOpts?.append);
    const index = highlightOpts?.index ?? 0;
    const total = highlightOpts?.total ?? 1;
    const shouldScroll = highlightOpts?.scrollIntoView !== false;

    if (!append) {
      clearSpotlightsInDoc(win, doc);
    }

    if (!doc.querySelector('style[data-glassbox-spotlight-style="true"]')) {
      const styleEl = doc.createElement('style');
      styleEl.setAttribute('data-glassbox-spotlight-style', 'true');
      styleEl.textContent =
        '@keyframes gb-spotlight-pulse { 0%, 100% { box-shadow: 0 0 0 4px rgba(56, 189, 248, 0.28), 0 0 18px rgba(56, 189, 248, 0.6); } 50% { box-shadow: 0 0 0 7px rgba(56, 189, 248, 0.16), 0 0 28px rgba(14, 165, 233, 0.85); } }';
      (doc.head || doc.documentElement).appendChild(styleEl);
    }

    if (shouldScroll && typeof target.scrollIntoView === 'function') {
      const preRect = target.getBoundingClientRect();
      const outOfView =
        preRect.top < 16 ||
        preRect.bottom > (win.innerHeight || 768) - 16 ||
        preRect.left < 0 ||
        preRect.right > (win.innerWidth || 1024);
      if (outOfView) {
        try {
          target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        } catch {
          target.scrollIntoView();
        }
      }
    }

    const pad = 4;
    const ring = doc.createElement('div');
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

    let badge: HTMLDivElement | null = null;
    if (badgeLabel || (total > 1 && index > 0)) {
      badge = doc.createElement('div');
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
        const num = doc.createElement('span');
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
        const textNode = doc.createElement('span');
        textNode.textContent = badgeLabel;
        badge.appendChild(textNode);
      }
      ring.appendChild(badge);
    }

    let rafId = 0;
    let stopped = false;
    const isJsdom = isJsdomEnvironment();

    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      if (rafId && typeof win.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(rafId);
      }
      win.removeEventListener('scroll', sync, true);
      win.removeEventListener('resize', sync);
      ring.remove();
      if (Array.isArray(win.__glassboxSpotlights)) {
        const idx = win.__glassboxSpotlights.indexOf(cleanup);
        if (idx !== -1) win.__glassboxSpotlights.splice(idx, 1);
      }
    };

    const sync = () => {
      if (stopped) return;
      if (!target || !target.isConnected) {
        cleanup();
        return;
      }
      const style = win.getComputedStyle(target);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number.parseFloat(style.opacity || '1') === 0
      ) {
        cleanup();
        return;
      }
      const rect = target.getBoundingClientRect();
      if (!isJsdom && (rect.width <= 0 || rect.height <= 0)) {
        cleanup();
        return;
      }
      const width = rect.width > 0 ? rect.width : 120;
      const height = rect.height > 0 ? rect.height : 36;
      ring.style.top = `${rect.top - pad}px`;
      ring.style.left = `${rect.left - pad}px`;
      ring.style.width = `${width + pad * 2}px`;
      ring.style.height = `${height + pad * 2}px`;
      if (badge) {
        badge.style.top = rect.top < 36 ? 'calc(100% + 6px)' : '-30px';
        const badgeWidth = badge.offsetWidth || 0;
        if (badgeWidth > 0 && rect.left + badgeWidth > (win.innerWidth || 1024) - 8) {
          badge.style.left = 'auto';
          badge.style.right = '0px';
        } else {
          badge.style.left = '0px';
          badge.style.right = 'auto';
        }
      }
    };

    (doc.documentElement || doc.body).appendChild(ring);
    if (!Array.isArray(win.__glassboxSpotlights)) {
      win.__glassboxSpotlights = [];
    }
    win.__glassboxSpotlights.push(cleanup);
    win.__glassboxSpotlightCleanup = () => clearSpotlightsInDoc(win, doc);
    win.addEventListener('scroll', sync, true);
    win.addEventListener('resize', sync);
    sync();

    const tick = () => {
      if (stopped) return;
      if (!ring.isConnected) {
        cleanup();
        return;
      }
      sync();
      if (!stopped && typeof win.requestAnimationFrame === 'function') {
        rafId = win.requestAnimationFrame(tick);
      }
    };
    if (typeof win.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(tick);
    }
  }

  function emitClickRipple(win: AugmentedWindow, doc: Document, x: number, y: number): void {
    const ripple = doc.createElement('div');
    ripple.setAttribute('data-glassbox-ripple', 'true');
    Object.assign(ripple.style, {
      position: 'fixed',
      left: `${x - 14}px`,
      top: `${y - 14}px`,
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
    (doc.documentElement || doc.body).appendChild(ripple);
    if (typeof win.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => {
        ripple.style.transform = 'scale(2.1)';
        ripple.style.opacity = '0';
      });
    }
    setTimeout(() => ripple.remove(), 420);
  }

  function findElementInIframe(
    locator: ElementLocator,
    locatorOpts?: { visibleOnly?: boolean; scrollIntoView?: boolean },
  ): HTMLElement | null {
    const { win } = requireIframe();
    const expr = buildFindElementExpression(locator, locatorOpts);
    return (win.eval(expr) as HTMLElement | null) ?? null;
  }

  function diagnoseLocatorInIframe(locator: ElementLocator): string {
    const { win } = requireIframe();
    return String(win.eval(buildDiagnoseLocatorExpression(locator)));
  }

  async function waitForVisibleElement(
    locator: ElementLocator,
    timeoutMs: number,
  ): Promise<HTMLElement> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const el = findElementInIframe(locator, {
        visibleOnly: true,
        scrollIntoView: true,
      });
      if (el) {
        return el;
      }
      if (Date.now() >= deadline) {
        throw new Error(diagnoseLocatorInIframe(locator));
      }
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async function goto(url: string): Promise<void> {
    const iframe = opts.getIframe() as AugmentedIframe | null;
    if (!iframe) {
      throw new Error('Demo browser iframe is not mounted.');
    }

    attachCaptureSink(iframe);
    currentVirtualUrl = resolveVirtualUrl(url, `${baseUrl}/`);
    opts.onUrlChange?.(currentVirtualUrl);

    const html = buildDemoAppHtml({
      baseUrl,
      fulfillmentDelayMs,
      fetchDelayMs,
    });

    if (capturing) {
      docSeq += 1;
      capturedNetwork.push({
        id: `doc_${docSeq}`,
        method: 'GET',
        url: currentVirtualUrl,
        resourceType: 'document',
        status: 200,
        durationMs: 8,
        responseHeaders: { 'Content-Type': 'text/html; charset=utf-8' },
        timestamp: Date.now(),
      });
    }

    if (isJsdomEnvironment()) {
      const doc = iframe.contentDocument;
      if (!doc) {
        throw new Error('Demo browser iframe contentDocument is unavailable.');
      }
      doc.open();
      doc.write(html);
      doc.close();
      await sleep(15);
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        iframe.removeEventListener('load', onLoad);
        clearTimeout(timer);
        resolve();
      };
      const onLoad = () => finish();
      const timer = setTimeout(finish, 3000);
      iframe.addEventListener('load', onLoad);
      iframe.srcdoc = html;
    });
  }

  async function clearHighlight(): Promise<void> {
    const { win, doc } = requireIframe();
    clearSpotlightsInDoc(win, doc);
  }

  async function highlight(
    locator: ElementLocator,
    label?: string,
    highlightOpts?: { append?: boolean },
  ): Promise<void> {
    const el = await waitForVisibleElement(locator, actionTimeoutMs);
    const { win, doc } = requireIframe();
    highlightElement(win, doc, el, label, { append: highlightOpts?.append });
  }

  async function highlightMany(targets: StepHighlightSpec[]): Promise<void> {
    if (targets.length === 0) {
      await clearHighlight();
      return;
    }

    const elements: HTMLElement[] = [];
    for (const target of targets) {
      elements.push(await waitForVisibleElement(target.locator, actionTimeoutMs));
    }

    const { win, doc } = requireIframe();
    for (let i = 0; i < elements.length; i++) {
      highlightElement(win, doc, elements[i]!, targets[i]!.label, {
        append: i > 0,
        index: i + 1,
        total: elements.length,
        scrollIntoView: i === 0,
      });
    }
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
        const el = await waitForVisibleElement(action.locator, actionTimeoutMs);
        const { win, doc } = requireIframe();
        highlightElement(win, doc, el, label);
        if (effectiveTelegraphMs > 0) {
          await sleep(effectiveTelegraphMs);
        }
        const rect = el.getBoundingClientRect();
        emitClickRipple(win, doc, rect.left + rect.width / 2, rect.top + rect.height / 2);
        if (typeof el.focus === 'function') {
          el.focus();
        }
        el.click();
        return;
      }

      case 'fill': {
        const el = await waitForVisibleElement(action.locator, actionTimeoutMs);
        const { win, doc } = requireIframe();
        highlightElement(win, doc, el, label);
        if (effectiveTelegraphMs > 0) {
          await sleep(effectiveTelegraphMs);
        }
        if (typeof el.focus === 'function') {
          el.focus();
        }
        const tag = el.tagName.toLowerCase();
        if (tag === 'textarea') {
          const setter = Object.getOwnPropertyDescriptor(
            win.HTMLTextAreaElement.prototype,
            'value',
          )?.set;
          if (setter) setter.call(el, action.value);
          else (el as HTMLTextAreaElement).value = action.value;
        } else if (tag === 'input') {
          const setter = Object.getOwnPropertyDescriptor(
            win.HTMLInputElement.prototype,
            'value',
          )?.set;
          if (setter) setter.call(el, action.value);
          else (el as HTMLInputElement).value = action.value;
        } else if (el.isContentEditable) {
          el.textContent = action.value;
        } else {
          (el as HTMLInputElement).value = action.value;
        }
        el.dispatchEvent(new win.Event('input', { bubbles: true }));
        el.dispatchEvent(new win.Event('change', { bubbles: true }));
        return;
      }

      case 'select': {
        const el = await waitForVisibleElement(action.locator, actionTimeoutMs);
        const { win, doc } = requireIframe();
        highlightElement(win, doc, el, label);
        if (effectiveTelegraphMs > 0) {
          await sleep(effectiveTelegraphMs);
        }
        if (el.tagName.toLowerCase() !== 'select') {
          throw new Error(`Target element is <${el.tagName.toLowerCase()}>, expected <select>`);
        }
        const selectEl = el as HTMLSelectElement;
        const options = Array.from(selectEl.options || []);
        const match =
          options.find((o) => o.value === action.value) ??
          options.find((o) => o.text.trim() === action.value);
        if (!match) {
          const available = options.map((o) => `${o.value} (${o.text.trim()})`).join(', ');
          throw new Error(
            `Option "${action.value}" not found in <select>. Available: ${available}`,
          );
        }
        if (typeof selectEl.focus === 'function') {
          selectEl.focus();
        }
        const setter = Object.getOwnPropertyDescriptor(
          win.HTMLSelectElement.prototype,
          'value',
        )?.set;
        if (setter) setter.call(selectEl, match.value);
        else selectEl.value = match.value;
        selectEl.dispatchEvent(new win.Event('input', { bubbles: true }));
        selectEl.dispatchEvent(new win.Event('change', { bubbles: true }));
        return;
      }

      case 'press': {
        const { win, doc } = requireIframe();
        let target: HTMLElement | null = doc.activeElement as HTMLElement | null;
        if (action.locator) {
          target = await waitForVisibleElement(action.locator, actionTimeoutMs);
          highlightElement(win, doc, target, label);
          if (typeof target.focus === 'function') {
            target.focus();
          }
        }
        const dispatchTarget = target ?? doc.body ?? doc.documentElement;
        dispatchTarget.dispatchEvent(
          new win.KeyboardEvent('keydown', { key: action.key, bubbles: true }),
        );
        dispatchTarget.dispatchEvent(
          new win.KeyboardEvent('keyup', { key: action.key, bubbles: true }),
        );
        return;
      }

      case 'wait': {
        if (action.ms !== undefined && action.ms > 0) {
          await sleep(action.ms);
        }
        if (action.locator) {
          const el = await waitForVisibleElement(action.locator, actionTimeoutMs);
          const { win, doc } = requireIframe();
          highlightElement(win, doc, el, label);
        } else if (action.ms === undefined) {
          await sleep(60);
        }
        return;
      }

      case 'assert': {
        const expectedState = action.state ?? 'visible';
        const deadline = Date.now() + actionTimeoutMs;

        if (expectedState === 'hidden') {
          while (true) {
            const el = findElementInIframe(action.locator, {
              visibleOnly: true,
              scrollIntoView: false,
            });
            if (!el) return;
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
          const el = findElementInIframe(action.locator, {
            visibleOnly: true,
            scrollIntoView: true,
          });
          if (el) {
            if (action.textContains === undefined) {
              const { win, doc } = requireIframe();
              highlightElement(win, doc, el, label);
              return;
            }
            const tag = el.tagName.toLowerCase();
            lastActualText =
              tag === 'input' || tag === 'textarea' || tag === 'select'
                ? String((el as HTMLInputElement).value ?? '')
                : String(el.innerText ?? el.textContent ?? '');
            if (lastActualText.includes(action.textContains)) {
              const { win, doc } = requireIframe();
              highlightElement(win, doc, el, label);
              return;
            }
          }
          if (Date.now() >= deadline) {
            if (action.textContains !== undefined && lastActualText !== '') {
              throw new Error(
                `Assertion failed for [${formatLocatorDescription(action.locator)}]: expected text containing ${JSON.stringify(action.textContains)}, got ${JSON.stringify(lastActualText.trim())}`,
              );
            }
            throw new Error(`Assertion failed: ${diagnoseLocatorInIframe(action.locator)}`);
          }
          await sleep(POLL_INTERVAL_MS);
        }
      }

      case 'highlight': {
        const el = await waitForVisibleElement(action.locator, actionTimeoutMs);
        const { win, doc } = requireIframe();
        highlightElement(win, doc, el, action.label ?? label);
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
    return currentVirtualUrl;
  }

  async function captureScreenshot(): Promise<string | undefined> {
    return undefined;
  }

  async function captureDomSnapshot(): Promise<string> {
    const { win, doc } = requireIframe();
    const isJsdom = isJsdomEnvironment();

    const isVis = (el: Element): boolean => {
      if (!el.isConnected) return false;
      const st = win.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') {
        return false;
      }
      if (!isJsdom) {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }
      return !el.hasAttribute('hidden');
    };

    const lines = [
      `Title: ${normalizeText(doc.title) || '(untitled)'}`,
      `URL: ${currentVirtualUrl}`,
    ];

    const headings = Array.from(doc.querySelectorAll('h1, h2, h3'))
      .filter(isVis)
      .map((h) => truncateText(normalizeText(h.textContent)))
      .filter(Boolean)
      .slice(0, 15);
    if (headings.length) lines.push(`Headings: ${headings.join(' | ')}`);

    const alerts = Array.from(
      doc.querySelectorAll('[role="alert"], [aria-live="assertive"], .alert, .error'),
    )
      .filter(isVis)
      .map((a) => truncateText(normalizeText((a as HTMLElement).innerText || a.textContent), 120))
      .filter(Boolean)
      .slice(0, 10);
    if (alerts.length) lines.push(`Alerts/Errors: ${alerts.join(' | ')}`);

    const buttons = Array.from(
      doc.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]'),
    )
      .filter(isVis)
      .map((b) =>
        truncateText(
          normalizeText(
            (b as HTMLElement).innerText ||
              (b as HTMLInputElement).value ||
              b.getAttribute('aria-label') ||
              b.textContent ||
              b.id,
          ),
        ),
      )
      .filter(Boolean)
      .slice(0, 20);
    if (buttons.length) lines.push(`Buttons: ${buttons.join(' | ')}`);

    const inputs = Array.from(doc.querySelectorAll('input:not([type="hidden"]), textarea, select'))
      .filter(isVis)
      .map((el) => {
        const tag = el.tagName.toLowerCase();
        const type = tag === 'input' ? (el as HTMLInputElement).type || 'text' : tag;
        const lbl =
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.getAttribute('name') ||
          el.id ||
          'input';
        const val =
          type === 'password' ? '***' : truncateText(String((el as HTMLInputElement).value || ''), 30);
        return `${lbl}[${type}]=${JSON.stringify(val)}`;
      })
      .slice(0, 20);
    if (inputs.length) lines.push(`Inputs: ${inputs.join(' | ')}`);

    return lines.join('\n');
  }

  async function beginStepCapture(): Promise<void> {
    capturedNetwork = [];
    capturedWebSockets = [];
    capturedConsole = [];
    capturing = true;
    const iframe = opts.getIframe() as AugmentedIframe | null;
    if (iframe) {
      attachCaptureSink(iframe);
    }
  }

  async function endStepCapture(): Promise<BrowserCaptureBundle> {
    if (captureSettleMs > 0) {
      await sleep(captureSettleMs);
    }

    const settleDeadline = Date.now() + Math.max(400, fulfillmentDelayMs * 2 + 120);
    while (Date.now() < settleDeadline) {
      const iframe = opts.getIframe() as AugmentedIframe | null;
      const cap = (iframe?.contentWindow as AugmentedWindow | null)?.__glassboxDemoCapture;
      const busy =
        (cap?.inFlightCount ?? 0) > 0 ||
        (cap?.pendingInitCount ?? 0) > 0 ||
        (cap?.pendingFulfillmentCount ?? 0) > 0;
      if (!busy) {
        break;
      }
      await sleep(20);
    }

    capturing = false;
    return {
      network: filterNetworkCaptures(capturedNetwork.slice()),
      webSockets: capturedWebSockets.slice(),
      consoleLogs: capturedConsole.slice(),
    };
  }

  async function resetSession(): Promise<void> {
    const iframe = opts.getIframe() as AugmentedIframe | null;
    if (iframe) {
      delete iframe.__glassboxDemoBackendState;
      const win = iframe.contentWindow as AugmentedWindow | null;
      const doc = iframe.contentDocument;
      if (win && doc) {
        try {
          win.localStorage?.clear();
        } catch {
          // Ignore storage errors.
        }
        try {
          win.sessionStorage?.clear();
        } catch {
          // Ignore storage errors.
        }
        clearSpotlightsInDoc(win, doc);
      }
    }
    await goto('/');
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

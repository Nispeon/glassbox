import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright-core';
import { WebSocketServer } from 'ws';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCdpBrowserDriver, type CdpSessionAdapter } from '../../src/browser/index.js';
import type { BrowserDriver } from '../../src/core/types.js';

function adaptPlaywrightCdp(session: CDPSession): CdpSessionAdapter {
  return {
    send: <T = unknown>(method: string, params?: Record<string, unknown>) =>
      session.send(method as Parameters<CDPSession['send']>[0], params as never) as Promise<T>,
    on: (event, listener) => session.on(event as never, listener as never),
    off: (event, listener) => session.off(event as never, listener as never),
  };
}

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

function startTestServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
  <head>
    <title>Glassbox Test App</title>
    <link rel="stylesheet" href="/assets/app.css" />
  </head>
  <body>
    <main>
      <h1>Glassbox Test App</h1>

      <form id="order-form">
        <div>
          <label for="email-input">Email Address</label>
          <input id="email-input" name="email" type="email" />
        </div>
        <div>
          <label>
            Display Name
            <input id="name-input" data-testid="name-input" type="text" />
          </label>
        </div>
        <div>
          <input id="search-input" aria-label="Search query" placeholder="Search items..." type="text" />
        </div>
        <div>
          <label for="role-select">Account Role</label>
          <select id="role-select">
            <option value="viewer">Viewer</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div>
          <label for="controlled-input">Controlled Field</label>
          <input id="controlled-input" type="text" />
          <span id="controlled-events" data-testid="controlled-events"></span>
        </div>
        <button id="submit-btn" type="button">Submit Order</button>
      </form>

      <div id="order-result" role="alert" data-testid="order-result" style="display: none;"></div>
      <div data-testid="hidden-box" style="display: none;">Secret Hidden Text</div>

      <button id="delay-btn" data-testid="delay-btn" type="button">Show Delayed</button>
      <button id="hide-btn" data-testid="hide-btn" type="button">Hide Delayed</button>
      <div id="delayed-msg" data-testid="delayed-msg" style="display: none;">Loaded Async!</div>

      <button id="ws-btn" data-testid="ws-btn" type="button">Send WS</button>
      <div id="ws-output" data-testid="ws-output"></div>

      <button id="console-btn" data-testid="console-btn" type="button">Log Console</button>

      <a href="/session">Session Page</a>
      <img src="/assets/logo.png" alt="Logo" />
      <img src="/assets/missing.png" alt="Missing" />
    </main>
    <script src="/assets/app.js"></script>
  </body>
</html>`);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/session') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': 'gb_session=abc123; Path=/',
        });
        res.end(`<!doctype html>
<html>
  <head><title>Session Page</title></head>
  <body>
    <h1>Session State</h1>
    <button id="seed-btn" type="button">Seed Storage</button>
    <div id="session-info" data-testid="session-info"></div>
    <script>
      function renderInfo() {
        document.getElementById('session-info').textContent = JSON.stringify({
          cookie: document.cookie,
          local: localStorage.getItem('gb_token'),
          session: sessionStorage.getItem('gb_draft'),
        });
      }
      document.getElementById('seed-btn').addEventListener('click', () => {
        localStorage.setItem('gb_token', 'tok_123');
        sessionStorage.setItem('gb_draft', 'draft_456');
        renderInfo();
      });
      renderInfo();
    </script>
  </body>
</html>`);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/session-check') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
  <head><title>Session Check</title></head>
  <body>
    <div id="session-info" data-testid="session-info"></div>
    <script>
      document.getElementById('session-info').textContent = JSON.stringify({
        cookie: document.cookie,
        local: localStorage.getItem('gb_token'),
        session: sessionStorage.getItem('gb_draft'),
      });
    </script>
  </body>
</html>`);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/assets/app.css') {
        res.writeHead(200, { 'Content-Type': 'text/css' });
        res.end('body { font-family: sans-serif; }');
        return;
      }

      if (req.method === 'GET' && url.pathname === '/assets/app.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end(`
          // Simulate React controlled input value tracker
          (function () {
            var controlled = document.getElementById('controlled-input');
            var eventsEl = document.getElementById('controlled-events');
            var tracked = '';
            var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
            Object.defineProperty(controlled, 'value', {
              configurable: true,
              get: function () { return desc.get.call(this); },
              set: function (v) { tracked = String(v); desc.set.call(this, v); }
            });
            var seen = [];
            controlled.addEventListener('input', function () {
              // If caller bypassed native setter and hit instance setter, tracked === controlled.value
              // React detects new values only when native setter was used so tracked !== controlled.value
              seen.push('input:' + (tracked !== desc.get.call(controlled) ? 'native' : 'instance') + ':' + desc.get.call(controlled));
              eventsEl.textContent = seen.join(',');
            });
            controlled.addEventListener('change', function () {
              seen.push('change:' + desc.get.call(controlled));
              eventsEl.textContent = seen.join(',');
            });

            document.getElementById('submit-btn').addEventListener('click', async function () {
              var payload = {
                email: document.getElementById('email-input').value,
                name: document.getElementById('name-input').value,
                role: document.getElementById('role-select').value,
              };
              var resp = await fetch('/api/orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
              });
              var data = await resp.json();
              var resultEl = document.getElementById('order-result');
              resultEl.style.display = 'block';
              resultEl.textContent = 'Order #' + data.orderId + ' created for ' + data.received.email;
            });

            document.getElementById('delay-btn').addEventListener('click', function () {
              setTimeout(function () {
                document.getElementById('delayed-msg').style.display = 'block';
              }, 80);
            });

            document.getElementById('hide-btn').addEventListener('click', function () {
              document.getElementById('delayed-msg').style.display = 'none';
            });

            document.getElementById('search-input').addEventListener('keydown', function (e) {
              if (e.key === 'Enter') {
                var resultEl = document.getElementById('order-result');
                resultEl.style.display = 'block';
                resultEl.textContent = 'Searched: ' + e.target.value;
              }
            });

            document.getElementById('ws-btn').addEventListener('click', function () {
              var wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
              var ws = new WebSocket(wsUrl);
              ws.addEventListener('open', function () {
                ws.send(JSON.stringify({ action: 'ping' }));
              });
              ws.addEventListener('message', function (ev) {
                document.getElementById('ws-output').textContent = ev.data;
                ws.close();
              });
            });

            document.getElementById('console-btn').addEventListener('click', function () {
              console.log('hello log');
              console.warn('careful warn');
              console.error('boom error');
            });
          })();
        `);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/assets/logo.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(TINY_PNG);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/orders') {
        let raw = '';
        req.on('data', (chunk) => {
          raw += chunk;
        });
        req.on('end', () => {
          const parsed = JSON.parse(raw || '{}');
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, orderId: 42, received: parsed }));
        });
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    });

    const wss = new WebSocketServer({ server, path: '/ws' });
    wss.on('connection', (socket) => {
      socket.on('message', (data) => {
        socket.send(`echo:${data.toString()}`);
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve({
        baseUrl,
        close: () =>
          new Promise<void>((done) => {
            wss.close(() => {
              server.close(() => done());
            });
          }),
      });
    });
  });
}

describe('createCdpBrowserDriver', () => {
  let server: { baseUrl: string; close: () => Promise<void> };
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let cdp: CDPSession;
  let driver: BrowserDriver;

  beforeAll(async () => {
    server = await startTestServer();
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      headless: true,
    });
  });

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  beforeEach(async () => {
    context = await browser.newContext();
    page = await context.newPage();
    cdp = await context.newCDPSession(page);
    driver = createCdpBrowserDriver(adaptPlaywrightCdp(cdp), {
      resolveUrl: (u) => (u.startsWith('/') ? `${server.baseUrl}${u}` : u),
      actionTimeoutMs: 1500,
      telegraphMs: 0,
    });
  });

  afterEach(async () => {
    await context?.close();
  });

  it('navigates with goto, resolves relative URLs, and reports current URL', async () => {
    await driver.goto('/');
    expect(await driver.getCurrentUrl()).toBe(`${server.baseUrl}/`);
  });

  it('supports semantic locators (label, placeholder, testId, role, text, css), fill, select, click, press, wait, and assert', async () => {
    await driver.goto('/');

    // <label for>
    await driver.performAction({
      type: 'fill',
      locator: { by: 'label', label: 'Email Address' },
      value: 'ada@glassbox.dev',
    });

    // wrapping <label> + testId
    await driver.performAction({
      type: 'fill',
      locator: { by: 'testId', testId: 'name-input' },
      value: 'Ada Lovelace',
    });

    // select by label
    await driver.performAction({
      type: 'select',
      locator: { by: 'label', label: 'Account Role' },
      value: 'admin',
    });

    // controlled input triggers native setter + input & change events
    await driver.performAction({
      type: 'fill',
      locator: { by: 'label', label: 'Controlled Field' },
      value: 'react-safe',
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'controlled-events' },
      state: 'visible',
      textContains: 'input:native:react-safe,change:react-safe',
    });

    // click by role + name
    await driver.performAction({
      type: 'click',
      locator: { by: 'role', role: 'button', name: 'Submit Order' },
    });

    // assert visible + textContains
    await driver.performAction({
      type: 'assert',
      locator: { by: 'role', role: 'alert' },
      state: 'visible',
      textContains: 'Order #42 created for ada@glassbox.dev',
    });

    // placeholder + press Enter
    await driver.performAction({
      type: 'fill',
      locator: { by: 'placeholder', placeholder: 'Search items...' },
      value: 'telemetry',
    });
    await driver.performAction({
      type: 'press',
      locator: { by: 'label', label: 'Search query' },
      key: 'Enter',
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'text', text: 'Searched: telemetry' },
      state: 'visible',
    });

    // wait for locator to appear after async click
    await driver.performAction({
      type: 'click',
      locator: { by: 'css', selector: '#delay-btn' },
    });
    await driver.performAction({
      type: 'wait',
      locator: { by: 'testId', testId: 'delayed-msg' },
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'delayed-msg' },
      state: 'visible',
      textContains: 'Loaded Async!',
    });

    // hide and assert hidden
    await driver.performAction({
      type: 'click',
      locator: { by: 'testId', testId: 'hide-btn' },
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'delayed-msg' },
      state: 'hidden',
    });
  });

  it('throws a clear diagnostic error when a locator cannot be found', async () => {
    await driver.goto('/');
    await expect(
      driver.performAction({
        type: 'click',
        locator: { by: 'role', role: 'button', name: 'Nonexistent Action' },
      }),
    ).rejects.toThrow(/Nonexistent Action/);
  });

  it('injects and cleans up the spotlight overlay and supports action spotlight labels', async () => {
    await driver.goto('/');

    await driver.highlight(
      { by: 'role', role: 'button', name: 'Submit Order' },
      'Step 1: Submit',
    );

    const spotlightInfo = await page.evaluate(() => {
      const els = document.querySelectorAll('[data-glassbox-spotlight="true"]');
      if (els.length !== 1) return { count: els.length };
      const el = els[0] as HTMLElement;
      const rect = el.getBoundingClientRect();
      return {
        count: els.length,
        pointerEvents: getComputedStyle(el).pointerEvents,
        zIndex: getComputedStyle(el).zIndex,
        width: rect.width,
        height: rect.height,
        text: el.textContent,
      };
    });

    expect(spotlightInfo.count).toBe(1);
    expect(spotlightInfo.pointerEvents).toBe('none');
    expect(spotlightInfo.zIndex).toBe('2147483647');
    expect(spotlightInfo.width).toBeGreaterThan(0);
    expect(spotlightInfo.height).toBeGreaterThan(0);
    expect(spotlightInfo.text).toContain('Step 1: Submit');

    // Highlighting another element replaces the previous spotlight
    await driver.performAction(
      {
        type: 'click',
        locator: { by: 'testId', testId: 'console-btn' },
      },
      { spotlightLabel: 'Step 2: Console' },
    );

    const replacedText = await page.evaluate(() => {
      const els = document.querySelectorAll('[data-glassbox-spotlight="true"]');
      return { count: els.length, text: els[0]?.textContent ?? '' };
    });
    expect(replacedText.count).toBe(1);
    expect(replacedText.text).toContain('Step 2: Console');

    await driver.clearHighlight();
    const remaining = await page.evaluate(
      () => document.querySelectorAll('[data-glassbox-spotlight="true"]').length,
    );
    expect(remaining).toBe(0);
  });

  it('tracks the spotlight overlay when the element shifts layout and removes it when the element disappears', async () => {
    await driver.goto('/');

    await driver.highlight(
      { by: 'role', role: 'button', name: 'Submit Order' },
      'Track me',
    );

    const before = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Submit Order'),
      )!;
      const ring = document.querySelector('[data-glassbox-spotlight="true"]') as HTMLElement;
      return {
        btnTop: Math.round(btn.getBoundingClientRect().top),
        ringTop: Math.round(ring.getBoundingClientRect().top),
      };
    });
    expect(Math.abs(before.ringTop - (before.btnTop - 4))).toBeLessThanOrEqual(2);

    // Shift layout by inserting a 120px banner above the form
    await page.evaluate(() => {
      const spacer = document.createElement('div');
      spacer.id = 'layout-shift-banner';
      spacer.style.height = '120px';
      document.body.prepend(spacer);
    });

    await page.waitForTimeout(100);

    const afterMove = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Submit Order'),
      )!;
      const ring = document.querySelector('[data-glassbox-spotlight="true"]') as HTMLElement | null;
      return {
        btnTop: Math.round(btn.getBoundingClientRect().top),
        ringTop: ring ? Math.round(ring.getBoundingClientRect().top) : null,
      };
    });

    expect(afterMove.btnTop).toBeGreaterThan(before.btnTop + 100);
    expect(afterMove.ringTop).not.toBeNull();
    expect(Math.abs(afterMove.ringTop! - (afterMove.btnTop - 4))).toBeLessThanOrEqual(2);

    // Hide the target element -> spotlight should auto-remove instead of floating
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Submit Order'),
      ) as HTMLElement;
      btn.style.display = 'none';
    });

    await page.waitForTimeout(100);

    const afterHideCount = await page.evaluate(
      () => document.querySelectorAll('[data-glassbox-spotlight="true"]').length,
    );
    expect(afterHideCount).toBe(0);
  });

  it('supports highlight step action, scroll-into-view, multi-element numbered spotlights, and append mode', async () => {
    await driver.goto('/');

    // 1. Multi-element highlightMany draws numbered spotlights for every target simultaneously
    await driver.highlightMany([
      { locator: { by: 'role', role: 'button', name: 'Submit Order' }, label: 'Submit button' },
      { locator: { by: 'testId', testId: 'console-btn' }, label: 'Console trigger' },
    ]);

    const multiInfo = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('[data-glassbox-spotlight="true"]'));
      return els.map((el) => ({
        index: el.getAttribute('data-glassbox-spotlight-index'),
        text: el.textContent ?? '',
      }));
    });
    expect(multiInfo).toHaveLength(2);
    expect(multiInfo[0]?.index).toBe('1');
    expect(multiInfo[0]?.text).toContain('Submit button');
    expect(multiInfo[1]?.index).toBe('2');
    expect(multiInfo[1]?.text).toContain('Console trigger');

    // Hiding only the first target removes only its spotlight, keeping the second active
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Submit Order'),
      ) as HTMLElement;
      btn.style.display = 'none';
    });
    await page.waitForTimeout(100);
    const remainingAfterPartialHide = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('[data-glassbox-spotlight="true"]'));
      return els.map((el) => el.textContent ?? '');
    });
    expect(remainingAfterPartialHide).toHaveLength(1);
    expect(remainingAfterPartialHide[0]).toContain('Console trigger');

    // 2. Append mode adds another spotlight without clearing existing ones
    await driver.highlight(
      { by: 'label', label: 'Email Address' },
      'Email input',
      { append: true },
    );
    const afterAppendCount = await page.evaluate(
      () => document.querySelectorAll('[data-glassbox-spotlight="true"]').length,
    );
    expect(afterAppendCount).toBe(2);

    // clearHighlight clears every active spotlight
    await driver.clearHighlight();
    expect(
      await page.evaluate(
        () => document.querySelectorAll('[data-glassbox-spotlight="true"]').length,
      ),
    ).toBe(0);

    // 3. Action type 'highlight' scrolls an off-screen element into view and spotlights it without clicking
    await page.evaluate(() => {
      const spacer = document.createElement('div');
      spacer.style.height = '2200px';
      document.body.appendChild(spacer);

      const target = document.createElement('button');
      target.setAttribute('data-testid', 'offscreen-callout');
      target.textContent = 'Far Below Card';
      target.dataset.clicked = 'false';
      target.addEventListener('click', () => {
        target.dataset.clicked = 'true';
      });
      document.body.appendChild(target);
      window.scrollTo(0, 0);
    });

    await driver.performAction({
      type: 'highlight',
      locator: { by: 'testId', testId: 'offscreen-callout' },
      label: 'Look down here',
    });

    const offscreenResult = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="offscreen-callout"]') as HTMLElement;
      const rect = el.getBoundingClientRect();
      const ring = document.querySelector('[data-glassbox-spotlight="true"]') as HTMLElement | null;
      return {
        scrollY: window.scrollY,
        inViewport: rect.top >= 0 && rect.bottom <= window.innerHeight,
        clicked: el.dataset.clicked,
        ringText: ring?.textContent ?? '',
      };
    });
    expect(offscreenResult.scrollY).toBeGreaterThan(1000);
    expect(offscreenResult.inViewport).toBe(true);
    expect(offscreenResult.clicked).toBe('false');
    expect(offscreenResult.ringText).toContain('Look down here');
  });

  it('telegraphs the spotlight before clicking and emits a click ripple when telegraphMs > 0', async () => {
    const telegraphedDriver = createCdpBrowserDriver(adaptPlaywrightCdp(cdp), {
      resolveUrl: (u) => (u.startsWith('/') ? `${server.baseUrl}${u}` : u),
      actionTimeoutMs: 5000,
      telegraphMs: 220,
    });

    await telegraphedDriver.goto('/');

    // Instrument the Submit Order button to record whether the spotlight was already visible when clicked
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Submit Order'),
      )!;
      (window as unknown as { __clickObserved?: { hadSpotlight: boolean; at: number } }).__clickObserved =
        undefined;
      btn.addEventListener('click', () => {
        (window as unknown as { __clickObserved?: { hadSpotlight: boolean; at: number } }).__clickObserved =
          {
            hadSpotlight: document.querySelectorAll('[data-glassbox-spotlight="true"]').length === 1,
            at: performance.now(),
          };
      });
    });

    const start = Date.now();
    await telegraphedDriver.performAction(
      {
        type: 'click',
        locator: { by: 'role', role: 'button', name: 'Submit Order' },
      },
      { spotlightLabel: 'Click submit' },
    );
    const elapsed = Date.now() - start;

    const observed = await page.evaluate(() => ({
      click: (window as unknown as { __clickObserved?: { hadSpotlight: boolean } }).__clickObserved,
      rippleCount: document.querySelectorAll('[data-glassbox-ripple="true"]').length,
    }));

    expect(elapsed).toBeGreaterThanOrEqual(190);
    expect(observed.click?.hadSpotlight).toBe(true);
    expect(observed.rippleCount).toBe(1);
  });

  it('holds the full telegraphMs spotlight before fill and select without capping at 300ms', async () => {
    const telegraphedDriver = createCdpBrowserDriver(adaptPlaywrightCdp(cdp), {
      resolveUrl: (u) => (u.startsWith('/') ? `${server.baseUrl}${u}` : u),
      actionTimeoutMs: 5000,
      telegraphMs: 360,
    });

    await telegraphedDriver.goto('/');

    await page.evaluate(() => {
      const email = document.getElementById('email-input')!;
      const role = document.getElementById('role-select')!;
      const win = window as unknown as {
        __telegraphObserved?: { fillHadSpotlight?: boolean; selectHadSpotlight?: boolean };
      };
      win.__telegraphObserved = {};
      email.addEventListener('input', () => {
        win.__telegraphObserved!.fillHadSpotlight =
          document.querySelectorAll('[data-glassbox-spotlight="true"]').length === 1;
      });
      role.addEventListener('change', () => {
        win.__telegraphObserved!.selectHadSpotlight =
          document.querySelectorAll('[data-glassbox-spotlight="true"]').length === 1;
      });
    });

    const fillStart = Date.now();
    await telegraphedDriver.performAction(
      {
        type: 'fill',
        locator: { by: 'label', label: 'Email Address' },
        value: 'grace@glassbox.dev',
      },
      { spotlightLabel: 'Enter email' },
    );
    const fillElapsed = Date.now() - fillStart;

    const selectStart = Date.now();
    await telegraphedDriver.performAction(
      {
        type: 'select',
        locator: { by: 'label', label: 'Account Role' },
        value: 'admin',
      },
      { spotlightLabel: 'Choose role' },
    );
    const selectElapsed = Date.now() - selectStart;

    const observed = await page.evaluate(
      () =>
        (
          window as unknown as {
            __telegraphObserved?: { fillHadSpotlight?: boolean; selectHadSpotlight?: boolean };
          }
        ).__telegraphObserved,
    );

    expect(fillElapsed).toBeGreaterThanOrEqual(330);
    expect(selectElapsed).toBeGreaterThanOrEqual(330);
    expect(observed?.fillHadSpotlight).toBe(true);
    expect(observed?.selectHadSpotlight).toBe(true);
  });

  it('captures PNG screenshots and concise DOM snapshots', async () => {
    await driver.goto('/');
    await driver.performAction({
      type: 'fill',
      locator: { by: 'label', label: 'Email Address' },
      value: 'ada@glassbox.dev',
    });
    await driver.performAction({
      type: 'click',
      locator: { by: 'role', role: 'button', name: 'Submit Order' },
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'role', role: 'alert' },
      state: 'visible',
      textContains: 'Order #42 created',
    });

    const screenshot = await driver.captureScreenshot();
    expect(screenshot).toBeDefined();
    expect(screenshot!.startsWith('data:image/png;base64,')).toBe(true);
    const pngBytes = Buffer.from(screenshot!.replace('data:image/png;base64,', ''), 'base64');
    expect(pngBytes.subarray(0, 4).toString('hex')).toBe('89504e47');

    const snapshot = await driver.captureDomSnapshot();
    expect(snapshot).toContain('Title: Glassbox Test App');
    expect(snapshot).toContain('Headings: Glassbox Test App');
    expect(snapshot).toContain('Alerts/Errors: Order #42 created for ada@glassbox.dev');
    expect(snapshot).toContain('Buttons:');
    expect(snapshot).toContain('Submit Order');
    expect(snapshot).toContain('Links: Session Page -> /session');
    expect(snapshot).toContain('Inputs:');
  });

  it('captures HTTP POST JSON traffic, keeps failed static assets, and filters noisy 200 static assets', async () => {
    await driver.beginStepCapture();
    await driver.goto('/');
    const loadBundle = await driver.endStepCapture();

    const urls = loadBundle.network.map((n) => new URL(n.url).pathname);
    expect(urls).toContain('/');
    expect(urls).toContain('/assets/missing.png'); // 404 static asset is kept
    expect(urls).not.toContain('/assets/app.css');
    expect(urls).not.toContain('/assets/app.js');
    expect(urls).not.toContain('/assets/logo.png');

    const missingAsset = loadBundle.network.find((n) => new URL(n.url).pathname === '/assets/missing.png');
    expect(missingAsset?.status).toBe(404);

    // Now capture an API POST JSON request/response
    await driver.performAction({
      type: 'fill',
      locator: { by: 'label', label: 'Email Address' },
      value: 'grace@glassbox.dev',
    });
    await driver.performAction({
      type: 'fill',
      locator: { by: 'testId', testId: 'name-input' },
      value: 'Grace Hopper',
    });

    await driver.beginStepCapture();
    await driver.performAction({
      type: 'click',
      locator: { by: 'role', role: 'button', name: 'Submit Order' },
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'role', role: 'alert' },
      state: 'visible',
      textContains: 'Order #42 created for grace@glassbox.dev',
    });
    const apiBundle = await driver.endStepCapture();

    const orderReq = apiBundle.network.find(
      (n) => n.method === 'POST' && new URL(n.url).pathname === '/api/orders',
    );
    expect(orderReq).toBeDefined();
    expect(orderReq?.status).toBe(201);
    expect(orderReq?.durationMs).toBeGreaterThanOrEqual(0);
    expect(orderReq?.requestBody).toContain('grace@glassbox.dev');
    expect(orderReq?.responseBody).toContain('"orderId":42');
  });

  it('captures WebSocket frames and console messages during a step', async () => {
    await driver.goto('/');

    await driver.beginStepCapture();
    await driver.performAction({
      type: 'click',
      locator: { by: 'testId', testId: 'ws-btn' },
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'ws-output' },
      state: 'visible',
      textContains: 'echo:{"action":"ping"}',
    });
    await driver.performAction({
      type: 'click',
      locator: { by: 'testId', testId: 'console-btn' },
    });
    // Allow console events to flush over CDP
    await driver.performAction({ type: 'wait', ms: 50 });
    const bundle = await driver.endStepCapture();

    expect(bundle.webSockets.some((w) => w.direction === 'sent' && w.payload === '{"action":"ping"}')).toBe(
      true,
    );
    expect(
      bundle.webSockets.some(
        (w) => w.direction === 'received' && w.payload === 'echo:{"action":"ping"}' && w.url.endsWith('/ws'),
      ),
    ).toBe(true);

    expect(bundle.consoleLogs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'log', text: 'hello log' }),
        expect.objectContaining({ level: 'warn', text: 'careful warn' }),
        expect.objectContaining({ level: 'error', text: 'boom error' }),
      ]),
    );
  });

  it('supports exact matching on semantic locators', async () => {
    await driver.goto('/');

    // Substring match succeeds when exact is omitted/false
    await driver.performAction({
      type: 'assert',
      locator: { by: 'role', role: 'button', name: 'Submit' },
      state: 'visible',
    });

    // Exact match requires full string
    await expect(
      driver.performAction({
        type: 'assert',
        locator: { by: 'role', role: 'button', name: 'Submit', exact: true },
        state: 'visible',
      }),
    ).rejects.toThrow(/role="button" name="Submit"/);

    await driver.performAction({
      type: 'assert',
      locator: { by: 'role', role: 'button', name: 'Submit Order', exact: true },
      state: 'visible',
    });
  });

  it('retains failed network requests with errorText in step capture', async () => {
    await driver.goto('/');
    await driver.beginStepCapture();
    await page.evaluate(() => {
      return fetch('http://127.0.0.1:1/unreachable.js').catch(() => {});
    });
    await driver.performAction({ type: 'wait', ms: 50 });
    const bundle = await driver.endStepCapture();

    const failed = bundle.network.find((n) => n.url.includes('unreachable.js'));
    expect(failed).toBeDefined();
    expect(failed?.errorText).toBeTruthy();
  });

  it('resets cookies, localStorage, and sessionStorage in resetSession', async () => {
    await driver.goto('/session');
    await driver.performAction({
      type: 'click',
      locator: { by: 'role', role: 'button', name: 'Seed Storage' },
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'session-info' },
      state: 'visible',
      textContains: 'gb_session=abc123',
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'session-info' },
      state: 'visible',
      textContains: 'tok_123',
    });
    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'session-info' },
      state: 'visible',
      textContains: 'draft_456',
    });

    await driver.resetSession();
    await driver.goto('/session-check');

    await driver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'session-info' },
      state: 'visible',
      textContains: '{"cookie":"","local":null,"session":null}',
    });
  });

  it('executes a batch action quickly with telegraph only on the final sub-action and captures network', async () => {
    const telegraphedDriver = createCdpBrowserDriver(adaptPlaywrightCdp(cdp), {
      resolveUrl: (u) => (u.startsWith('/') ? `${server.baseUrl}${u}` : u),
      actionTimeoutMs: 5000,
      telegraphMs: 250,
    });

    await telegraphedDriver.goto('/');

    await page.evaluate(() => {
      const email = document.getElementById('email-input')!;
      const submit = document.getElementById('submit-btn')!;
      const win = window as unknown as {
        __batchObserved?: { emailSpotlightLabelCount?: number; submitSpotlightText?: string | null };
      };
      win.__batchObserved = {};
      email.addEventListener('input', () => {
        const badge = document.querySelector('[data-glassbox-spotlight-label="true"]');
        win.__batchObserved!.emailSpotlightLabelCount = badge ? 1 : 0;
      });
      submit.addEventListener('click', () => {
        const badge = document.querySelector('[data-glassbox-spotlight-label="true"]');
        win.__batchObserved!.submitSpotlightText = badge?.textContent ?? null;
      });
    });

    await telegraphedDriver.beginStepCapture();
    const start = Date.now();
    await telegraphedDriver.performAction(
      {
        type: 'batch',
        actions: [
          {
            type: 'fill',
            locator: { by: 'label', label: 'Email Address' },
            value: 'batch@glassbox.dev',
          },
          {
            type: 'fill',
            locator: { by: 'testId', testId: 'name-input' },
            value: 'Batch User',
          },
          {
            type: 'select',
            locator: { by: 'label', label: 'Account Role' },
            value: 'admin',
          },
          {
            type: 'click',
            locator: { by: 'role', role: 'button', name: 'Submit Order' },
          },
        ],
      },
      { spotlightLabel: 'Submit batch order' },
    );
    const elapsed = Date.now() - start;

    await telegraphedDriver.performAction({
      type: 'assert',
      locator: { by: 'testId', testId: 'order-result' },
      state: 'visible',
      textContains: 'Order #42 created for batch@glassbox.dev',
    });
    const bundle = await telegraphedDriver.endStepCapture();

    const observed = await page.evaluate(
      () =>
        (
          window as unknown as {
            __batchObserved?: { emailSpotlightLabelCount?: number; submitSpotlightText?: string | null };
          }
        ).__batchObserved,
    );

    // Final action held the ~250ms telegraph with spotlightLabel; intermediate 3 actions skipped telegraph.
    expect(elapsed).toBeGreaterThanOrEqual(220);
    expect(elapsed).toBeLessThan(700);
    expect(observed?.emailSpotlightLabelCount).toBe(0);
    expect(observed?.submitSpotlightText).toBe('Submit batch order');

    const orderReq = bundle.network.find((n) => n.url.includes('/api/orders'));
    expect(orderReq).toBeDefined();
    expect(orderReq?.status).toBe(201);
    expect(JSON.parse(orderReq?.requestBody ?? '{}')).toEqual({
      email: 'batch@glassbox.dev',
      name: 'Batch User',
      role: 'admin',
    });
  });

  it('reports the failing sub-action index and type when a batch sub-action fails in Chromium', async () => {
    const fastBatchDriver = createCdpBrowserDriver(adaptPlaywrightCdp(cdp), {
      resolveUrl: (u) => (u.startsWith('/') ? `${server.baseUrl}${u}` : u),
      actionTimeoutMs: 200,
      telegraphMs: 0,
    });

    await fastBatchDriver.goto('/');

    await expect(
      fastBatchDriver.performAction({
        type: 'batch',
        actions: [
          {
            type: 'fill',
            locator: { by: 'label', label: 'Email Address' },
            value: 'ok@glassbox.dev',
          },
          {
            type: 'fill',
            locator: { by: 'testId', testId: 'non-existent-field' },
            value: 'nope',
          },
          {
            type: 'click',
            locator: { by: 'role', role: 'button', name: 'Submit Order' },
          },
        ],
      }),
    ).rejects.toThrow(/^Batch action 2\/3 \(fill\) failed:/);
  });
});

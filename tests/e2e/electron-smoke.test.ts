import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { _electron as electron, type ElectronApplication } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGlassboxMcpServer } from '../../src/bridge/mcp-server.js';
import { readRuntimeConfig } from '../../src/bridge/runtime-config.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function startFixtureServer(): Promise<{ server: Server; url: string }> {
  return new Promise((resolve, reject) => {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

      if (req.method === 'GET' && reqUrl.pathname === '/checkout') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
  <head><title>Fixture Checkout</title></head>
  <body>
    <h1>Express Checkout</h1>
    <form id="checkout-form">
      <label for="email-input">Email address</label>
      <input id="email-input" type="email" placeholder="you@example.com" />
      <button type="submit">Place Order</button>
    </form>
    <p id="status" role="status"></p>
    <script>
      document.getElementById('checkout-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('email-input').value;
        const resp = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, totalCents: 4200 }),
        });
        const data = await resp.json();
        document.getElementById('status').textContent = 'Confirmed #' + data.orderId;
      });
    </script>
  </body>
</html>`);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/orders') {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
            email?: string;
          };
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              orderId: 'ord_9001',
              status: 'created',
              email: parsed.email ?? null,
            }),
          );
        });
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Expected TCP address'));
        return;
      }
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function waitForBridgeConfig(runtimeDir: string, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const cfg = readRuntimeConfig(runtimeDir);
    if (cfg) {
      try {
        const res = await fetch(`http://127.0.0.1:${cfg.port}/health`, {
          headers: { Authorization: `Bearer ${cfg.token}` },
        });
        if (res.ok) return cfg;
      } catch {
        // Still booting
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for Electron Glassbox bridge config');
}

async function waitForRendererWindow(app: ElectronApplication) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const match = app.windows().find((w) => w.url().includes('index.html'));
    if (match) return match;
    await new Promise((r) => setTimeout(r, 100));
  }
  return app.firstWindow();
}

describe('Electron E2E smoke test', () => {
  let fixtureServer: Server;
  let fixtureUrl: string;
  let runtimeDir: string;
  let electronApp: ElectronApplication;
  let mcpClient: Client;

  beforeAll(async () => {
    const fixture = await startFixtureServer();
    fixtureServer = fixture.server;
    fixtureUrl = fixture.url;
    runtimeDir = mkdtempSync(path.join(tmpdir(), 'glassbox-e2e-'));

    electronApp = await electron.launch({
      args: [PACKAGE_ROOT, '--no-sandbox', `--user-data-dir=${path.join(runtimeDir, 'user-data')}`],
      env: {
        ...process.env,
        GLASSBOX_RUNTIME_DIR: runtimeDir,
        GLASSBOX_ALLOW_MULTI_INSTANCE: '1',
        GLASSBOX_PARTITION: `e2e-${Date.now()}`,
        GLASSBOX_TELEGRAPH_MS: '0',
      },
    });

    const bridgeCfg = await waitForBridgeConfig(runtimeDir);

    const mcpServer = createGlassboxMcpServer({
      getConnection: async () => ({
        url: `http://127.0.0.1:${bridgeCfg.port}`,
        token: bridgeCfg.token,
      }),
    });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await mcpServer.connect(serverTransport);

    mcpClient = new Client({ name: 'glassbox-e2e-agent', version: '1.0.0' });
    await mcpClient.connect(clientTransport);
  });

  afterAll(async () => {
    await mcpClient?.close().catch(() => undefined);
    await electronApp?.close().catch(() => undefined);
    await new Promise<void>((resolve) => fixtureServer?.close(() => resolve()));
    if (runtimeDir) {
      rmSync(runtimeDir, { recursive: true, force: true });
    }
  });

  it('pushes a walkthrough over MCP, executes live steps in WebContentsView with CDP capture, reviews snapshots, and exchanges chat messages', async () => {
    const page = await waitForRendererWindow(electronApp);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });
    await page.waitForLoadState('domcontentloaded');

    // Empty state before any agent connects
    await page.getByText(/no active walkthrough/i).waitFor({ state: 'visible', timeout: 10_000 });

    // Agent pushes a 3-step PR walkthrough with animated flow diagram via MCP
    const createRes = await mcpClient.callTool({
      name: 'walkthrough_create',
      arguments: {
        title: 'PR #42: Express Checkout',
        baseUrl: fixtureUrl,
        diagram: {
          title: 'Order Pipeline',
          nodes: [
            { id: 'ui', label: 'Checkout Form', layer: 'browser', fileRef: 'src/Checkout.tsx:12' },
            { id: 'api', label: 'POST /api/orders', layer: 'api', note: 'Creates order record' },
            { id: 'db', label: 'orders table', layer: 'db' },
          ],
          edges: [
            { id: 'e1', from: 'ui', to: 'api', label: 'JSON' },
            { id: 'e2', from: 'api', to: 'db', label: 'INSERT' },
          ],
        },
        steps: [
          {
            id: 'open',
            title: 'Open checkout page',
            headline: 'Loads the Express Checkout form.',
            explanation: 'Detailed explanation of the checkout page SSR route.',
            action: { type: 'goto', url: '/checkout' },
            activePath: { activeNodes: ['ui'], activeEdges: [] },
          },
          {
            id: 'fill-email',
            title: 'Enter customer email',
            headline: 'Fills the email field using semantic label locator.',
            action: {
              type: 'fill',
              locator: { by: 'label', label: 'Email address' },
              value: 'alice@example.com',
            },
            activePath: { activeNodes: ['ui'], activeEdges: [] },
          },
          {
            id: 'submit',
            title: 'Submit order',
            headline: 'Posts the order to POST /api/orders and renders the order ID.',
            backendSummary: 'Validates email and inserts into orders table.',
            explanation: 'Deep dive into idempotency keys and database transactions.',
            codePointers: [
              {
                file: 'src/api/orders.ts',
                lines: '18-41',
                summary: 'Creates order and returns 201',
              },
            ],
            action: {
              type: 'click',
              locator: { by: 'role', role: 'button', name: 'Place Order' },
            },
            activePath: { activeNodes: ['ui', 'api', 'db'], activeEdges: ['e1', 'e2'] },
          },
        ],
      },
    });

    const createdText = (createRes.content as Array<{ text: string }>)[0]!.text;
    const created = JSON.parse(createdText) as { sessionId: string };
    expect(created.sessionId).toBeTruthy();

    // Renderer receives walkthrough live via Electron IPC
    await page.getByText('Loads the Express Checkout form.').waitFor({ state: 'visible' });

    // Written explanation is collapsed by default
    const explanationToggle = page.getByRole('button', { name: /written explanation/i });
    expect(await explanationToggle.getAttribute('aria-expanded')).toBe('false');

    // Execute all 3 steps inside the real embedded WebContentsView
    const runNextBtn = page.getByRole('button', { name: /run next step/i });

    // Step 1: goto /checkout
    await runNextBtn.click();
    await page
      .locator('.gb-step-pill[aria-current="step"] .gb-step-dot--paused')
      .waitFor({ state: 'visible', timeout: 10_000 });

    // Step 2: fill email via semantic label locator
    await runNextBtn.click();
    await page
      .getByText('Fills the email field using semantic label locator.')
      .waitFor({ state: 'visible', timeout: 10_000 });
    await page
      .locator('.gb-step-pill[aria-current="step"] .gb-step-dot--paused')
      .waitFor({ state: 'visible', timeout: 10_000 });

    // Step 3: click Place Order -> triggers POST /api/orders (201)
    await runNextBtn.click();
    await page
      .getByText('Posts the order to POST /api/orders and renders the order ID.')
      .waitFor({ state: 'visible', timeout: 10_000 });
    await page
      .locator('.gb-step-pill[aria-current="step"] .gb-step-dot--paused')
      .waitFor({ state: 'visible', timeout: 10_000 });

    // Unfurl Backend & Network drawer and verify real CDP-captured POST /api/orders 201!
    const networkToggle = page.getByRole('button', { name: /backend & network/i });
    await networkToggle.click();
    await page
      .getByRole('button', { name: /POST\s+201\s+.*\/api\/orders/i })
      .waitFor({ state: 'visible', timeout: 10_000 });
    await page.getByText('src/api/orders.ts:18-41').waitFor({ state: 'visible' });

    // Snapshot review: click Step 1 pill and verify Snapshot banner + Return to Live
    await page.getByRole('button', { name: /1\.\s*open checkout page/i }).click();
    await page.getByText(/viewing step 1 snapshot/i).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /return to live/i }).click();
    await page.getByText(/viewing step 1 snapshot/i).waitFor({ state: 'hidden' });

    // Harness-agnostic live chat: start MCP await_user, type message in Electron UI, receive & reply!
    const awaitPromise = mcpClient.callTool({
      name: 'walkthrough_await_user',
      arguments: { sessionId: created.sessionId, timeoutSeconds: 10 },
    });

    const chatInput = page.getByLabel(/message agent/i);
    await chatInput.fill('What order ID did the backend create?');
    await page.getByRole('button', { name: /^send$/i }).click();

    const awaitRes = await awaitPromise;
    const eventPayload = JSON.parse(
      (awaitRes.content as Array<{ text: string }>)[0]!.text,
    ) as {
      status: string;
      message?: { text: string };
      context?: { recentNetwork: Array<{ url: string; status?: number }> };
    };

    expect(eventPayload.status).toBe('message');
    expect(eventPayload.message?.text).toBe('What order ID did the backend create?');
    expect(
      eventPayload.context?.recentNetwork.some(
        (r) => r.url.includes('/api/orders') && r.status === 201,
      ),
    ).toBe(true);

    // Agent replies over MCP and reply shows up in the Electron chat feed
    await mcpClient.callTool({
      name: 'walkthrough_reply',
      arguments: {
        sessionId: created.sessionId,
        message: 'It created order ord_9001 with HTTP 201.',
      },
    });

    await page
      .getByText('It created order ord_9001 with HTTP 201.')
      .waitFor({ state: 'visible', timeout: 5_000 });

    // Embedded browser navigation controls (Back / Forward / Reload) reflect WebContentsView history
    const backBtn = page.getByRole('button', { name: /^back$/i });
    const forwardBtn = page.getByRole('button', { name: /^forward$/i });
    const reloadBtn = page.getByRole('button', { name: /^reload$/i });
    const urlBox = page.getByRole('textbox', { name: /browser url/i });

    expect(await backBtn.isEnabled()).toBe(true);
    expect(await forwardBtn.isEnabled()).toBe(false);
    expect(await reloadBtn.isEnabled()).toBe(true);

    await backBtn.click();
    await page.waitForFunction(
      () => {
        const fwd = document.querySelector('button[aria-label="Forward"]') as HTMLButtonElement | null;
        return Boolean(fwd && !fwd.disabled);
      },
      undefined,
      { timeout: 5_000 },
    );

    await forwardBtn.click();
    await page.waitForFunction(
      () => {
        const input = document.querySelector('input[aria-label="Browser URL"]') as HTMLInputElement | null;
        return Boolean(input && input.value.includes('/checkout'));
      },
      undefined,
      { timeout: 5_000 },
    );
    expect(await urlBox.inputValue()).toContain('/checkout');

    await reloadBtn.click();
    await page.waitForFunction(
      () => Boolean(document.querySelector('button[aria-label="Reload"]')),
      undefined,
      { timeout: 5_000 },
    );

    expect(consoleErrors).toEqual([]);
  });
});

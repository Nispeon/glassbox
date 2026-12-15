import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_BASE_URL = process.env.DEMO_URL || 'http://127.0.0.1:4173';

export function buildDemoWalkthroughPlan(baseUrl = DEFAULT_BASE_URL) {
  const diagram = {
    title: 'Acme Cloud Express Checkout & Live Fulfillment',
    nodes: [
      {
        id: 'ui-checkout',
        label: 'Express Checkout UI',
        layer: 'browser',
        note: 'Accessible form + order summary',
        fileRef: 'examples/demo-app/public/index.html',
      },
      {
        id: 'ws-client',
        label: 'Browser WebSocket (/ws)',
        layer: 'browser',
        note: 'Live fulfillment feed',
        fileRef: 'examples/demo-app/public/index.html',
      },
      {
        id: 'http-router',
        label: 'Node HTTP Router',
        layer: 'api',
        note: 'REST endpoints & HTML shell',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'ws-gateway',
        label: 'WebSocket Upgrade (/ws)',
        layer: 'api',
        note: 'ws WebSocketServer',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'auth-service',
        label: 'Session Auth Handler',
        layer: 'service',
        note: 'gb_demo_session cookie',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'promo-service',
        label: 'Promo Validator',
        layer: 'service',
        note: 'SAVE20 -> 20% off',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'order-service',
        label: 'Order & Pricing Engine',
        layer: 'service',
        note: 'Validates + computes cents',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'session-store',
        label: 'Session Map',
        layer: 'db',
        note: 'In-memory session state',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'order-store',
        label: 'Orders Ledger',
        layer: 'db',
        note: 'In-memory order history',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'stripe-gateway',
        label: 'Payment Capture Stage',
        layer: 'external',
        note: 'Async settlement event',
        fileRef: 'examples/demo-app/server.mjs',
      },
      {
        id: 'license-mailer',
        label: 'Provisioning Dispatch',
        layer: 'external',
        note: 'Workspace & receipt stage',
        fileRef: 'examples/demo-app/server.mjs',
      },
    ],
    edges: [
      { id: 'e-ui-http', from: 'ui-checkout', to: 'http-router', label: 'HTTP / REST' },
      { id: 'e-ui-ws', from: 'ui-checkout', to: 'ws-client', label: 'Subscribes' },
      { id: 'e-ws-gw', from: 'ws-client', to: 'ws-gateway', label: 'WS /ws' },
      { id: 'e-http-auth', from: 'http-router', to: 'auth-service', label: '/api/me, /api/login' },
      { id: 'e-auth-db', from: 'auth-service', to: 'session-store', label: 'Session lookup' },
      { id: 'e-http-promo', from: 'http-router', to: 'promo-service', label: 'POST /api/promo' },
      { id: 'e-http-order', from: 'http-router', to: 'order-service', label: 'POST /api/orders' },
      { id: 'e-order-db', from: 'order-service', to: 'order-store', label: 'Save order' },
      { id: 'e-order-stripe', from: 'order-service', to: 'stripe-gateway', label: 'payment_captured' },
      { id: 'e-stripe-mailer', from: 'stripe-gateway', to: 'license-mailer', label: 'dispatched' },
      { id: 'e-order-ws', from: 'order-service', to: 'ws-gateway', label: 'order_update' },
    ],
  };

  return {
    title: 'Acme Cloud Express Checkout & Live WebSocket Fulfillment',
    summary:
      'Interactive 5-step showcase of session cookie authentication, promo code validation, order creation, and real-time WebSocket fulfillment stages.',
    baseUrl,
    repoPath: REPO_ROOT,
    prRef: 'demo/express-checkout',
    diagram,
    steps: [
      {
        id: 'load-checkout',
        title: 'Load Express Checkout & Connect WebSocket',
        headline:
          'Opens the checkout page, checks the current session cookie via GET /api/me, and establishes a live /ws fulfillment socket.',
        action: { type: 'goto', url: '/' },
        spotlightLabel: 'Initial Page Load + /ws',
        highlights: [
          { locator: { by: 'testId', testId: 'auth-card' }, label: 'Workspace sign-in' },
          { locator: { by: 'testId', testId: 'ws-status' }, label: 'Live /ws status' },
        ],
        backendSummary: 'GET / -> 200 HTML, GET /api/me -> { authenticated: false }, WS /ws -> connected',
        explanation: [
          'When the browser navigates to the root route, Node serves the single-file checkout application from examples/demo-app/public/index.html with Cache-Control: no-store so iterative edits are immediately visible.',
          'Immediately after mount, the page queries GET /api/me to hydrate the Workspace Account card from the gb_demo_session HttpOnly cookie. On a fresh session, the endpoint returns { authenticated: false, user: null } and keeps the sign-in form visible.',
          'In parallel, the client opens a persistent WebSocket connection to /ws. On handshake completion, the server pushes a { type: "connected", serverTime } frame so the top status pill transitions to "Fulfillment stream: Connected" before any order is submitted.',
        ].join('\n\n'),
        codePointers: [
          {
            file: 'examples/demo-app/server.mjs',
            lines: '101-117',
            summary: 'handleGetIndex & handleGetMe serve the storefront shell and inspect gb_demo_session',
            snippet: 'const user = sessionId ? sessions.get(sessionId) ?? null : null;',
          },
          {
            file: 'examples/demo-app/server.mjs',
            lines: '78-85',
            summary: 'WebSocket connection handler emits the initial connected welcome frame',
            snippet: "ws.send(JSON.stringify({ type: 'connected', serverTime: new Date().toISOString() }));",
          },
        ],
        activePath: {
          activeNodes: [
            'ui-checkout',
            'ws-client',
            'http-router',
            'ws-gateway',
            'auth-service',
            'session-store',
          ],
          activeEdges: ['e-ui-http', 'e-ui-ws', 'e-ws-gw', 'e-http-auth', 'e-auth-db'],
        },
      },
      {
        id: 'sign-in-account',
        title: 'Sign In & Mint Session Cookie',
        headline:
          'Clicks Sign in to authenticate alex@acme.dev, set the HttpOnly gb_demo_session cookie, and auto-fill the receipt email.',
        action: {
          type: 'click',
          locator: { by: 'role', role: 'button', name: 'Sign in' },
        },
        spotlightLabel: 'POST /api/login',
        highlights: [
          { locator: { by: 'testId', testId: 'user-badge' }, label: 'Signed in via HttpOnly cookie' },
        ],
        backendSummary: 'POST /api/login -> 200 OK + Set-Cookie: gb_demo_session=...; HttpOnly',
        explanation: [
          'Submitting the Workspace Account form dispatches a JSON POST to /api/login with the email field. The backend validates that an @-containing email was supplied, returning 400 if invalid.',
          'For valid sign-ins, handleLogin generates a random UUID session token, stores { email, plan: "Pro" } in the in-memory session map, and sets an HttpOnly, SameSite=Lax gb_demo_session cookie on the response.',
          'Back in the browser, renderAuthState swaps the form for the authenticated user badge ("alex@acme.dev · Pro") and pre-populates the checkout Receipt email input if it is still blank, saving the reviewer a redundant typing step.',
        ].join('\n\n'),
        codePointers: [
          {
            file: 'examples/demo-app/server.mjs',
            lines: '119-139',
            summary: 'handleLogin validates email, stores session record, and issues Set-Cookie header',
            snippet: "'Set-Cookie': `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax`",
          },
        ],
        activePath: {
          activeNodes: ['ui-checkout', 'http-router', 'auth-service', 'session-store'],
          activeEdges: ['e-ui-http', 'e-http-auth', 'e-auth-db'],
        },
      },
      {
        id: 'enter-promo-code',
        title: 'Enter Promo Code SAVE20',
        headline:
          'Fills the accessible Promo code input with SAVE20 to prepare a 20% discount validation request.',
        action: {
          type: 'fill',
          locator: { by: 'label', label: 'Promo code' },
          value: 'SAVE20',
        },
        spotlightLabel: 'Label locator: "Promo code"',
        backendSummary: 'Client input prepared (no network request yet until Apply promo is clicked)',
        explanation: [
          'Glassbox locates the promo input via its semantic <label for="promo-code">Promo code</label> association rather than brittle CSS selectors, mirroring how screen readers and Playwright user-centric locators find controls.',
          'Separating the fill step from the form submission lets you inspect the highlighted UI control in the embedded Chromium viewport before the HTTP mutation fires.',
          'Try chatting with the demo responder below if you want to test an invalid code like NOPE50—the same form handler dynamically switches the feedback banner from role="status" to role="alert" on 400 errors.',
        ].join('\n\n'),
        codePointers: [
          {
            file: 'examples/demo-app/public/index.html',
            lines: '585-599',
            summary: 'Accessible promo form markup with label association, placeholder, and live banner',
            snippet: '<label for="promo-code">Promo code</label>',
          },
        ],
        activePath: {
          activeNodes: ['ui-checkout'],
          activeEdges: [],
        },
      },
      {
        id: 'apply-promo-code',
        title: 'Validate Promo & Recalculate Order Total',
        headline:
          'Clicks Apply promo to hit POST /api/promo, apply a 20% discount, and drop the Pro Seat Pack total from $120.00 to $96.00.',
        action: {
          type: 'click',
          locator: { by: 'role', role: 'button', name: 'Apply promo' },
        },
        spotlightLabel: 'POST /api/promo -> 200',
        highlights: [
          { locator: { by: 'css', selector: '#discount-row' }, label: '20% promo discount' },
          { locator: { by: 'css', selector: '#total-price' }, label: 'Updated total ($96.00)' },
        ],
        backendSummary: 'POST /api/promo { code: "SAVE20" } -> 200 { valid: true, discountPercent: 20 }',
        explanation: [
          'Clicking Apply promo sends POST /api/promo with { code: "SAVE20" }. On the server, handleApplyPromo trims and uppercases the input so case variations like save20 also succeed cleanly.',
          'When the code matches SAVE20, the server returns HTTP 200 with { valid: true, code: "SAVE20", discountPercent: 20, message: "20% discount applied" }. Any other string returns HTTP 400 with a descriptive error message.',
          'On 200 OK, the client sets activePromo, reveals the green discount line (-$24.00 on Standard delivery), updates the live feedback banner with role="status", and recalculates the total to $96.00.',
        ].join('\n\n'),
        codePointers: [
          {
            file: 'examples/demo-app/server.mjs',
            lines: '158-177',
            summary: 'handleApplyPromo checks SAVE20 and returns 200 valid JSON or 400 error JSON',
            snippet: "if (normalized === VALID_PROMO_CODE) { sendJson(res, 200, { valid: true, ... }); }",
          },
        ],
        activePath: {
          activeNodes: ['ui-checkout', 'http-router', 'promo-service'],
          activeEdges: ['e-ui-http', 'e-http-promo'],
        },
      },
      {
        id: 'place-order-and-stream',
        title: 'Place Order & Stream WebSocket Fulfillment',
        headline:
          'Submits Place Order to create the order (201 Created) and stream confirmed -> payment_captured -> dispatched updates over /ws.',
        action: {
          type: 'click',
          locator: { by: 'role', role: 'button', name: 'Place Order' },
        },
        spotlightLabel: 'POST /api/orders + WS stream',
        highlights: [
          { locator: { by: 'testId', testId: 'order-confirmation' }, label: 'Order created (201)' },
          { locator: { by: 'testId', testId: 'fulfillment-feed' }, label: 'Live WebSocket stages' },
        ],
        backendSummary: 'POST /api/orders -> 201 Created + WS frames: payment_captured, dispatched',
        explanation: [
          'Clicking Place Order posts { customerName, email, shippingTier, promoCode } to /api/orders. The server validates non-empty customerName and email (returning 400 otherwise), computes subtotalCents, discountCents, and totalCents server-side, and persists the order in memory.',
          'Immediately after returning 201 Created with status "confirmed", the server schedules two asynchronous fulfillment events—payment_captured and dispatched—updating the stored order status and broadcasting { type: "order_update", orderId, stage, timestamp } to all connected /ws clients.',
          'Open the Network & WebSocket drawer below to inspect both the POST /api/orders 201 JSON payload and the incoming WebSocket frames arriving in real time.',
        ].join('\n\n'),
        codePointers: [
          {
            file: 'examples/demo-app/server.mjs',
            lines: '179-221',
            summary: 'handleCreateOrder validates fields, computes discounted cents, and stores order',
            snippet: 'sendJson(res, 201, order);',
          },
          {
            file: 'examples/demo-app/server.mjs',
            lines: '87-99',
            summary: 'scheduleFulfillmentStage broadcasts payment_captured and dispatched over /ws',
            snippet: "broadcastWs({ type: 'order_update', orderId: order.orderId, stage, timestamp: ... });",
          },
        ],
        activePath: {
          activeNodes: [
            'ui-checkout',
            'ws-client',
            'http-router',
            'ws-gateway',
            'order-service',
            'order-store',
            'stripe-gateway',
            'license-mailer',
          ],
          activeEdges: [
            'e-ui-http',
            'e-http-order',
            'e-order-db',
            'e-order-stripe',
            'e-stripe-mailer',
            'e-order-ws',
            'e-ws-gw',
          ],
        },
      },
    ],
  };
}

export function buildDemoReply(userText, context = {}) {
  const lower = String(userText || '').toLowerCase();
  const stepTitle = context.currentStepTitle || 'Overview';
  const netCount = Array.isArray(context.recentNetwork) ? context.recentNetwork.length : 0;
  const wsCount = Array.isArray(context.recentWebSockets) ? context.recentWebSockets.length : 0;

  if (context.lastError || lower.includes('error') || lower.includes('failed')) {
    return [
      `Demo responder saw a step/error report on "${stepTitle}": ${context.lastError || userText}.`,
      'Make sure the demo server is running on http://127.0.0.1:4173 (`npm run demo`) and try stepping again or replying with "test invalid promo".',
    ].join(' ');
  }

  if (lower.includes('network') || lower.includes('ws') || lower.includes('websocket')) {
    const latestHttp =
      netCount > 0 ? context.recentNetwork[netCount - 1] : null;
    const httpSummary = latestHttp
      ? `Latest HTTP request: ${latestHttp.method} ${latestHttp.url} -> ${latestHttp.status ?? 'pending'}.`
      : 'No HTTP requests captured on this step yet.';
    return `Captured ${netCount} HTTP request(s) and ${wsCount} WebSocket frame(s) on "${stepTitle}". ${httpSummary}`;
  }

  if (lower.includes('promo') || lower.includes('save20')) {
    return 'POST /api/promo accepts `{ code }`: `"SAVE20"` returns HTTP 200 with a 20% discount (`-$24.00` on Standard, `-$27.00` on Express), while any other code returns HTTP 400 and triggers the `role="alert"` error banner.';
  }

  if (lower.includes('order') || lower.includes('price') || lower.includes('express')) {
    return 'POST /api/orders computes `subtotalCents` ($120.00 base + $15.00 if `express`), applies `SAVE20` (20% off), returns `201 Created` with status `confirmed`, and broadcasts `payment_captured` then `dispatched` over `/ws`.';
  }

  return [
    `[Demo Responder · Step: ${stepTitle}] Received: "${userText}".`,
    `Live URL: ${context.liveUrl || DEFAULT_BASE_URL} (${netCount} HTTP, ${wsCount} WS captured).`,
    'Ask about "promo", "order", or "websocket" — or reply "test invalid promo" / "test express" to watch live browser actions!',
  ].join(' ');
}

function parseToolJsonResult(result) {
  const textItem = result?.content?.find((item) => item.type === 'text');
  if (!textItem || typeof textItem.text !== 'string') {
    throw new Error('MCP tool returned no text content.');
  }
  if (result?.isError) {
    throw new Error(textItem.text);
  }
  return JSON.parse(textItem.text);
}

async function handleDemoChatCommand(client, sessionId, userText, context) {
  const lower = userText.toLowerCase();

  if (lower.includes('test invalid promo')) {
    await client.callTool({
      name: 'browser_fill',
      arguments: {
        locator: { by: 'label', label: 'Promo code' },
        value: 'EXPIRED99',
        spotlightLabel: 'Testing invalid promo code',
      },
    });
    await client.callTool({
      name: 'browser_click',
      arguments: {
        locator: { by: 'role', role: 'button', name: 'Apply promo' },
        spotlightLabel: 'Expect 400 alert',
      },
    });
    return 'Ran an off-script test in Glassbox: filled "EXPIRED99" and clicked "Apply promo". Check the red alert banner and the 400 POST /api/promo response!';
  }

  if (lower.includes('test express')) {
    await client.callTool({
      name: 'browser_select',
      arguments: {
        locator: { by: 'label', label: 'Delivery speed' },
        value: 'express',
        spotlightLabel: 'Switch to Express (+$15.00)',
      },
    });
    return 'Switched Delivery speed to "express" (+$15.00) in the live browser! Notice the Order Summary total recalculated automatically.';
  }

  return buildDemoReply(userText, context);
}

export async function runDemoWalkthrough(baseUrl = DEFAULT_BASE_URL) {
  const mcpCliPath = path.join(REPO_ROOT, 'dist', 'mcp', 'cli.mjs');
  if (!existsSync(mcpCliPath)) {
    throw new Error(
      `Missing ${mcpCliPath}. Run "npm run build" in ${REPO_ROOT} before running demo:walkthrough.`,
    );
  }

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpCliPath],
    cwd: REPO_ROOT,
    env: Object.fromEntries(
      Object.entries(process.env).filter((entry) => typeof entry[1] === 'string'),
    ),
    stderr: 'inherit',
  });

  const client = new Client({
    name: 'glassbox-demo-walkthrough',
    version: '0.1.0',
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await client.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await client.connect(transport);

  const plan = buildDemoWalkthroughPlan(baseUrl);
  const createdRaw = await client.callTool(
    { name: 'walkthrough_create', arguments: plan },
    undefined,
    { timeout: 60_000 },
  );
  const created = parseToolJsonResult(createdRaw);
  const sessionId = created.sessionId;
  console.log(`Pushed 5-step demo walkthrough to Glassbox (session: ${sessionId}).`);
  console.log('Demo chat responder is active. Press Ctrl+C to disconnect.');

  while (!shuttingDown) {
    const awaitedRaw = await client.callTool(
      {
        name: 'walkthrough_await_user',
        arguments: {
          sessionId,
          timeoutSeconds: 45,
          heartbeatSeconds: 5,
        },
      },
      undefined,
      { timeout: 90_000 },
    );
    const awaited = parseToolJsonResult(awaitedRaw);

    if (awaited.status === 'still_waiting') {
      continue;
    }
    if (awaited.status === 'idle_paused' || awaited.status === 'ended') {
      console.log(`Walkthrough responder exiting (status: ${awaited.status}).`);
      break;
    }
    if (awaited.status === 'message' && awaited.message?.text) {
      const replyText = await handleDemoChatCommand(
        client,
        sessionId,
        awaited.message.text,
        awaited.context ?? {},
      );
      await client.callTool({
        name: 'walkthrough_reply',
        arguments: {
          sessionId,
          message: replyText,
        },
      });
    }
  }

  await client.close();
}

function isExecutedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(entry).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  runDemoWalkthrough().catch((err) => {
    const message = err instanceof Error ? err.stack ?? err.message : String(err);
    console.error(`demo:walkthrough failed: ${message}`);
    process.exit(1);
  });
}

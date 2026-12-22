import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { buildDiagramLayout } from '../../src/core/diagram.js';
import { resolveCodeWalkthroughDiff } from '../../src/core/git-diff.js';
import { CodeWalkthroughPlanSchema, WalkthroughPlanSchema } from '../../src/core/schemas.js';
// @ts-expect-error ESM demo server module without generated .d.ts
import { createDemoAppServer } from '../../examples/demo-app/server.mjs';
// @ts-expect-error ESM demo walkthrough script without generated .d.ts
import { buildDemoCodeWalkthroughPlan, buildDemoReply, buildDemoWalkthroughPlan } from '../../examples/demo-app/push-walkthrough.mjs';

interface DemoServerHandle {
  start: (port?: number, host?: string) => Promise<{ url: string; port: number; host: string }>;
  close: () => Promise<void>;
}

function createJsonMessageQueue(ws: WebSocket) {
  const queue: Array<Record<string, unknown>> = [];
  const waiters: Array<(msg: Record<string, unknown>) => void> = [];

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(parsed);
    } else {
      queue.push(parsed);
    }
  });

  return {
    nextMessage(timeoutMs = 3000): Promise<Record<string, unknown>> {
      const existing = queue.shift();
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(onMsg);
          if (idx !== -1) waiters.splice(idx, 1);
          reject(new Error(`Timed out after ${timeoutMs}ms waiting for WebSocket message`));
        }, timeoutMs);

        function onMsg(msg: Record<string, unknown>) {
          clearTimeout(timer);
          resolve(msg);
        }

        waiters.push(onMsg);
      });
    },
  };
}

describe('Demo App Server (examples/demo-app)', () => {
  const activeServers: DemoServerHandle[] = [];
  const activeSockets: WebSocket[] = [];

  async function bootDemoApp(fulfillmentDelayMs = 20) {
    const app = createDemoAppServer({ fulfillmentDelayMs }) as DemoServerHandle;
    activeServers.push(app);
    const { url, port } = await app.start(0, '127.0.0.1');
    return { app, url, port };
  }

  afterEach(async () => {
    while (activeSockets.length > 0) {
      const ws = activeSockets.pop();
      if (ws && ws.readyState !== WebSocket.CLOSED) {
        ws.terminate();
      }
    }
    while (activeServers.length > 0) {
      const app = activeServers.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('serves the interactive checkout HTML at GET /', async () => {
    const { url } = await bootDemoApp();

    const res = await fetch(`${url}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');

    const html = await res.text();
    expect(html).toContain('Acme Cloud');
    expect(html).toContain('promo-code');
    expect(html).toContain('order-confirmation');
  });

  it('manages session cookie across /api/me, /api/login, and /api/logout', async () => {
    const { url } = await bootDemoApp();

    const initialMe = await fetch(`${url}/api/me`);
    expect(initialMe.status).toBe(200);
    expect(await initialMe.json()).toEqual({ authenticated: false, user: null });

    const loginRes = await fetch(`${url}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alex@acme.dev' }),
    });
    expect(loginRes.status).toBe(200);
    expect(await loginRes.json()).toEqual({
      authenticated: true,
      user: { email: 'alex@acme.dev', plan: 'Pro' },
    });

    const setCookie = loginRes.headers.get('set-cookie');
    expect(setCookie).toBeTruthy();
    const sessionCookie = setCookie!.split(';')[0]!;
    expect(sessionCookie).toContain('gb_demo_session=');

    const authedMe = await fetch(`${url}/api/me`, {
      headers: { Cookie: sessionCookie },
    });
    expect(authedMe.status).toBe(200);
    expect(await authedMe.json()).toEqual({
      authenticated: true,
      user: { email: 'alex@acme.dev', plan: 'Pro' },
    });

    const logoutRes = await fetch(`${url}/api/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookie },
    });
    expect(logoutRes.status).toBe(200);
    expect(await logoutRes.json()).toEqual({ authenticated: false, user: null });
    const clearedCookieHeader = logoutRes.headers.get('set-cookie') ?? '';
    expect(clearedCookieHeader).toContain('Max-Age=0');
  });

  it('validates promo codes at POST /api/promo with 200 and 400 responses', async () => {
    const { url } = await bootDemoApp();

    const validRes = await fetch(`${url}/api/promo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'SAVE20' }),
    });
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toEqual({
      valid: true,
      code: 'SAVE20',
      discountPercent: 20,
      message: '20% discount applied',
    });

    const invalidRes = await fetch(`${url}/api/promo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'NOPE50' }),
    });
    expect(invalidRes.status).toBe(400);
    expect(await invalidRes.json()).toEqual({
      valid: false,
      error: 'Promo code "NOPE50" is invalid or expired',
    });
  });

  it('validates and creates orders via POST /api/orders and lists them at GET /api/orders', async () => {
    const { url } = await bootDemoApp();

    const badRes = await fetch(`${url}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerName: '', email: '' }),
    });
    expect(badRes.status).toBe(400);
    const badJson = (await badRes.json()) as { error?: string };
    expect(badJson.error).toBeTruthy();

    const createRes = await fetch(`${url}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Alex Rivera',
        email: 'alex@acme.dev',
        shippingTier: 'express',
        promoCode: 'SAVE20',
      }),
    });
    expect(createRes.status).toBe(201);

    const created = (await createRes.json()) as {
      orderId: string;
      status: string;
      email: string;
      customerName: string;
      shippingTier: string;
      promoCode: string | null;
      subtotalCents: number;
      discountCents: number;
      totalCents: number;
      createdAt: string;
    };

    expect(created.orderId).toMatch(/^ord_/);
    expect(created.status).toBe('confirmed');
    expect(created.email).toBe('alex@acme.dev');
    expect(created.customerName).toBe('Alex Rivera');
    expect(created.shippingTier).toBe('express');
    expect(created.promoCode).toBe('SAVE20');
    expect(created.subtotalCents).toBe(13500);
    expect(created.discountCents).toBe(2700);
    expect(created.totalCents).toBe(10800);
    expect(created.createdAt).toBeTruthy();

    const listRes = await fetch(`${url}/api/orders`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { orders: Array<{ orderId: string }> };
    expect(listBody.orders).toHaveLength(1);
    expect(listBody.orders[0]?.orderId).toBe(created.orderId);
  });

  it('broadcasts welcome frame and order fulfillment updates over /ws', async () => {
    const { url, port } = await bootDemoApp(25);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    activeSockets.push(ws);
    const wsQueue = createJsonMessageQueue(ws);

    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const welcome = await wsQueue.nextMessage();
    expect(welcome.type).toBe('connected');
    expect(typeof welcome.serverTime).toBe('string');

    const orderRes = await fetch(`${url}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Sam Lee',
        email: 'sam@acme.dev',
        shippingTier: 'standard',
      }),
    });
    expect(orderRes.status).toBe(201);
    const created = (await orderRes.json()) as { orderId: string };

    const stage1 = await wsQueue.nextMessage();
    expect(stage1).toMatchObject({
      type: 'order_update',
      orderId: created.orderId,
      stage: 'payment_captured',
    });
    expect(typeof stage1.timestamp).toBe('string');

    const stage2 = await wsQueue.nextMessage();
    expect(stage2).toMatchObject({
      type: 'order_update',
      orderId: created.orderId,
      stage: 'dispatched',
    });
    expect(typeof stage2.timestamp).toBe('string');
  });

  it('produces a valid 5-step Glassbox walkthrough plan with 5-layer diagram and real codePointers', () => {
    const plan = buildDemoWalkthroughPlan('http://127.0.0.1:4173');
    const parsed = WalkthroughPlanSchema.parse(plan);

    expect(parsed.steps).toHaveLength(5);
    expect(parsed.diagram).toBeDefined();

    const layers = new Set(parsed.diagram!.nodes.map((node) => node.layer));
    expect(layers).toEqual(new Set(['browser', 'api', 'service', 'db', 'external']));

    const batchSteps = parsed.steps.filter((step) => step.action.type === 'batch');
    expect(batchSteps.length).toBeGreaterThanOrEqual(1);
    const signInStep = parsed.steps.find((step) => step.id === 'sign-in-account');
    expect(signInStep?.action).toEqual({
      type: 'batch',
      actions: [
        { type: 'fill', locator: { by: 'label', label: 'Email', exact: true }, value: 'alex@acme.dev' },
        { type: 'click', locator: { by: 'role', role: 'button', name: 'Sign in' } },
      ],
    });
    const placeOrderStep = parsed.steps.find((step) => step.id === 'place-order-and-stream');
    expect(placeOrderStep?.action).toEqual({
      type: 'batch',
      actions: [
        { type: 'fill', locator: { by: 'label', label: 'Full name' }, value: 'Alex Rivera' },
        { type: 'select', locator: { by: 'label', label: 'Delivery speed' }, value: 'standard' },
        { type: 'click', locator: { by: 'role', role: 'button', name: 'Place Order' } },
      ],
    });

    const repoRoot = path.resolve(__dirname, '../..');
    let highlightedStepCount = 0;
    for (const step of parsed.steps) {
      if (step.highlights && step.highlights.length > 0) {
        highlightedStepCount += 1;
      }
      const layout = buildDiagramLayout(parsed.diagram!, step.activePath);
      expect(layout.nodes.some((n) => n.active)).toBe(true);
      expect(step.explanation && step.explanation.split('\n\n').length).toBeGreaterThanOrEqual(3);
      for (const ptr of step.codePointers ?? []) {
        expect(existsSync(path.join(repoRoot, ptr.file))).toBe(true);
      }
    }
    expect(highlightedStepCount).toBeGreaterThanOrEqual(3);
  });

  it('produces a valid paired Code Walkthrough plan with inline diffs, linked live steps, and code-ref chat replies', () => {
    const livePlan = WalkthroughPlanSchema.parse(buildDemoWalkthroughPlan('http://127.0.0.1:4173'));
    const liveStepIds = new Set(livePlan.steps.map((s) => s.id));
    const codePlan = CodeWalkthroughPlanSchema.parse(buildDemoCodeWalkthroughPlan());

    expect(codePlan.stops.length).toBeGreaterThanOrEqual(3);
    expect(codePlan.diagram).toBeDefined();

    const resolved = resolveCodeWalkthroughDiff(codePlan);
    expect(resolved.coverage.coveredFiles).toBe(2);
    expect(resolved.coverage.totalFiles).toBe(2);

    const repoRoot = path.resolve(__dirname, '../..');
    for (const stop of resolved.stops) {
      expect(stop.linkedStepId && liveStepIds.has(stop.linkedStepId)).toBe(true);
      const layout = buildDiagramLayout(codePlan.diagram!, stop.activePath);
      expect(layout.nodes.some((n) => n.active)).toBe(true);
      expect(stop.hunks.length).toBeGreaterThan(0);
      for (const hunkRef of stop.hunks) {
        expect(existsSync(path.join(repoRoot, hunkRef.file))).toBe(true);
        expect(hunkRef.hunks.length).toBeGreaterThan(0);
        expect(hunkRef.hunks[0]!.lines.length).toBeGreaterThan(0);
      }
    }

    const reply = buildDemoReply(
      'Regarding examples/demo-app/server.mjs:L161-L170: Why uppercase the promo code?',
    );
    expect(reply).toContain('examples/demo-app/server.mjs:L161-L170');
  });
});

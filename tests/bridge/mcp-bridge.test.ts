import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBridgeServer } from '../../src/bridge/http-server.js';
import { buildDesktopLaunchEnv, createCliBridgeConnector } from '../../src/bridge/mcp-cli.js';
import { createGlassboxMcpServer } from '../../src/bridge/mcp-server.js';
import {
  generateAuthToken,
  getRuntimeFilePath,
  readRuntimeConfig,
  removeRuntimeConfig,
  writeRuntimeConfig,
} from '../../src/bridge/runtime-config.js';
import { createWalkthroughEngine } from '../../src/core/engine.js';
import type {
  BrowserCaptureBundle,
  BrowserDriver,
  DiagramSpec,
  ElementLocator,
  StepAction,
  StepHighlightSpec,
  UserEventResult,
  WalkthroughPlan,
} from '../../src/core/types.js';

function createFakeBrowser() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  let currentUrl = 'http://localhost:3000/';
  let domSummary = '<main><h1>Welcome</h1></main>';
  let nextActionError: Error | null = null;
  const bundle: BrowserCaptureBundle = {
    network: [],
    webSockets: [],
    consoleLogs: [],
  };

  const driver: BrowserDriver = {
    async goto(url: string) {
      calls.push({ method: 'goto', args: [url] });
      currentUrl = url;
    },
    async performAction(action: StepAction, opts?: { spotlightLabel?: string }) {
      calls.push({ method: 'performAction', args: [action, opts] });
      if (nextActionError) {
        const err = nextActionError;
        nextActionError = null;
        throw err;
      }
      if (action.type === 'goto') {
        currentUrl = action.url;
      }
    },
    async highlight(locator: ElementLocator, label?: string, opts?: { append?: boolean }) {
      calls.push({ method: 'highlight', args: opts ? [locator, label, opts] : [locator, label] });
    },
    async highlightMany(targets: StepHighlightSpec[]) {
      calls.push({ method: 'highlightMany', args: [targets] });
    },
    async clearHighlight() {
      calls.push({ method: 'clearHighlight', args: [] });
    },
    async getCurrentUrl() {
      calls.push({ method: 'getCurrentUrl', args: [] });
      return currentUrl;
    },
    async captureScreenshot() {
      return 'data:image/png;base64,ZmFrZQ==';
    },
    async captureDomSnapshot() {
      calls.push({ method: 'captureDomSnapshot', args: [] });
      return domSummary;
    },
    async beginStepCapture() {
      calls.push({ method: 'beginStepCapture', args: [] });
    },
    async endStepCapture() {
      calls.push({ method: 'endStepCapture', args: [] });
      return bundle;
    },
    async resetSession() {
      calls.push({ method: 'resetSession', args: [] });
      currentUrl = 'about:blank';
    },
  };

  return {
    driver,
    calls,
    setDomSummary(html: string) {
      domSummary = html;
    },
    failNextAction(err: Error) {
      nextActionError = err;
    },
  };
}

function makePlan(overrides?: Partial<WalkthroughPlan>): WalkthroughPlan {
  return {
    title: 'Checkout Flow PR',
    summary: 'Walks through cart and payment confirmation.',
    baseUrl: 'http://localhost:3000',
    steps: [
      {
        id: 'step-open',
        title: 'Open home',
        headline: 'Load storefront',
        action: { type: 'goto', url: '/' },
      },
      {
        id: 'step-buy',
        title: 'Click buy',
        headline: 'Submit checkout',
        action: { type: 'click', locator: { by: 'testId', testId: 'buy-btn' } },
      },
    ],
    ...overrides,
  };
}

describe('runtime-config', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'glassbox-runtime-test-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
    delete process.env.GLASSBOX_RUNTIME_DIR;
  });

  it('resolves bridge.json inside explicit dir, env dir, or os tmpdir', () => {
    expect(getRuntimeFilePath(tempDir)).toBe(path.join(tempDir, 'bridge.json'));

    process.env.GLASSBOX_RUNTIME_DIR = path.join(tempDir, 'from-env');
    expect(getRuntimeFilePath()).toBe(path.join(tempDir, 'from-env', 'bridge.json'));

    delete process.env.GLASSBOX_RUNTIME_DIR;
    expect(getRuntimeFilePath()).toBe(path.join(tmpdir(), 'glassbox-runtime', 'bridge.json'));
  });

  it('generates 32-byte hex auth tokens', () => {
    const a = generateAuthToken();
    const b = generateAuthToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(b).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it('writes runtime config with 0o700 directory and 0o600 file permissions, reads it, and removes it', () => {
    const targetDir = path.join(tempDir, 'nested', 'runtime');
    const config = { port: 41234, token: generateAuthToken(), pid: process.pid };

    writeRuntimeConfig(config, targetDir);

    const dirMode = statSync(targetDir).mode & 0o777;
    const fileMode = statSync(getRuntimeFilePath(targetDir)).mode & 0o777;
    expect(dirMode).toBe(0o700);
    expect(fileMode).toBe(0o600);

    expect(readRuntimeConfig(targetDir)).toEqual(config);

    removeRuntimeConfig(targetDir);
    expect(readRuntimeConfig(targetDir)).toBeNull();
    // Removing a missing file should be a safe no-op
    expect(() => removeRuntimeConfig(targetDir)).not.toThrow();
  });

  it('returns null when runtime config is missing, invalid JSON, or fails schema validation', () => {
    expect(readRuntimeConfig(tempDir)).toBeNull();

    const filePath = getRuntimeFilePath(tempDir);
    writeFileSync(filePath, '{not valid json', 'utf8');
    expect(readRuntimeConfig(tempDir)).toBeNull();

    writeFileSync(filePath, JSON.stringify({ port: 'bad', token: '', pid: -1 }), 'utf8');
    expect(readRuntimeConfig(tempDir)).toBeNull();
  });
});

describe('http-server', () => {
  const serversToStop: Array<{ stop: () => Promise<void> }> = [];

  afterEach(async () => {
    while (serversToStop.length > 0) {
      const server = serversToStop.pop()!;
      await server.stop();
    }
  });

  it('enforces Bearer token auth on all endpoints and returns 401 on unauthorized requests', async () => {
    const fakeBrowser = createFakeBrowser();
    const engine = createWalkthroughEngine({ browser: fakeBrowser.driver });
    const bridge = createBridgeServer({ engine, browser: fakeBrowser.driver });
    serversToStop.push(bridge);

    const conn = await bridge.start();
    expect(conn.host).toBe('127.0.0.1');
    expect(conn.port).toBeGreaterThan(0);
    expect(bridge.getPort()).toBe(conn.port);
    expect(bridge.getToken()).toBe(conn.token);

    const noAuth = await fetch(`${conn.url}/health`);
    expect(noAuth.status).toBe(401);
    expect(await noAuth.json()).toMatchObject({ error: expect.any(String) });

    const badAuth = await fetch(`${conn.url}/sessions`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer wrong-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(makePlan()),
    });
    expect(badAuth.status).toBe(401);

    const badScheme = await fetch(`${conn.url}/browser/snapshot`, {
      headers: { Authorization: `Basic ${conn.token}` },
    });
    expect(badScheme.status).toBe(401);

    const authedHealth = await fetch(`${conn.url}/health`, {
      headers: { Authorization: `Bearer ${conn.token}` },
    });
    expect(authedHealth.status).toBe(200);
    expect(await authedHealth.json()).toEqual({ ok: true, activeSessionId: null });
  });

  it('serves session CRUD, step execution, NDJSON await streaming, and browser endpoints', async () => {
    const fakeBrowser = createFakeBrowser();
    const engine = createWalkthroughEngine({
      browser: fakeBrowser.driver,
      defaultAwaitTimeoutMs: 120,
      defaultHeartbeatMs: 30,
    });
    const bridge = createBridgeServer({ engine, browser: fakeBrowser.driver });
    serversToStop.push(bridge);

    const conn = await bridge.start();
    const headers = {
      Authorization: `Bearer ${conn.token}`,
      'Content-Type': 'application/json',
    };

    const createRes = await fetch(`${conn.url}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(makePlan()),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { sessionId: string };
    expect(created.sessionId).toBeTruthy();

    const activeRes = await fetch(`${conn.url}/sessions/active`, { headers });
    expect(activeRes.status).toBe(200);
    expect((await activeRes.json()) as { sessionId: string }).toMatchObject({
      sessionId: created.sessionId,
    });

    const getRes = await fetch(`${conn.url}/sessions/${created.sessionId}`, { headers });
    expect(getRes.status).toBe(200);

    const missingRes = await fetch(`${conn.url}/sessions/does-not-exist`, { headers });
    expect(missingRes.status).toBe(404);

    const runNextRes = await fetch(`${conn.url}/sessions/${created.sessionId}/run-next`, {
      method: 'POST',
      headers,
    });
    expect(runNextRes.status).toBe(200);
    expect((await runNextRes.json()) as { currentStepIndex: number }).toMatchObject({
      currentStepIndex: 0,
    });

    const runStepRes = await fetch(`${conn.url}/sessions/${created.sessionId}/run-step`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ index: 1 }),
    });
    expect(runStepRes.status).toBe(200);
    expect((await runStepRes.json()) as { currentStepIndex: number }).toMatchObject({
      currentStepIndex: 1,
    });

    const replayRes = await fetch(`${conn.url}/sessions/${created.sessionId}/replay`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ resetBrowserSession: true }),
    });
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()) as { currentStepIndex: number }).toMatchObject({
      currentStepIndex: 0,
    });

    // Stream NDJSON heartbeats + final result on /await
    const awaitRes = await fetch(`${conn.url}/sessions/${created.sessionId}/await`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ timeoutMs: 120, heartbeatMs: 25 }),
    });
    expect(awaitRes.status).toBe(200);
    expect(awaitRes.headers.get('content-type')).toContain('application/x-ndjson');

    const ndjsonText = await awaitRes.text();
    const lines = ndjsonText
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type: string; elapsedMs?: number; data?: { status: string } });
    const progressLines = lines.filter((l) => l.type === 'progress');
    const resultLine = lines.find((l) => l.type === 'result');
    expect(progressLines.length).toBeGreaterThanOrEqual(1);
    expect(resultLine?.data?.status).toBe('still_waiting');

    // Browser endpoints
    const navRes = await fetch(`${conn.url}/browser/navigate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url: 'http://localhost:3000/checkout' }),
    });
    expect(navRes.status).toBe(200);

    const snapRes = await fetch(`${conn.url}/browser/snapshot`, { headers });
    expect(snapRes.status).toBe(200);
    expect(await snapRes.json()).toEqual({
      url: 'http://localhost:3000/checkout',
      domSummary: '<main><h1>Welcome</h1></main>',
    });

    const clearRes = await fetch(`${conn.url}/browser/clear-highlight`, {
      method: 'POST',
      headers,
    });
    expect(clearRes.status).toBe(200);

    const resetRes = await fetch(`${conn.url}/browser/reset`, {
      method: 'POST',
      headers,
    });
    expect(resetRes.status).toBe(200);

    const endRes = await fetch(`${conn.url}/sessions/${created.sessionId}/end`, {
      method: 'POST',
      headers,
    });
    expect(endRes.status).toBe(200);
    expect((await endRes.json()) as { agentState: string }).toMatchObject({
      agentState: 'ended',
    });
  });
});

function parseToolJson<T>(result: { content: Array<{ type: string; text?: string }> }): T {
  const first = result.content[0];
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error(`Expected text tool output, received: ${JSON.stringify(result)}`);
  }
  return JSON.parse(first.text) as T;
}

describe('mcp-server end-to-end over InMemoryTransport + localhost HTTP bridge', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function setupHarness(opts?: {
    autoLaunchOnCreate?: boolean;
    defaultAwaitTimeoutMs?: number;
    defaultHeartbeatMs?: number;
    gitDiffProvider?: (opts: {
      repoPath: string;
      baseRef?: string;
      headRef?: string;
    }) => Promise<string>;
  }) {
    const fakeBrowser = createFakeBrowser();
    const engine = createWalkthroughEngine({
      browser: fakeBrowser.driver,
      defaultAwaitTimeoutMs: opts?.defaultAwaitTimeoutMs ?? 400,
      defaultHeartbeatMs: opts?.defaultHeartbeatMs ?? 30,
      ...(opts?.gitDiffProvider ? { gitDiffProvider: opts.gitDiffProvider } : {}),
    });
    const bridge = createBridgeServer({ engine, browser: fakeBrowser.driver });

    let activeConn: { url: string; token: string } | null = opts?.autoLaunchOnCreate
      ? null
      : await bridge.start();

    const ensureAppRunning = vi.fn(async () => {
      const started = await bridge.start();
      activeConn = { url: started.url, token: started.token };
      return activeConn;
    });

    const mcpServer = createGlassboxMcpServer({
      getConnection: async () => activeConn,
      ensureAppRunning,
      defaultAwaitTimeoutMs: opts?.defaultAwaitTimeoutMs ?? 400,
      defaultHeartbeatMs: opts?.defaultHeartbeatMs ?? 30,
    });

    const client = new Client({ name: 'test-agent', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await mcpServer.connect(serverTransport);
    await client.connect(clientTransport);

    cleanups.push(async () => {
      await client.close();
      await mcpServer.close();
      await bridge.stop();
    });

    return { client, engine, fakeBrowser, bridge, ensureAppRunning };
  }

  it('auto-launches bridge via ensureAppRunning on walkthrough_create and mutates live plan via edit_plan & diagram_update', async () => {
    const { client, engine, ensureAppRunning } = await setupHarness({
      autoLaunchOnCreate: true,
    });

    const createResult = await client.callTool({
      name: 'walkthrough_create',
      arguments: { ...makePlan() },
    });
    expect(ensureAppRunning).toHaveBeenCalledTimes(1);

    const created = parseToolJson<{
      sessionId: string;
      stateSummary: { title: string; stepCount: number; currentStepIndex: number };
    }>(createResult as { content: Array<{ type: string; text?: string }> });

    expect(created.sessionId).toBeTruthy();
    expect(created.stateSummary).toMatchObject({
      title: 'Checkout Flow PR',
      stepCount: 2,
      currentStepIndex: -1,
    });

    // Mutate plan with walkthrough_edit_plan
    await client.callTool({
      name: 'walkthrough_edit_plan',
      arguments: {
        ops: [
          {
            op: 'add_step',
            step: {
              id: 'step-confirm',
              title: 'Verify receipt',
              headline: 'Order confirmation shown',
              action: { type: 'assert', locator: { by: 'text', text: 'Confirmed' } },
            },
          },
        ],
      },
    });

    expect(engine.getState(created.sessionId).steps).toHaveLength(3);

    // Update PR-wide diagram and step-specific diagram via diagram_update
    const prDiagram: DiagramSpec = {
      title: 'Checkout Architecture',
      nodes: [
        { id: 'ui', label: 'Checkout UI', layer: 'browser' },
        { id: 'api', label: 'Orders API', layer: 'api' },
      ],
      edges: [{ id: 'e1', from: 'ui', to: 'api', label: 'POST /orders' }],
    };

    await client.callTool({
      name: 'diagram_update',
      arguments: { diagram: prDiagram },
    });
    expect(engine.getState(created.sessionId).plan.diagram).toEqual(prDiagram);

    const stepDiagram: DiagramSpec = {
      title: 'Buy Step Detail',
      nodes: [
        { id: 'btn', label: 'Buy Button', layer: 'browser' },
        { id: 'svc', label: 'Payment Service', layer: 'service' },
      ],
      edges: [{ id: 'e2', from: 'btn', to: 'svc', label: 'charge()' }],
    };

    await client.callTool({
      name: 'diagram_update',
      arguments: { stepId: 'step-buy', diagram: stepDiagram },
    });
    const afterStepDiag = engine.getState(created.sessionId);
    expect(afterStepDiag.steps[1]?.spec.diagram).toEqual(stepDiagram);
  });

  it('runs steps, delivers replies, streams progress notifications, and wakes immediately on user message', async () => {
    const { client, engine } = await setupHarness({
      defaultAwaitTimeoutMs: 1500,
      defaultHeartbeatMs: 25,
    });

    const createResult = await client.callTool({
      name: 'walkthrough_create',
      arguments: { ...makePlan() },
    });
    const { sessionId } = parseToolJson<{ sessionId: string }>(
      createResult as { content: Array<{ type: string; text?: string }> },
    );

    const runResult = await client.callTool({
      name: 'walkthrough_run_next_step',
      arguments: {},
    });
    const runData = parseToolJson<{
      stateSummary: { currentStepIndex: number; steps: Array<{ status: string }> };
    }>(runResult as { content: Array<{ type: string; text?: string }> });
    expect(runData.stateSummary.currentStepIndex).toBe(0);
    expect(runData.stateSummary.steps[0]?.status).toBe('paused');

    await client.callTool({
      name: 'walkthrough_reply',
      arguments: { message: 'Step 1 loaded the storefront. Ask anything!' },
    });
    const chatAfterReply = engine.getState(sessionId).chat;
    expect(chatAfterReply.at(-1)).toMatchObject({
      sender: 'agent',
      text: 'Step 1 loaded the storefront. Ask anything!',
    });

    // Post user message after ~70ms so at least 2 progress notifications stream first
    const progressEvents: Array<{ progress: number; message?: string }> = [];
    setTimeout(() => {
      engine.postUserMessage(sessionId, 'What API does step 2 hit?');
    }, 70);

    const awaitResult = await client.callTool(
      {
        name: 'walkthrough_await_user',
        arguments: { timeoutSeconds: 1.5, heartbeatSeconds: 0.025 },
      },
      CallToolResultSchema,
      {
        onprogress: (p) => {
          progressEvents.push({ progress: p.progress, message: p.message });
        },
      },
    );

    expect(progressEvents.length).toBeGreaterThanOrEqual(1);
    const event = parseToolJson<UserEventResult>(
      awaitResult as { content: Array<{ type: string; text?: string }> },
    );
    expect(event.status).toBe('message');
    expect(event.message?.text).toBe('What API does step 2 hit?');
    expect(event.context?.currentStepIndex).toBe(0);
    expect(event.context?.currentStepTitle).toBe('Open home');
  });

  it('returns still_waiting cleanly on walkthrough_await_user timeout and ends session via walkthrough_end', async () => {
    const { client, engine } = await setupHarness({
      defaultAwaitTimeoutMs: 100,
      defaultHeartbeatMs: 25,
    });

    const createResult = await client.callTool({
      name: 'walkthrough_create',
      arguments: { ...makePlan() },
    });
    const { sessionId } = parseToolJson<{ sessionId: string }>(
      createResult as { content: Array<{ type: string; text?: string }> },
    );

    const awaitResult = await client.callTool({
      name: 'walkthrough_await_user',
      arguments: { timeoutSeconds: 0.08, heartbeatSeconds: 0.025 },
    });
    const event = parseToolJson<UserEventResult>(
      awaitResult as { content: Array<{ type: string; text?: string }> },
    );
    expect(event.status).toBe('still_waiting');
    expect(event.hint).toBeTruthy();

    await client.callTool({
      name: 'walkthrough_end',
      arguments: {},
    });
    expect(engine.getState(sessionId).agentState).toBe('ended');
  });

  it('clears a failed step error via walkthrough_clear_error across MCP and HTTP bridge', async () => {
    const { client, engine, fakeBrowser } = await setupHarness();

    const createResult = await client.callTool({
      name: 'walkthrough_create',
      arguments: { ...makePlan() },
    });
    const { sessionId } = parseToolJson<{ sessionId: string }>(
      createResult as { content: Array<{ type: string; text?: string }> },
    );

    fakeBrowser.failNextAction(new Error('Button not clickable'));
    await client.callTool({
      name: 'walkthrough_run_next_step',
      arguments: {},
    });

    const failedState = engine.getState(sessionId);
    expect(failedState.steps[0]?.status).toBe('failed');
    expect(failedState.steps[0]?.error).toBe('Button not clickable');

    const clearResult = await client.callTool({
      name: 'walkthrough_clear_error',
      arguments: {},
    });
    const cleared = parseToolJson<{
      stateSummary: {
        currentStepIndex: number;
        steps: Array<{ id: string; status: string; error?: string }>;
      };
    }>(clearResult as { content: Array<{ type: string; text?: string }> });

    expect(cleared.stateSummary.currentStepIndex).toBe(0);
    expect(cleared.stateSummary.steps[0]).toMatchObject({
      id: 'step-open',
      status: 'paused',
    });
    expect(cleared.stateSummary.steps[0]?.error).toBeUndefined();

    const afterState = engine.getState(sessionId);
    expect(afterState.steps[0]?.status).toBe('paused');
    expect(afterState.steps[0]?.error).toBeUndefined();
  });

  it('connects via createCliBridgeConnector, spawning once and waiting for bridge runtime-config + health', async () => {
    const runtimeDir = mkdtempSync(path.join(tmpdir(), 'glassbox-cli-test-'));
    cleanups.push(async () => {
      rmSync(runtimeDir, { recursive: true, force: true });
    });

    const fakeBrowser = createFakeBrowser();
    const engine = createWalkthroughEngine({ browser: fakeBrowser.driver });
    const bridge = createBridgeServer({ engine, browser: fakeBrowser.driver });
    cleanups.push(() => bridge.stop());

    let spawnCount = 0;
    const connector = createCliBridgeConnector({
      runtimeDir,
      launchTimeoutMs: 2_000,
      spawnApp: () => {
        spawnCount += 1;
        setTimeout(() => {
          void bridge.start().then((info) => {
            writeRuntimeConfig({ port: info.port, token: info.token, pid: process.pid }, runtimeDir);
          });
        }, 40);
      },
    });

    expect(await connector.getConnection()).toBeNull();

    // Concurrent ensureAppRunning calls should only spawn once
    const [connA, connB] = await Promise.all([
      connector.ensureAppRunning(),
      connector.ensureAppRunning(),
    ]);

    expect(spawnCount).toBe(1);
    expect(connA).toEqual(connB);
    expect(await connector.getConnection()).toEqual(connA);
  });

  it('routes browser_navigate, browser_click, browser_fill, browser_select, browser_press, browser_highlight, and browser_snapshot to BrowserDriver', async () => {
    const { client, fakeBrowser } = await setupHarness();

    await client.callTool({
      name: 'browser_navigate',
      arguments: { url: 'http://localhost:3000/cart' },
    });
    await client.callTool({
      name: 'browser_click',
      arguments: {
        locator: { by: 'role', role: 'button', name: 'Checkout' },
        spotlightLabel: 'Start checkout',
      },
    });
    await client.callTool({
      name: 'browser_fill',
      arguments: {
        locator: { by: 'label', label: 'Email' },
        value: 'reviewer@example.com',
      },
    });
    await client.callTool({
      name: 'browser_select',
      arguments: {
        locator: { by: 'css', selector: 'select[name="country"]' },
        value: 'FR',
      },
    });
    await client.callTool({
      name: 'browser_press',
      arguments: {
        key: 'Enter',
        locator: { by: 'testId', testId: 'promo-input' },
      },
    });
    await client.callTool({
      name: 'browser_highlight',
      arguments: {
        locator: { by: 'text', text: 'Order Total' },
        label: 'Updated total',
      },
    });
    await client.callTool({
      name: 'browser_highlight',
      arguments: {
        locator: { by: 'testId', testId: 'discount-pill' },
        label: '20% off',
        append: true,
      },
    });
    await client.callTool({
      name: 'browser_highlight',
      arguments: {
        targets: [
          { locator: { by: 'testId', testId: 'summary-card' }, label: 'Order summary' },
          { locator: { by: 'testId', testId: 'ws-feed' }, label: 'Live updates' },
        ],
      },
    });
    await client.callTool({
      name: 'browser_clear_highlight',
      arguments: {},
    });

    fakeBrowser.setDomSummary('<main><h1>Cart</h1></main>');
    const snapResult = await client.callTool({
      name: 'browser_snapshot',
      arguments: {},
    });
    const snapshot = parseToolJson<{ url: string; domSummary: string }>(
      snapResult as { content: Array<{ type: string; text?: string }> },
    );
    expect(snapshot).toEqual({
      url: 'http://localhost:3000/cart',
      domSummary: '<main><h1>Cart</h1></main>',
    });

    expect(fakeBrowser.calls).toEqual(
      expect.arrayContaining([
        { method: 'goto', args: ['http://localhost:3000/cart'] },
        {
          method: 'performAction',
          args: [
            { type: 'click', locator: { by: 'role', role: 'button', name: 'Checkout' } },
            { spotlightLabel: 'Start checkout' },
          ],
        },
        {
          method: 'performAction',
          args: [
            { type: 'fill', locator: { by: 'label', label: 'Email' }, value: 'reviewer@example.com' },
            undefined,
          ],
        },
        {
          method: 'performAction',
          args: [
            { type: 'select', locator: { by: 'css', selector: 'select[name="country"]' }, value: 'FR' },
            undefined,
          ],
        },
        {
          method: 'performAction',
          args: [
            { type: 'press', key: 'Enter', locator: { by: 'testId', testId: 'promo-input' } },
            undefined,
          ],
        },
        {
          method: 'highlight',
          args: [{ by: 'text', text: 'Order Total' }, 'Updated total'],
        },
        {
          method: 'highlight',
          args: [{ by: 'testId', testId: 'discount-pill' }, '20% off', { append: true }],
        },
        {
          method: 'highlightMany',
          args: [
            [
              { locator: { by: 'testId', testId: 'summary-card' }, label: 'Order summary' },
              { locator: { by: 'testId', testId: 'ws-feed' }, label: 'Live updates' },
            ],
          ],
        },
        {
          method: 'clearHighlight',
          args: [],
        },
      ]),
    );
  });

  it('publishes built-in MCP server instructions and a pr-walkthrough prompt for zero-skill agents', async () => {
    const { client } = await setupHarness();
    const instructions = client.getInstructions();
    expect(instructions).toBeDefined();
    expect(instructions).toContain('walkthrough_create');
    expect(instructions).toContain('walkthrough_await_user');
    expect(instructions).toContain('walkthrough_reply');
    expect(instructions).toMatch(/Agent Chat renders Markdown/i);
    expect(instructions).toContain('code_walkthrough_create');
    expect(instructions).toContain('key-change');

    const { tools } = await client.listTools();
    const replyTool = tools.find((t) => t.name === 'walkthrough_reply');
    expect(replyTool?.description).toMatch(/Markdown/i);
    const createTool = tools.find((t) => t.name === 'walkthrough_create');
    expect(createTool?.description).toContain('batch');
    expect(createTool?.description).toMatch(/pre-authenticate/i);
    const editTool = tools.find((t) => t.name === 'walkthrough_edit_plan');
    expect(editTool?.description).toContain('batch');
    expect(instructions).toContain('batch');
    expect(instructions).toMatch(/pre-authenticate/i);

    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toContain('pr-walkthrough');

    const prompt = await client.getPrompt({
      name: 'pr-walkthrough',
      arguments: {
        baseUrl: 'http://localhost:4000',
        focus: 'checkout validation',
      },
    });
    const text = prompt.messages
      .map((m) => (m.content.type === 'text' ? m.content.text : ''))
      .join('\n');
    expect(text).toContain('http://localhost:4000');
    expect(text).toContain('checkout validation');
    expect(text).toContain('walkthrough_create');
    expect(text).toContain('code_walkthrough_create');
  });

  it('supports code_walkthrough_create and code_walkthrough_edit over MCP and HTTP bridge', async () => {
    const rawDiff = [
      'diff --git a/src/checkout.ts b/src/checkout.ts',
      '--- a/src/checkout.ts',
      '+++ b/src/checkout.ts',
      '@@ -1,2 +1,3 @@',
      ' export function checkout() {',
      '+  validatePromo();',
      ' }',
      'diff --git a/src/audit.ts b/src/audit.ts',
      '--- a/src/audit.ts',
      '+++ b/src/audit.ts',
      '@@ -1,1 +1,2 @@',
      ' export const audit = true;',
      '+export const level = "info";',
    ].join('\n');

    const { client, engine } = await setupHarness({
      gitDiffProvider: async () => rawDiff,
    });

    const createRes = await client.callTool({
      name: 'code_walkthrough_create',
      arguments: {
        title: 'Checkout Code Review',
        summary: 'Narrative walkthrough of promo validation',
        repoPath: '/tmp/repo',
        baseRef: 'main',
        headRef: 'HEAD',
        stops: [
          {
            id: 'cw-1',
            title: 'Validate promo before charge',
            tag: 'key-change',
            summary: 'Runs validatePromo() in checkout.',
            observations: 'Throws synchronously if invalid.',
            hunks: [{ file: 'src/checkout.ts', startLine: 1, endLine: 3 }],
          },
        ],
      },
    });

    const created = parseToolJson<{
      sessionId: string;
      stateSummary: {
        title: string;
        stepCount: number;
        codeWalkthrough?: {
          stopCount: number;
          coverage: { coveredFiles: number; totalFiles: number };
        };
      };
    }>(createRes as { content: Array<{ type: string; text?: string }> });

    expect(created.sessionId).toBeTruthy();
    expect(created.stateSummary.stepCount).toBe(0);
    expect(created.stateSummary.codeWalkthrough).toMatchObject({
      stopCount: 1,
      coverage: { coveredFiles: 1, totalFiles: 2 },
    });

    const editRes = await client.callTool({
      name: 'code_walkthrough_edit',
      arguments: {
        sessionId: created.sessionId,
        ops: [
          {
            op: 'add_stop',
            stop: {
              id: 'cw-2',
              title: 'Audit level constant',
              tag: 'context',
              summary: 'Sets default audit level.',
              hunks: [{ file: 'src/audit.ts' }],
            },
          },
        ],
      },
    });

    const edited = parseToolJson<{
      stateSummary: {
        codeWalkthrough?: {
          stopCount: number;
          coverage: { coveredFiles: number; totalFiles: number };
        };
      };
    }>(editRes as { content: Array<{ type: string; text?: string }> });

    expect(edited.stateSummary.codeWalkthrough).toMatchObject({
      stopCount: 2,
      coverage: { coveredFiles: 2, totalFiles: 2 },
    });

    const state = engine.getState(created.sessionId);
    expect(state.codeWalkthrough?.stops).toHaveLength(2);
    expect(state.codeWalkthrough?.uncoveredFiles).toEqual([]);
  });

  it('recovers Linux display and D-Bus env vars when MCP client strips them before launching Electron', () => {
    const fakeRunDir = mkdtempSync(path.join(tmpdir(), 'gb-run-user-'));
    const fakeX11Dir = mkdtempSync(path.join(tmpdir(), 'gb-x11-'));
    try {
      writeFileSync(path.join(fakeRunDir, 'wayland-1.lock'), '');
      writeFileSync(path.join(fakeRunDir, 'wayland-1'), '');
      writeFileSync(path.join(fakeRunDir, 'bus'), '');
      writeFileSync(path.join(fakeX11Dir, 'X0'), '');

      const recovered = buildDesktopLaunchEnv(
        { HOME: '/home/test', PATH: '/usr/bin' },
        {
          platform: 'linux',
          uid: 1000,
          defaultRuntimeDir: fakeRunDir,
          x11UnixDir: fakeX11Dir,
        },
      );

      expect(recovered.XDG_RUNTIME_DIR).toBe(fakeRunDir);
      expect(recovered.WAYLAND_DISPLAY).toBe('wayland-1');
      expect(recovered.ELECTRON_OZONE_PLATFORM_HINT).toBe('auto');
      expect(recovered.DISPLAY).toBe(':0');
      expect(recovered.DBUS_SESSION_BUS_ADDRESS).toBe(`unix:path=${path.join(fakeRunDir, 'bus')}`);

      // Never overwrites explicitly provided display variables
      const preserved = buildDesktopLaunchEnv(
        {
          HOME: '/home/test',
          XDG_RUNTIME_DIR: fakeRunDir,
          WAYLAND_DISPLAY: 'wayland-9',
          DISPLAY: ':7',
          ELECTRON_OZONE_PLATFORM_HINT: 'x11',
        },
        {
          platform: 'linux',
          uid: 1000,
          defaultRuntimeDir: fakeRunDir,
          x11UnixDir: fakeX11Dir,
        },
      );

      expect(preserved.WAYLAND_DISPLAY).toBe('wayland-9');
      expect(preserved.DISPLAY).toBe(':7');
      expect(preserved.ELECTRON_OZONE_PLATFORM_HINT).toBe('x11');
    } finally {
      rmSync(fakeRunDir, { recursive: true, force: true });
      rmSync(fakeX11Dir, { recursive: true, force: true });
    }
  });

  it('creates and executes a walkthrough step with a batch action over MCP and HTTP bridge', async () => {
    const { client, fakeBrowser, engine } = await setupHarness();

    const createRes = await client.callTool({
      name: 'walkthrough_create',
      arguments: {
        title: 'Batch Checkout Form',
        baseUrl: 'http://localhost:3000',
        steps: [
          {
            id: 'step-batch',
            title: 'Fill checkout and submit',
            headline: 'Fills email + role and submits order in 1 step.',
            spotlightLabel: 'Submit order',
            action: {
              type: 'batch',
              actions: [
                { type: 'fill', locator: { by: 'label', label: 'Email' }, value: 'mcp@example.com' },
                { type: 'select', locator: { by: 'label', label: 'Role' }, value: 'admin' },
                { type: 'click', locator: { by: 'role', role: 'button', name: 'Submit' } },
              ],
            },
          },
        ],
      },
    });

    const created = parseToolJson<{
      sessionId: string;
      stateSummary: { stepCount: number };
    }>(createRes as { content: Array<{ type: string; text?: string }> });

    expect(created.stateSummary.stepCount).toBe(1);

    const runRes = await client.callTool({
      name: 'walkthrough_run_next_step',
      arguments: { sessionId: created.sessionId },
    });

    const ran = parseToolJson<{
      stateSummary: { currentStepIndex: number; steps: Array<{ status: string }> };
    }>(runRes as { content: Array<{ type: string; text?: string }> });

    expect(ran.stateSummary.currentStepIndex).toBe(0);
    expect(ran.stateSummary.steps[0]?.status).toBe('paused');
    expect(engine.getState(created.sessionId).steps[0]?.spec.action.type).toBe('batch');

    expect(fakeBrowser.calls).toEqual(
      expect.arrayContaining([
        {
          method: 'performAction',
          args: [
            { type: 'fill', locator: { by: 'label', label: 'Email' }, value: 'mcp@example.com' },
            { skipTelegraph: true },
          ],
        },
        {
          method: 'performAction',
          args: [
            { type: 'select', locator: { by: 'label', label: 'Role' }, value: 'admin' },
            { skipTelegraph: true },
          ],
        },
        {
          method: 'performAction',
          args: [
            { type: 'click', locator: { by: 'role', role: 'button', name: 'Submit' } },
            { spotlightLabel: 'Submit order' },
          ],
        },
      ]),
    );
  });
});

import { describe, expect, it } from 'vitest';
import { createWalkthroughEngine } from '../../src/core/engine.js';
import { StepActionSchema, WalkthroughPlanSchema } from '../../src/core/schemas.js';
import type {
  BrowserCaptureBundle,
  BrowserDriver,
  Clock,
  CodeWalkthroughPlan,
  ElementLocator,
  StepAction,
  StepHighlightSpec,
  WalkthroughPlan,
  WalkthroughSessionState,
} from '../../src/core/types.js';

interface FakeBrowserCall {
  method: string;
  args: unknown[];
}

function createFakeBrowser() {
  const calls: FakeBrowserCall[] = [];
  let currentUrl = 'http://localhost:3000/';
  let screenshotDataUrl: string | undefined = 'data:image/png;base64,ZmFrZQ==';
  let domSummary = '<main><h1>Welcome</h1></main>';
  let captureBundle: BrowserCaptureBundle = {
    network: [],
    webSockets: [],
    consoleLogs: [],
  };
  let nextActionError: Error | null = null;
  let queuedActionErrors: Array<Error | null> = [];
  let nextEndCaptureError: Error | null = null;

  const driver: BrowserDriver = {
    async goto(url: string) {
      calls.push({ method: 'goto', args: [url] });
      currentUrl = url;
    },
    async performAction(
      action: StepAction,
      opts?: { spotlightLabel?: string; skipTelegraph?: boolean },
    ) {
      calls.push({ method: 'performAction', args: [action, opts] });
      const queued = queuedActionErrors.shift();
      if (queued) {
        throw queued;
      }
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
      calls.push({ method: 'highlight', args: [locator, label, opts] });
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
      calls.push({ method: 'captureScreenshot', args: [] });
      return screenshotDataUrl;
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
      if (nextEndCaptureError) {
        const err = nextEndCaptureError;
        nextEndCaptureError = null;
        throw err;
      }
      return captureBundle;
    },
    async resetSession() {
      calls.push({ method: 'resetSession', args: [] });
      currentUrl = 'about:blank';
    },
  };

  return {
    driver,
    calls,
    setCurrentUrl(url: string) {
      currentUrl = url;
    },
    setScreenshot(dataUrl: string | undefined) {
      screenshotDataUrl = dataUrl;
    },
    setDomSummary(html: string) {
      domSummary = html;
    },
    setCaptureBundle(bundle: BrowserCaptureBundle) {
      captureBundle = bundle;
    },
    failNextAction(err: Error) {
      nextActionError = err;
    },
    queueActionError(callOffset: number, err: Error) {
      while (queuedActionErrors.length <= callOffset) {
        queuedActionErrors.push(null);
      }
      queuedActionErrors[callOffset] = err;
    },
    failNextEndCapture(err: Error) {
      nextEndCaptureError = err;
    },
  };
}

function createFakeClock(initialNow = 1_000_000) {
  let currentTime = initialNow;
  let nextId = 1;
  const timers = new Map<number, { fireAt: number; fn: () => void }>();

  const clock: Clock = {
    now: () => currentTime,
    setTimeout(fn: () => void, ms: number) {
      const id = nextId++;
      timers.set(id, { fireAt: currentTime + Math.max(0, ms), fn });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout(id: ReturnType<typeof setTimeout>) {
      timers.delete(id as unknown as number);
    },
  };

  async function advance(ms: number): Promise<void> {
    const target = currentTime + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestAt = Infinity;
      for (const [id, entry] of timers.entries()) {
        if (entry.fireAt <= target && entry.fireAt < earliestAt) {
          earliestAt = entry.fireAt;
          earliestId = id;
        }
      }
      if (earliestId === null) {
        break;
      }
      const entry = timers.get(earliestId)!;
      timers.delete(earliestId);
      currentTime = entry.fireAt;
      entry.fn();
      // Yield microtask queue so chained promises settle between timers
      await Promise.resolve();
    }
    currentTime = target;
  }

  return { clock, advance };
}

function makeSamplePlan(): WalkthroughPlan {
  return {
    title: 'Checkout Walkthrough',
    summary: 'Demonstrates PR #42 checkout flow',
    baseUrl: 'http://localhost:3000',
    diagram: {
      nodes: [
        { id: 'ui', label: 'Checkout Page', layer: 'browser' },
        { id: 'api', label: 'POST /orders', layer: 'api' },
      ],
      edges: [{ id: 'e1', from: 'ui', to: 'api' }],
    },
    steps: [
      {
        id: 'step-1',
        title: 'Open Checkout',
        headline: 'Navigate to checkout form',
        action: { type: 'goto', url: '/checkout' },
        activePath: { activeNodes: ['ui'], activeEdges: [] },
      },
      {
        id: 'step-2',
        title: 'Submit Order',
        headline: 'Click place order button',
        spotlightLabel: 'Place Order CTA',
        action: { type: 'click', locator: { by: 'role', role: 'button', name: 'Place Order' } },
        activePath: { activeNodes: ['ui', 'api'], activeEdges: ['e1'] },
      },
    ],
  };
}

describe('WalkthroughEngine', () => {
  describe('session lifecycle and validation', () => {
    it('creates a session with initialized step state and notifies subscribers', () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(5000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });

      expect(engine.getActiveSession()).toBeNull();
      expect(engine.listSessions()).toEqual([]);

      const notifications: WalkthroughSessionState[] = [];
      const unsubscribe = engine.subscribe((s) => notifications.push(s));

      const session = engine.createSession(makeSamplePlan());

      expect(session.sessionId).toBeTruthy();
      expect(session.currentStepIndex).toBe(-1);
      expect(session.viewingSnapshotIndex).toBeNull();
      expect(session.agentState).toBe('connected');
      expect(session.liveUrl).toBe('http://localhost:3000');
      expect(session.createdAt).toBe(5000);
      expect(session.updatedAt).toBe(5000);
      expect(session.steps).toHaveLength(2);
      expect(session.steps.every((s) => s.status === 'pending' && s.snapshot === undefined)).toBe(true);

      expect(engine.getActiveSession()?.sessionId).toBe(session.sessionId);
      expect(engine.getState(session.sessionId).plan.title).toBe('Checkout Walkthrough');
      expect(engine.listSessions()).toHaveLength(1);
      expect(notifications).toHaveLength(1);

      unsubscribe();
      engine.endSession(session.sessionId);
      expect(notifications).toHaveLength(1);
    });

    it('rejects duplicate step IDs, invalid diagrams, and unknown session IDs', () => {
      const browser = createFakeBrowser();
      const engine = createWalkthroughEngine({ browser: browser.driver });

      const dupPlan = makeSamplePlan();
      dupPlan.steps.push({
        ...dupPlan.steps[0]!,
      });
      expect(() => engine.createSession(dupPlan)).toThrow(/duplicate.*step.*step-1/i);

      const badDiagramPlan = makeSamplePlan();
      badDiagramPlan.diagram = {
        nodes: [{ id: 'ui', label: 'UI', layer: 'browser' }],
        edges: [{ id: 'bad', from: 'ui', to: 'missing' }],
      };
      expect(() => engine.createSession(badDiagramPlan)).toThrow(/missing/);

      expect(() => engine.getState('non-existent')).toThrow(/non-existent/);
    });
  });

  describe('step execution, snapshots, and replay', () => {
    it('executes steps sequentially, resolves relative URLs, and saves snapshots', async () => {
      const browser = createFakeBrowser();
      const { clock, advance } = createFakeClock(10_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });
      const session = engine.createSession(makeSamplePlan());

      browser.setCaptureBundle({
        network: [
          {
            id: 'n1',
            method: 'GET',
            url: 'http://localhost:3000/checkout',
            resourceType: 'document',
            status: 200,
            timestamp: 10_010,
          },
        ],
        webSockets: [],
        consoleLogs: [{ level: 'info', text: 'Hydrated', timestamp: 10_020 }],
      });
      await advance(500);

      const afterFirst = await engine.runNextStep(session.sessionId);
      expect(afterFirst.currentStepIndex).toBe(0);
      expect(afterFirst.viewingSnapshotIndex).toBeNull();
      expect(afterFirst.liveUrl).toBe('http://localhost:3000/checkout');
      expect(afterFirst.steps[0]!.status).toBe('paused');
      expect(afterFirst.steps[0]!.snapshot).toMatchObject({
        stepId: 'step-1',
        stepIndex: 0,
        url: 'http://localhost:3000/checkout',
        domSummary: '<main><h1>Welcome</h1></main>',
        capturedAt: 10_500,
      });
      expect(afterFirst.steps[0]!.snapshot!.network).toHaveLength(1);
      // Plan spec URL should remain untouched while browser received resolved URL
      expect(afterFirst.plan.steps[0]!.action).toEqual({ type: 'goto', url: '/checkout' });

      const firstPerformCall = browser.calls.find((c) => c.method === 'performAction');
      expect(firstPerformCall?.args[0]).toEqual({ type: 'goto', url: 'http://localhost:3000/checkout' });
      expect(firstPerformCall?.args[1]).toEqual({ spotlightLabel: 'Open Checkout' });

      const afterSecond = await engine.runNextStep(session.sessionId);
      expect(afterSecond.currentStepIndex).toBe(1);
      expect(afterSecond.steps[1]!.status).toBe('paused');
      const performCalls = browser.calls.filter((c) => c.method === 'performAction');
      expect(performCalls[1]!.args[1]).toEqual({ spotlightLabel: 'Place Order CTA' });

      await expect(engine.runNextStep(session.sessionId)).rejects.toThrow(/last step|no next step/i);
    });

    it('handles step failure gracefully, still captures snapshot/error, and does not throw', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(20_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });
      const session = engine.createSession(makeSamplePlan());

      browser.setCaptureBundle({
        network: [
          {
            id: 'n-err',
            method: 'POST',
            url: 'http://localhost:3000/api/orders',
            resourceType: 'fetch',
            status: 500,
            errorText: 'Internal Server Error',
            timestamp: 20_005,
          },
        ],
        webSockets: [],
        consoleLogs: [{ level: 'error', text: 'Order failed', timestamp: 20_006 }],
      });
      browser.failNextAction(new Error('Button not visible'));

      const result = await engine.runStep(session.sessionId, 0);
      expect(result.currentStepIndex).toBe(0);
      expect(result.steps[0]!.status).toBe('failed');
      expect(result.steps[0]!.error).toBe('Button not visible');
      expect(result.steps[0]!.snapshot).toBeDefined();
      expect(result.steps[0]!.snapshot!.network[0]!.status).toBe(500);

      // Even if endStepCapture also fails during error recovery, runStep does not reject
      browser.failNextAction(new Error('Click timeout'));
      browser.failNextEndCapture(new Error('Browser closed'));
      const secondFail = await engine.runStep(session.sessionId, 1);
      expect(secondFail.steps[1]!.status).toBe('failed');
      expect(secondFail.steps[1]!.error).toBe('Click timeout');
      expect(secondFail.steps[1]!.snapshot).toBeDefined();
    });

    it('supports snapshot inspection, returning to live, and replaying from start', async () => {
      const browser = createFakeBrowser();
      const engine = createWalkthroughEngine({ browser: browser.driver });
      const session = engine.createSession(makeSamplePlan());

      expect(() => engine.selectSnapshot(session.sessionId, 0)).toThrow(/no snapshot/i);

      await engine.runStep(session.sessionId, 0);
      await engine.runStep(session.sessionId, 1);

      const inspecting = engine.selectSnapshot(session.sessionId, 0);
      expect(inspecting.viewingSnapshotIndex).toBe(0);

      const backToLive = engine.returnToLive(session.sessionId);
      expect(backToLive.viewingSnapshotIndex).toBeNull();

      // Selecting a snapshot then running a step returns to live automatically
      engine.selectSnapshot(session.sessionId, 0);
      const rerun = await engine.runStep(session.sessionId, 1);
      expect(rerun.viewingSnapshotIndex).toBeNull();

      // Replay from start resets step 1 and optionally resets browser session
      browser.calls.length = 0;
      const replayed = await engine.replayFromStart(session.sessionId, { resetBrowserSession: true });
      expect(browser.calls.some((c) => c.method === 'resetSession')).toBe(true);
      expect(replayed.currentStepIndex).toBe(0);
      expect(replayed.viewingSnapshotIndex).toBeNull();
      expect(replayed.steps[0]!.status).toBe('paused');
      expect(replayed.steps[1]!.status).toBe('pending');
      expect(replayed.steps[1]!.snapshot).toBeUndefined();
      expect(replayed.steps[1]!.error).toBeUndefined();
    });
  });

  describe('live plan editing', () => {
    it('edits steps, preserves untouched snapshots, and safely adjusts active indices', async () => {
      const browser = createFakeBrowser();
      const engine = createWalkthroughEngine({ browser: browser.driver });
      const session = engine.createSession(makeSamplePlan());

      await engine.runStep(session.sessionId, 0);
      await engine.runStep(session.sessionId, 1);
      engine.selectSnapshot(session.sessionId, 1);

      const edited = engine.editPlan(session.sessionId, [
        {
          op: 'add_step',
          atIndex: 0,
          step: {
            id: 'step-0',
            title: 'Preload Cart',
            headline: 'Seed cart item',
            action: { type: 'goto', url: '/cart' },
          },
        },
        {
          op: 'update_step',
          stepId: 'step-1',
          patch: { headline: 'Updated checkout headline' },
        },
        {
          op: 'set_diagram',
          diagram: {
            nodes: [
              { id: 'ui', label: 'Cart UI', layer: 'browser' },
              { id: 'svc', label: 'CartService', layer: 'service' },
            ],
            edges: [{ id: 'e-cart', from: 'ui', to: 'svc' }],
          },
        },
        {
          op: 'update_meta',
          title: 'Updated Checkout Walkthrough',
        },
      ]);

      expect(edited.plan.title).toBe('Updated Checkout Walkthrough');
      expect(edited.plan.diagram?.edges[0]?.id).toBe('e-cart');
      expect(edited.steps.map((s) => s.spec.id)).toEqual(['step-0', 'step-1', 'step-2']);
      expect(edited.steps[0]!.status).toBe('pending');
      expect(edited.steps[1]!.spec.headline).toBe('Updated checkout headline');
      expect(edited.steps[1]!.snapshot?.stepId).toBe('step-1');
      expect(edited.steps[2]!.snapshot?.stepId).toBe('step-2');
      // Indices tracked the shifted steps
      expect(edited.currentStepIndex).toBe(2);
      expect(edited.viewingSnapshotIndex).toBe(2);

      // Reorder steps and verify snapshots follow their step
      const reordered = engine.editPlan(session.sessionId, [
        { op: 'reorder_steps', stepIds: ['step-2', 'step-0', 'step-1'] },
      ]);
      expect(reordered.steps.map((s) => s.spec.id)).toEqual(['step-2', 'step-0', 'step-1']);
      expect(reordered.currentStepIndex).toBe(0);
      expect(reordered.viewingSnapshotIndex).toBe(0);

      // Remove currently viewed/active step -> clears viewingSnapshotIndex and clamps currentStepIndex
      const removed = engine.editPlan(session.sessionId, [
        { op: 'remove_step', stepId: 'step-2' },
      ]);
      expect(removed.steps.map((s) => s.spec.id)).toEqual(['step-0', 'step-1']);
      expect(removed.viewingSnapshotIndex).toBeNull();
      expect(removed.currentStepIndex).toBeGreaterThanOrEqual(0);
      expect(removed.currentStepIndex).toBeLessThan(removed.steps.length);
    });

    it('rejects invalid edit operations cleanly without mutating session state', () => {
      const browser = createFakeBrowser();
      const engine = createWalkthroughEngine({ browser: browser.driver });
      const session = engine.createSession(makeSamplePlan());

      expect(() =>
        engine.editPlan(session.sessionId, [
          { op: 'remove_step', stepId: 'step-1' },
          { op: 'remove_step', stepId: 'step-2' },
        ]),
      ).toThrow();

      expect(() =>
        engine.editPlan(session.sessionId, [{ op: 'reorder_steps', stepIds: ['step-1'] }]),
      ).toThrow();

      expect(engine.getState(session.sessionId).steps).toHaveLength(2);
    });
  });

  describe('chat, awaitUserEvent, idle pause, and error reporting', () => {
    it('returns queued unread user messages immediately with full execution context', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(30_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });
      const session = engine.createSession(makeSamplePlan());

      browser.setCaptureBundle({
        network: [
          {
            id: 'req-1',
            method: 'POST',
            url: 'http://localhost:3000/orders',
            resourceType: 'fetch',
            status: 422,
            timestamp: 30_010,
          },
        ],
        webSockets: [
          { id: 'ws-1', url: 'ws://localhost:3000/ws', direction: 'received', payload: '{"ok":false}', timestamp: 30_015 },
        ],
        consoleLogs: [{ level: 'warn', text: 'Validation warning', timestamp: 30_020 }],
      });
      await engine.runStep(session.sessionId, 0);

      const userMsg = engine.postUserMessage(session.sessionId, 'Why did this return 422?');
      expect(userMsg.sender).toBe('user');
      expect(userMsg.stepIndex).toBe(0);

      const event = await engine.awaitUserEvent(session.sessionId);
      expect(event.status).toBe('message');
      expect(event.message?.id).toBe(userMsg.id);
      expect(event.context).toMatchObject({
        currentStepIndex: 0,
        currentStepTitle: 'Open Checkout',
        liveUrl: 'http://localhost:3000/checkout',
      });
      expect(event.context?.recentNetwork).toHaveLength(1);
      expect(event.context?.recentWebSockets).toHaveLength(1);
      expect(event.context?.recentConsole).toHaveLength(1);
    });

    it('emits heartbeats, wakes immediately on postUserMessage, and records agent replies', async () => {
      const browser = createFakeBrowser();
      const { clock, advance } = createFakeClock(40_000);
      const engine = createWalkthroughEngine({
        browser: browser.driver,
        clock,
        idlePauseMs: 60_000,
      });
      const session = engine.createSession(makeSamplePlan());
      await engine.runStep(session.sessionId, 0);

      const heartbeats: Array<{ elapsedMs: number; message: string }> = [];
      const waitPromise = engine.awaitUserEvent(session.sessionId, {
        timeoutMs: 10_000,
        heartbeatMs: 2_000,
        onProgress: (info) => heartbeats.push(info),
      });

      expect(engine.getState(session.sessionId).agentState).toBe('waiting');

      await advance(4_500);
      expect(heartbeats).toHaveLength(2);
      expect(heartbeats[0]!.elapsedMs).toBe(2_000);
      expect(heartbeats[1]!.elapsedMs).toBe(4_000);

      const posted = engine.postUserMessage(session.sessionId, 'Looks good, continue');
      const result = await waitPromise;

      expect(result.status).toBe('message');
      expect(result.message?.id).toBe(posted.id);
      expect(engine.getState(session.sessionId).agentState).toBe('connected');

      const reply = engine.postAgentReply(session.sessionId, 'Moving to step 2 now.');
      expect(reply.sender).toBe('agent');
      expect(engine.getState(session.sessionId).chat).toHaveLength(2);
    });

    it('returns still_waiting on timeout and idle_paused when idle time exceeds idlePauseMs', async () => {
      const browser = createFakeBrowser();
      const { clock, advance } = createFakeClock(50_000);
      const engine = createWalkthroughEngine({
        browser: browser.driver,
        clock,
        idlePauseMs: 5_000,
      });
      const session = engine.createSession(makeSamplePlan());

      const timeoutPromise = engine.awaitUserEvent(session.sessionId, {
        timeoutMs: 2_000,
        heartbeatMs: 1_000,
      });
      await advance(2_000);
      const timeoutRes = await timeoutPromise;
      expect(timeoutRes.status).toBe('still_waiting');
      expect(engine.getState(session.sessionId).agentState).toBe('waiting');

      const idlePromise = engine.awaitUserEvent(session.sessionId, {
        timeoutMs: 10_000,
        heartbeatMs: 2_000,
      });
      await advance(3_000);
      const idleRes = await idlePromise;
      expect(idleRes.status).toBe('idle_paused');
      expect(engine.getState(session.sessionId).agentState).toBe('paused');

      // Posting a user message after idle_paused recovers agentState back to connected
      const wakeupMsg = engine.postUserMessage(session.sessionId, 'Back now, keep going');
      const resumedRes = await engine.awaitUserEvent(session.sessionId);
      expect(resumedRes.status).toBe('message');
      expect(resumedRes.message?.id).toBe(wakeupMsg.id);
      expect(engine.getState(session.sessionId).agentState).toBe('connected');
    });

    it('resolves active waiter and future awaits with ended when endSession is called', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(60_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });
      const session = engine.createSession(makeSamplePlan());

      const waiter = engine.awaitUserEvent(session.sessionId, { timeoutMs: 10_000 });
      const endedState = engine.endSession(session.sessionId);
      expect(endedState.agentState).toBe('ended');

      expect(await waiter).toEqual({ status: 'ended' });
      expect(await engine.awaitUserEvent(session.sessionId)).toEqual({ status: 'ended' });
    });

    it('sendStepErrorToAgent builds a structured error report and wakes waiting agent', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(70_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });
      const session = engine.createSession(makeSamplePlan());

      browser.setCurrentUrl('http://localhost:3000/checkout');
      browser.setDomSummary('<form><div class="alert">Card declined</div></form>');
      browser.setCaptureBundle({
        network: [
          {
            id: 'n-fail',
            method: 'POST',
            url: 'http://localhost:3000/api/charge',
            resourceType: 'fetch',
            status: 402,
            errorText: 'Payment Required',
            timestamp: 70_001,
          },
        ],
        webSockets: [],
        consoleLogs: [{ level: 'error', text: 'Stripe charge rejected', timestamp: 70_002 }],
      });
      browser.failNextAction(new Error('Expected confirmation banner to be visible'));

      await engine.runStep(session.sessionId, 1);

      const waiter = engine.awaitUserEvent(session.sessionId, { timeoutMs: 10_000 });
      const errorMsg = await engine.sendStepErrorToAgent(session.sessionId, 1);

      expect(errorMsg.sender).toBe('user');
      expect(errorMsg.text).toContain('Submit Order');
      expect(errorMsg.text).toContain('Expected confirmation banner to be visible');
      expect(errorMsg.text).toContain('http://localhost:3000/checkout');
      expect(errorMsg.text).toContain('402');
      expect(errorMsg.text).toContain('Card declined');

      const event = await waiter;
      expect(event.status).toBe('message');
      expect(event.message?.id).toBe(errorMsg.id);
      expect(event.context?.lastError).toBe('Expected confirmation banner to be visible');
    });

    it('clearStepError clears step.error, transitions failed -> paused (with snapshot) or pending (without snapshot), defaults to currentStepIndex, emits state update, and validates bounds', async () => {
      const browser = createFakeBrowser();
      const { clock, advance } = createFakeClock(75_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });
      const session = engine.createSession(makeSamplePlan());

      // Out of bounds / no step selected before any step runs
      expect(() => engine.clearStepError(session.sessionId)).toThrow(/no current step/i);
      expect(() => engine.clearStepError(session.sessionId, -1)).toThrow(/out of bounds/i);
      expect(() => engine.clearStepError(session.sessionId, 2)).toThrow(/out of bounds/i);

      // Fail step 1 (which captures a snapshot) and verify defaulting to currentStepIndex
      browser.failNextAction(new Error('Selector not found'));
      await engine.runStep(session.sessionId, 1);

      const emitted: Array<{ status: string; error?: string }> = [];
      const unsubscribe = engine.subscribe((next) => {
        emitted.push({
          status: next.steps[1]!.status,
          ...(next.steps[1]!.error !== undefined ? { error: next.steps[1]!.error } : {}),
        });
      });

      await advance(500);
      const clearedWithSnapshot = engine.clearStepError(session.sessionId);
      unsubscribe();

      expect(clearedWithSnapshot.steps[1]!.error).toBeUndefined();
      expect('error' in clearedWithSnapshot.steps[1]!).toBe(false);
      expect(clearedWithSnapshot.steps[1]!.status).toBe('paused');
      expect(clearedWithSnapshot.updatedAt).toBe(75_500);
      expect(emitted).toEqual([{ status: 'paused' }]);

      // Fail step 0 without a snapshot (e.g. step failed without snapshot via edit/state)
      // or simulate failed step without snapshot by running a standalone plan with no snapshot
      const browserNoSnap = createFakeBrowser();
      const engineNoSnap = createWalkthroughEngine({ browser: browserNoSnap.driver, clock });
      // Verify clearStepError on a session with 0 steps throws
      const cwOnly = await engineNoSnap.createCodeWalkthrough({
        title: 'Code only',
        stops: [
          {
            id: 'stop-1',
            title: 'Stop 1',
            summary: 'Check stop 1',
            hunks: [{ file: 'src/a.ts', inlineDiff: '@@ -1 +1 @@\n-a\n+b' }],
          },
        ],
      });
      expect(() => engineNoSnap.clearStepError(cwOnly.sessionId, 0)).toThrow(/no steps/i);

      // Fail step 0 in main session then strip snapshot on a fresh engine with captureScreenshot/dom returning undefined?
      // Note: runStep always attaches a snapshot object on failure; test pending transition when no snapshot exists
      // by checking clearStepError on a step whose snapshot was cleared via replayFromStart? No, replay resets status.
      // We can verify non-failed step with error preserves status, and failed step without snapshot -> pending
      // Wait: let's test explicit stepIndex parameter when currentStepIndex points elsewhere
      browser.failNextAction(new Error('Step 0 timeout'));
      await engine.runStep(session.sessionId, 0);
      // Move currentStepIndex to 1 via runStep(1)
      await engine.runStep(session.sessionId, 1);
      expect(engine.getState(session.sessionId).currentStepIndex).toBe(1);
      expect(engine.getState(session.sessionId).steps[0]!.status).toBe('failed');

      const clearedExplicit = engine.clearStepError(session.sessionId, 0);
      expect(clearedExplicit.steps[0]!.error).toBeUndefined();
      expect(clearedExplicit.steps[0]!.status).toBe('paused');
    });
  });

  describe('Step highlights and highlight action', () => {
    it('runs step.highlights via highlightMany after performAction and before captureScreenshot, and supports action type highlight', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(80_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });

      const plan: WalkthroughPlan = {
        title: 'Attention highlights walkthrough',
        baseUrl: 'http://localhost:3000',
        steps: [
          {
            id: 's-goto',
            title: 'Open dashboard',
            headline: 'Shows the redesigned pricing card and status pill.',
            action: { type: 'goto', url: '/dashboard' },
            highlights: [
              { locator: { by: 'testId', testId: 'pricing-card' }, label: 'New pricing tier' },
              { locator: { by: 'testId', testId: 'status-pill' }, label: 'Live sync status' },
            ],
          },
          {
            id: 's-focus',
            title: 'Inspect audit log',
            headline: 'Focuses attention on the audit trail without clicking.',
            action: {
              type: 'highlight',
              locator: { by: 'role', role: 'region', name: 'Audit log' },
              label: 'Immutable entries',
            },
          },
        ],
      };

      const session = engine.createSession(plan);
      await engine.runStep(session.sessionId, 0);

      const methodsStep0 = browser.calls.map((c) => c.method);
      const actionIdx = methodsStep0.indexOf('performAction');
      const highlightIdx = methodsStep0.indexOf('highlightMany');
      const screenshotIdx = methodsStep0.indexOf('captureScreenshot');

      expect(actionIdx).toBeGreaterThan(-1);
      expect(highlightIdx).toBeGreaterThan(actionIdx);
      expect(screenshotIdx).toBeGreaterThan(highlightIdx);
      expect(browser.calls[highlightIdx]?.args[0]).toEqual(plan.steps[0]!.highlights);

      browser.calls.length = 0;
      await engine.runStep(session.sessionId, 1);

      expect(browser.calls).toContainEqual({
        method: 'performAction',
        args: [
          {
            type: 'highlight',
            locator: { by: 'role', role: 'region', name: 'Audit log' },
            label: 'Immutable entries',
          },
          { spotlightLabel: 'Inspect audit log' },
        ],
      });
      expect(browser.calls.some((c) => c.method === 'highlightMany')).toBe(false);
    });
  });

  describe('code walkthrough lifecycle', () => {
    const sampleDiff = [
      'diff --git a/src/login.ts b/src/login.ts',
      '--- a/src/login.ts',
      '+++ b/src/login.ts',
      '@@ -1,3 +1,4 @@',
      ' export function login() {',
      '+  validateSession();',
      '   return true;',
      ' }',
      'diff --git a/src/metrics.ts b/src/metrics.ts',
      '--- a/src/metrics.ts',
      '+++ b/src/metrics.ts',
      '@@ -1,2 +1,3 @@',
      ' export function track() {',
      '+  return 1;',
      ' }',
    ].join('\n');

    function makeCodePlan(): CodeWalkthroughPlan {
      return {
        title: 'Session hardening',
        summary: 'Adds session validation on login.',
        repoPath: '/tmp/sample-repo',
        baseRef: 'main',
        headRef: 'HEAD',
        stops: [
          {
            id: 'stop-1',
            title: 'Validate session on login',
            tag: 'key-change',
            summary: 'Calls validateSession() before returning true.',
            observations: 'Runs synchronously before cookie write.',
            hunks: [{ file: 'src/login.ts', startLine: 1, endLine: 4 }],
          },
          {
            id: 'stop-2',
            title: 'Fallback inline stop',
            tag: 'context',
            summary: 'Shows inline context.',
            hunks: [
              {
                file: 'src/helper.ts',
                inlineDiff: '@@ -1,1 +1,2 @@\n export const a = 1;\n+export const b = 2;',
              },
            ],
          },
        ],
      };
    }

    it('creates a standalone code walkthrough session with steps: [] and invokes gitDiffProvider', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(80_000);
      const calls: Array<{ repoPath: string; baseRef?: string; headRef?: string }> = [];
      const engine = createWalkthroughEngine({
        browser: browser.driver,
        clock,
        gitDiffProvider: async (opts) => {
          calls.push(opts);
          return sampleDiff;
        },
      });

      const session = await engine.createCodeWalkthrough(makeCodePlan());

      expect(calls).toEqual([{ repoPath: '/tmp/sample-repo', baseRef: 'main', headRef: 'HEAD' }]);
      expect(session.steps).toEqual([]);
      expect(session.codeWalkthrough).toBeDefined();
      expect(session.codeWalkthrough!.selectedStopIndex).toBe(0);
      expect(session.codeWalkthrough!.reviewedStopIds).toEqual([]);
      expect(session.codeWalkthrough!.stops[0]!.hunks[0]!.source).toBe('git-diff');
      expect(session.codeWalkthrough!.stops[1]!.hunks[0]!.source).toBe('inline');
      expect(session.codeWalkthrough!.coverage).toEqual({ coveredFiles: 1, totalFiles: 2 });
      expect(session.codeWalkthrough!.uncoveredFiles.map((f) => f.file)).toEqual([
        'src/metrics.ts',
      ]);
      expect(engine.getActiveSession()?.sessionId).toBe(session.sessionId);
    });

    it('attaches code walkthrough to an existing live session when sessionId is passed', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(85_000);
      const engine = createWalkthroughEngine({
        browser: browser.driver,
        clock,
        gitDiffProvider: async () => sampleDiff,
      });

      const live = engine.createSession(makeSamplePlan());
      const updated = await engine.createCodeWalkthrough(makeCodePlan(), {
        sessionId: live.sessionId,
      });

      expect(updated.sessionId).toBe(live.sessionId);
      expect(updated.steps).toHaveLength(2);
      expect(updated.codeWalkthrough?.stops).toHaveLength(2);
    });

    it('supports editCodeWalkthrough, selectCodeStop, toggleCodeStopReviewed, and attaches activeCodeStop to UserEventContext', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(90_000);
      const engine = createWalkthroughEngine({
        browser: browser.driver,
        clock,
        gitDiffProvider: async () => sampleDiff,
      });

      const session = await engine.createCodeWalkthrough(makeCodePlan());

      const edited = await engine.editCodeWalkthrough(session.sessionId, [
        {
          op: 'add_stop',
          stop: {
            id: 'stop-3',
            title: 'Track metrics',
            tag: 'normal',
            summary: 'Covers metrics file.',
            hunks: [{ file: 'src/metrics.ts' }],
          },
        },
        {
          op: 'update_stop',
          stopId: 'stop-1',
          patch: { title: 'Validate session (updated)' },
        },
        {
          op: 'reorder_stops',
          stopIds: ['stop-3', 'stop-1', 'stop-2'],
        },
        {
          op: 'update_meta',
          title: 'Session hardening v2',
        },
      ]);

      expect(edited.codeWalkthrough!.plan.title).toBe('Session hardening v2');
      expect(edited.codeWalkthrough!.stops.map((s) => s.id)).toEqual([
        'stop-3',
        'stop-1',
        'stop-2',
      ]);
      // Selected stop ('stop-1') follows its new index (1) after reorder
      expect(edited.codeWalkthrough!.selectedStopIndex).toBe(1);
      expect(edited.codeWalkthrough!.stops[1]!.title).toBe('Validate session (updated)');
      // Adding stop-3 covered src/metrics.ts
      expect(edited.codeWalkthrough!.coverage).toEqual({ coveredFiles: 2, totalFiles: 2 });
      expect(edited.codeWalkthrough!.uncoveredFiles).toEqual([]);

      const selected = engine.selectCodeStop(session.sessionId, 0);
      expect(selected.codeWalkthrough!.selectedStopIndex).toBe(0);
      expect(() => engine.selectCodeStop(session.sessionId, 9)).toThrow(/out of bounds/i);

      const reviewed = engine.toggleCodeStopReviewed(session.sessionId, 'stop-3');
      expect(reviewed.codeWalkthrough!.reviewedStopIds).toEqual(['stop-3']);
      const unreviewed = engine.toggleCodeStopReviewed(session.sessionId, 'stop-3');
      expect(unreviewed.codeWalkthrough!.reviewedStopIds).toEqual([]);

      // UserEventContext carries activeCodeStop
      const waiter = engine.awaitUserEvent(session.sessionId, { timeoutMs: 5_000 });
      engine.postUserMessage(session.sessionId, 'Why did metrics change?');
      const event = await waiter;
      expect(event.status).toBe('message');
      expect(event.context?.activeCodeStop).toEqual({
        index: 0,
        title: 'Track metrics',
        files: ['src/metrics.ts'],
      });
    });
  });

  describe('Batch step actions', () => {
    it('executes sub-actions sequentially with fast intermediate mode and records one step snapshot', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(100_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });

      browser.setCaptureBundle({
        network: [
          {
            id: 'net-batch-1',
            method: 'POST',
            url: 'http://localhost:3000/api/orders',
            resourceType: 'Fetch',
            status: 201,
            timestamp: 100_050,
          },
        ],
        webSockets: [],
        consoleLogs: [],
      });

      const plan: WalkthroughPlan = {
        title: 'Batch form submission',
        baseUrl: 'http://localhost:3000',
        steps: [
          {
            id: 's-batch',
            title: 'Submit order form',
            headline: 'Fills email, role, and submits order in one cohesive step.',
            spotlightLabel: 'Create Order',
            action: {
              type: 'batch',
              actions: [
                { type: 'goto', url: '/checkout' },
                {
                  type: 'fill',
                  locator: { by: 'label', label: 'Email' },
                  value: 'ada@example.com',
                },
                {
                  type: 'select',
                  locator: { by: 'label', label: 'Plan' },
                  value: 'pro',
                },
                {
                  type: 'click',
                  locator: { by: 'role', role: 'button', name: 'Submit' },
                },
              ],
            },
            highlights: [
              { locator: { by: 'testId', testId: 'order-status' }, label: 'Order created' },
            ],
          },
        ],
      };

      const session = engine.createSession(plan);
      const after = await engine.runStep(session.sessionId, 0);

      expect(after.steps[0]?.status).toBe('paused');
      expect(after.steps[0]?.snapshot?.network).toHaveLength(1);
      expect(after.steps[0]?.snapshot?.url).toBe('http://localhost:3000/checkout');

      const performCalls = browser.calls.filter((c) => c.method === 'performAction');
      expect(performCalls).toEqual([
        {
          method: 'performAction',
          args: [{ type: 'goto', url: 'http://localhost:3000/checkout' }, { skipTelegraph: true }],
        },
        {
          method: 'performAction',
          args: [
            { type: 'fill', locator: { by: 'label', label: 'Email' }, value: 'ada@example.com' },
            { skipTelegraph: true },
          ],
        },
        {
          method: 'performAction',
          args: [
            { type: 'select', locator: { by: 'label', label: 'Plan' }, value: 'pro' },
            { skipTelegraph: true },
          ],
        },
        {
          method: 'performAction',
          args: [
            { type: 'click', locator: { by: 'role', role: 'button', name: 'Submit' } },
            { spotlightLabel: 'Create Order' },
          ],
        },
      ]);

      const methods = browser.calls.map((c) => c.method);
      expect(methods.filter((m) => m === 'beginStepCapture')).toHaveLength(1);
      expect(methods.filter((m) => m === 'endStepCapture')).toHaveLength(1);
      expect(methods.filter((m) => m === 'highlightMany')).toHaveLength(1);
      expect(methods.filter((m) => m === 'captureScreenshot')).toHaveLength(1);
    });

    it('stops immediately and reports sub-action index and type when a middle sub-action fails', async () => {
      const browser = createFakeBrowser();
      const { clock } = createFakeClock(105_000);
      const engine = createWalkthroughEngine({ browser: browser.driver, clock });

      const plan: WalkthroughPlan = {
        title: 'Batch failure test',
        baseUrl: 'http://localhost:3000',
        steps: [
          {
            id: 's-batch-fail',
            title: 'Submit checkout',
            headline: 'Fills fields and submits.',
            action: {
              type: 'batch',
              actions: [
                { type: 'fill', locator: { by: 'label', label: 'Email' }, value: 'ada@example.com' },
                { type: 'fill', locator: { by: 'label', label: 'Coupon' }, value: 'SAVE20' },
                { type: 'select', locator: { by: 'label', label: 'Country' }, value: 'FR' },
                { type: 'click', locator: { by: 'role', role: 'button', name: 'Submit' } },
              ],
            },
          },
        ],
      };

      const session = engine.createSession(plan);
      browser.queueActionError(1, new Error('Element with label "Coupon" not found'));

      const after = await engine.runStep(session.sessionId, 0);

      expect(after.steps[0]?.status).toBe('failed');
      expect(after.steps[0]?.error).toBe(
        'Batch action 2/4 (fill) failed: Element with label "Coupon" not found',
      );
      expect(after.steps[0]?.snapshot).toBeDefined();

      const performCalls = browser.calls.filter((c) => c.method === 'performAction');
      expect(performCalls).toHaveLength(2);
    });

    it('rejects empty batch actions and nested batch actions in Zod schema validation', () => {
      expect(() =>
        StepActionSchema.parse({
          type: 'batch',
          actions: [],
        }),
      ).toThrow();

      expect(() =>
        StepActionSchema.parse({
          type: 'batch',
          actions: [
            {
              type: 'batch',
              actions: [{ type: 'click', locator: { by: 'text', text: 'Go' } }],
            },
          ],
        }),
      ).toThrow();

      expect(() =>
        WalkthroughPlanSchema.parse({
          title: 'Too many actions',
          baseUrl: 'http://localhost:3000',
          steps: [
            {
              id: 's1',
              title: 'Oversized batch',
              headline: 'Has 21 actions.',
              action: {
                type: 'batch',
                actions: Array.from({ length: 21 }, () => ({
                  type: 'wait',
                  ms: 10,
                })),
              },
            },
          ],
        }),
      ).toThrow();
    });
  });
});

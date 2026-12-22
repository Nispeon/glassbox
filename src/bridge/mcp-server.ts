import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  CodeWalkthroughEditOpSchema,
  CodeWalkthroughPlanSchema,
  DiagramSpecSchema,
  ElementLocatorSchema,
  PlanEditOpSchema,
  StepHighlightSpecSchema,
  WalkthroughPlanSchema,
} from '../core/schemas.js';
import type {
  ChatMessage,
  PlanEditOp,
  UserEventResult,
  WalkthroughSessionState,
} from '../core/types.js';

export interface BridgeConnection {
  url: string;
  token: string;
}

export interface GlassboxMcpServerDeps {
  getConnection: () => Promise<BridgeConnection | null>;
  ensureAppRunning?: () => Promise<BridgeConnection>;
  defaultAwaitTimeoutMs?: number;
  defaultHeartbeatMs?: number;
}

interface StateSummary {
  sessionId: string;
  title: string;
  baseUrl: string;
  liveUrl: string;
  agentState: WalkthroughSessionState['agentState'];
  currentStepIndex: number;
  stepCount: number;
  steps: Array<{
    id: string;
    title: string;
    status: string;
    error?: string;
    snapshotUrl?: string;
  }>;
  codeWalkthrough?: {
    title: string;
    stopCount: number;
    selectedStopIndex: number;
    coverage: { coveredFiles: number; totalFiles: number };
    uncoveredFileCount: number;
    stops: Array<{
      id: string;
      title: string;
      tag: string;
      reviewed: boolean;
    }>;
  };
}

const DEFAULT_AWAIT_TIMEOUT_MS = 45_000;
const DEFAULT_HEARTBEAT_MS = 5_000;
const HEALTH_CHECK_TIMEOUT_MS = 2_000;

function summarizeState(state: WalkthroughSessionState): StateSummary {
  const cw = state.codeWalkthrough;
  const reviewedSet = new Set(cw?.reviewedStopIds ?? []);

  return {
    sessionId: state.sessionId,
    title: state.plan.title,
    baseUrl: state.plan.baseUrl,
    liveUrl: state.liveUrl,
    agentState: state.agentState,
    currentStepIndex: state.currentStepIndex,
    stepCount: state.steps.length,
    steps: state.steps.map((step) => ({
      id: step.spec.id,
      title: step.spec.title,
      status: step.status,
      ...(step.error !== undefined ? { error: step.error } : {}),
      ...(step.snapshot?.url !== undefined ? { snapshotUrl: step.snapshot.url } : {}),
    })),
    ...(cw
      ? {
          codeWalkthrough: {
            title: cw.plan.title,
            stopCount: cw.stops.length,
            selectedStopIndex: cw.selectedStopIndex,
            coverage: cw.coverage,
            uncoveredFileCount: cw.uncoveredFiles.length,
            stops: cw.stops.map((stop) => ({
              id: stop.id,
              title: stop.title,
              tag: stop.tag,
              reviewed: reviewedSet.has(stop.id),
            })),
          },
        }
      : {}),
  };
}

function jsonToolResult(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

async function isBridgeHealthy(conn: BridgeConnection): Promise<boolean> {
  try {
    const res = await fetch(`${conn.url}/health`, {
      headers: { Authorization: `Bearer ${conn.token}` },
      signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  }
}

const GLASSBOX_MCP_INSTRUCTIONS = [
  'Glassbox is an interactive visual PR walkthrough player with an embedded Chromium browser, step-synced animated flow diagrams, CDP backend network capture, full-window side-by-side Code Walkthroughs, and live chat.',
  '',
  'Standard live walkthrough workflow:',
  '1. Inspect the branch diff and identify the local app URL (baseUrl) plus 3-8 meaningful user-facing steps.',
  '   - Skip unrelated login/setup: if auth or onboarding is NOT part of the PR diff, pre-authenticate beforehand with `browser_navigate` / `browser_fill` / `browser_click` (Glassbox keeps session cookies in its persistent Chromium profile) and start Step 1 directly on the feature under review.',
  '   - Batch multi-field forms: when form entry IS part of the flow, use `action: { type: "batch", actions: [...] }` to fill all inputs and submit in 1 single step instead of spending one step per field.',
  '2. Call `walkthrough_create` with concise steps (1-2 sentence `headline` shown by default; deeper `explanation` collapsed until unfurled), resilient semantic locators (`role`, `label`, `placeholder`, `testId`, `text`), real `codePointers`, and an animated flow `diagram` across `browser|api|service|db|external` layers with per-step `activePath`.',
  '3. Optionally call `code_walkthrough_create` (with `sessionId` or standalone when no live app is running) to present a narrative side-by-side code diff tour:',
  '   - Order stops in logical narrative order (not alphabetical file dumps).',
  '   - Tag important stops with `key-change` or `context` (default `normal`) and put subtle invariants or edge-case notes in `observations`.',
  '   - Pass `repoPath` plus `baseRef`/`headRef` so Glassbox reads the truthful local `git diff` automatically (and computes diff coverage / uncovered files).',
  '4. Immediately enter the interactive chat loop: call `walkthrough_await_user` to listen for user questions, off-script tests, or step-failure reports.',
  '5. When `status` is `"message"`: answer concisely via `walkthrough_reply` (Agent Chat renders Markdown—fenced code blocks, inline code, bullet/ordered lists, headings, blockquotes, bold/italic, and links—so format technical answers cleanly; use `browser_*` tools for off-script checks, `walkthrough_edit_plan` / `walkthrough_clear_error` / `code_walkthrough_edit` to revise stops or clear resolved step errors, or `diagram_update` to revise diagrams), then call `walkthrough_await_user` again.',
  '6. When `status` is `"still_waiting"`, call `walkthrough_await_user` again quietly. Exit the loop when `status` is `"idle_paused"` or `"ended"`.',
].join('\n');

/**
 * Creates the Glassbox MCP server exposing walkthrough orchestration,
 * diagram editing, browser automation, and user-event long-polling tools.
 */
export function createGlassboxMcpServer(deps: GlassboxMcpServerDeps): McpServer {
  const defaultAwaitTimeoutMs = deps.defaultAwaitTimeoutMs ?? DEFAULT_AWAIT_TIMEOUT_MS;
  const defaultHeartbeatMs = deps.defaultHeartbeatMs ?? DEFAULT_HEARTBEAT_MS;

  const server = new McpServer(
    {
      name: 'glassbox',
      version: '0.1.0',
    },
    {
      instructions: GLASSBOX_MCP_INSTRUCTIONS,
    },
  );

  server.registerPrompt(
    'pr-walkthrough',
    {
      title: 'Interactive PR Walkthrough',
      description:
        'Analyze the current branch diff and launch an interactive visual walkthrough in Glassbox.',
      argsSchema: {
        baseUrl: z.string().optional().describe('Local URL where the web app is running (e.g. http://localhost:3000)'),
        focus: z.string().optional().describe('Optional feature, ticket, or edge case to emphasize'),
      },
    },
    async ({ baseUrl, focus }) => {
      const targetUrlLine = baseUrl
        ? `Target app URL: ${baseUrl}`
        : 'Discover the local dev server URL (ask the user if it is not running).';
      const focusLine = focus ? `Focus area: ${focus}` : '';

      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                'Create an interactive Glassbox walkthrough for the current branch changes.',
                targetUrlLine,
                focusLine,
                '',
                '1. Inspect the git diff to map out the user-facing UI flow and backend endpoints/services/DB changes.',
                '2. If auth/login or onboarding is NOT part of the PR diff, pre-authenticate beforehand using `browser_navigate` + `browser_fill` + `browser_click` (persistent Chromium cookies carry over) and start Step 1 directly on the feature under review.',
                '3. If a local app is running, build 3-8 crisp steps with 1-2 sentence headlines, collapsed deeper explanations, semantic locators, `action: { type: "batch", actions: [...] }` for multi-field form entry + submit in 1 step, step `highlights` (or `action: { type: "highlight" }`) pointing directly at the UI elements the user should inspect, real codePointers, and a step-synced animated flow diagram, then call `walkthrough_create`.',
                '4. Call `code_walkthrough_create` (paired with the live session or standalone for backend/library PRs) with logical narrative stops, `key-change`/`context` tags, `observations`, and `repoPath` + `baseRef`/`headRef` so Glassbox renders the truthful local side-by-side git diff.',
                '5. Stay connected via `walkthrough_await_user` and `walkthrough_reply` (using `walkthrough_edit_plan`, `walkthrough_clear_error`, `code_walkthrough_edit`, `diagram_update`, and `browser_*` tools including `browser_highlight` / `browser_clear_highlight` when asked) until the walkthrough ends or pauses.',
              ]
                .filter((line) => line !== undefined)
                .join('\n'),
            },
          },
        ],
      };
    },
  );

  async function resolveReachableConnection(): Promise<BridgeConnection> {
    const existing = await deps.getConnection();
    if (existing && (await isBridgeHealthy(existing))) {
      return existing;
    }
    if (!deps.ensureAppRunning) {
      throw new Error('Glassbox bridge is not reachable and no launcher is configured.');
    }
    const launched = await deps.ensureAppRunning();
    if (!(await isBridgeHealthy(launched))) {
      throw new Error(`Glassbox bridge failed health check at ${launched.url}`);
    }
    return launched;
  }

  async function bridgeFetch(
    path: string,
    init?: { method?: string; body?: unknown },
  ): Promise<Response> {
    const conn = await resolveReachableConnection();
    const res = await fetch(`${conn.url}${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${conn.token}`,
        ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errBody = (await res.json()) as { error?: string };
        if (errBody.error) detail = errBody.error;
      } catch {
        // Ignore non-JSON error bodies.
      }
      throw new Error(`Glassbox bridge request ${path} failed: ${detail}`);
    }

    return res;
  }

  async function bridgeJson<T>(
    path: string,
    init?: { method?: string; body?: unknown },
  ): Promise<T> {
    const res = await bridgeFetch(path, init);
    return (await res.json()) as T;
  }

  async function resolveSessionId(explicitSessionId?: string): Promise<string> {
    if (explicitSessionId) return explicitSessionId;
    const active = await bridgeJson<WalkthroughSessionState | null>('/sessions/active');
    if (!active) {
      throw new Error('No active walkthrough session. Call walkthrough_create first.');
    }
    return active.sessionId;
  }

  server.registerTool(
    'walkthrough_create',
    {
      description:
        'Create and open a new interactive Glassbox walkthrough session for a PR plan. Skip unrelated login/setup steps: if auth or onboarding is NOT part of the PR diff, pre-authenticate beforehand with `browser_navigate` / `browser_fill` / `browser_click` (Glassbox keeps session cookies in its persistent Chromium profile) and start Step 1 directly on the feature under review. For multi-field forms that ARE part of the flow, use `action: { type: "batch", actions: [...] }` to fill all inputs and submit in 1 single step (fast intermediate sub-actions, spotlight/telegraph on the final action, single network capture & snapshot) instead of wasting one step per field.',
      inputSchema: WalkthroughPlanSchema.shape,
    },
    async (plan) => {
      const session = await bridgeJson<WalkthroughSessionState>('/sessions', {
        method: 'POST',
        body: plan,
      });
      return jsonToolResult({
        sessionId: session.sessionId,
        stateSummary: summarizeState(session),
      });
    },
  );

  server.registerTool(
    'walkthrough_edit_plan',
    {
      description:
        'Add, update, remove, or reorder steps, or update plan metadata/diagram. Use `action: { type: "batch", actions: [...] }` when adding or updating multi-field form steps so inputs + submit execute in 1 cohesive step, and omit unrelated login/setup steps when already pre-authenticated via `browser_*`.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
        ops: z.array(PlanEditOpSchema).min(1),
      },
    },
    async ({ sessionId, ops }) => {
      const targetId = await resolveSessionId(sessionId);
      const session = await bridgeJson<WalkthroughSessionState>(
        `/sessions/${encodeURIComponent(targetId)}/edit`,
        { method: 'POST', body: { ops } },
      );
      return jsonToolResult({ stateSummary: summarizeState(session) });
    },
  );

  server.registerTool(
    'walkthrough_clear_error',
    {
      description:
        'Clear a step error and reset a failed step status back to paused/pending (for the current step or a specified stepIndex) once resolved.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
        stepIndex: z.number().int().min(0).optional(),
      },
    },
    async ({ sessionId, stepIndex }) => {
      const targetId = await resolveSessionId(sessionId);
      const session = await bridgeJson<WalkthroughSessionState>(
        `/sessions/${encodeURIComponent(targetId)}/clear-error`,
        {
          method: 'POST',
          body: stepIndex !== undefined ? { stepIndex } : {},
        },
      );
      return jsonToolResult({ stateSummary: summarizeState(session) });
    },
  );

  server.registerTool(
    'code_walkthrough_create',
    {
      description:
        'Create a full-window side-by-side Code Walkthrough (attached to an existing walkthrough session or standalone) resolved from local git diff or inlineDiff fallbacks.',
      inputSchema: {
        ...CodeWalkthroughPlanSchema.shape,
        sessionId: z.string().min(1).optional(),
      },
    },
    async (args) => {
      const { sessionId, ...plan } = args;
      const session = await bridgeJson<WalkthroughSessionState>('/code-walkthrough', {
        method: 'POST',
        body: {
          ...plan,
          ...(sessionId !== undefined ? { sessionId } : {}),
        },
      });
      return jsonToolResult({
        sessionId: session.sessionId,
        stateSummary: summarizeState(session),
      });
    },
  );

  server.registerTool(
    'code_walkthrough_edit',
    {
      description:
        'Add, update, remove, or reorder Code Walkthrough stops, or update metadata/refs/diagram.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
        ops: z.array(CodeWalkthroughEditOpSchema).min(1),
      },
    },
    async ({ sessionId, ops }) => {
      const targetId = await resolveSessionId(sessionId);
      const session = await bridgeJson<WalkthroughSessionState>(
        `/sessions/${encodeURIComponent(targetId)}/code-walkthrough/edit`,
        { method: 'POST', body: { ops } },
      );
      return jsonToolResult({ stateSummary: summarizeState(session) });
    },
  );

  server.registerTool(
    'walkthrough_run_next_step',
    {
      description: 'Execute the next pending walkthrough step in the embedded browser.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
      },
    },
    async ({ sessionId }) => {
      const targetId = await resolveSessionId(sessionId);
      const session = await bridgeJson<WalkthroughSessionState>(
        `/sessions/${encodeURIComponent(targetId)}/run-next`,
        { method: 'POST' },
      );
      return jsonToolResult({ stateSummary: summarizeState(session) });
    },
  );

  server.registerTool(
    'walkthrough_reply',
    {
      description:
        'Post an agent reply message into the walkthrough chat panel. Agent Chat renders Markdown (fenced code blocks, inline code, bullet/ordered lists, headings, blockquotes, bold/italic, and links), so format technical answers cleanly.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
        message: z.string().min(1),
      },
    },
    async ({ sessionId, message }) => {
      const targetId = await resolveSessionId(sessionId);
      const chatMessage = await bridgeJson<ChatMessage>(
        `/sessions/${encodeURIComponent(targetId)}/reply`,
        { method: 'POST', body: { text: message } },
      );
      return jsonToolResult({ ok: true, message: chatMessage });
    },
  );

  server.registerTool(
    'walkthrough_await_user',
    {
      description:
        'Wait for the user to post a chat message or step error in the Glassbox UI, streaming progress heartbeats.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
        timeoutSeconds: z.number().positive().max(300).optional(),
        heartbeatSeconds: z.number().positive().max(60).optional(),
      },
    },
    async ({ sessionId, timeoutSeconds, heartbeatSeconds }, extra) => {
      const targetId = await resolveSessionId(sessionId);
      const timeoutMs =
        timeoutSeconds !== undefined ? Math.round(timeoutSeconds * 1000) : defaultAwaitTimeoutMs;
      const heartbeatMs =
        heartbeatSeconds !== undefined ? Math.round(heartbeatSeconds * 1000) : defaultHeartbeatMs;

      const res = await bridgeFetch(`/sessions/${encodeURIComponent(targetId)}/await`, {
        method: 'POST',
        body: { timeoutMs, heartbeatMs },
      });

      if (!res.body) {
        throw new Error('Bridge /await response returned no body stream.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const progressToken = extra._meta?.progressToken;
      let buffer = '';
      let finalResult: UserEventResult | null = null;

      const processLine = async (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) return;
        const parsed = JSON.parse(line) as
          | { type: 'progress'; elapsedMs: number; message: string }
          | { type: 'result'; data: UserEventResult }
          | { type: 'error'; error: string };

        if (parsed.type === 'progress') {
          if (progressToken !== undefined) {
            await extra.sendNotification({
              method: 'notifications/progress',
              params: {
                progressToken,
                progress: parsed.elapsedMs,
                message: parsed.message,
              },
            });
          }
          return;
        }
        if (parsed.type === 'result') {
          finalResult = parsed.data;
          return;
        }
        if (parsed.type === 'error') {
          throw new Error(parsed.error);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx);
          buffer = buffer.slice(newlineIdx + 1);
          await processLine(line);
          newlineIdx = buffer.indexOf('\n');
        }
      }

      buffer += decoder.decode();
      if (buffer.trim().length > 0) {
        await processLine(buffer);
      }

      if (!finalResult) {
        throw new Error('Bridge /await stream closed without a result.');
      }

      return jsonToolResult(finalResult);
    },
  );

  server.registerTool(
    'walkthrough_end',
    {
      description: 'End the active or specified walkthrough session.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
      },
    },
    async ({ sessionId }) => {
      const targetId = await resolveSessionId(sessionId);
      const session = await bridgeJson<WalkthroughSessionState>(
        `/sessions/${encodeURIComponent(targetId)}/end`,
        { method: 'POST' },
      );
      return jsonToolResult({ stateSummary: summarizeState(session) });
    },
  );

  server.registerTool(
    'browser_navigate',
    {
      description: 'Navigate the embedded browser directly to a URL.',
      inputSchema: {
        url: z.string().min(1),
      },
    },
    async ({ url }) => {
      const result = await bridgeJson<{ ok: boolean; url: string }>('/browser/navigate', {
        method: 'POST',
        body: { url },
      });
      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'browser_click',
    {
      description: 'Click an element in the embedded browser.',
      inputSchema: {
        locator: ElementLocatorSchema,
        spotlightLabel: z.string().optional(),
      },
    },
    async ({ locator, spotlightLabel }) => {
      const result = await bridgeJson<{ ok: boolean }>('/browser/action', {
        method: 'POST',
        body: {
          action: { type: 'click', locator },
          ...(spotlightLabel !== undefined ? { opts: { spotlightLabel } } : {}),
        },
      });
      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'browser_fill',
    {
      description: 'Fill a text input in the embedded browser.',
      inputSchema: {
        locator: ElementLocatorSchema,
        value: z.string(),
        spotlightLabel: z.string().optional(),
      },
    },
    async ({ locator, value, spotlightLabel }) => {
      const result = await bridgeJson<{ ok: boolean }>('/browser/action', {
        method: 'POST',
        body: {
          action: { type: 'fill', locator, value },
          ...(spotlightLabel !== undefined ? { opts: { spotlightLabel } } : {}),
        },
      });
      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'browser_select',
    {
      description: 'Select an option on a <select> element in the embedded browser.',
      inputSchema: {
        locator: ElementLocatorSchema,
        value: z.string(),
        spotlightLabel: z.string().optional(),
      },
    },
    async ({ locator, value, spotlightLabel }) => {
      const result = await bridgeJson<{ ok: boolean }>('/browser/action', {
        method: 'POST',
        body: {
          action: { type: 'select', locator, value },
          ...(spotlightLabel !== undefined ? { opts: { spotlightLabel } } : {}),
        },
      });
      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'browser_press',
    {
      description: 'Press a keyboard key (optionally on a located element) in the embedded browser.',
      inputSchema: {
        key: z.string().min(1),
        locator: ElementLocatorSchema.optional(),
      },
    },
    async ({ key, locator }) => {
      const result = await bridgeJson<{ ok: boolean }>('/browser/action', {
        method: 'POST',
        body: {
          action: {
            type: 'press',
            key,
            ...(locator !== undefined ? { locator } : {}),
          },
        },
      });
      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'browser_highlight',
    {
      description:
        'Spotlight/highlight one or multiple elements in the embedded browser with optional labels so the user immediately sees where to look. Pass either `locator` (+ optional `label`, `append`) for a single element, or `targets` for multiple numbered spotlights at once.',
      inputSchema: {
        locator: ElementLocatorSchema.optional(),
        label: z.string().optional(),
        append: z.boolean().optional(),
        targets: z.array(StepHighlightSpecSchema).min(1).optional(),
      },
    },
    async ({ locator, label, append, targets }) => {
      if (targets && targets.length > 0) {
        const result = await bridgeJson<{ ok: boolean }>('/browser/highlight', {
          method: 'POST',
          body: { targets },
        });
        return jsonToolResult(result);
      }
      if (!locator) {
        throw new Error(
          'browser_highlight requires either `locator` or a non-empty `targets` array.',
        );
      }
      const result = await bridgeJson<{ ok: boolean }>('/browser/highlight', {
        method: 'POST',
        body: {
          locator,
          ...(label !== undefined ? { label } : {}),
          ...(append !== undefined ? { append } : {}),
        },
      });
      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'browser_clear_highlight',
    {
      description: 'Clear all active spotlight highlights in the embedded browser.',
      inputSchema: {},
    },
    async () => {
      const result = await bridgeJson<{ ok: boolean }>('/browser/clear-highlight', {
        method: 'POST',
      });
      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'browser_snapshot',
    {
      description: 'Capture the current URL and DOM summary from the embedded browser.',
      inputSchema: {},
    },
    async () => {
      const snapshot = await bridgeJson<{ url: string; domSummary: string }>('/browser/snapshot');
      return jsonToolResult(snapshot);
    },
  );

  server.registerTool(
    'diagram_update',
    {
      description: 'Update the PR-wide architecture diagram or a specific step diagram.',
      inputSchema: {
        sessionId: z.string().min(1).optional(),
        diagram: DiagramSpecSchema,
        stepId: z.string().min(1).optional(),
      },
    },
    async ({ sessionId, diagram, stepId }) => {
      const targetId = await resolveSessionId(sessionId);
      const ops: PlanEditOp[] = stepId
        ? [{ op: 'update_step', stepId, patch: { diagram } }]
        : [{ op: 'set_diagram', diagram }];
      const session = await bridgeJson<WalkthroughSessionState>(
        `/sessions/${encodeURIComponent(targetId)}/edit`,
        { method: 'POST', body: { ops } },
      );
      return jsonToolResult({ stateSummary: summarizeState(session) });
    },
  );

  return server;
}

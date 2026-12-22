import { buildDiagramLayout } from './diagram.js';

const randomUUID = (): string => globalThis.crypto.randomUUID();
import { resolveCodeWalkthroughDiff } from './git-diff.js';
import {
  CodeWalkthroughEditOpSchema,
  CodeWalkthroughPlanSchema,
  PlanEditOpSchema,
  WalkthroughPlanSchema,
} from './schemas.js';
import type {
  AtomicStepAction,
  BrowserCaptureBundle,
  BrowserDriver,
  ChatMessage,
  Clock,
  CodeWalkthroughEditOp,
  CodeWalkthroughPlan,
  CodeWalkthroughState,
  CodeWalkthroughStopSpec,
  PlanEditOp,
  StepAction,
  StepRuntimeState,
  StepSnapshot,
  UserEventContext,
  UserEventResult,
  WalkthroughPlan,
  WalkthroughSessionState,
} from './types.js';

export type GitDiffProvider = (opts: {
  repoPath: string;
  baseRef?: string;
  headRef?: string;
}) => Promise<string>;

export interface WalkthroughEngineDeps {
  browser: BrowserDriver;
  clock?: Clock;
  gitDiffProvider?: GitDiffProvider;
  idlePauseMs?: number;
  defaultAwaitTimeoutMs?: number;
  defaultHeartbeatMs?: number;
}

export interface AwaitUserEventOptions {
  timeoutMs?: number;
  heartbeatMs?: number;
  onProgress?: (info: { elapsedMs: number; message: string }) => void;
}

export interface ReplayOptions {
  resetBrowserSession?: boolean;
}

export interface WalkthroughEngine {
  createSession(plan: WalkthroughPlan): WalkthroughSessionState;
  editPlan(sessionId: string, ops: PlanEditOp[]): WalkthroughSessionState;
  createCodeWalkthrough(
    plan: CodeWalkthroughPlan,
    opts?: { sessionId?: string },
  ): Promise<WalkthroughSessionState>;
  editCodeWalkthrough(
    sessionId: string,
    ops: CodeWalkthroughEditOp[],
  ): Promise<WalkthroughSessionState>;
  selectCodeStop(sessionId: string, index: number): WalkthroughSessionState;
  toggleCodeStopReviewed(sessionId: string, stopId: string): WalkthroughSessionState;
  runNextStep(sessionId: string): Promise<WalkthroughSessionState>;
  runStep(sessionId: string, index: number): Promise<WalkthroughSessionState>;
  replayFromStart(sessionId: string, opts?: ReplayOptions): Promise<WalkthroughSessionState>;
  selectSnapshot(sessionId: string, stepIndex: number): WalkthroughSessionState;
  returnToLive(sessionId: string): WalkthroughSessionState;
  postUserMessage(sessionId: string, text: string): ChatMessage;
  sendStepErrorToAgent(sessionId: string, stepIndex: number): Promise<ChatMessage>;
  clearStepError(sessionId: string, stepIndex?: number): WalkthroughSessionState;
  postAgentReply(sessionId: string, text: string): ChatMessage;
  awaitUserEvent(sessionId: string, opts?: AwaitUserEventOptions): Promise<UserEventResult>;
  endSession(sessionId: string): WalkthroughSessionState;
  getState(sessionId: string): WalkthroughSessionState;
  getActiveSession(): WalkthroughSessionState | null;
  listSessions(): WalkthroughSessionState[];
  subscribe(listener: (state: WalkthroughSessionState) => void): () => void;
}

interface ActiveWaiter {
  resolve: (result: UserEventResult) => void;
  rescheduleIdle: () => void;
}

interface SessionRecord {
  state: WalkthroughSessionState;
  lastActivityAt: number;
  unreadQueue: ChatMessage[];
  waiter: ActiveWaiter | null;
  lastCodeDiff?: string;
}

const DEFAULT_IDLE_PAUSE_MS = 15 * 60 * 1000;
const DEFAULT_AWAIT_TIMEOUT_MS = 25_000;
const DEFAULT_HEARTBEAT_MS = 5_000;
const MAX_CONTEXT_EVENTS = 20;
const MAX_DOM_ERROR_CHARS = 1500;

const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id),
};

function validatePlan(plan: WalkthroughPlan): WalkthroughPlan {
  const parsed = WalkthroughPlanSchema.parse(plan);

  const stepIds = new Set<string>();
  for (const step of parsed.steps) {
    if (stepIds.has(step.id)) {
      throw new Error(`Duplicate walkthrough step ID: "${step.id}"`);
    }
    stepIds.add(step.id);
    if (step.diagram) {
      buildDiagramLayout(step.diagram);
    }
  }

  if (parsed.diagram) {
    buildDiagramLayout(parsed.diagram);
  }

  return parsed;
}

function validateCodePlan(plan: CodeWalkthroughPlan): CodeWalkthroughPlan {
  const parsed = CodeWalkthroughPlanSchema.parse(plan);

  const stopIds = new Set<string>();
  for (const stop of parsed.stops) {
    if (stopIds.has(stop.id)) {
      throw new Error(`Duplicate code walkthrough stop ID: "${stop.id}"`);
    }
    stopIds.add(stop.id);
  }

  if (parsed.diagram) {
    buildDiagramLayout(parsed.diagram);
  }

  return parsed;
}

function resolveAtomicStepAction(action: AtomicStepAction, baseUrl: string): AtomicStepAction {
  if (action.type === 'goto') {
    return {
      ...action,
      url: new URL(action.url, baseUrl).toString(),
    };
  }
  return action;
}

function resolveStepAction(action: StepAction, baseUrl: string): StepAction {
  if (action.type === 'batch') {
    return {
      type: 'batch',
      actions: action.actions.map((subAction) => resolveAtomicStepAction(subAction, baseUrl)),
    };
  }
  return resolveAtomicStepAction(action, baseUrl);
}

function buildUserEventContext(state: WalkthroughSessionState): UserEventContext {
  const currentStep =
    state.currentStepIndex >= 0 ? state.steps[state.currentStepIndex] : undefined;

  let snapshot = currentStep?.snapshot;
  if (!snapshot) {
    for (let i = state.steps.length - 1; i >= 0; i--) {
      const candidate = state.steps[i]?.snapshot;
      if (candidate) {
        snapshot = candidate;
        break;
      }
    }
  }

  const cw = state.codeWalkthrough;
  const activeStop = cw ? cw.stops[cw.selectedStopIndex] : undefined;

  return {
    currentStepIndex: state.currentStepIndex,
    ...(currentStep ? { currentStepTitle: currentStep.spec.title } : {}),
    liveUrl: state.liveUrl,
    recentNetwork: snapshot ? snapshot.network.slice(-MAX_CONTEXT_EVENTS) : [],
    recentWebSockets: snapshot ? snapshot.webSockets.slice(-MAX_CONTEXT_EVENTS) : [],
    recentConsole: snapshot ? snapshot.consoleLogs.slice(-MAX_CONTEXT_EVENTS) : [],
    ...(currentStep?.error !== undefined ? { lastError: currentStep.error } : {}),
    ...(cw && activeStop
      ? {
          activeCodeStop: {
            index: cw.selectedStopIndex,
            title: activeStop.title,
            files: Array.from(new Set(activeStop.hunks.map((h) => h.file))),
          },
        }
      : {}),
  };
}

function formatStepErrorReport(
  stepIndex: number,
  step: StepRuntimeState,
  fallbackUrl: string,
): string {
  const snapshot = step.snapshot;
  const lines: string[] = [
    `Step ${stepIndex + 1} ("${step.spec.title}") failed.`,
    `Error: ${step.error ?? 'Unknown error'}`,
    `URL: ${snapshot?.url ?? fallbackUrl}`,
  ];

  if (snapshot) {
    const failedRequests = snapshot.network.filter(
      (req) => req.errorText !== undefined || (req.status !== undefined && req.status >= 400),
    );
    if (failedRequests.length > 0) {
      lines.push('Failed network requests:');
      for (const req of failedRequests.slice(0, 10)) {
        const statusPart = req.status !== undefined ? String(req.status) : 'ERR';
        const errPart = req.errorText ? ` - ${req.errorText}` : '';
        lines.push(`- ${req.method} ${req.url} (${statusPart}${errPart})`);
      }
    }

    const consoleErrors = snapshot.consoleLogs.filter((log) => log.level === 'error');
    if (consoleErrors.length > 0) {
      lines.push('Console errors:');
      for (const entry of consoleErrors.slice(0, 10)) {
        lines.push(`- ${entry.text}`);
      }
    }

    if (snapshot.domSummary) {
      const summary =
        snapshot.domSummary.length > MAX_DOM_ERROR_CHARS
          ? `${snapshot.domSummary.slice(0, MAX_DOM_ERROR_CHARS)}...`
          : snapshot.domSummary;
      lines.push(`DOM summary:\n${summary}`);
    }
  }

  return lines.join('\n');
}

/**
 * Creates a stateful walkthrough engine that orchestrates browser step execution,
 * snapshot inspection, live plan edits, and long-polling user/agent chat.
 */
export function createWalkthroughEngine(deps: WalkthroughEngineDeps): WalkthroughEngine {
  const browser = deps.browser;
  const clock = deps.clock ?? systemClock;
  const idlePauseMs = deps.idlePauseMs ?? DEFAULT_IDLE_PAUSE_MS;
  const defaultAwaitTimeoutMs = deps.defaultAwaitTimeoutMs ?? DEFAULT_AWAIT_TIMEOUT_MS;
  const defaultHeartbeatMs = deps.defaultHeartbeatMs ?? DEFAULT_HEARTBEAT_MS;

  const sessions = new Map<string, SessionRecord>();
  const listeners = new Set<(state: WalkthroughSessionState) => void>();
  let activeSessionId: string | null = null;

  function requireRecord(sessionId: string): SessionRecord {
    const record = sessions.get(sessionId);
    if (!record) {
      throw new Error(`Walkthrough session "${sessionId}" not found`);
    }
    return record;
  }

  function emit(state: WalkthroughSessionState): void {
    const snapshot = structuredClone(state);
    for (const listener of listeners) {
      listener(snapshot);
    }
  }

  function touchActivity(record: SessionRecord, now: number): void {
    record.lastActivityAt = now;
    record.state.updatedAt = now;
    record.waiter?.rescheduleIdle();
  }

  async function bestEffortCaptureOnFailure(fallbackUrl: string): Promise<{
    bundle: BrowserCaptureBundle;
    url: string;
    screenshotDataUrl: string | undefined;
    domSummary: string | undefined;
  }> {
    let bundle: BrowserCaptureBundle = { network: [], webSockets: [], consoleLogs: [] };
    try {
      bundle = await browser.endStepCapture();
    } catch {
      // Browser may have navigated away or closed; continue best-effort collection.
    }

    let url = fallbackUrl;
    try {
      url = await browser.getCurrentUrl();
    } catch {
      // Fallback to last known liveUrl.
    }

    let screenshotDataUrl: string | undefined;
    try {
      screenshotDataUrl = await browser.captureScreenshot();
    } catch {
      // Screenshot capture is optional on failure.
    }

    let domSummary: string | undefined;
    try {
      domSummary = await browser.captureDomSnapshot();
    } catch {
      // DOM summary is optional on failure.
    }

    return { bundle, url, screenshotDataUrl, domSummary };
  }

  const engine: WalkthroughEngine = {
    createSession(plan: WalkthroughPlan): WalkthroughSessionState {
      const validated = validatePlan(plan);
      const now = clock.now();
      const sessionId = randomUUID();

      const state: WalkthroughSessionState = {
        sessionId,
        plan: structuredClone(validated),
        steps: validated.steps.map((spec) => ({
          spec: structuredClone(spec),
          status: 'pending',
        })),
        currentStepIndex: -1,
        viewingSnapshotIndex: null,
        agentState: 'connected',
        chat: [],
        liveUrl: validated.baseUrl,
        createdAt: now,
        updatedAt: now,
      };

      sessions.set(sessionId, {
        state,
        lastActivityAt: now,
        unreadQueue: [],
        waiter: null,
      });
      activeSessionId = sessionId;

      emit(state);
      return structuredClone(state);
    },

    editPlan(sessionId: string, ops: PlanEditOp[]): WalkthroughSessionState {
      const record = requireRecord(sessionId);
      const parsedOps = PlanEditOpSchema.array().parse(ops);

      const workingPlan = structuredClone(record.state.plan);
      let workingSteps = structuredClone(record.state.steps);
      const oldCurrentIndex = record.state.currentStepIndex;
      const prevCurrentStepId =
        oldCurrentIndex >= 0 ? workingSteps[oldCurrentIndex]?.spec.id : undefined;
      const prevViewingStepId =
        record.state.viewingSnapshotIndex !== null
          ? workingSteps[record.state.viewingSnapshotIndex]?.spec.id
          : undefined;

      for (const op of parsedOps) {
        switch (op.op) {
          case 'add_step': {
            if (workingSteps.some((s) => s.spec.id === op.step.id)) {
              throw new Error(`Duplicate walkthrough step ID: "${op.step.id}"`);
            }
            if (op.step.diagram) {
              buildDiagramLayout(op.step.diagram);
            }
            const insertAt =
              op.atIndex !== undefined
                ? Math.min(op.atIndex, workingSteps.length)
                : workingSteps.length;
            workingSteps.splice(insertAt, 0, {
              spec: structuredClone(op.step),
              status: 'pending',
            });
            break;
          }

          case 'update_step': {
            const targetIndex = workingSteps.findIndex((s) => s.spec.id === op.stepId);
            if (targetIndex === -1) {
              throw new Error(`Cannot update unknown step "${op.stepId}"`);
            }
            const existing = workingSteps[targetIndex]!;
            const nextSpec = {
              ...existing.spec,
              ...structuredClone(op.patch),
              id: existing.spec.id,
            };
            if (nextSpec.diagram) {
              buildDiagramLayout(nextSpec.diagram);
            }
            workingSteps[targetIndex] = {
              ...existing,
              spec: nextSpec,
            };
            break;
          }

          case 'remove_step': {
            const targetIndex = workingSteps.findIndex((s) => s.spec.id === op.stepId);
            if (targetIndex === -1) {
              throw new Error(`Cannot remove unknown step "${op.stepId}"`);
            }
            workingSteps.splice(targetIndex, 1);
            break;
          }

          case 'reorder_steps': {
            if (op.stepIds.length !== workingSteps.length) {
              throw new Error(
                `reorder_steps requires all ${workingSteps.length} step IDs, received ${op.stepIds.length}`,
              );
            }
            const byId = new Map(workingSteps.map((s) => [s.spec.id, s]));
            const seen = new Set<string>();
            const reordered: StepRuntimeState[] = [];
            for (const stepId of op.stepIds) {
              if (seen.has(stepId)) {
                throw new Error(`Duplicate step ID "${stepId}" in reorder_steps`);
              }
              const step = byId.get(stepId);
              if (!step) {
                throw new Error(`Unknown step ID "${stepId}" in reorder_steps`);
              }
              seen.add(stepId);
              reordered.push(step);
            }
            workingSteps = reordered;
            break;
          }

          case 'set_diagram': {
            buildDiagramLayout(op.diagram);
            workingPlan.diagram = structuredClone(op.diagram);
            break;
          }

          case 'update_meta': {
            if (op.title !== undefined) workingPlan.title = op.title;
            if (op.summary !== undefined) workingPlan.summary = op.summary;
            if (op.baseUrl !== undefined) {
              workingPlan.baseUrl = op.baseUrl;
            }
            break;
          }
        }
      }

      workingPlan.steps = workingSteps.map((s) => s.spec);
      const validatedPlan = validatePlan(workingPlan);

      let nextCurrentStepIndex = -1;
      if (prevCurrentStepId !== undefined) {
        const mappedIndex = workingSteps.findIndex((s) => s.spec.id === prevCurrentStepId);
        nextCurrentStepIndex =
          mappedIndex !== -1 ? mappedIndex : Math.min(oldCurrentIndex, workingSteps.length - 1);
      }

      let nextViewingSnapshotIndex: number | null = null;
      if (prevViewingStepId !== undefined) {
        const mappedViewingIndex = workingSteps.findIndex((s) => s.spec.id === prevViewingStepId);
        if (
          mappedViewingIndex !== -1 &&
          workingSteps[mappedViewingIndex]?.snapshot !== undefined
        ) {
          nextViewingSnapshotIndex = mappedViewingIndex;
        }
      }

      const now = clock.now();
      record.state.plan = validatedPlan;
      record.state.steps = workingSteps;
      record.state.currentStepIndex = nextCurrentStepIndex;
      record.state.viewingSnapshotIndex = nextViewingSnapshotIndex;
      if (nextCurrentStepIndex === -1) {
        record.state.liveUrl = validatedPlan.baseUrl;
      }
      touchActivity(record, now);

      emit(record.state);
      return structuredClone(record.state);
    },

    async createCodeWalkthrough(
      plan: CodeWalkthroughPlan,
      opts?: { sessionId?: string },
    ): Promise<WalkthroughSessionState> {
      const validated = validateCodePlan(plan);
      const rawDiff =
        validated.repoPath && deps.gitDiffProvider
          ? await deps.gitDiffProvider({
              repoPath: validated.repoPath,
              ...(validated.baseRef !== undefined ? { baseRef: validated.baseRef } : {}),
              ...(validated.headRef !== undefined ? { headRef: validated.headRef } : {}),
            })
          : undefined;

      const resolved = resolveCodeWalkthroughDiff(validated, rawDiff);
      const codeWalkthrough: CodeWalkthroughState = {
        plan: structuredClone(validated),
        stops: resolved.stops,
        selectedStopIndex: 0,
        reviewedStopIds: [],
        uncoveredFiles: resolved.uncoveredFiles,
        coverage: resolved.coverage,
      };

      const now = clock.now();

      if (opts?.sessionId !== undefined) {
        const record = requireRecord(opts.sessionId);
        record.state.codeWalkthrough = codeWalkthrough;
        if (rawDiff !== undefined) {
          record.lastCodeDiff = rawDiff;
        } else {
          delete record.lastCodeDiff;
        }
        touchActivity(record, now);
        emit(record.state);
        return structuredClone(record.state);
      }

      const activeRecord = activeSessionId ? sessions.get(activeSessionId) : undefined;
      if (
        activeRecord &&
        activeRecord.state.agentState !== 'ended' &&
        activeRecord.state.steps.length > 0
      ) {
        activeRecord.state.codeWalkthrough = codeWalkthrough;
        if (rawDiff !== undefined) {
          activeRecord.lastCodeDiff = rawDiff;
        } else {
          delete activeRecord.lastCodeDiff;
        }
        touchActivity(activeRecord, now);
        emit(activeRecord.state);
        return structuredClone(activeRecord.state);
      }

      const sessionId = randomUUID();
      const state: WalkthroughSessionState = {
        sessionId,
        plan: {
          title: validated.title,
          ...(validated.summary !== undefined ? { summary: validated.summary } : {}),
          baseUrl: '',
          ...(validated.repoPath !== undefined ? { repoPath: validated.repoPath } : {}),
          ...(validated.diagram !== undefined
            ? { diagram: structuredClone(validated.diagram) }
            : {}),
          steps: [],
        },
        steps: [],
        currentStepIndex: -1,
        viewingSnapshotIndex: null,
        agentState: 'connected',
        chat: [],
        liveUrl: '',
        codeWalkthrough,
        createdAt: now,
        updatedAt: now,
      };

      sessions.set(sessionId, {
        state,
        lastActivityAt: now,
        unreadQueue: [],
        waiter: null,
        ...(rawDiff !== undefined ? { lastCodeDiff: rawDiff } : {}),
      });
      activeSessionId = sessionId;

      emit(state);
      return structuredClone(state);
    },

    async editCodeWalkthrough(
      sessionId: string,
      ops: CodeWalkthroughEditOp[],
    ): Promise<WalkthroughSessionState> {
      const record = requireRecord(sessionId);
      const currentCw = record.state.codeWalkthrough;
      if (!currentCw) {
        throw new Error(`No code walkthrough attached to session "${sessionId}"`);
      }

      const parsedOps = CodeWalkthroughEditOpSchema.array().parse(ops);
      const workingPlan = structuredClone(currentCw.plan);
      let workingStops: CodeWalkthroughStopSpec[] = structuredClone(workingPlan.stops);
      const prevSelectedStopId = currentCw.stops[currentCw.selectedStopIndex]?.id;
      let reviewedIds = new Set(currentCw.reviewedStopIds);
      let diffParamsChanged = false;

      for (const op of parsedOps) {
        switch (op.op) {
          case 'add_stop': {
            if (workingStops.some((s) => s.id === op.stop.id)) {
              throw new Error(`Duplicate code walkthrough stop ID: "${op.stop.id}"`);
            }
            const insertAt =
              op.atIndex !== undefined
                ? Math.min(op.atIndex, workingStops.length)
                : workingStops.length;
            workingStops.splice(insertAt, 0, structuredClone(op.stop));
            break;
          }

          case 'update_stop': {
            const targetIndex = workingStops.findIndex((s) => s.id === op.stopId);
            if (targetIndex === -1) {
              throw new Error(`Cannot update unknown stop "${op.stopId}"`);
            }
            const existing = workingStops[targetIndex]!;
            workingStops[targetIndex] = {
              ...existing,
              ...structuredClone(op.patch),
              id: existing.id,
            };
            break;
          }

          case 'remove_stop': {
            const targetIndex = workingStops.findIndex((s) => s.id === op.stopId);
            if (targetIndex === -1) {
              throw new Error(`Cannot remove unknown stop "${op.stopId}"`);
            }
            workingStops.splice(targetIndex, 1);
            reviewedIds.delete(op.stopId);
            break;
          }

          case 'reorder_stops': {
            if (op.stopIds.length !== workingStops.length) {
              throw new Error(
                `reorder_stops requires all ${workingStops.length} stop IDs, received ${op.stopIds.length}`,
              );
            }
            const byId = new Map(workingStops.map((s) => [s.id, s]));
            const seen = new Set<string>();
            const reordered: CodeWalkthroughStopSpec[] = [];
            for (const stopId of op.stopIds) {
              if (seen.has(stopId)) {
                throw new Error(`Duplicate stop ID "${stopId}" in reorder_stops`);
              }
              const stop = byId.get(stopId);
              if (!stop) {
                throw new Error(`Unknown stop ID "${stopId}" in reorder_stops`);
              }
              seen.add(stopId);
              reordered.push(stop);
            }
            workingStops = reordered;
            break;
          }

          case 'update_meta': {
            if (op.title !== undefined) workingPlan.title = op.title;
            if (op.summary !== undefined) workingPlan.summary = op.summary;
            if (op.repoPath !== undefined && op.repoPath !== workingPlan.repoPath) {
              workingPlan.repoPath = op.repoPath;
              diffParamsChanged = true;
            }
            if (op.baseRef !== undefined && op.baseRef !== workingPlan.baseRef) {
              workingPlan.baseRef = op.baseRef;
              diffParamsChanged = true;
            }
            if (op.headRef !== undefined && op.headRef !== workingPlan.headRef) {
              workingPlan.headRef = op.headRef;
              diffParamsChanged = true;
            }
            if (op.diagram !== undefined) {
              buildDiagramLayout(op.diagram);
              workingPlan.diagram = structuredClone(op.diagram);
            }
            break;
          }
        }
      }

      workingPlan.stops = workingStops;
      const validatedPlan = validateCodePlan(workingPlan);

      let rawDiff = record.lastCodeDiff;
      if (diffParamsChanged) {
        if (validatedPlan.repoPath && deps.gitDiffProvider) {
          rawDiff = await deps.gitDiffProvider({
            repoPath: validatedPlan.repoPath,
            ...(validatedPlan.baseRef !== undefined ? { baseRef: validatedPlan.baseRef } : {}),
            ...(validatedPlan.headRef !== undefined ? { headRef: validatedPlan.headRef } : {}),
          });
          record.lastCodeDiff = rawDiff;
        } else {
          rawDiff = undefined;
          delete record.lastCodeDiff;
        }
      }

      const resolved = resolveCodeWalkthroughDiff(validatedPlan, rawDiff);

      let nextSelectedStopIndex = 0;
      if (prevSelectedStopId !== undefined) {
        const mapped = resolved.stops.findIndex((s) => s.id === prevSelectedStopId);
        nextSelectedStopIndex =
          mapped !== -1
            ? mapped
            : Math.min(currentCw.selectedStopIndex, Math.max(0, resolved.stops.length - 1));
      }

      const validStopIds = new Set(resolved.stops.map((s) => s.id));
      reviewedIds = new Set(Array.from(reviewedIds).filter((id) => validStopIds.has(id)));

      record.state.codeWalkthrough = {
        plan: structuredClone(validatedPlan),
        stops: resolved.stops,
        selectedStopIndex: nextSelectedStopIndex,
        reviewedStopIds: Array.from(reviewedIds),
        uncoveredFiles: resolved.uncoveredFiles,
        coverage: resolved.coverage,
      };

      if (record.state.steps.length === 0) {
        record.state.plan = {
          ...record.state.plan,
          title: validatedPlan.title,
          ...(validatedPlan.summary !== undefined ? { summary: validatedPlan.summary } : {}),
          ...(validatedPlan.repoPath !== undefined ? { repoPath: validatedPlan.repoPath } : {}),
          ...(validatedPlan.diagram !== undefined
            ? { diagram: structuredClone(validatedPlan.diagram) }
            : {}),
        };
      }

      touchActivity(record, clock.now());
      emit(record.state);
      return structuredClone(record.state);
    },

    selectCodeStop(sessionId: string, index: number): WalkthroughSessionState {
      const record = requireRecord(sessionId);
      const cw = record.state.codeWalkthrough;
      if (!cw) {
        throw new Error(`No code walkthrough attached to session "${sessionId}"`);
      }
      if (!Number.isInteger(index) || index < 0 || index >= cw.stops.length) {
        throw new Error(`Stop index ${index} out of bounds (0..${cw.stops.length - 1})`);
      }
      cw.selectedStopIndex = index;
      touchActivity(record, clock.now());
      emit(record.state);
      return structuredClone(record.state);
    },

    toggleCodeStopReviewed(sessionId: string, stopId: string): WalkthroughSessionState {
      const record = requireRecord(sessionId);
      const cw = record.state.codeWalkthrough;
      if (!cw) {
        throw new Error(`No code walkthrough attached to session "${sessionId}"`);
      }
      if (!cw.stops.some((s) => s.id === stopId)) {
        throw new Error(`Unknown code walkthrough stop "${stopId}"`);
      }

      const existingIdx = cw.reviewedStopIds.indexOf(stopId);
      if (existingIdx === -1) {
        cw.reviewedStopIds.push(stopId);
      } else {
        cw.reviewedStopIds.splice(existingIdx, 1);
      }

      touchActivity(record, clock.now());
      emit(record.state);
      return structuredClone(record.state);
    },

    async runNextStep(sessionId: string): Promise<WalkthroughSessionState> {
      const record = requireRecord(sessionId);
      const nextIndex = record.state.currentStepIndex + 1;
      if (nextIndex >= record.state.steps.length) {
        throw new Error(
          `No next step to run: already at the last step (${record.state.steps.length - 1})`,
        );
      }
      return engine.runStep(sessionId, nextIndex);
    },

    async runStep(sessionId: string, index: number): Promise<WalkthroughSessionState> {
      const record = requireRecord(sessionId);
      if (!Number.isInteger(index) || index < 0 || index >= record.state.steps.length) {
        throw new Error(
          `Step index ${index} out of bounds (0..${record.state.steps.length - 1})`,
        );
      }

      const step = record.state.steps[index]!;
      record.state.viewingSnapshotIndex = null;
      record.state.currentStepIndex = index;
      step.status = 'running';
      delete step.error;
      touchActivity(record, clock.now());
      emit(record.state);

      const action = resolveStepAction(step.spec.action, record.state.plan.baseUrl);
      const spotlightLabel = step.spec.spotlightLabel ?? step.spec.title;

      try {
        await browser.beginStepCapture();
        if (action.type === 'batch') {
          if (action.actions.length === 0) {
            throw new Error('Batch action must contain at least one sub-action');
          }
          for (let i = 0; i < action.actions.length; i++) {
            const subAction = action.actions[i]!;
            const isLast = i === action.actions.length - 1;
            try {
              await browser.performAction(
                subAction,
                isLast ? { spotlightLabel } : { skipTelegraph: true },
              );
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              throw new Error(
                `Batch action ${i + 1}/${action.actions.length} (${subAction.type}) failed: ${msg}`,
              );
            }
          }
        } else {
          await browser.performAction(action, { spotlightLabel });
        }
        if (step.spec.highlights && step.spec.highlights.length > 0) {
          await browser.highlightMany(step.spec.highlights);
        }
        const bundle = await browser.endStepCapture();
        const currentUrl = await browser.getCurrentUrl();
        const screenshotDataUrl = await browser.captureScreenshot();
        const domSummary = await browser.captureDomSnapshot();

        const capturedAt = clock.now();
        const snapshot: StepSnapshot = {
          stepId: step.spec.id,
          stepIndex: index,
          url: currentUrl,
          ...(screenshotDataUrl !== undefined ? { screenshotDataUrl } : {}),
          domSummary,
          network: bundle.network,
          webSockets: bundle.webSockets,
          consoleLogs: bundle.consoleLogs,
          capturedAt,
        };

        step.status = 'paused';
        step.snapshot = snapshot;
        record.state.liveUrl = currentUrl;
        touchActivity(record, capturedAt);
      } catch (err) {
        const errorText = err instanceof Error ? err.message : String(err);
        const captured = await bestEffortCaptureOnFailure(record.state.liveUrl);

        const capturedAt = clock.now();
        const snapshot: StepSnapshot = {
          stepId: step.spec.id,
          stepIndex: index,
          url: captured.url,
          ...(captured.screenshotDataUrl !== undefined
            ? { screenshotDataUrl: captured.screenshotDataUrl }
            : {}),
          ...(captured.domSummary !== undefined ? { domSummary: captured.domSummary } : {}),
          network: captured.bundle.network,
          webSockets: captured.bundle.webSockets,
          consoleLogs: captured.bundle.consoleLogs,
          capturedAt,
        };

        step.status = 'failed';
        step.error = errorText;
        step.snapshot = snapshot;
        record.state.liveUrl = captured.url;
        touchActivity(record, capturedAt);
      }

      emit(record.state);
      return structuredClone(record.state);
    },

    async replayFromStart(
      sessionId: string,
      opts?: ReplayOptions,
    ): Promise<WalkthroughSessionState> {
      const record = requireRecord(sessionId);
      if (opts?.resetBrowserSession) {
        await browser.resetSession();
      }

      record.state.steps = record.state.steps.map((s) => ({
        spec: s.spec,
        status: 'pending',
      }));
      record.state.currentStepIndex = -1;
      record.state.viewingSnapshotIndex = null;
      record.state.liveUrl = record.state.plan.baseUrl;
      touchActivity(record, clock.now());
      emit(record.state);

      return engine.runStep(sessionId, 0);
    },

    selectSnapshot(sessionId: string, stepIndex: number): WalkthroughSessionState {
      const record = requireRecord(sessionId);
      if (
        !Number.isInteger(stepIndex) ||
        stepIndex < 0 ||
        stepIndex >= record.state.steps.length
      ) {
        throw new Error(
          `Step index ${stepIndex} out of bounds (0..${record.state.steps.length - 1})`,
        );
      }

      const step = record.state.steps[stepIndex]!;
      if (!step.snapshot) {
        throw new Error(`Step ${stepIndex} ("${step.spec.title}") has no snapshot yet`);
      }

      record.state.viewingSnapshotIndex = stepIndex;
      touchActivity(record, clock.now());
      emit(record.state);
      return structuredClone(record.state);
    },

    returnToLive(sessionId: string): WalkthroughSessionState {
      const record = requireRecord(sessionId);
      record.state.viewingSnapshotIndex = null;
      touchActivity(record, clock.now());
      emit(record.state);
      return structuredClone(record.state);
    },

    postUserMessage(sessionId: string, text: string): ChatMessage {
      const record = requireRecord(sessionId);
      const now = clock.now();
      const message: ChatMessage = {
        id: randomUUID(),
        sender: 'user',
        text,
        stepIndex: record.state.currentStepIndex,
        timestamp: now,
      };

      record.state.chat.push(message);
      record.lastActivityAt = now;
      record.state.updatedAt = now;

      if (record.waiter) {
        const waiter = record.waiter;
        record.waiter = null;

        if (record.state.agentState !== 'ended') {
          record.state.agentState = 'connected';
        }
        emit(record.state);
        waiter.resolve({
          status: 'message',
          message: structuredClone(message),
          context: buildUserEventContext(record.state),
        });
      } else {
        record.unreadQueue.push(message);
        emit(record.state);
      }

      return structuredClone(message);
    },

    async sendStepErrorToAgent(sessionId: string, stepIndex: number): Promise<ChatMessage> {
      const record = requireRecord(sessionId);
      if (
        !Number.isInteger(stepIndex) ||
        stepIndex < 0 ||
        stepIndex >= record.state.steps.length
      ) {
        throw new Error(
          `Step index ${stepIndex} out of bounds (0..${record.state.steps.length - 1})`,
        );
      }

      const step = record.state.steps[stepIndex]!;
      if (step.status !== 'failed' && step.error === undefined) {
        throw new Error(`Step ${stepIndex} ("${step.spec.title}") has no recorded error`);
      }

      const formatted = formatStepErrorReport(stepIndex, step, record.state.liveUrl);
      return engine.postUserMessage(sessionId, formatted);
    },

    clearStepError(sessionId: string, stepIndex?: number): WalkthroughSessionState {
      const record = requireRecord(sessionId);
      if (record.state.steps.length === 0) {
        throw new Error('Cannot clear step error: walkthrough has no steps');
      }

      const targetIndex = stepIndex ?? record.state.currentStepIndex;
      if (targetIndex < 0 && stepIndex === undefined) {
        throw new Error('Cannot clear step error: no current step is selected');
      }

      if (
        !Number.isInteger(targetIndex) ||
        targetIndex < 0 ||
        targetIndex >= record.state.steps.length
      ) {
        throw new Error(
          `Step index ${targetIndex} out of bounds (0..${record.state.steps.length - 1})`,
        );
      }

      const step = record.state.steps[targetIndex]!;
      delete step.error;
      if (step.status === 'failed') {
        step.status = step.snapshot ? 'paused' : 'pending';
      }

      touchActivity(record, clock.now());
      emit(record.state);
      return structuredClone(record.state);
    },

    postAgentReply(sessionId: string, text: string): ChatMessage {
      const record = requireRecord(sessionId);
      const now = clock.now();
      const message: ChatMessage = {
        id: randomUUID(),
        sender: 'agent',
        text,
        stepIndex: record.state.currentStepIndex,
        timestamp: now,
      };

      record.state.chat.push(message);
      touchActivity(record, now);
      emit(record.state);
      return structuredClone(message);
    },

    async awaitUserEvent(
      sessionId: string,
      opts?: AwaitUserEventOptions,
    ): Promise<UserEventResult> {
      const record = requireRecord(sessionId);

      if (record.state.agentState === 'ended') {
        return { status: 'ended' };
      }

      const queued = record.unreadQueue.shift();
      if (queued) {
        if (record.state.agentState !== 'connected') {
          record.state.agentState = 'connected';
          record.state.updatedAt = clock.now();
          emit(record.state);
        }
        return {
          status: 'message',
          message: structuredClone(queued),
          context: buildUserEventContext(record.state),
        };
      }

      if (record.waiter) {
        const previous = record.waiter;
        record.waiter = null;
        previous.resolve({
          status: 'still_waiting',
          context: buildUserEventContext(record.state),
          hint: 'Superseded by a newer awaitUserEvent call.',
        });
      }

      const timeoutMs = opts?.timeoutMs ?? defaultAwaitTimeoutMs;
      const heartbeatMs = opts?.heartbeatMs ?? defaultHeartbeatMs;
      const startTime = clock.now();

      record.state.agentState = 'waiting';
      record.state.updatedAt = startTime;
      emit(record.state);

      return new Promise<UserEventResult>((resolve) => {
        let settled = false;
        let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
        let idleTimer: ReturnType<typeof setTimeout> | null = null;
        let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;

        const cleanup = () => {
          settled = true;
          if (timeoutTimer !== null) {
            clock.clearTimeout(timeoutTimer);
            timeoutTimer = null;
          }
          if (idleTimer !== null) {
            clock.clearTimeout(idleTimer);
            idleTimer = null;
          }
          if (heartbeatTimer !== null) {
            clock.clearTimeout(heartbeatTimer);
            heartbeatTimer = null;
          }
        };

        const finish = (result: UserEventResult) => {
          if (settled) return;
          cleanup();
          if (record.waiter === waiter) {
            record.waiter = null;
          }
          resolve(result);
        };

        const scheduleHeartbeat = () => {
          if (!opts?.onProgress || heartbeatMs <= 0) return;
          heartbeatTimer = clock.setTimeout(() => {
            if (settled) return;
            const elapsedMs = clock.now() - startTime;
            if (elapsedMs >= timeoutMs) return;
            opts.onProgress?.({
              elapsedMs,
              message: `Waiting for user input (${Math.round(elapsedMs / 1000)}s)...`,
            });
            scheduleHeartbeat();
          }, heartbeatMs);
        };

        const scheduleIdle = () => {
          if (idleTimer !== null) {
            clock.clearTimeout(idleTimer);
            idleTimer = null;
          }
          const idleRemaining = Math.max(0, idlePauseMs - (clock.now() - record.lastActivityAt));
          idleTimer = clock.setTimeout(() => {
            if (settled) return;
            record.state.agentState = 'paused';
            record.state.updatedAt = clock.now();
            emit(record.state);
            finish({
              status: 'idle_paused',
              hint: 'Walkthrough paused due to user inactivity.',
            });
          }, idleRemaining);
        };

        const waiter: ActiveWaiter = {
          resolve: finish,
          rescheduleIdle: () => {
            if (!settled) scheduleIdle();
          },
        };

        record.waiter = waiter;

        timeoutTimer = clock.setTimeout(() => {
          if (settled) return;
          finish({
            status: 'still_waiting',
            context: buildUserEventContext(record.state),
            hint: 'No user message yet; call awaitUserEvent again to continue waiting.',
          });
        }, timeoutMs);

        scheduleIdle();
        scheduleHeartbeat();
      });
    },

    endSession(sessionId: string): WalkthroughSessionState {
      const record = requireRecord(sessionId);
      record.state.agentState = 'ended';
      record.state.updatedAt = clock.now();

      const waiter = record.waiter;
      record.waiter = null;
      emit(record.state);

      if (waiter) {
        waiter.resolve({ status: 'ended' });
      }

      return structuredClone(record.state);
    },

    getState(sessionId: string): WalkthroughSessionState {
      return structuredClone(requireRecord(sessionId).state);
    },

    getActiveSession(): WalkthroughSessionState | null {
      if (!activeSessionId) return null;
      const record = sessions.get(activeSessionId);
      return record ? structuredClone(record.state) : null;
    },

    listSessions(): WalkthroughSessionState[] {
      return Array.from(sessions.values(), (record) => structuredClone(record.state));
    },

    subscribe(listener: (state: WalkthroughSessionState) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return engine;
}
